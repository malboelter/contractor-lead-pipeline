-- Gmail review import. Messages log onto an existing client or partner.
-- Suggestions stay out of those books until someone accepts them in the dashboard.
-- Safe to re-run. Rollback: schema/rollback/012_gmail_review.sql

CREATE TABLE IF NOT EXISTS gmail_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id TEXT NOT NULL UNIQUE,
  thread_id TEXT NOT NULL,
  thread_url TEXT NOT NULL,
  email TEXT NOT NULL,
  contact_kind TEXT NOT NULL CHECK (contact_kind IN ('client', 'partner')),
  contact_id INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  subject TEXT,
  summary TEXT,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_gmail_messages_contact ON gmail_messages(contact_kind, contact_id, occurred_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_client_events_gmail ON client_events(key) WHERE key IS NOT NULL AND key LIKE 'gmail:%';

CREATE TABLE IF NOT EXISTS gmail_suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('client', 'partner')),
  partner_type TEXT,
  evidence TEXT NOT NULL,
  thread_url TEXT NOT NULL,
  message_id TEXT NOT NULL,
  occurred_at TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'accepted', 'passed')),
  note TEXT,
  accepted_id INTEGER,
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_gmail_suggestions_status ON gmail_suggestions(status, last_seen_at);
