```mermaid
sequenceDiagram
    participant O as Order Service (Laravel)
    participant K as Kong API Gateway
    participant FE as Frontend (VueJS)

    O-->>K: Status order updated
    K-->>FE: Order marked as PAID
```