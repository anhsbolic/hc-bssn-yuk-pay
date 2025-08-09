```mermaid
sequenceDiagram
    participant O as Order Service (Laravel)
    participant B as Billing Service (Laravel)
    participant K as Kong API Gateway
    participant FE as Frontend (VueJS)

    O->>B: POST /api/billing | Authorization: Bearer <Internal JWT>
    B-->>O: Billing created + billing_id
    O-->>K: Billing info dikembalikan ke FE
    K-->>FE: Billing info (billing_id, pay_url)
```