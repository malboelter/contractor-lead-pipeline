-- Employee time clock. Dashboard sign-in stays Google-only.
-- employee_id is the stable person key if a PIN is added later. This file does not add a PIN.
-- Apply once. Rollback: schema/rollback/018_timeclock.sql

CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  hourly_rate_cents INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS time_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL,
  estimate_id INTEGER,
  clock_in_at TEXT NOT NULL,
  clock_out_at TEXT,
  break_minutes INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  in_lat REAL,
  in_lng REAL,
  in_accuracy_m REAL,
  in_captured_at TEXT,
  in_location_status TEXT,
  out_lat REAL,
  out_lng REAL,
  out_accuracy_m REAL,
  out_captured_at TEXT,
  out_location_status TEXT,
  edited INTEGER NOT NULL DEFAULT 0,
  edited_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_time_entries_employee ON time_entries(employee_id, clock_in_at);
CREATE INDEX IF NOT EXISTS idx_time_entries_estimate ON time_entries(estimate_id);
