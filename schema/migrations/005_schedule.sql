-- 005: Schedule (estimate appointments, multi-day jobs, follow-ups). Dates/times are Central Time wall-clock values.
CREATE TABLE IF NOT EXISTS schedule_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL DEFAULT 'other',  -- estimate_appt | job | followup | other
  title TEXT NOT NULL,
  client_id INTEGER, estimate_id INTEGER,
  start_date TEXT NOT NULL,            -- YYYY-MM-DD
  end_date TEXT NOT NULL,              -- YYYY-MM-DD (same as start for one day)
  start_time TEXT, end_time TEXT,      -- HH:MM, NULL = all day
  location TEXT, notes TEXT,
  done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sched_dates ON schedule_events(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_sched_client ON schedule_events(client_id);
CREATE INDEX IF NOT EXISTS idx_sched_estimate ON schedule_events(estimate_id);
INSERT OR IGNORE INTO settings (key, value) VALUES ('ics_token', lower(hex(randomblob(16))));
