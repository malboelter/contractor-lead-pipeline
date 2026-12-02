-- 004: Job photos. Stored in R2 when the PHOTOS bucket binding exists; otherwise in D1 (photo_blobs) as a fallback.
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  estimate_id INTEGER,                 -- NULL = client-level photo
  storage TEXT NOT NULL DEFAULT 'd1',  -- r2 | d1
  r2_key TEXT,
  mime TEXT NOT NULL DEFAULT 'image/jpeg',
  width INTEGER, height INTEGER, bytes INTEGER,
  caption TEXT,
  show_client INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_photos_client ON photos(client_id);
CREATE INDEX IF NOT EXISTS idx_photos_estimate ON photos(estimate_id);
CREATE TABLE IF NOT EXISTS photo_blobs (
  photo_id INTEGER PRIMARY KEY,
  data TEXT NOT NULL                   -- base64 (D1 fallback only)
);
