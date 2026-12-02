-- Where each estimate came from, and who referred that job.
-- Apply once. Existing estimates stay blank. This does not copy a client source onto a job.
-- The person who wants the work stays the client. A referrer is someone who recommended the owner.
-- Rollback: schema/rollback/014_estimate_source.sql

ALTER TABLE estimates ADD COLUMN lead_source TEXT;
ALTER TABLE estimates ADD COLUMN lead_source_detail TEXT;
ALTER TABLE estimates ADD COLUMN referred_by_partner_id INTEGER;
ALTER TABLE estimates ADD COLUMN referred_by_name TEXT;
