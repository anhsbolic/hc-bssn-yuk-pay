// services/yukpay-sim/index.js
const express = require('express');
const axios = require('axios');
const crypto = require('crypto');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(cors());

const PORT = process.env.PORT || 8004;
const YUKPAY_SECRET = process.env.YUKPAY_SECRET || 'yukpay-secret';
const CALLBACK_URL =
  process.env.BILLING_CALLBACK_URL ||
  'http://billing-svc:8003/api/yukpay/callback';

// Simpan state pembayaran sementara
// structure: { [billing_id]: { amount, order_id, callback_url } }
const pendingPayments = {};

function hmacSign(payload, ts, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(JSON.stringify(payload) + ts)
    .digest('hex');
}

// Step 1: Terima request billing dari billing-svc
app.post('/payment-request', (req, res) => {
  const { billing_id, amount, order_id, callback_url } = req.body || {};

  if (!billing_id || !amount || !order_id) {
    return res
      .status(400)
      .json({ message: 'billing_id, order_id, amount are required' });
  }

  pendingPayments[billing_id] = {
    amount,
    order_id,
    callback_url: callback_url || CALLBACK_URL,
  };

  res.json({
    billing_id,
    pay_url: `http://localhost:${PORT}/pay/${billing_id}`,
    message: 'Silakan lanjutkan ke halaman pembayaran',
  });
});

// Step 2: Simulasi user klik tombol “Bayar”
app.get('/pay/:billing_id', async (req, res) => {
  const billing_id = req.params.billing_id;
  const billing = pendingPayments[billing_id];

  if (!billing) {
    return res.status(404).send('Tagihan tidak ditemukan.');
  }

  const payload = {
    billing_id,
    order_id: billing.order_id, // pakai order_id asli
    amount: billing.amount,
    status: 'paid',
  };

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = hmacSign(payload, timestamp, YUKPAY_SECRET);

  try {
    await axios.post(billing.callback_url, payload, {
      headers: {
        'X-API-KEY': 'yukpay-client',
        'X-TIMESTAMP': timestamp,
        'X-SIGNATURE': signature,
        'Content-Type': 'application/json',
      },
      timeout: 5000,
    });

    res.send(`<h1>Pembayaran berhasil</h1><p>Callback dikirim ke Billing.</p>`);
  } catch (e) {
    res.status(500).send(`Gagal kirim callback: ${e.message}`);
  }
});

app.get('/health', (_req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`YukPay Simulator running on http://localhost:${PORT}`);
});
