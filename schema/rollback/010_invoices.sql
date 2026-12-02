-- DESTRUCTIVE rollback for 010_invoices.sql.
-- Deletes every invoice, line item, and the invoice-number counter.
-- Does not touch clients, estimates, settings, or payments.
-- Do not run this file as part of the forward migration set.

DROP TABLE IF EXISTS invoice_items;
DROP TABLE IF EXISTS invoices;
DROP TABLE IF EXISTS invoice_seq;
