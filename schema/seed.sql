-- SAMPLE DATA: every price and setting below is a placeholder. Edit them in the Admin tab.
INSERT INTO price_list (category, name, unit, rate, description, sort) VALUES
 ('labor','Painter Labor (SAMPLE)','hour',55,'General painting labor, per painter hour',10),
 ('labor','Prep & Repair Labor (SAMPLE)','hour',50,'Scraping, sanding, patching, caulking',20),
 ('labor','Cabinet / Fine Finish Labor (SAMPLE)','hour',70,'Spray or detailed finish work',30),
 ('sqft','Interior Walls, 2 Coats (SAMPLE)','sq ft',1.25,'Per sq ft of WALL area, labor only',10),
 ('sqft','Interior Walls, 1 Coat Refresh (SAMPLE)','sq ft',0.85,'Same color refresh, labor only',20),
 ('sqft','Ceilings, 2 Coats (SAMPLE)','sq ft',1.10,'Per sq ft of ceiling area, labor only',30),
 ('sqft','Trim & Baseboards (SAMPLE)','linear ft',1.50,'Per linear ft, labor only',40),
 ('sqft','Exterior Siding, 2 Coats (SAMPLE)','sq ft',1.75,'Per sq ft of siding, labor only',50),
 ('sqft','Exterior Siding, 1 Coat (SAMPLE)','sq ft',1.20,'Per sq ft of siding, labor only',60),
 ('sqft','Deck / Fence Stain (SAMPLE)','sq ft',1.00,'Per sq ft, labor only',70),
 ('material','Interior Paint, Premium (SAMPLE)','gallon',55,'Covers about 350 sq ft per coat',10),
 ('material','Ceiling Paint (SAMPLE)','gallon',40,'Covers about 350 sq ft per coat',20),
 ('material','Exterior Paint, Premium (SAMPLE)','gallon',65,'Covers about 300 sq ft per coat',30),
 ('material','Primer (SAMPLE)','gallon',35,'For patches, stains, bare wood or color changes',40),
 ('material','Trim Enamel (SAMPLE)','gallon',60,'Semi-gloss for trim and doors',50),
 ('material','Deck / Fence Stain (SAMPLE)','gallon',50,'Covers about 200 sq ft',60),
 ('material','Supplies: Tape, Plastic, Caulk, Patch (SAMPLE)','job',75,'Per job consumables',70),
 ('addon','Interior Door, Both Sides (SAMPLE)','each',85,'Including frame',10),
 ('addon','Window Trim (SAMPLE)','each',45,'Per window',20),
 ('addon','Cabinet Doors & Drawers (SAMPLE)','each',95,'Per door or drawer front',30),
 ('addon','Accent Wall (SAMPLE)','each',150,'Second color, extra cut-in',40),
 ('addon','Drywall Repair, Small (SAMPLE)','each',40,'Nail holes to fist-size patch',50),
 ('addon','Wallpaper Removal (SAMPLE)','sq ft',1.25,'Per sq ft of wall',60),
 ('addon','Pressure Washing (SAMPLE)','sq ft',0.25,'Exterior surfaces',70),
 ('addon','Furniture Moving & Protection (SAMPLE)','room',60,'Move, cover and replace',80),
 ('addon','Color Consultation (SAMPLE)','job',75,'Help choosing colors',90);

INSERT INTO settings (key, value) VALUES
 ('company_name','Acme Painting'),
 ('company_phone','(555) 555-0100'),
 ('company_email','hello@example.com'),
 ('company_address','City, State'),
 ('owner_name','Your Name'),
 ('review_link','https://example.com/review'),
 ('tax_pct','7'),
 ('markup_pct','10'),
 ('minimum_job','500'),
 ('deposit_pct','30'),
 ('estimate_valid_days','30'),
 ('terms','SAMPLE TERMS (edit in Admin): This estimate is valid for 30 days. A deposit is due to reserve your start date, with the balance due on completion. Price includes labor and materials listed. Any additional work or repairs found during the project will be discussed and approved by you before we do it.');

INSERT INTO email_templates (key, name, subject, body, sort) VALUES
('estimate_sent','Estimate Sent','Your Painting Estimate from [Company Name]',
'Hi [First Name],

Thank you for having us out to look at your project. Your estimate for [Project Title] is ready, and you can view it here:

[Estimate Link]

The total comes to [Estimate Total]. Everything we plan to do is listed line by line, so you know exactly what is included.

If you have any questions or want to adjust anything, just reply to this email or call me at [Phone]. When you are ready, we can get you on the schedule.

Thank you,
[My Name]
[Company Name]',10),
('followup_3','Estimate Follow-Up (3 Day)','Any questions about your estimate?',
'Hi [First Name],

I wanted to check in on the estimate I sent over for [Project Title]. Did you get a chance to look it over?

Here is the link again in case it is helpful: [Estimate Link]

Happy to answer any questions or walk through colors and options with you.

Thank you,
[My Name]
[Company Name]',20),
('followup_7','Estimate Follow-Up (7 Day)','Checking in on your painting project',
'Hi [First Name],

Just following up on your estimate for [Project Title]. Our schedule is filling up, and I would love to save you a spot if you are still planning the project.

You can view the estimate here: [Estimate Link]

If the timing is not right or something needs to change, just let me know and I can update it for you.

Thank you,
[My Name]
[Company Name]',30),
('project_scheduled','Project Scheduled','Your painting project is on the schedule!',
'Hi [First Name],

Thank you for choosing [Company Name]! Your project, [Project Title], is on our schedule, and we are excited to get started.

Before we arrive, it helps to clear small items off the walls and give us a little room to work. We will take care of covering floors and furniture.

If anything comes up before your start date, call or text me at [Phone].

Thank you,
[My Name]
[Company Name]',40),
('project_complete','Project Complete + Review Request','Thank you! How did we do?',
'Hi [First Name],

Thank you again for trusting us with [Project Title]. It was a pleasure working with you, and we hope you love the new look.

If you have a minute, a quick review would mean a lot to our small business:

[Review Link]

And if you notice anything that needs a touch-up, just let me know.

Thank you,
[My Name]
[Company Name]',50),
('touchup_6m','6 Month Touch-Up Check-In','How is the paint holding up?',
'Hi [First Name],

It has been about six months since we finished your project, and I wanted to check in. How is everything holding up?

If you have noticed any scuffs or spots that need a touch-up, let me know and we will take care of it.

Thank you,
[My Name]
[Company Name]',60),
('touchup_1y','1 Year Check-In','One year already!',
'Hi [First Name],

It has been a year since we painted for you. I hope the space still feels fresh!

If there is another room, the exterior, a deck or cabinets on your list, I would be happy to come out and give you a free estimate.

Thank you,
[My Name]
[Company Name]',70),
('referral_ask','Referral Ask','A quick favor',
'Hi [First Name],

I hope you are still enjoying the new paint! Most of our work comes from happy clients like you, so if you know a friend, family member or neighbor who is thinking about painting, I would be grateful if you passed along my name and number: [Phone].

Thank you so much,
[My Name]
[Company Name]',80);
