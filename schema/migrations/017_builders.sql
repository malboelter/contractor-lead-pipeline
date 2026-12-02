-- Private custom-home builder prospect list. Not clients.
-- Apply once. Re-running does not replace a Builder intro you already edited.
-- Rollback: schema/rollback/017_builders.sql

CREATE TABLE IF NOT EXISTS builders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company TEXT NOT NULL,
  website TEXT,
  phone TEXT,
  email TEXT,
  contact_form_url TEXT,
  contact_name TEXT,
  contact_title TEXT,
  office_city TEXT,
  areas TEXT,
  builder_type TEXT,
  tier TEXT,
  status TEXT NOT NULL DEFAULT 'target',
  last_contacted_at TEXT,
  next_follow_up TEXT,
  notes TEXT,
  source_url TEXT,
  dedupe_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_builders_status ON builders(status, company);

INSERT INTO settings (key, value)
SELECT 'portfolio_url', 'https://example.com/portfolio'
WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key = 'portfolio_url');

INSERT INTO settings (key, value)
SELECT 'builder_intro_subject', 'Wallpaper & decorative wall partner for {{company}}''s homes'
WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key = 'builder_intro_subject');

INSERT INTO settings (key, value)
SELECT 'builder_intro_body', 'Hi {{contact_first_name}},

I''m Alex Owner, owner of Acme Painting, a painting and wallcovering company based in Springfield. I''ve been following {{company}}''s work around {{area}}, and I''d love to be a resource for your clients'' finishing details.

We install designer wallpaper and decorative wall finishes, and we also handle interior and exterior painting, so one crew can take a room from bare drywall to finished.

Why builders work with us:
- Clean, careful installs on high end materials, including large and double height walls
- Clear communication and a schedule we keep, so your punch list doesn''t wait on us
- One call for wallpaper, decorative walls and paint

You can see some of our recent work here: {{portfolio_url}}

Would you have 15 to 20 minutes in the next couple of weeks for a quick coffee or a walk through at one of your current builds? I''d love to learn how you like to work with your trades.

Thanks,
Alex Owner
Acme Painting
(555) 555-0100 | owner@example.com
example.com'
WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key = 'builder_intro_body');
