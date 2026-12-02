-- DEMO DATA ONLY. Every person, address, phone, email, company and link is invented.
-- Safe to load after schema.sql, migrations, and seed.sql. Does not change the sample price list or email templates from seed.sql, except the company settings below.
-- Do not use this file in a database that already has real clients or leads.
-- Do not wrap this file in BEGIN/COMMIT when applying with wrangler d1 execute.


INSERT OR REPLACE INTO settings (key, value) VALUES
  ('company_name', 'Acme Painting'),
  ('company_tagline', 'Interior and exterior painting'),
  ('company_phone', '(555) 555-0100'),
  ('company_email', 'owner@example.com'),
  ('company_address', 'Springfield, IL'),
  ('owner_name', 'Alex Owner'),
  ('review_link', 'https://example.com/reviews'),
  ('tax_pct', '7'),
  ('markup_pct', '10'),
  ('minimum_job', '500'),
  ('deposit_pct', '30'),
  ('estimate_valid_days', '30'),
  ('monthly_goal', '25000'),
  ('weather_threshold_f', '50'),
  ('weather_zip', '62701'),
  ('weather_place', 'Springfield, IL'),
  ('weather_lat', '39.78'),
  ('weather_lon', '-89.65'),
  ('portfolio_url', 'https://example.com/portfolio'),
  ('partner_green_days', '30'),
  ('partner_red_days', '60');

INSERT INTO crews (name, lead, phone, active, sort) VALUES
  ('Crew A', 'Dana West', '(555) 010-2001', 1, 10),
  ('Crew B', 'Chris Park', '(555) 010-2002', 1, 20);

INSERT INTO employees (name, phone, email, hourly_rate_cents, active) VALUES
  ('Dana West', '(555) 010-2001', 'dana.west@example.com', 2800, 1),
  ('Chris Park', '(555) 010-2002', 'chris.park@example.com', 2600, 1);

INSERT INTO partners (name, company, type, phone, email, notes, last_connected_at, created_at, updated_at) VALUES
  ('Riley Quinn', 'Quinn Realty', 'realtor', '(555) 010-3101', 'riley.quinn@example.com', 'Sends listing prep work in the spring.', '2026-11-20 15:00:00', '2026-09-12 14:00:00', '2026-11-20 15:00:00'),
  ('Morgan Blake', 'Blake Property Group', 'property_manager', '(555) 010-3102', 'morgan.blake@example.com', 'Turnover painting for a small rental portfolio.', '2026-11-28 18:30:00', '2026-08-03 13:00:00', '2026-11-28 18:30:00'),
  ('Harper Diaz', 'Diaz Interiors', 'interior_designer', '(555) 010-3103', 'harper.diaz@example.com', 'Wallpaper and accent wall referrals.', '2026-10-02 16:00:00', '2026-07-18 12:00:00', '2026-10-02 16:00:00');

INSERT INTO partner_events (partner_id, kind, body, source, occurred_at) VALUES
  (1, 'email', 'Thanked Riley for the Rivera referral. Fixture only.', 'manual', '2026-11-20 15:00:00'),
  (2, 'call', 'Talked through January turnover dates. Fixture only.', 'manual', '2026-11-28 18:30:00'),
  (3, 'meeting', 'Coffee to review a powder room wallpaper sample. Fixture only.', 'manual', '2026-10-02 16:00:00');

