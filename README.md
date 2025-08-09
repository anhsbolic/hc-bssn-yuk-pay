# YukPay Auth Demo (Node.js + Kong + Postgres)

## Overview

Demo **auth orchestration** untuk arsitektur microservices:

- **User JWT (RS256)** via API Gateway (Kong) → `order-svc`
- **Internal JWT (RS256)** antar service → `order-svc` ↔ `billing-svc`
- **HMAC signature** untuk webhook **YukPay → billing-svc**

## Architecture

- **Kong** (DB‑less) → validasi **user JWT** di endpoint user.
- **auth-svc (Node.js)** → issuer **RS256 JWT** + **JWKS**.
- **order-svc (Node.js + Postgres)** → buat order, update status (internal).
- **billing-svc (Node.js + Postgres)** → buat billing, call YukPay (HMAC), terima webhook, update order (internal JWT).
- **yukpay-sim (Node.js)** → simulasi payment page + kirim webhook HMAC.

## Prerequisites

- Docker & Docker Compose
- OpenSSL (untuk generate RSA key)
- cURL atau Postman

---

## 1) Clone & Setup Keys

```bash
git clone <repo-url> yukpay-demo
cd yukpay-demo

# Generate RSA keys untuk auth-svc (jangan di-commit)
mkdir -p services/auth-svc/keys
openssl genrsa -out services/auth-svc/keys/private.key 2048
openssl rsa -in services/auth-svc/keys/private.key -pubout -out services/auth-svc/keys/public.key
chmod 600 services/auth-svc/keys/private.key
```

## 2) Isi Public Key ke Kong

Buka `kong/kong.yaml`, lalu **paste** isi `services/auth-svc/keys/public.key` ke bagian:

```yaml
consumers:
  - username: auth-issuer
    custom_id: 'auth-svc'
    jwt_secrets:
      - algorithm: RS256
        key: 'auth-svc'
        secret: ''
        rsa_public_key: |
          -----BEGIN PUBLIC KEY-----
          (paste isi public.key di sini)
          -----END PUBLIC KEY-----
```

> Pastikan claim **`iss`** pada token **= `auth-svc`** (sudah default di `auth-svc`).

## 3) Jalankan Stack

```bash
docker-compose up --build
```

Tunggu semua healthcheck **OK**:

