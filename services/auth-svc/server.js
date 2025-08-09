import express from 'express';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { SignJWT, exportJWK, importPKCS8, importSPKI } from 'jose';

dotenv.config();
const app = express();
app.use(express.json());

const KEY_DIR = process.env.KEY_DIR || './keys';
const KID = process.env.JWT_KID || 'auth-svc-key';
const ISS = process.env.JWT_ISS || 'auth-svc';

let privateKey; // KeyLike
let publicKey; // KeyLike
let jwkPub; // JWK
let ready = false;

async function loadKeys() {
  const privPem = fs.readFileSync(path.join(KEY_DIR, 'private.key'), 'utf8');
  const pubPem = fs.readFileSync(path.join(KEY_DIR, 'public.key'), 'utf8');

  // Import PEM -> KeyLike
  privateKey = await importPKCS8(privPem, 'RS256');
  publicKey = await importSPKI(pubPem, 'RS256');

  jwkPub = await exportJWK(publicKey);
  jwkPub.kid = KID;
  jwkPub.alg = 'RS256';
  jwkPub.use = 'sig';

  ready = true;
  console.log('[auth-svc] keys loaded');
}

// Healthcheck / readiness (optional)
app.get('/health', (_req, res) => {
  res.json({ ok: ready });
});

// JWKS endpoint
app.get('/api/.well-known/jwks.json', (_req, res) => {
  if (!ready) return res.status(503).json({ message: 'keys not ready' });
  res.json({ keys: [jwkPub] });
});

// Dummy login → issue user access token (RS256)
app.post('/api/auth/login', async (req, res) => {
  try {
    if (!ready) return res.status(503).json({ message: 'keys not ready' });

    const { email } = req.body || {};
    const sub = 'user_123';
    const now = Math.floor(Date.now() / 1000);

    const jwt = await new SignJWT({
      scope: ['order:create'],
      email,
    })
      .setProtectedHeader({ alg: 'RS256', kid: KID })
      .setIssuer(ISS)
      .setSubject(sub)
      .setAudience('order-svc')
      .setIssuedAt(now)
      .setExpirationTime('15m')
      .sign(privateKey);

    res.json({ access_token: jwt, token_type: 'Bearer', expires_in: 900 });
  } catch (e) {
    res.status(500).json({ message: 'issue token failed', error: e.message });
  }
});

// Internal service token (Basic auth: client_id:client_secret)
const clientSecrets = {
  'order-svc': process.env.ORDER_SECRET || 'order-secret',
  'billing-svc': process.env.BILLING_SECRET || 'billing-secret',
};
const scopesPerClient = {
  'order-svc': ['billing:create'],
  'billing-svc': ['order:update_status'],
};

app.post('/api/auth/token/svc', async (req, res) => {
  try {
    if (!ready) return res.status(503).json({ message: 'keys not ready' });

    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Basic ')) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const decoded = Buffer.from(auth.slice(6), 'base64').toString();
    const sep = decoded.indexOf(':');
    const id = decoded.slice(0, sep);
    const secret = decoded.slice(sep + 1);

    if (!id || clientSecrets[id] !== secret) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const aud = (req.body && req.body.aud) || 'unknown';
    const now = Math.floor(Date.now() / 1000);

    const jwt = await new SignJWT({ scope: scopesPerClient[id] || [] })
      .setProtectedHeader({ alg: 'RS256', kid: KID })
      .setIssuer(id) // <— issuer = calling service
      .setAudience(aud)
      .setIssuedAt(now)
      .setExpirationTime('5m')
      .sign(privateKey);

    res.json({ access_token: jwt, token_type: 'Bearer', expires_in: 300 });
  } catch (e) {
    res
      .status(500)
      .json({ message: 'issue internal token failed', error: e.message });
  }
});

const PORT = process.env.PORT || 8001;

loadKeys()
  .then(() => app.listen(PORT, () => console.log(`auth-svc on :${PORT}`)))
  .catch((e) => {
    console.error('[auth-svc] failed to load keys:', e);
    process.exit(1);
  });
