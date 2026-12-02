-- Agreed/discussed project amount and supplies-to-pick-up for in-process work.
-- Apply once, after 019_outreach.sql.
-- Adds columns and a supplies checklist only. Leaves clients, estimates,
-- stages, notes, leads, and review state unchanged.
-- Rollback: schema/rollback/020_in_process_agreed_supplies.sql

ALTER TABLE clients ADD COLUMN agreed_amount REAL;
ALTER TABLE clients ADD COLUMN agreed_note TEXT;
ALTER TABLE clients ADD COLUMN agreed_at TEXT;

CREATE TABLE IF NOT EXISTS project_supplies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  item TEXT NOT NULL,
  qty TEXT,
  note TEXT,
  picked_up INTEGER NOT NULL DEFAULT 0,
  picked_up_at TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_project_supplies_client ON project_supplies(client_id, picked_up, sort, id);
