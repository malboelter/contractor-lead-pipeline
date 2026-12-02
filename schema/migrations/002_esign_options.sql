-- 002: online view tracking + e-sign/decline + optional line items (additive)
ALTER TABLE estimates ADD COLUMN view_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE estimates ADD COLUMN viewed_first_at TEXT;
ALTER TABLE estimates ADD COLUMN viewed_last_at TEXT;
ALTER TABLE estimates ADD COLUMN signed_name TEXT;
ALTER TABLE estimates ADD COLUMN signature_png TEXT;
ALTER TABLE estimates ADD COLUMN signed_at TEXT;
ALTER TABLE estimates ADD COLUMN signed_ip TEXT;
ALTER TABLE estimates ADD COLUMN signed_ua TEXT;
ALTER TABLE estimates ADD COLUMN decline_reason TEXT;
ALTER TABLE estimate_items ADD COLUMN optional INTEGER NOT NULL DEFAULT 0;
ALTER TABLE estimate_items ADD COLUMN selected INTEGER NOT NULL DEFAULT 0;
