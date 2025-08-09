import express from 'express';
import dotenv from 'dotenv';
import crypto from 'crypto';
import axios from 'axios';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { Pool } from 'pg';

dotenv.config();
const app = express();
app.use(express.json());

const AUTH_BASE = process.env.AUTH_BASE || 'http://auth-svc:8001';
const AUTH_JWKS_URL = `${AUTH_BASE}/api/.well-known/jwks.json`;
const JWKS = createRemoteJWKSet(new URL(AUTH_JWKS_URL));

const ISS_AUTH = process.env.JWT_ISS || 'auth-svc';
const AUD_ME = 'billing-svc';

const YUKPAY_ENDPOINT =
  process.env.YUKPAY_ENDPOINT || 'http://yukpay-sim:8004/payment-request';
const YUKPAY_SECRET = process.env.YUKPAY_SECRET || 'yukpay-secret';
const BILLING_CALLBACK_URL =
  process.env.BILLING_CALLBACK_URL ||
  'http://billing-svc:8003/api/yukpay/callback';

const ORDER_BASE = process.env.ORDER_BASE || 'http://order-svc:8002';

const pool = new Pool({
  host: process.env.DB_HOST || 'postgres',
  port: +process.env.DB_PORT || 5432,
  user: process.env.DB_USER || 'workshop',
  password: process.env.DB_PASS || 'secret',
  database: process.env.DB_NAME || 'workshopdb',
});

// Middleware verify internal JWT (order->billing)
async function requireInternal(req, res, next) {
  try {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer '))
      return res.status(401).json({ message: 'Unauthorized' });
    const token = auth.slice(7);
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: /.+/,
      audience: AUD_ME,
    });
    req.caller = payload; // {scope: [...], iss: 'order-svc'}
    next();
  } catch (e) {
    return res
      .status(401)
      .json({ message: 'Invalid internal token', error: e.message });
  }
}

// Create billing (called by order-svc)
app.post('/api/billing', requireInternal, async (req, res) => {
  const scopes = req.caller.scope || [];
  if (!scopes.includes('billing:create'))
    return res.status(403).json({ message: 'insufficient_scope' });

  const { order_id = 'order-001', amount = 20000 } = req.body || {};
  const payReq = {
    billing_id: `bill_${Date.now()}`,
    // order_id,
    amount,
    callback_url: BILLING_CALLBACK_URL,
  };
  await pool.query(
    'INSERT INTO billings (billing_id, order_id, amount, status) VALUES ($1,$2,$3,$4)',
    [payReq.billing_id, order_id, amount, 'pending']
  );

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = crypto
    .createHmac('sha256', YUKPAY_SECRET)
    .update(JSON.stringify(payReq) + timestamp)
    .digest('hex');

  await axios.post(YUKPAY_ENDPOINT, payReq, {
    headers: {
      'X-API-KEY': 'billing-client',
      'X-TIMESTAMP': timestamp,
      'X-SIGNATURE': signature,
    },
  });

  res.json({ billing_id: payReq.billing_id, status: 'pending_payment' });
});

// YukPay webhook (HMAC verify)
app.post('/api/yukpay/callback', async (req, res) => {
  const signature = req.header('X-SIGNATURE');
  const ts = req.header('X-TIMESTAMP');
  const raw = JSON.stringify(req.body || {});
  const expected = crypto
    .createHmac('sha256', YUKPAY_SECRET)
    .update(raw + ts)
    .digest('hex');
  if (signature !== expected)
    return res.status(401).json({ message: 'invalid_signature' });

  const { billing_id, order_id, amount, status } = req.body;
  await pool.query('UPDATE billings SET status=$1 WHERE billing_id=$2', [
    status,
    billing_id,
  ]);

  // Get internal token (billing->order)
  const basic = Buffer.from(
    `${process.env.BILLING_ID || 'billing-svc'}:${
      process.env.BILLING_SECRET || 'billing-secret'
    }`
  ).toString('base64');
  const { data } = await axios.post(
    `${AUTH_BASE}/api/auth/token/svc`,
    { aud: 'order-svc' },
    {
      headers: { Authorization: `Basic ${basic}` },
    }
  );

  // Update order status
  await axios.patch(
    `${ORDER_BASE}/api/orders/${order_id}/status`,
    { status: 'sedang diproses' },
    { headers: { Authorization: `Bearer ${data.access_token}` } }
  );

  res.json({ ok: true });
});

const PORT = process.env.PORT || 8003;
app.listen(PORT, () => console.log(`billing-svc on :${PORT}`));
