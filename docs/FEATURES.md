# Feature notes

Detailed notes for each part of the dashboard. See the main [README](../README.md) for setup. Database name in these examples is `lead-pipeline-db`; use the name from your own `wrangler.jsonc`.

## Invoices

Dashboard route: **Invoices** in the sidebar (and the mobile tab bar). Open a customer and use **New Invoice** to prefill name, email, phone, and job address. Those fields stay editable. Manual entry works without a saved customer.

What you can enter: customer, job address, issue date, optional due date, line items (description, quantity, rate), discount, tax, and deposit/paid. Discount, tax, and deposit/paid start at **0**. The screen does not add a tax rate, license number, street address, or payment terms.

Save stores the invoice and assigns `INV-1001`, `INV-1002`, … from `invoice_seq` in the same database transaction as the insert. Editing does not change the number. Download returns `application/pdf` and does **not** mark the invoice issued, paid, or sent. Statuses are Draft, Issued, Paid, and Void. Paid and void invoices have to be reopened before their line items can change.

On Today, **Invoices Out** sits beside **Estimates Out**. The count is issued invoices whose balance is still above zero. The amount is that remaining balance in cents, not the gross total. Draft, paid, void, and zero-balance invoices are left out. Preparing an email, sharing, or downloading does not mark an invoice issued. The card opens the invoice list.

**Outreach** sits under those cards. It counts Nextdoor posts, Craigslist posts, builders, and referral partners reached today and this month in Central Time, plus how many of those reach-outs are linked to a client. Each source name opens that list. Nextdoor and Craigslist open the Reached out tab for that site. Builders opens the Contacted tab. Partners opens the partner list.

A reach-out is saved when a lead is marked Reached out, a builder is marked Contacted, or a partner gets a call, text, email, meeting, or other contact log. Incoming mailbox mail is not a reach-out. Marking the same lead reached out again on a later day counts in that later day. The first saved time stays on the record. Passing a lead, editing a note, or re-importing a post does not clear it.

Older rows that are already Reached out or Contacted, with no saved time, are not given a date and are not included in Today or This Month. A lead that is still Reached out can use the time already stored on its last status change. A builder can use the contact date already stored. A partner uses the activity log, not the last-connected summary. **Became client** on a lead or builder links a client and does not change status, notes, or a hand-added post. A partner counts as a client when someone referred by that partner is on file, and only if that partner has a reach-out in the log.

Apply once:

```bash
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <your-wrangler.jsonc> --file ./schema/migrations/019_outreach.sql
```

Rollback of the new columns and the outreach log only is `schema/rollback/019_outreach.sql`. Leads, builders, partners, and clients stay.

## Leads

**Leads** in the sidebar (and under More on a phone) is the review list for Nextdoor and Craigslist. The address stays `#nextdoor`. It is not the client pipeline, and the dashboard never posts or sends a message. Each card shows which site it came from. Open post uses that site’s link. All sources, Nextdoor, and Craigslist filter the list together with New, Reached out, and Passed. Passing a post stays on the tab and source you had selected.

The daily import is in `IMPORT-OPERATIONS.md`. Apply `schema/migrations/016_lead_sites.sql` once before Craigslist leads. Existing Nextdoor rows stay Nextdoor.

**Builders** (`#builders`) is a private list of custom home builders. **Time clock** (`#timeclock`) records employee hours and, when the browser allows it, the location of each clock in and clock out. Neither one sends email or changes a quote. Apply `schema/migrations/017_builders.sql` and `schema/migrations/018_timeclock.sql` once. Details are in `IMPORT-OPERATIONS.md`.

Each card has the original post link, the excerpt, and any author, neighborhood, city, time, category, or match reason that was supplied. Missing fields stay blank. Mark a lead **Reached out** or **Passed**, or move it back to **New**. A note stays with the lead. Re-importing the same scanned post refreshes the excerpt and other post details, and does not change the status, the note, or when it was first seen.

