-- Rollback for 017_builders.sql.
-- Deletes the builder prospect rows only.
-- Settings, clients, estimates, invoices, and leads stay.
-- The Builder intro settings rows are left in place so a re-apply does not reset edited copy.
-- Do not run this file as a forward migration.

DROP TABLE IF EXISTS builders;
