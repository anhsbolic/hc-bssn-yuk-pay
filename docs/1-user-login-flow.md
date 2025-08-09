```mermaid
sequenceDiagram
    participant FE as Frontend (VueJS)
    participant K as Kong API Gateway
    participant A as Auth Service (Laravel)

    FE->>K: POST /api/login | Kirim kredensial user
    K->>A: Forward request login
    A-->>K: JWT Access Token + Refresh Token
    K-->>FE: Set Access Token di response | Refresh Token di HttpOnly cookie
```