**Add post** on that screen saves one Nextdoor or Craigslist link you paste. The post link is required. A short description, the name shown on the post, the neighborhood, a service category, and a note are optional. If you leave the description blank, the card says “Manually added Nextdoor post” or “Manually added Craigslist post” until a later scan supplies a real excerpt. No author or post time is invented. The new card starts as **New**. Open post, Mark reached out, Pass, and notes work the same way. Nothing is messaged, and no client is created.

The service list is `interior`, `exterior`, `wallpaper`, `decorative`, `cabinets`, `handyman`, `contractor` (general contractor or project work), `flooring` (flooring or LVP), or `other`. Handyman, contractor, and flooring are requests to review. Saving one does not mean the company offers that trade or has accepted the job. There is no button that turns a Nextdoor post into a client or an estimate. The name on a post is the person who wrote it, not a referrer.

Adding a link that is already tracked shows that post and does not change its status, note, or a description you already typed. Query strings and a `www` host do not create a second row. The post id keeps its original case.

A later scan can fill a blank name, neighborhood, city, time, category, or match reason on a hand-added post. It replaces the generic “Manually added Nextdoor post” line when you did not type a description. It does not replace a description you typed, and it does not change status or notes.

Nextdoor links must be `https://nextdoor.com/p/…` or `https://nextdoor.com/post/…` (www is accepted and normalized). Craigslist links must be `https://www.craigslist.org/view/d/<slug>/<postingId>` or `https://<city>.craigslist.org/.../<postingId>.html`. The posting id is the same lead in either Craigslist shape. Other sites, `javascript:` links, profile pages, ads, and neighborhood pages are rejected.

Apply once, in order. `013` is required before Add post and before importing with this release:

```bash
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <your-wrangler.jsonc> --file ./schema/migrations/011_nextdoor_leads.sql
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <your-wrangler.jsonc> --file ./schema/migrations/013_nextdoor_manual.sql
```

Run `013` before Add post. Rollback of the two new columns, without deleting leads, is `schema/rollback/013_nextdoor_manual.sql`. After that rollback a scan can overwrite a typed description. Rollback of the whole lead table remains `schema/rollback/011_nextdoor_leads.sql`.

## Where a job came from

Each estimate can record its own source. The client’s Lead Source and Referred By partner stay on the contact and are not copied onto a job. A second estimate for the same client starts blank unless you fill it in. Old estimates stay “Not recorded”.

On the estimate, **Where this job came from** is optional: Nextdoor, Website, Referral, Google, Facebook, Yard sign, Repeat customer, or Other. **Source details** is optional free text. **Who referred this job** is a person you type. **Referral partner** is someone already in Partners. Leave either blank. Save draft stores it with the estimate. **Save source** stores only those fields, including after the estimate is sent, and does not change the price or the lines. Duplicating an estimate copies that estimate’s source onto the new draft and does not change any other job.

The customer estimate page does not show this. Nothing is emailed. A Nextdoor post is not turned into a job by itself. If you decide to write an estimate, open Estimates and choose Nextdoor yourself.

Apply once, after the estimate tables already exist:

```bash
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <your-wrangler.jsonc> --file ./schema/migrations/014_estimate_source.sql
```

Rollback of those four columns only, without deleting estimates, is `schema/rollback/014_estimate_source.sql`.

## Job expenses and receipts

On an accepted (in progress) or completed estimate, **Job expenses** records actual costs for that job only. Each line has a description and a cost. Vendor and date are optional. The total is the sum of those lines. A JPEG, PNG, WebP, or PDF receipt can be stored on the job or on one of its costs. Removing a cost asks first and also removes a receipt that was attached only to that cost. The estimate price, invoice lines, and job status stay as they were. The customer estimate page and invoice PDF do not include these costs or files.

Receipt files are private and require the dashboard sign-in to open or download. Without an R2 binding, each file can be up to 1 MB and is stored in D1. When the worker already has the `PHOTOS` R2 binding used for job photos, receipt files up to 8 MB are stored in that bucket under `receipts/`. No new bucket is required. Do not make that bucket public.

Apply once:

```bash
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <your-wrangler.jsonc> --file ./schema/migrations/015_job_expenses.sql
```

