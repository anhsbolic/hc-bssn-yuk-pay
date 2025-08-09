```mermaid
sequenceDiagram
    participant FE as Frontend (VueJS)
    participant K as Kong API Gateway
    participant A as Auth Service (Laravel)
    participant O as Order Service (Laravel)
    participant B as Billing Service (Laravel)
    participant Y as YukPay Simulator (Node.js)

    %% Step A: Login & Token
    FE->>K: POST /api/login | Kirim kredensial user
    K->>A: Forward request login
    A-->>K: JWT Access Token + Refresh Token
    K-->>FE: Set Access Token di response | Refresh Token di HttpOnly cookie

    %% Step B: Buat Order
    FE->>K: POST /api/orders | Authorization: Bearer <Access Token>
    K->>O: Forward request dengan token user
    O-->>K: Order berhasil dibuat + ID order
    K-->>FE: Response sukses buat order

    %% Step C: Request Billing
    O->>B: POST /api/billing | Authorization: Bearer <Internal JWT>
    B-->>O: Billing created + billing_id
    O-->>K: Billing info dikembalikan ke FE
    K-->>FE: Billing info (billing_id, pay_url)

    %% Step D: Proses Pembayaran YukPay
    FE->>Y: Akses pay_url YukPay | Simulasi user klik "Bayar"
    Y->>B: POST /api/yukpay/callback | HMAC Signature + Timestamp
    B-->>Y: 200 OK
    B->>O: PATCH /api/orders/:id/status | Authorization: Bearer <Internal JWT>
    O-->>B: 200 OK

    %% Step E: Order Selesai
    O-->>K: Status order updated
    K-->>FE: Order marked as PAID
```