- `auth-svc`: [http://localhost:8001/health](http://localhost:8001/health)
- `order-svc`: [http://localhost:8002/health](http://localhost:8002/health)
- `billing-svc`: [http://localhost:8003/health](http://localhost:8003/health)
- `yukpay-sim`: [http://localhost:8004/health](http://localhost:8004/health)
- `kong`: [http://localhost:8000](http://localhost:8000) (proxy)

## 4) Buat Tabel Postgres (sekali saja)

```bash
docker exec -it yp_postgres psql -U workshop -d workshopdb -c \
"CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  product TEXT NOT NULL,
  amount INT NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);"

docker exec -it yp_postgres psql -U workshop -d workshopdb -c \
"CREATE TABLE IF NOT EXISTS billings (
  billing_id TEXT PRIMARY KEY,
  order_id   TEXT NOT NULL,
  amount     INT  NOT NULL,
  status     TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);"
```

---

## 5) Test End‑to‑End (cURL)

### 5.1 Login User → Dapatkan JWT (via auth-svc)

```bash
USER_JWT=$(curl -s -X POST http://localhost:8001/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@example.com","password":"password"}' | jq -r .access_token)

echo $USER_JWT
```

### 5.2 Create Order (via **Kong** → validasi JWT user)

```bash
ORDER_JSON=$(curl -s -X POST http://localhost:8000/api/orders \
  -H "Authorization: Bearer $USER_JWT" \
  -H "Content-Type: application/json" \
  -d '{"product":"Topi Harscode","amount":2}')

echo "$ORDER_JSON"
ORDER_ID=$(echo "$ORDER_JSON" | jq -r .id)
echo "ORDER_ID=$ORDER_ID"
```

### 5.3 Request Internal JWT (order‑svc → billing‑svc)

```bash
BASIC=$(printf "order-svc:order-secret" | base64)
INT_JWT=$(curl -s -X POST http://localhost:8001/api/auth/token/svc \
  -H "Authorization: Basic $BASIC" \
  -H "Content-Type: application/json" \
  -d '{"aud":"billing-svc"}' | jq -r .access_token)

echo $INT_JWT
```

### 5.4 Create Billing (via **Kong** ke billing-svc, pakai internal JWT)

> Pastikan `billing-svc` mengirim **order_id** ke YukPay (sudah di kode final).

```bash
BILLING_JSON=$(curl -s -X POST http://localhost:8000/api/billing \
  -H "Authorization: Bearer $INT_JWT" \
  -H "Content-Type: application/json" \
  -d "{\"order_id\":\"$ORDER_ID\",\"amount\":20000}")

echo "$BILLING_JSON"
BILLING_ID=$(echo "$BILLING_JSON" | jq -r .billing_id)
echo "BILLING_ID=$BILLING_ID"
```

### 5.5 Simulasi Pembayaran YukPay (open di browser)

Buka:

```
http://localhost:8004/pay/<BILLING_ID>
```

Kalau sukses, YukPay akan kirim webhook (HMAC) ke `billing-svc`, dan `billing-svc` akan update order ke status **"sedang diproses"** via **internal JWT**.

### 5.6 Cek Status Order (via Kong)

```bash
curl -s http://localhost:8000/api/orders/$ORDER_ID \
  -H "Authorization: Bearer $USER_JWT"
```

---

## 6) Port & Endpoint Ringkas

- **Kong proxy**: `http://localhost:8000`

  - `POST /api/orders` (user JWT, RS256)
  - `POST /api/billing` (internal JWT, RS256)
  - `POST /api/yukpay/callback` (opsional; YukPay sim default panggil langsung ke billing-svc)

- **auth-svc**: `http://localhost:8001`

  - `POST /api/auth/login`
  - `POST /api/auth/token/svc`
  - `GET  /api/.well-known/jwks.json`

- **order-svc**: `http://localhost:8002`

  - `POST /api/orders`
  - `GET  /api/orders/:id`
  - `PATCH /api/orders/:id/status` (internal JWT)

- **billing-svc**: `http://localhost:8003`

  - `POST /api/billing` (internal JWT)
  - `POST /api/yukpay/callback` (HMAC)

- **yukpay-sim**: `http://localhost:8004`

  - `POST /payment-request`
  - `GET  /pay/:billing_id`

---

## 7) Troubleshooting

- **401 di /api/orders (Kong)**

  - Pastikan Kong `kong.yaml` sudah diisi **rsa_public_key** benar.
  - Claim `iss` token user **= `auth-svc`**.

- **JWKS belum siap / 503**

  - Tunggu health `auth-svc` **OK**. Compose sudah pakai healthcheck.

- **Callback gagal (HMAC invalid)**

  - Pastikan `YUKPAY_SECRET` **sama** di `billing-svc` & `yukpay-sim`.
  - Signature = `HMAC_SHA256(JSON.stringify(payload) + timestamp)`.

- **Order tidak terupdate**

  - Cek log `billing-svc` saat PATCH ke order-svc (wajib internal JWT aud=`order-svc`, scope=`order:update_status`).

- **404 path**

  - Pastikan request via Kong sesuai path `/api/...` dan `strip_path: false`.

---

## Security Notes

- Validasi **`iss`** dan **`aud`** di setiap JWT.
- Gunakan `kid` untuk key rotation; publish JWKS dengan key baru lalu revoke lama.
- HMAC webhook wajib **timestamp** + (opsional) **nonce** (Redis) untuk anti‑replay.
- Rate‑limit & IP allow‑list untuk endpoint webhook di Kong (opsional).

---

**Author**: Harscode Secure Coding Workshop
**Purpose**: For educational and demonstration purposes only.
