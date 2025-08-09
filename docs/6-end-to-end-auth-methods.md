```mermaid
sequenceDiagram
    autonumber
    participant FE as Frontend (VueJS)
    participant K  as Kong API Gateway
    participant A  as auth-svc (JWT/JWKS)
    participant O  as order-svc
    participant B  as billing-svc
    participant Y  as YukPay Sim

    %% A) Login & token issuance
    FE->>K: POST /api/auth/login | credentials
    K->>A: route to /api/auth/login
    A-->>K: 200 {access_jwt RS256} | Set-Cookie rt=... (HttpOnly)
    K-->>FE: forward tokens

    %% B) Checkout (user -> order via Kong)
    FE->>K: POST /api/orders | Authorization: Bearer <access_jwt>
    Note over K: JWT plugin validate | iss=auth-svc | aud=order-svc | exp
    K->>O: /api/orders (forwarded)
    O-->>K: 200 {order}
    K-->>FE: 200 {order}

    %% C) Order -> Billing (internal JWT)
    O->>A: POST /api/auth/token/svc | Basic order-svc:***
    A-->>O: internal_jwt (RS256) | iss=order-svc | aud=billing-svc | scope=billing:create | exp~5m
    O->>B: POST /api/billing | Authorization: Bearer <internal_jwt>
    B-->>O: 200 {billing_id, status=pending_payment}

    %% D) YukPay payment + webhook (HMAC)
    B->>Y: POST /payment-request | (optional API key)
    Y-->>B: 200 {pay_url}
    Y->>B: POST /api/yukpay/callback | HMAC-SHA256(JSON+timestamp) | headers: X-SIGNATURE, X-TIMESTAMP
    Note over B: verify HMAC | check timestamp window | replay guard

    %% E) Billing -> Order (internal JWT)
    B->>A: POST /api/auth/token/svc | Basic billing-svc:***
    A-->>B: internal_jwt (RS256) | iss=billing-svc | aud=order-svc | scope=order:update_status | exp~5m
    B->>O: PATCH /api/orders/:id/status | Authorization: Bearer <internal_jwt>
    O-->>B: 200 {order: status=sedang diproses}
```