INSERT INTO clients (name, email, phone, address, city, source, notes, stage, stage_changed_at, created_at, updated_at, referred_by_partner_id) VALUES
  ('Jordan Lee', 'jordan.lee@example.com', '(555) 010-1101', '14 Example Street', 'Springfield', 'Referral', 'Living room, hallway and trim. Fixture client only.', 'in_process', '2026-11-24 16:00:00', '2026-11-10 14:00:00', '2026-11-24 16:00:00', 1),
  ('Casey Rivera', 'casey.rivera@example.com', '(555) 010-1102', '88 Sample Lane', 'Elmwood', 'Website', 'Exterior siding refresh, two stories. Fixture client only.', 'estimate_sent', '2026-11-22 19:00:00', '2026-11-18 15:30:00', '2026-11-22 19:00:00', NULL),
  ('Avery Chen', 'avery.chen@example.com', '(555) 010-1103', '210 Fixture Road', 'Riverton', 'Nextdoor', 'Powder room wallpaper and a painted accent wall. Fixture client only.', 'potential', '2026-11-30 21:00:00', '2026-11-30 21:00:00', '2026-11-30 21:00:00', NULL),
  ('Sam Patel', 'sam.patel@example.com', '(555) 010-1104', '5 Demo Court', 'Oakdale', 'Repeat customer', 'Kitchen cabinets completed last month. Fixture client only.', 'past', '2026-11-08 17:00:00', '2026-10-02 13:00:00', '2026-11-08 17:00:00', NULL),
  ('Taylor Brooks', 'taylor.brooks@example.com', '(555) 010-1105', '72 Practice Avenue', 'Lakeside', 'Google', 'Interior repaint, three bedrooms. Fixture client only.', 'potential', '2026-12-01 14:20:00', '2026-12-01 14:20:00', '2026-12-01 14:20:00', NULL),
  ('Quinn Morales', 'quinn.morales@example.com', '(555) 010-1106', '19 Test Circle', 'Westfield', 'Facebook', 'Deck stain next spring. Not ready to book. Fixture client only.', 'lost', '2026-11-15 12:00:00', '2026-10-20 16:00:00', '2026-11-15 12:00:00', NULL),
  ('Jamie Nguyen', 'jamie.nguyen@example.com', '(555) 010-1107', '3 Sample Way', 'Maple Park', 'Website', 'New website inquiry for a hallway and stairwell. Fixture client only.', 'potential', '2026-12-01 18:10:00', '2026-12-01 18:10:00', '2026-12-01 18:10:00', NULL);

INSERT INTO client_events (client_id, kind, body, created_at) VALUES
  (1, 'note', 'Walked the house on Nov 12. Walls are in good shape. Fixture only.', '2026-11-12 20:00:00'),
  (1, 'stage', 'Estimate accepted. Start date set for this week.', '2026-11-24 16:00:00'),
  (2, 'note', 'Sent the exterior estimate and color samples. Fixture only.', '2026-11-22 19:00:00'),
  (4, 'stage', 'Cabinet refinish completed. Invoice issued.', '2026-11-08 17:00:00');

INSERT INTO todos (client_id, title, due_date, created_at) VALUES
  (1, 'Confirm color on the hallway trim', '2026-12-02', '2026-11-28 15:00:00'),
  (2, 'Follow up on the exterior estimate', '2026-12-03', '2026-11-25 15:00:00'),
  (5, 'Schedule a walkthrough', '2026-12-04', '2026-12-01 14:30:00');

