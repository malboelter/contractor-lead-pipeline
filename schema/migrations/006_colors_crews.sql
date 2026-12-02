-- 006: Paint color catalog (Sherwin-Williams now, other brands later), structured estimate colors, crews, Today settings.
CREATE TABLE IF NOT EXISTS colors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  brand TEXT NOT NULL DEFAULT 'Sherwin-Williams',
  number TEXT NOT NULL,          -- e.g. SW6204 (lookup key)
  code TEXT NOT NULL,            -- display, e.g. SW 6204
  name TEXT NOT NULL,
  hex TEXT NOT NULL,             -- 6 hex digits, no #
  family TEXT,                   -- Red, Neutral, White, ... or Archived
  lrv REAL,
  interior INTEGER, exterior INTEGER,
  archived INTEGER NOT NULL DEFAULT 0,
  UNIQUE(brand, number)
);
CREATE INDEX IF NOT EXISTS idx_colors_name ON colors(name);
CREATE TABLE IF NOT EXISTS estimate_colors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  estimate_id INTEGER NOT NULL,
  brand TEXT NOT NULL DEFAULT 'Sherwin-Williams',
  color_number TEXT,             -- e.g. SW6204; NULL for custom colors
  name TEXT, hex TEXT,
  sheen TEXT, product TEXT, area TEXT,
  gallons REAL,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_estcolors_est ON estimate_colors(estimate_id);
CREATE TABLE IF NOT EXISTS crews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, lead TEXT, phone TEXT,
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
ALTER TABLE schedule_events ADD COLUMN crew_id INTEGER;
ALTER TABLE schedule_events ADD COLUMN status_note TEXT;
INSERT OR IGNORE INTO settings (key, value) VALUES ('monthly_goal', ''), ('weather_threshold_f', '50'), ('weather_zip', '62701'), ('weather_place', 'Springfield, IL'), ('weather_lat', '39.78'), ('weather_lon', '-89.65');
