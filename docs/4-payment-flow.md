```mermaid
sequenceDiagram
    participant FE as Frontend (VueJS)
    participant Y as YukPay Simulator (Node.js)
    participant B as Billing Service (Laravel)
    participant O as Order Service (Laravel)

    FE->>Y: Akses pay_url YukPay | Simulasi user klik "Bayar"
    Y->>B: POST /api/yukpay/callback | HMAC Signature + Timestamp
    B-->>Y: 200 OK
    B->>O: PATCH /api/orders/:id/status | Authorization: Bearer <Internal JWT>
    O-->>B: 200 OK
```