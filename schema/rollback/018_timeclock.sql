-- Rollback for 018_timeclock.sql.
-- Deletes time entries and employee rows only.
-- Estimates, expenses, invoices, and leads stay.
-- Do not run this file as a forward migration.

DROP TABLE IF EXISTS time_entries;
DROP TABLE IF EXISTS employees;
