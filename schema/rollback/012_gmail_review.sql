-- DESTRUCTIVE rollback for 012_gmail_review.sql.
-- Removes Gmail review rows and the client-event dedupe index.
-- Does not delete clients, partners, or their other activity.
-- Does not delete client_events or partner_events already written from an import.
-- Do not run this file with the forward migrations.

DROP INDEX IF EXISTS idx_client_events_gmail;
DROP TABLE IF EXISTS gmail_suggestions;
DROP TABLE IF EXISTS gmail_messages;
