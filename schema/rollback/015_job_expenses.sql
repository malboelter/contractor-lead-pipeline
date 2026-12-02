-- Rollback for 015_job_expenses.sql.
-- Deletes job expense rows and private receipt copies only.
-- Estimates, invoices, clients, and photos stay.
-- R2 objects under receipts/ are not removed by this SQL file.
-- Do not run this file as a forward migration.

DROP TABLE IF EXISTS job_receipt_blobs;
DROP TABLE IF EXISTS job_receipts;
DROP TABLE IF EXISTS job_expenses;