Rollback of the expense tables only is `schema/rollback/015_job_expenses.sql`. That SQL does not delete R2 objects. Estimates and invoices stay.

Import a JSON file the daily browser routine writes. The command does not read Nextdoor cookies or the dashboard session:

```bash
node scripts/import-nextdoor-leads.mjs ./nextdoor-leads.json --sql-out /tmp/nextdoor-leads.sql
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <your-wrangler.jsonc> --file /tmp/nextdoor-leads.sql
```

`<your-wrangler.jsonc>` is your local Wrangler config. Do not commit it or an API token. A synthetic sample is `scripts/nextdoor-leads.example.json`. JSON fields `status`, `note`, `phone`, `email`, and `street` are ignored. Sign-in for the dashboard is unchanged.

## Gmail review

**Gmail** in the sidebar is a second review list. The dashboard does not connect to Gmail and does not send or draft mail. A scheduled routine that already has Gmail read access writes a JSON file. Import it the same way as Nextdoor, after `schema/migrations/012_gmail_review.sql`:

```bash
node scripts/import-gmail-review.mjs ./gmail-review.json --sql-out /tmp/gmail-review.sql
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <your-wrangler.jsonc> --file /tmp/gmail-review.sql
```

`messages` are logged only when `email` matches one existing client or partner exactly, after trimming and lowercasing. Direction is `in` (received) or `out` (already in the mailbox as outgoing). The same Gmail `message_id` is stored once. The activity text says “Mailbox, received” or “Mailbox, outgoing”, plus the classification. It does not say the app sent the mail.

For an existing contact, `purpose` may be `service_inquiry`, `partner_relationship`, `quote`, `estimate`, `invoice`, `payment`, `scheduling`, or `project`. Use the one the mailbox evidence supports. An outgoing wallpaper invoice is `invoice`, not a service inquiry. Promotions, newsletters, personal mail, and marketing are still rejected.

`{ "messages": [], "suggestions": [] }` is a successful empty scan. The importer exits 0, writes no SQL, and does not run Wrangler. Optional `scan` metadata (`seen`, `qualifying`, `coverage`) is printed only. It is not stored and is not a database import.

`suggestions` are new addresses. They are not added to clients or partners until someone presses **Add as client** or **Add as partner**. Pass leaves them out. A later import may refresh the evidence and the Gmail link. It does not change New, Accepted, or Passed, and it does not change the note. `display_name` has to be the name Gmail supplied. A name copied from the mailbox handle is rejected. Partner suggestions need a stated `partner_type` such as `realtor` or `interior_designer`. `purpose` must be `service_inquiry` or `partner_relationship`. Promotions and newsletters are rejected. Full message bodies are not stored.

A sample file is `scripts/gmail-review.example.json`. Rollback of the review tables is `schema/rollback/012_gmail_review.sql`. The dormant `/api/integrations/inbox` hook is unchanged and stays off unless `INBOX_HOOK_SECRET` is set.

Business name, phone, email, and city are copied onto the invoice at save time. If Admin still has the sample placeholders (`Your Name`, `hello@example.com`, `(555) 555-0100`, `City, State`), the copy uses the built-in defaults in `public/invoice-money.js` (Acme Painting, Alex Owner, owner@example.com, (555) 555-0100, Springfield, IL). Edit `BRAND` there, or fill in the Admin settings. That does not write over the settings rows. Later settings edits do not change invoices already saved.

**Prepare email** fills the recipient, subject, and message. Nothing is sent until you press Send in Gmail, and the PDF is not attached. On a computer, **Open Gmail compose** opens Gmail in the browser. On iPhone, iPad, and Android, **Open Gmail app** uses the Gmail app link (`googlegmail://` on iOS, a Chrome intent for the Gmail package on Android). **Open Gmail in the browser** is always there if the app does not open. The page cannot tell whether the app is installed. Android Chrome opens the browser compose link when the Gmail app is not installed. There is no second automatic redirect.