-- Estimates. Totals are stored in dollars, already computed for the demo.
INSERT INTO estimates (
  client_id, title, status, job_type, job_input, markup_pct, tax_pct, deposit_pct, minimum_job,
  subtotal, markup_amt, min_adjust, tax_amt, total, deposit_amt, notes, share_token,
  sent_at, accepted_at, completed_at, created_at, updated_at, lead_source, referred_by_partner_id, referred_by_name
) VALUES
  (1, 'Living room and hallway', 'accepted', 'interior',
   '{"description":"Repaint the living room, hallway and trim. Fixture only.","rooms":[{"name":"Living room","walls":420},{"name":"Hallway","walls":180}]}',
   10, 7, 30, 500, 4400, 440, 0, 338.80, 5178.80, 1553.64,
   'Includes two coats on walls and one coat on existing trim. Fixture estimate only.',
   'aaaaaaaaaaaaaaaaaaaaaaaaaaaa0001',
   '2026-11-14 16:00:00', '2026-11-24 16:00:00', NULL, '2026-11-13 18:00:00', '2026-11-24 16:00:00',
   'Referral', 1, 'Riley Quinn'),
  (2, 'Exterior siding refresh', 'sent', 'exterior',
   '{"description":"Two story siding, trim and front door. Fixture only.","rooms":[]}',
   10, 7, 30, 500, 7200, 720, 0, 554.40, 8474.40, 2542.32,
   'Price assumes mild weather and owner-supplied colors. Fixture estimate only.',
   'aaaaaaaaaaaaaaaaaaaaaaaaaaaa0002',
   '2026-11-22 19:00:00', NULL, NULL, '2026-11-21 17:00:00', '2026-11-22 19:00:00',
   'Website', NULL, NULL),
  (3, 'Powder room wallpaper', 'draft', 'wallpaper',
   '{"description":"Remove existing paper, hang a new print, paint the accent wall. Fixture only.","rooms":[{"name":"Powder room","walls":80}]}',
   10, 7, 30, 500, 980, 98, 0, 75.46, 1153.46, 346.04,
   'Draft only. Wallpaper material is listed as an allowance. Fixture estimate only.',
   'aaaaaaaaaaaaaaaaaaaaaaaaaaaa0003',
   NULL, NULL, NULL, '2026-12-01 13:00:00', '2026-12-01 13:00:00',
   'Nextdoor', NULL, NULL),
  (4, 'Kitchen cabinet refinish', 'completed', 'interior',
   '{"description":"Spray kitchen cabinets, 26 doors and drawer fronts. Fixture only.","rooms":[]}',
   10, 7, 30, 500, 3100, 310, 0, 238.70, 3648.70, 1094.61,
   'Completed Nov 8. Fixture estimate only.',
   'aaaaaaaaaaaaaaaaaaaaaaaaaaaa0004',
   '2026-10-08 15:00:00', '2026-10-12 14:00:00', '2026-11-08 17:00:00', '2026-10-06 16:00:00', '2026-11-08 17:00:00',
   'Repeat customer', NULL, NULL);

INSERT INTO estimate_items (estimate_id, category, description, quantity, unit, rate, amount, sort) VALUES
  (1, 'sqft', 'Living room walls, 2 coats', 420, 'sq ft', 1.25, 525, 10),
  (1, 'sqft', 'Hallway walls, 2 coats', 180, 'sq ft', 1.25, 225, 20),
  (1, 'sqft', 'Trim and baseboards', 160, 'linear ft', 1.50, 240, 30),
  (1, 'labor', 'Prep and repair labor', 8, 'hour', 50, 400, 40),
  (1, 'material', 'Interior paint, premium (4 gallons)', 4, 'gallon', 55, 220, 50),
  (1, 'addon', 'Furniture moving and protection', 2, 'room', 60, 120, 60),
  (2, 'sqft', 'Exterior siding, 2 coats', 2800, 'sq ft', 1.75, 4900, 10),
  (2, 'addon', 'Pressure washing', 2800, 'sq ft', 0.25, 700, 20),
  (2, 'material', 'Exterior paint, premium', 16, 'gallon', 65, 1040, 30),
  (3, 'addon', 'Wallpaper removal, powder room', 80, 'sq ft', 1.25, 100, 10),
  (3, 'sqft', 'Wallpaper install, powder room', 80, 'sq ft', 8.00, 640, 20),
  (3, 'addon', 'Accent wall, powder room', 1, 'each', 150, 150, 30),
  (4, 'addon', 'Cabinet doors and drawers', 26, 'each', 95, 2470, 10),
  (4, 'labor', 'Cabinet and fine finish labor', 8, 'hour', 70, 560, 20);

INSERT INTO estimate_colors (estimate_id, brand, color_number, name, hex, sheen, area, gallons, sort) VALUES
  (1, 'Sherwin-Williams', 'SW7008', 'Alabaster', 'EDEAE0', 'Eggshell', 'Walls', 4, 10),
  (1, 'Sherwin-Williams', 'SW7006', 'Extra White', 'EEEEEC', 'Semi-Gloss', 'Trim', 1, 20);

