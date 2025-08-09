import express from 'express';
import dotenv from 'dotenv';
import axios from 'axios';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { Pool } from 'pg';

dotenv.config();
const app = express();
app.use(express.json());

const AUTH_JWKS_URL =
  process.env.AUTH_JWKS_URL || 'http://auth-svc:8001/api/.well-known/jwks.json';
const ISS = process.env.JWT_ISS || 'auth-svc';
const AUD = 'order-svc';
const JWKS = createRemoteJWKSet(new URL(AUTH_JWKS_URL));

// pg
const pool = new Pool({
  host: process.env.DB_HOST || 'postgres',
  port: +process.env.DB_PORT || 5432,
  user: process.env.DB_USER || 'workshop',
  password: process.env.DB_PASS || 'secret',
  database: process.env.DB_NAME || 'workshopdb',
});

// ---- JWT middleware (user) ----
async function requireUser(req, res, next) {
  try {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer '))
      return res.status(401).json({ message: 'Unauthorized' });
    const token = auth.slice(7);
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: ISS,
      audience: AUD,
    });
    req.user = payload; // contains scope, sub, email, etc.
    next();
  } catch (e) {
    return res.status(401).json({ message: 'Invalid token', error: e.message });
  }
}

// ---- JWT middleware (internal service) ----
async function requireInternal(req, res, next) {
  try {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer '))
      return res.status(401).json({ message: 'Unauthorized' });
    const token = auth.slice(7);
    // issuer boleh siapa pun (order-svc/billing-svc), tapi audience HARUS order-svc
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: /.+/,
      audience: AUD,
    });
    req.caller = payload; // contains scope, iss, aud
    next();
  } catch (e) {
    return res
      .status(401)
      .json({ message: 'Invalid internal token', error: e.message });
  }
}

// ---- Health (opsional) ----
app.get('/health', (_req, res) => res.json({ ok: true }));

// ---- Create order (user JWT) ----
app.post('/api/orders', requireUser, async (req, res) => {
  const scopes = req.user.scope || [];
  if (!scopes.includes('order:create'))
    return res.status(403).json({ message: 'insufficient_scope' });

  const userId = req.user.sub;
  const { product = 'demo-item', amount = 1 } = req.body || {};
  try {
    const { rows } = await pool.query(
      'INSERT INTO orders (user_id, product, amount, status) VALUES ($1,$2,$3,$4) RETURNING *',
      [userId, product, amount, 'pending_payment']
    );
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ message: 'db_error', error: e.message });
  }
});

// ---- Get order by id (opsional untuk debugging) ----
app.get('/api/orders/:id', requireUser, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM orders WHERE id = $1', [
      req.params.id,
    ]);
    if (!rows.length) return res.status(404).json({ message: 'not_found' });
    // (opsional) pastikan owner = req.user.sub
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ message: 'db_error', error: e.message });
  }
});

// ---- Update status (internal JWT dari billing-svc) ----
app.patch('/api/orders/:id/status', requireInternal, async (req, res) => {
  const scopes = req.caller?.scope || [];
  if (!scopes.includes('order:update_status'))
    return res.status(403).json({ message: 'insufficient_scope' });

  const { status } = req.body || {};
  if (!status) return res.status(400).json({ message: 'status_required' });

  try {
    const { rows } = await pool.query(
      'UPDATE orders SET status=$1 WHERE id=$2 RETURNING *',
      [status, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ message: 'not_found' });
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ message: 'db_error', error: e.message });
  }
});

const PORT = process.env.PORT || 8002;
app.listen(PORT, () => console.log(`order-svc on :${PORT}`));
