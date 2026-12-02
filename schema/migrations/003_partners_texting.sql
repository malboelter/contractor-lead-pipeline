-- 003: Referral Partners, activity logs, text templates. Additive only (no data loss).
CREATE TABLE IF NOT EXISTS partners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  company TEXT,
  type TEXT NOT NULL DEFAULT 'other', -- realtor | property_manager | builder | interior_designer | hoa | contractor | other
  phone TEXT, email TEXT,
  notes TEXT, personal_notes TEXT,
  last_connected_at TEXT,             -- denormalized max(partner_events.occurred_at) for contact kinds
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS partner_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  partner_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                 -- call | text | email | meeting | other | note | system
  body TEXT,
  source TEXT NOT NULL DEFAULT 'manual', -- manual | auto | inbox (future mailbox sync)
  external_id TEXT,                   -- future inbox sync: message id for de-duplication
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pevents_partner ON partner_events(partner_id, occurred_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pevents_external ON partner_events(external_id) WHERE external_id IS NOT NULL;
ALTER TABLE clients ADD COLUMN referred_by_partner_id INTEGER;
ALTER TABLE email_templates ADD COLUMN channel TEXT NOT NULL DEFAULT 'email';   -- email | text
ALTER TABLE email_templates ADD COLUMN audience TEXT NOT NULL DEFAULT 'client'; -- client | partner
INSERT OR IGNORE INTO settings (key, value) VALUES ('partner_green_days', '30'), ('partner_red_days', '60');
INSERT OR IGNORE INTO email_templates (key, name, subject, body, sort, channel, audience) VALUES
 ('partner_thanks', 'Partner: Referral Thank-You', 'Thank you for the referral', 'Hi [First Name],

Thank you so much for referring [Client Name] to us. Referrals from people like you mean a lot to a small business, and we will take great care of them.

If there is ever anything I can do for you or your clients, just let me know.

Thank you,
[My Name]
[Company Name]
[Phone]', 200, 'email', 'partner'),
 ('partner_checkin', 'Partner: Check-In', 'Checking in', 'Hi [First Name],

I hope things are going well. I wanted to check in and see how business has been. We have openings on our painting schedule over the next few weeks, so if any of your clients need interior or exterior painting, touch-ups before a listing, or a refresh after move-out, I would be glad to help.

Would you like to grab coffee sometime soon?

Thank you,
[My Name]
[Company Name]
[Phone]', 210, 'email', 'partner'),
 ('partner_holiday', 'Partner: Holiday Greeting', 'Happy holidays from [Company Name]', 'Hi [First Name],

Wishing you and your family a wonderful holiday season. Thank you for your support and for every referral this year. We truly appreciate working with you.

Here is to a great new year!

Warmly,
[My Name]
[Company Name]', 220, 'email', 'partner'),
 ('text_estimate_ready', 'Text: Estimate Ready', '', 'Hi [First Name], this is [My Name] with [Company Name]. Your painting estimate is ready: [Estimate Link] Let me know if you have any questions!', 300, 'text', 'client'),
 ('text_followup', 'Text: Estimate Follow-Up', '', 'Hi [First Name], just checking in on the painting estimate I sent. Happy to answer any questions or adjust anything. [My Name], [Company Name]', 310, 'text', 'client'),
 ('text_appointment', 'Text: Appointment Reminder', '', 'Hi [First Name], this is [My Name] with [Company Name]. Just a reminder about our appointment. Reply here if the time no longer works. Thanks!', 320, 'text', 'client'),
 ('text_on_my_way', 'Text: On My Way', '', 'Hi [First Name], [My Name] here. I am on my way and should be there in about 20 minutes.', 330, 'text', 'client'),
 ('text_thanks', 'Text: Thank You + Review', '', 'Hi [First Name], thank you again for choosing [Company Name]! If you have a minute, a quick review would mean a lot: [Review Link]', 340, 'text', 'client'),
 ('ptext_checkin', 'Partner Text: Check-In', '', 'Hi [First Name], [My Name] with [Company Name] here. Hope business is good! We have openings coming up if any of your clients need painting. Coffee soon?', 400, 'text', 'partner'),
 ('ptext_thanks', 'Partner Text: Referral Thanks', '', 'Hi [First Name], thank you so much for the referral! We will take great care of them. [My Name]', 410, 'text', 'partner');