INSERT INTO schedule_events (type, title, client_id, estimate_id, start_date, end_date, start_time, end_time, location, notes, done, crew_id, status_note, created_at, updated_at) VALUES
  ('job', 'Living room and hallway', 1, 1, '2026-12-02', '2026-12-03', '08:00', '16:00', '14 Example Street, Springfield', 'Day one: prep and first coat. Fixture only.', 0, 1, 'First coat in progress', '2026-11-24 16:30:00', '2026-12-02 12:00:00'),
  ('followup', 'Follow up on exterior estimate', 2, 2, '2026-12-03', '2026-12-03', '10:00', '10:30', NULL, 'Call Casey if there is no reply. Fixture only.', 0, NULL, NULL, '2026-11-25 15:00:00', '2026-11-25 15:00:00'),
  ('estimate_appt', 'Walkthrough, three bedrooms', 5, NULL, '2026-12-04', '2026-12-04', '13:00', '14:00', '72 Practice Avenue, Lakeside', 'Bring interior color fan deck. Fixture only.', 0, NULL, NULL, '2026-12-01 15:00:00', '2026-12-01 15:00:00'),
  ('job', 'Kitchen cabinet refinish', 4, 4, '2026-11-04', '2026-11-08', '08:00', '16:00', '5 Demo Court, Oakdale', 'Completed. Fixture only.', 1, 2, 'Complete', '2026-10-12 14:00:00', '2026-11-08 17:00:00');

INSERT INTO invoices (
  number, client_id, status, issue_date, due_date,
  biz_name, biz_owner, biz_email, biz_phone, biz_place,
  customer_name, customer_email, customer_phone, job_address, job_city,
  subtotal_cents, tax_cents, discount_cents, total_cents, paid_cents, balance_cents,
  notes, terms, issued_at, created_at, updated_at
) VALUES
  ('INV-1001', 4, 'issued', '2026-11-08', '2026-11-22',
   'Acme Painting', 'Alex Owner', 'owner@example.com', '(555) 555-0100', 'Springfield, IL',
   'Sam Patel', 'sam.patel@example.com', '(555) 010-1104', '5 Demo Court', 'Oakdale',
   341000, 23870, 0, 364870, 109461, 255409,
   'Balance due on the kitchen cabinet refinish. Fixture invoice only.',
   'Payment is due within 14 days of the issue date.',
   '2026-11-08 18:00:00', '2026-11-08 18:00:00', '2026-11-08 18:00:00'),
  ('INV-1002', 1, 'draft', '2026-12-02', '2026-12-16',
   'Acme Painting', 'Alex Owner', 'owner@example.com', '(555) 555-0100', 'Springfield, IL',
   'Jordan Lee', 'jordan.lee@example.com', '(555) 010-1101', '14 Example Street', 'Springfield',
   155364, 0, 0, 155364, 0, 155364,
   'Draft deposit invoice for the living room project. Fixture invoice only.',
   'A deposit is due to reserve the start date.',
   NULL, '2026-12-02 12:00:00', '2026-12-02 12:00:00');

INSERT INTO invoice_items (invoice_id, description, qty_milli, rate_cents, amount_cents, sort) VALUES
  (1, 'Kitchen cabinet refinish, 26 doors and drawer fronts', 1000, 364870, 364870, 10),
  (2, 'Deposit, living room and hallway', 1000, 155364, 155364, 10);

INSERT OR REPLACE INTO invoice_seq (id, next_no) VALUES (1, 1003);

