```mermaid
sequenceDiagram
    participant FE as Frontend (VueJS)
    participant K as Kong API Gateway
    participant O as Order Service (Laravel)

    FE->>K: POST /api/orders | Authorization: Bearer <Access Token>
    K->>O: Forward request dengan token user
    O-->>K: Order berhasil dibuat + ID order
    K-->>FE: Response sukses buat order
```