**Text or share PDF** passes the saved PDF file to the phone share sheet when the browser allows file sharing. On iPhone or iPad, including a Home Screen icon that opens in Safari, choose **Messages** to send that file by iMessage. You pick the recipient and press Send. The dashboard cannot force Messages, iMessage, or a phone number, and it does not send the message. If sharing is unavailable, use **Download PDF** and attach the file yourself. Unsaved edits are not shared; save first. Download and share do not change the invoice status.

### Try this on a phone

No physical iPhone or Android was used to verify the app handoff. A desktop browser with a phone-sized window only checks the layout.

iPhone or iPad, in Safari or from a Home Screen icon:

1. Sign in and open a saved invoice.
2. Tap **Text or share PDF**. In the share sheet, choose **Messages**, pick the person, and press Send.
3. Tap **Prepare email**, then **Download PDF**. Tap **Open Gmail app**, attach that file, and press Send. If Gmail does not open, tap **Open Gmail in the browser**.

Android, in Chrome:

1. Tap **Text or share PDF** if Chrome offers a share sheet, and choose the messages app yourself.
2. Tap **Prepare email**, download the PDF, then **Open Gmail app**. If Gmail is not installed, Chrome should open Gmail in the browser. Attach the PDF and press Send.

On a computer, use **Download PDF** and **Open Gmail compose**. File sharing depends on the browser.

### Apply the migration

On a database that already has `schema.sql` and migrations `001` through `009`:

```bash
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --file=./schema/migrations/010_invoices.sql
```

Use `--local` instead of `--remote` for a local D1 file. The SQL is `CREATE TABLE IF NOT EXISTS` and is safe to run again. Apply it before the worker code that serves `/api/invoices`. A new database should run `schema/schema.sql`, then every file in `schema/migrations/` in numeric order, then `schema/seed.sql` if you want the sample price list.

`npm run db:migrate:invoices` is the same remote command. It uses the database name in your local Wrangler config. This repo’s `wrangler.template.jsonc` has no account id and no database id.

### Roll back

`schema/rollback/010_invoices.sql` drops `invoice_items`, `invoices`, and `invoice_seq` only. Clients, estimates, settings, and payments stay. It deletes invoice rows. Do not run it as part of the forward migration set.

```bash
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --file=./schema/rollback/010_invoices.sql
```

Deploy the previous worker if you remove the tables, or invoice routes and client delete’s unlink step will fail until the migration is applied again. Client delete checks for the invoices table first, so an older database can still delete customers before you migrate.

### Limits

- No payment gateway, no outgoing email, and no SMS or iMessage provider. Sharing only hands the PDF to the device share sheet.
- PDF text uses Helvetica. The logo image is the bundled `public/brand/logo-full-600.png`. 
- No street address, license, tax rate, or bank details are invented.
- Invoice list returns at most 500 rows. Customer names and emails are not put in URLs.
- Auth is unchanged. `AUTH_ENABLED` in the template is still `false`. When sign-in is off, invoices are as open as the rest of the dashboard. There is no public `/e/`-style invoice link.


## Website Traffic tab (#traffic)

- `src/traffic.js` serves `GET /api/traffic?range=24h|7d|30d` behind the normal Google sign-in. `public/traffic-ui.js` renders it.
- Data comes from Cloudflare Web Analytics (your RUM site tag), filtered to the hosts in the `SITE_HOSTS` var, which excludes the dashboard's own page loads (`DASHBOARD_HOST`). Zone `httpRequests1h/1dGroups` give the "All requests (incl. bots)" card. Website form submissions are counted from D1 (`clients.source = 'Website'`).
- Needs the Worker secret `CF_ANALYTICS_TOKEN`: a read-only token with Account Analytics:Read plus Zone Analytics:Read on your zone. Set `TRAFFIC_ACCOUNT_ID`, `TRAFFIC_ZONE_ID` and `TRAFFIC_SITE_TAG` as vars. Without them the tab shows a setup card and no Cloudflare numbers. Cloudflare results are cached in memory for 5 minutes; `&fresh=1` skips the cache.
- Tests: `tests/traffic.test.mjs`.
