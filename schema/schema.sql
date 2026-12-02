-- Base schema. For a fresh database run this, then schema/migrations/*.sql in order, then seed.sql.
-- Paint Bot schema (D1 / SQLite)
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT, phone TEXT, address TEXT, city TEXT,
  source TEXT, notes TEXT,
  stage TEXT NOT NULL DEFAULT 'potential', -- potential | estimate_sent | in_process | past | lost
  stage_changed_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_clients_stage ON clients(stage);

CREATE TABLE IF NOT EXISTS client_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  kind TEXT NOT NULL, -- note | stage | estimate | email | system
  key TEXT,           -- follow-up keys, e.g. followup_3:12
  body TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_events_client ON client_events(client_id, created_at);
CREATE INDEX IF NOT EXISTS idx_events_key ON client_events(key);

CREATE TABLE IF NOT EXISTS todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER,
  title TEXT NOT NULL,
  due_date TEXT, -- YYYY-MM-DD
  done_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS price_list (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL, -- labor | sqft | material | addon
  name TEXT NOT NULL,
  unit TEXT NOT NULL,     -- hour, sq ft, linear ft, gallon, each, room, job
  rate REAL NOT NULL DEFAULT 0,
  description TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS email_templates (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS estimates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  title TEXT,
  status TEXT NOT NULL DEFAULT 'draft', -- draft | sent | accepted | declined | completed
  job_type TEXT,          -- interior | exterior | both
  job_input TEXT,         -- JSON of the job form
  ai_notes TEXT,          -- assumptions returned by AI
  markup_pct REAL, tax_pct REAL, deposit_pct REAL, minimum_job REAL,
  subtotal REAL DEFAULT 0, markup_amt REAL DEFAULT 0, min_adjust REAL DEFAULT 0,
  tax_amt REAL DEFAULT 0, total REAL DEFAULT 0, deposit_amt REAL DEFAULT 0,
  notes TEXT,             -- shown to client
  share_token TEXT NOT NULL UNIQUE,
  sent_at TEXT, accepted_at TEXT, declined_at TEXT, completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_estimates_client ON estimates(client_id);
CREATE INDEX IF NOT EXISTS idx_estimates_status ON estimates(status);

CREATE TABLE IF NOT EXISTS estimate_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  estimate_id INTEGER NOT NULL,
  price_id INTEGER,
  category TEXT,
  description TEXT NOT NULL,
  quantity REAL NOT NULL DEFAULT 0,
  unit TEXT,
  rate REAL NOT NULL DEFAULT 0,
  amount REAL NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_items_estimate ON estimate_items(estimate_id);

-- Tables added after this file (photos, schedule, payments, invoices, and others)
-- live in schema/migrations. Apply those files in numeric order.
-- Invoices: schema/migrations/010_invoices.sql
-- Rollback for invoices only: schema/rollback/010_invoices.sql (destructive).
