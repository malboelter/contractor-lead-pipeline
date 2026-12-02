-- Nextdoor post leads for human review. Not clients.
-- Re-import may refresh post text. It must not change status, note, or first_seen_at.
-- Safe to re-run. Rollback: schema/rollback/011_nextdoor_leads.sql

CREATE TABLE IF NOT EXISTS nextdoor_leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_key TEXT NOT NULL UNIQUE,
  post_url TEXT NOT NULL,
  author_name TEXT,
  neighborhood TEXT,
  city TEXT,
  posted_at TEXT,
  excerpt TEXT NOT NULL,
  category TEXT,
  match_reason TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reached_out', 'passed')),
  note TEXT,
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  status_changed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_nextdoor_leads_status ON nextdoor_leads(status, last_seen_at);
