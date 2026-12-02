-- Public website lead form: rate-limit log (hashed IPs only, pruned after 2 days).
CREATE TABLE IF NOT EXISTS site_lead_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ip_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_site_lead_log ON site_lead_log(ip_hash, created_at);
