-- DESTRUCTIVE rollback for 011_nextdoor_leads.sql.
-- Deletes Nextdoor lead rows only. Clients, estimates, and invoices stay.
-- Do not run this file as part of the forward migration set.

DROP TABLE IF EXISTS nextdoor_leads;
