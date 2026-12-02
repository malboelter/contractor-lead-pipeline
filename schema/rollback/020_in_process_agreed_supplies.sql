-- Rollback for 020_in_process_agreed_supplies.sql.
-- Drops the supplies checklist and the new client columns only.
-- Clients, stages, estimates, notes, and leads stay.
-- Do not run this file as a forward migration.

DROP INDEX IF EXISTS idx_project_supplies_client;
DROP TABLE IF EXISTS project_supplies;
ALTER TABLE clients DROP COLUMN agreed_at;
ALTER TABLE clients DROP COLUMN agreed_note;
ALTER TABLE clients DROP COLUMN agreed_amount;
