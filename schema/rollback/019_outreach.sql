-- Rollback for 019_outreach.sql.
-- Drops the outreach event log and the new columns only.
-- Lead rows, builder rows, review status, notes, manual posts, and clients stay.
-- Do not run this file as a forward migration.

DROP INDEX IF EXISTS idx_outreach_events_record;
DROP TABLE IF EXISTS outreach_events;
DROP INDEX IF EXISTS idx_nextdoor_leads_reached;
DROP INDEX IF EXISTS idx_nextdoor_leads_client;
DROP INDEX IF EXISTS idx_builders_reached;
DROP INDEX IF EXISTS idx_builders_client;
ALTER TABLE nextdoor_leads DROP COLUMN client_id;
ALTER TABLE nextdoor_leads DROP COLUMN reached_out_at;
ALTER TABLE builders DROP COLUMN client_id;
ALTER TABLE builders DROP COLUMN reached_out_at;