INSERT INTO nextdoor_leads (
  post_key, post_url, author_name, neighborhood, city, posted_at, excerpt, category, match_reason,
  status, note, first_seen_at, last_seen_at, source, excerpt_locked, site, created_at, updated_at
) VALUES
  ('example:living-room-paint', 'https://example.com/posts/living-room-paint',
   'Jordan Lee', 'Oakdale', 'Springfield', '2026-12-01T20:15:00-06:00',
   'Looking for a painter for a living room and hallway this month. Fixture post only.',
   'interior', 'Asked for a painter',
   'new', 'Seems like a good fit for next week. Fixture note only.',
   '2026-12-01 21:00:00', '2026-12-01 21:00:00', 'manual', 1, 'nextdoor', '2026-12-01 21:00:00', '2026-12-01 21:00:00'),
  ('example:powder-room-paper', 'https://example.com/posts/powder-room-paper',
   'Avery Chen', 'Elmwood Hills', 'Elmwood', '2026-11-30T18:40:00-06:00',
   'Anyone recommend wallpaper hanging in a small powder room? Fixture post only.',
   'wallpaper', 'Wallpaper install request',
   'new', NULL,
   '2026-11-30 19:10:00', '2026-11-30 19:10:00', 'scan', 0, 'nextdoor', '2026-11-30 19:10:00', '2026-11-30 19:10:00'),
  ('example:siding-refresh', 'https://example.com/posts/siding-refresh',
   'Casey Rivera', 'Riverton West', 'Riverton', '2026-11-28T09:05:00-06:00',
   'Need the siding painted on a two story house next spring. Fixture post only.',
   'exterior', 'Asked for exterior painting',
   'reached_out', 'Left a message on Nov 29. Fixture note only.',
   '2026-11-28 10:00:00', '2026-11-29 16:00:00', 'scan', 0, 'nextdoor', '2026-11-28 10:00:00', '2026-11-29 16:00:00'),
  ('example:handyman-patch', 'https://example.com/posts/handyman-patch',
   'Sam Patel', 'Lakeside', 'Oakdale', '2026-11-27T12:00:00-06:00',
   'Need a small drywall patch in a bedroom, then paint to match. Fixture post only.',
   'handyman', 'Drywall and paint request',
   'passed', 'Too small a trip for this week. Fixture note only.',
   '2026-11-27 12:30:00', '2026-11-27 18:00:00', 'scan', 0, 'nextdoor', '2026-11-27 12:30:00', '2026-11-27 18:00:00'),
  ('example:two-room-painter', 'https://example.com/listings/two-room-painter',
   NULL, NULL, 'Springfield', '2026-12-01T11:20:00-06:00',
   'Painter needed for two rooms, paint is already purchased. Fixture listing only.',
   'interior', 'Asked for a painter',
   'new', NULL,
   '2026-12-01 12:00:00', '2026-12-01 12:00:00', 'scan', 0, 'craigslist', '2026-12-01 12:00:00', '2026-12-01 12:00:00');

UPDATE nextdoor_leads SET reached_out_at = '2026-11-29 16:00:00' WHERE id = 3;
INSERT INTO outreach_events (kind, record_id, occurred_at) VALUES ('nextdoor', 3, '2026-11-29 16:00:00');

INSERT INTO builders (
  company, website, phone, email, contact_name, contact_title, office_city, areas,
  builder_type, tier, status, last_contacted_at, next_follow_up, notes, source_url, dedupe_key,
  created_at, updated_at
) VALUES
  ('Oakridge Custom Homes', 'https://oakridge.example.com', '(555) 010-4101', 'pat.oakridge@example.com',
   'Pat Oakridge', 'Owner', 'Elmwood', 'Elmwood, Riverton',
   'custom', 'A', 'target', NULL, '2026-12-08',
   'Builds about eight homes a year. Fixture prospect only.', 'https://oakridge.example.com/about',
   'web:oakridge.example.com', '2026-11-02 14:00:00', '2026-11-02 14:00:00'),
  ('Riverstone Homes', 'https://riverstone.example.com', '(555) 010-4102', 'lee.riverstone@example.com',
   'Lee Stone', 'Project manager', 'Springfield', 'Springfield, Oakdale',
   'semi_custom', 'B', 'contacted', '2026-11-18 15:30:00', '2026-12-09',
   'Intro email sent Nov 18. Fixture prospect only.', 'https://riverstone.example.com/contact',
   'web:riverstone.example.com', '2026-10-20 13:00:00', '2026-11-18 15:30:00'),
  ('Elmwood Design Build', 'https://elmwooddb.example.com', '(555) 010-4103', 'jordan.elmwood@example.com',
   'Jordan Elmwood', 'Partner', 'Elmwood', 'Elmwood, Lakeside, Westfield',
   'design_build', 'A', 'meeting', '2026-11-25 17:00:00', '2026-12-06',
   'Coffee scheduled next week. Fixture prospect only.', 'https://elmwooddb.example.com',
   'web:elmwooddb.example.com', '2026-09-14 12:00:00', '2026-11-25 17:00:00');

