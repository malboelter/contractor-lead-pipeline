-- Which listing site a review lead came from.
-- Apply once, after 013_nextdoor_manual.sql.
-- Existing rows become nextdoor. Status, notes, excerpts, and first_seen_at stay as they are.
-- Rollback: schema/rollback/016_lead_sites.sql

ALTER TABLE nextdoor_leads ADD COLUMN site TEXT NOT NULL DEFAULT 'nextdoor';
CREATE INDEX IF NOT EXISTS idx_nextdoor_leads_site ON nextdoor_leads(site, status);
