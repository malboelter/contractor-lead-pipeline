-- Actual costs and receipt files for one estimate (the job).
-- Apply once. Does not change estimate totals, invoice rows, or quote text.
-- Receipt bytes live in R2 when the existing PHOTOS binding is present, otherwise in job_receipt_blobs.
-- Rollback: schema/rollback/015_job_expenses.sql

CREATE TABLE IF NOT EXISTS job_expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  estimate_id INTEGER NOT NULL,
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  spent_on TEXT,
  vendor TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_job_expenses_estimate ON job_expenses(estimate_id, id);

CREATE TABLE IF NOT EXISTS job_receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  estimate_id INTEGER NOT NULL,
  expense_id INTEGER,
  storage TEXT NOT NULL DEFAULT 'd1',
  r2_key TEXT,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  filename TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_job_receipts_estimate ON job_receipts(estimate_id, id);
CREATE INDEX IF NOT EXISTS idx_job_receipts_expense ON job_receipts(expense_id);

CREATE TABLE IF NOT EXISTS job_receipt_blobs (
  receipt_id INTEGER PRIMARY KEY,
  data TEXT NOT NULL
);
