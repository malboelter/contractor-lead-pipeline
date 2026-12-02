-- Rollback for 013_nextdoor_manual.sql.
-- Drops only the manual-source columns. Lead rows, status, notes, and excerpts stay.
-- After this rollback, a later scan import can replace a description that was typed
-- in Add post, because the lock column is gone. Do not run this as a forward migration.

ALTER TABLE nextdoor_leads DROP COLUMN excerpt_locked;
ALTER TABLE nextdoor_leads DROP COLUMN source;
