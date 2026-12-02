-- Outreach times and client links for the Today card.
-- Apply once, after 018_timeclock.sql.
-- Adds columns and an event log only. Leaves status, notes, source,
-- excerpts, or any existing row. Historical reach-outs stay undated until a
-- later status change copies a timestamp that was already stored.
-- Rollback: schema/rollback/019_outreach.sql

ALTER TABLE nextdoor_leads ADD COLUMN reached_out_at TEXT;
ALTER TABLE nextdoor_leads ADD COLUMN client_id INTEGER;
ALTER TABLE builders ADD COLUMN reached_out_at TEXT;
ALTER TABLE builders ADD COLUMN client_id INTEGER;

CREATE TABLE IF NOT EXISTS outreach_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('nextdoor', 'craigslist', 'builder')),
  record_id INTEGER NOT NULL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_outreach_events_record ON outreach_events(kind, record_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_nextdoor_leads_reached ON nextdoor_leads(reached_out_at);
CREATE INDEX IF NOT EXISTS idx_nextdoor_leads_client ON nextdoor_leads(client_id);
CREATE INDEX IF NOT EXISTS idx_builders_reached ON builders(reached_out_at);
CREATE INDEX IF NOT EXISTS idx_builders_client ON builders(client_id);
