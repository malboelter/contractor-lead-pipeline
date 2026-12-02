-- Invoices. Additive and safe to re-run. Amounts are integer cents.
-- Invoice numbers come from invoice_seq inside the same write as the insert.
-- Customer and business columns are a snapshot. Later settings edits do not rewrite them.
-- Apply before deploying worker code that serves /api/invoices.
-- Rollback (destructive, invoice rows only): schema/rollback/010_invoices.sql

CREATE TABLE IF NOT EXISTS invoice_seq (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  next_no INTEGER NOT NULL
);
INSERT INTO invoice_seq (id, next_no)
  SELECT 1, 1001 WHERE NOT EXISTS (SELECT 1 FROM invoice_seq WHERE id = 1);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL UNIQUE,
  client_id INTEGER,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'paid', 'void')),
  issue_date TEXT NOT NULL,
  due_date TEXT,
  biz_name TEXT,
  biz_owner TEXT,
  biz_email TEXT,
  biz_phone TEXT,
  biz_place TEXT,
  customer_name TEXT NOT NULL,
  customer_email TEXT,
  customer_phone TEXT,
  job_address TEXT,
  job_city TEXT,
  subtotal_cents INTEGER NOT NULL DEFAULT 0,
  tax_cents INTEGER NOT NULL DEFAULT 0,
  discount_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL DEFAULT 0,
  paid_cents INTEGER NOT NULL DEFAULT 0,
  balance_cents INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  terms TEXT,
  issued_at TEXT,
  paid_at TEXT,
  voided_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_invoices_client ON invoices(client_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status, id);

CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL,
  description TEXT NOT NULL,
  qty_milli INTEGER NOT NULL DEFAULT 0,
  rate_cents INTEGER NOT NULL DEFAULT 0,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON invoice_items(invoice_id, sort);
