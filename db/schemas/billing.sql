CREATE TABLE IF NOT EXISTS billings (
    billing_id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL,
    amount INT NOT NULL,
    status TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);