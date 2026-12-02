-- Rollback for 016_lead_sites.sql.
-- Drops only the listing-site column and its index.
-- Lead rows, review status, notes, and descriptions stay.
-- Do not run this file as a forward migration.

DROP INDEX IF EXISTS idx_nextdoor_leads_site;
ALTER TABLE nextdoor_leads DROP COLUMN site;
