-- Manual Nextdoor posts from the dashboard Add post form.
-- Apply once, after 011_nextdoor_leads.sql, before the worker that serves Add post.
-- Existing rows stay scan imports. A typed description is excerpt_locked = 1.
-- Scan re-import may fill blanks on a hand-added post. It must not replace a locked
-- description, status, note, or first_seen_at.
-- Rollback: schema/rollback/013_nextdoor_manual.sql

ALTER TABLE nextdoor_leads ADD COLUMN source TEXT NOT NULL DEFAULT 'scan';
ALTER TABLE nextdoor_leads ADD COLUMN excerpt_locked INTEGER NOT NULL DEFAULT 0;