UPDATE builders SET reached_out_at = '2026-11-18 15:30:00' WHERE id = 2;
INSERT INTO outreach_events (kind, record_id, occurred_at) VALUES ('builder', 2, '2026-11-18 15:30:00');

INSERT INTO gmail_messages (
  message_id, thread_id, thread_url, email, contact_kind, contact_id, direction, subject, summary, occurred_at, created_at
) VALUES
  ('demo-msg-001', 'demo-thread-001', 'https://example.com/mail/thread/demo-thread-001',
   'casey.rivera@example.com', 'client', 2, 'out', 'Your painting estimate from Acme Painting',
   'Sent the exterior estimate link. Fixture mailbox note only. This import did not send mail.',
   '2026-11-22 19:05:00', '2026-11-22 19:10:00'),
  ('demo-msg-002', 'demo-thread-001', 'https://example.com/mail/thread/demo-thread-001',
   'casey.rivera@example.com', 'client', 2, 'in', 'Re: Your painting estimate from Acme Painting',
   'Casey asked about a start date in the spring. Fixture mailbox note only.',
   '2026-11-23 13:22:00', '2026-11-23 14:00:00'),
  ('demo-msg-003', 'demo-thread-002', 'https://example.com/mail/thread/demo-thread-002',
   'riley.quinn@example.com', 'partner', 1, 'in', 'Client on Example Street',
   'Riley introduced Jordan Lee for an interior repaint. Fixture mailbox note only.',
   '2026-11-10 13:40:00', '2026-11-10 14:00:00');

INSERT INTO gmail_suggestions (
  email, display_name, role, partner_type, evidence, thread_url, message_id, occurred_at, status, first_seen_at, last_seen_at
) VALUES
  ('robin.shaw@example.com', 'Robin Shaw', 'client', NULL,
   'Wrote about painting two bedrooms after a move-in. Fixture suggestion only.',
   'https://example.com/mail/thread/demo-thread-003', 'demo-msg-004',
   '2026-12-01 16:45:00', 'new', '2026-12-01 17:00:00', '2026-12-01 17:00:00'),
  ('casey.floors@example.com', 'Casey Floors', 'partner', 'contractor',
   'Asked whether we can paint after a flooring install next month. Fixture suggestion only.',
   'https://example.com/mail/thread/demo-thread-004', 'demo-msg-005',
   '2026-11-29 11:10:00', 'new', '2026-11-29 12:00:00', '2026-11-29 12:00:00');

INSERT INTO time_entries (
  employee_id, estimate_id, clock_in_at, clock_out_at, break_minutes, notes,
  in_lat, in_lng, in_accuracy_m, in_captured_at, out_lat, out_lng, out_accuracy_m, out_captured_at,
  edited, created_at, updated_at
) VALUES
  (1, 1, '2026-12-02T14:00:00.000Z', NULL, 0, 'On site, living room prep. Fixture only.',
   39.781, -89.650, 11, '2026-12-02T14:00:00.000Z', NULL, NULL, NULL, NULL,
   0, '2026-12-02 14:00:00', '2026-12-02 14:00:00'),
  (1, 1, '2026-12-01T14:05:00.000Z', '2026-12-01T22:10:00.000Z', 30, 'Moved furniture and masked trim. Fixture only.',
   39.781, -89.650, 9, '2026-12-01T14:05:00.000Z', 39.781, -89.650, 10, '2026-12-01T22:10:00.000Z',
   0, '2026-12-01 14:05:00', '2026-12-01 22:10:00'),
  (2, 4, '2026-11-08T14:00:00.000Z', '2026-11-08T22:00:00.000Z', 30, 'Final cabinet hardware. Fixture only.',
   39.790, -89.640, 12, '2026-11-08T14:00:00.000Z', 39.790, -89.640, 12, '2026-11-08T22:00:00.000Z',
   0, '2026-11-08 14:00:00', '2026-11-08 22:00:00');

INSERT INTO job_expenses (estimate_id, description, amount_cents, spent_on, vendor, created_at, updated_at) VALUES
  (1, 'Painter tape, plastic and caulk', 4825, '2026-12-01', 'Fixture Supply Co', '2026-12-01 18:00:00', '2026-12-01 18:00:00');

