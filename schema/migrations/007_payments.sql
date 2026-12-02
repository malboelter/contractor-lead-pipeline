-- Stripe (test mode) payments. Dormant until STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET are set.
ALTER TABLE estimates ADD COLUMN amount_paid REAL NOT NULL DEFAULT 0;
ALTER TABLE estimates ADD COLUMN deposit_paid_at TEXT;
ALTER TABLE estimates ADD COLUMN paid_in_full_at TEXT;
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  estimate_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('deposit','balance')),
  amount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','expired')),
  stripe_session_id TEXT UNIQUE,
  stripe_payment_intent TEXT,
  url TEXT,
  livemode INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  paid_at TEXT,
  expires_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_payments_estimate ON payments(estimate_id);
CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY, type TEXT, received_at TEXT NOT NULL DEFAULT (datetime('now')));
