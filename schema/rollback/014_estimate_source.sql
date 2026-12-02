-- Rollback for 014_estimate_source.sql.
-- Drops only the per-estimate source columns. Estimates, clients, and Nextdoor leads stay.
-- After this rollback the dashboard can no longer store where a job came from.
-- Do not run this file as a forward migration.

ALTER TABLE estimates DROP COLUMN referred_by_name;
ALTER TABLE estimates DROP COLUMN referred_by_partner_id;
ALTER TABLE estimates DROP COLUMN lead_source_detail;
ALTER TABLE estimates DROP COLUMN lead_source;
