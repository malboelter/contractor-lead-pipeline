# Contractor Lead Pipeline

A small, self-hosted dashboard for painting and home service contractors. It tracks leads, clients, estimates, invoices and follow-ups on Cloudflare Workers with a D1 (SQLite) database. There is no build step and no framework: a single Worker serves a JSON API and a static browser UI.

The default text, colors and sample data use a made-up company called "Acme Painting" and the `example.com` domain. Everything about your own business is configuration, so you can run it for any trade.

## Features

- **Client pipeline:** potential client, estimate sent, accepted, in progress, completed, with notes, activity history and to-dos.
- **Estimates:** line items from a price list, material and labor helpers, optional AI draft text (Workers AI), photos, paint colors, a public customer page with print view, optional e-signature, accept or decline.
- **Invoices:** numbered invoices with a downloadable PDF and a "prepare email" helper. Nothing is sent for you.
- **Leads review list:** paste or import Nextdoor and Craigslist posts, mark them reached out or passed, keep notes. The app never posts or messages anyone.
- **Gmail review list:** import a JSON summary of mailbox activity to log it against clients and partners, and to suggest new contacts.
- **Builder prospect list:** track custom home builders, status and follow-ups, with an editable intro email template.
- **Referral partners:** last-contact color coding, call, text and email logs, reminders on the Today screen.
- **Schedule:** jobs and appointments, crews, a calendar feed (`.ics`) and a weather strip for exterior work.
- **Time clock:** employee hours with optional location, weekly totals, CSV export.
- **Job expenses and receipts:** actual costs per job, with receipt uploads.
- **Reports and outreach counts:** booked work, estimates out, invoices out, reach-outs per day and month.
- **Website form intake:** a public endpoint your marketing site can post estimate requests to, with an optional email alert.
- **Website traffic tab:** optional Cloudflare Web Analytics numbers for your public site.
- **Optional Google sign-in** restricted to an email allowlist, and optional Stripe Checkout (test mode) deposits.

More detail on each area is in [docs/FEATURES.md](docs/FEATURES.md), and the lead import commands are in [docs/IMPORT-OPERATIONS.md](docs/IMPORT-OPERATIONS.md).

## Screenshots

These were taken from a local run of the dashboard, loaded with the invented data in `schema/demo-seed.sql`. Every person, address, phone number, email and link is fake. The Website Traffic screenshot uses sample visitor numbers, not a live Cloudflare account.

![Today dashboard](docs/images/today-desktop.webp)

The Today screen on a weekday, with a crew on site, estimates waiting, and outreach counts.

![Today on a phone](docs/images/today-mobile.webp)

The same Today screen at a 390 by 844 phone size.

![Pipeline board](docs/images/pipeline-desktop.webp)

The client pipeline board, from potential clients through past work.

![Leads, New tab](docs/images/leads-new-desktop.webp)

The Leads review list on the New tab, with Nextdoor and Craigslist posts. The dashboard does not message anyone.

![One lead](docs/images/lead-detail-desktop.webp)

A single lead card, including the excerpt, match reason and a private note.

![Leads on a phone](docs/images/leads-new-mobile.webp)

The Leads list at a phone size.

![Builders](docs/images/builders-desktop.webp)

The private builder prospect list, with status, follow-up dates and contact details.

![Builder email preview](docs/images/builders-email-preview.webp)

The builder intro email preview. Nothing is sent until you copy it into Gmail yourself.

![Gmail review](docs/images/gmail-desktop.webp)

The Gmail review tab, with new addresses to accept or pass. The app does not send mail from here.

![Schedule](docs/images/schedule-desktop.webp)

The job and appointment calendar. The subscribe link in this screenshot is a placeholder.

![Time clock](docs/images/timeclock-desktop.webp)

Employee hours for the week, including a person still clocked in.

![Estimates list](docs/images/estimates-list-desktop.webp)

The estimates list, with draft, sent, accepted and completed work.

![Estimate editor](docs/images/estimate-desktop.webp)

The estimate editor, with line items, totals and where the job came from.

![Customer estimate](docs/images/estimate-public-desktop.webp)

The public estimate a customer sees, using the placeholder Acme Painting logo.

![Invoice](docs/images/invoice-desktop.webp)

An issued invoice for a completed cabinet job, with Acme Painting as the business.

![Website Traffic](docs/images/traffic-desktop.webp)

The Website Traffic tab for example.com, with sample visits and page views for the last 7 days.


## Requirements

- A Cloudflare account (the free plan works for D1 and Workers; Workers AI is optional but the AI helpers need it)
- Node.js 22 or newer
- Wrangler 3 (the scripts call `npx -y wrangler@3.114.17`)

## Setup

1. **Install dependencies and run the tests**

   ```bash
   npm install
   npm run check
   npm test
   ```

2. **Log in to Wrangler** with your own account (`npx wrangler login`), or export `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in your shell. Never commit a token.

3. **Create the D1 database**

   ```bash
   npx -y wrangler@3.114.17 d1 create lead-pipeline-db
   ```

   Copy the `database_id` it prints.

4. **Create your config.** Copy the template and edit it. `wrangler.jsonc` is git-ignored.

   ```bash
   cp wrangler.template.jsonc wrangler.jsonc
   ```

   Replace `CHANGE_ME_AFTER_wrangler_d1_create` with your `database_id`, then set the vars described under Configuration below.

5. **Apply the schema, migrations and optional sample data** (in this order)

   ```bash
   npm run db:schema:remote
   npm run db:migrate:remote
   npm run db:seed:remote   # optional sample price list and email templates
   ```

   Use the `:local` variants of these scripts to work against a local D1 file with `npm run dev`. To load the invented Acme Painting demo clients, leads, builders and invoices used in the screenshots above:

   ```bash
   npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --local --file=./schema/demo-seed.sql
   ```

   Do not run `demo-seed.sql` against a database that already has real customers.

6. **Set secrets** (only the ones you use). See `.dev.vars.example` for the full list.

   ```bash
   npx -y wrangler@3.114.17 secret put SESSION_SECRET
   npx -y wrangler@3.114.17 secret put GOOGLE_CLIENT_ID
   npx -y wrangler@3.114.17 secret put GOOGLE_CLIENT_SECRET
   ```

   For local development, copy `.dev.vars.example` to `.dev.vars` and fill it in.

7. **Deploy**

   ```bash
   npm run deploy
   ```

8. **Turn on sign-in.** The template ships with `AUTH_ENABLED` set to `"false"`, which leaves the dashboard open. Before you put real client data in, set it to `"true"`, list your address in `ALLOWED_EMAILS`, create a Google OAuth client, and register `https://<your-host>/auth/google/callback` as its redirect URI.

9. **Make it yours.** Open the Admin tab and set the company name, tagline, phone, email, address, prices, estimate defaults, terms and email templates. Replace the placeholder logos in `public/brand/` with your own.

## Configuration

Plain vars (set in `wrangler.jsonc`):

| Var | What it does | Example |
| --- | --- | --- |
| `APP_TITLE` | Company name shown in the UI title, sign-in page and alert emails | `Acme Painting` |
| `AUTH_ENABLED` | `"true"` requires Google sign-in | `true` |
| `ALLOWED_EMAILS` | Comma separated list of allowed sign-in addresses | `owner@example.com` |
| `SITE_ORIGINS` | Origins allowed to post to `/api/public/lead` (CORS allowlist) | `https://example.com,https://www.example.com` |
| `LEAD_ALERT_EMAIL` | Where website inquiry alerts go (needs the `send_email` binding) | `owner@example.com` |
| `LEAD_ALERT_FROM` | From address for alerts (a domain on Cloudflare Email Routing) | `website@example.com` |
| `APP_ORIGIN` | Public URL of this dashboard, used for deep links in alerts | `https://pipeline.example.com` |
| `SITE_DOMAIN` | Your public website domain, used in alert text | `example.com` |
| `SITE_HOSTS` | Hosts counted by the Website Traffic tab | `example.com,www.example.com` |
| `DASHBOARD_HOST` | Dashboard host, excluded from traffic numbers | `pipeline.example.com` |
| `TRAFFIC_ACCOUNT_ID`, `TRAFFIC_ZONE_ID`, `TRAFFIC_SITE_TAG` | Cloudflare ids for the traffic tab | from your Cloudflare dashboard |

Secrets (set with `wrangler secret put`): `SESSION_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `CF_ANALYTICS_TOKEN`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `INBOX_HOOK_SECRET`.

Bindings: `DB` (D1, required), `ASSETS` (static files from `public/`, required), `AI` (Workers AI, for estimate helpers), `PHOTOS` (R2, optional, falls back to D1 storage), `EMAIL` (send_email, optional).

Settings stored in the database and edited in the Admin tab: company name, tagline, phone, email, address, owner name, review link, tax and markup percentages, minimum job, deposit percentage, estimate validity, terms, weather location, partner thresholds, monthly goal, and the builder outreach email subject and body.

Other things you will probably want to adjust:

- **Lead categories and services:** the lead categories (`interior`, `exterior`, `wallpaper`, `decorative`, `cabinets`, `handyman`, `contractor`, `flooring`, `other`) are `LEAD_CATEGORIES` in `public/nextdoor-leads.js`. The services offered on the website form are `SERVICES` in `src/site.js`. Price list categories and sample prices are in `schema/seed.sql` and the Admin tab.
- **AI estimate prompt:** the system prompt in `src/ai.js` describes the services (painting, wallpaper, decorative walls). Edit it to match your trade.
- **Service area:** there is no hard coded city list. Cities and neighborhoods are free text on each lead. The weather location is a setting.
- **Builder outreach email:** edit it in the Builders screen. The default text is in `public/builders.js` and `schema/migrations/017_builders.sql`.
- **Invoice defaults:** `BRAND` in `public/invoice-money.js` is used only when the Admin settings are still placeholders.
- **Time zone:** reports, the time clock and the calendar feed use `America/Chicago`. Search the source for that string to change it.
- **Colors and logo:** the theme variables are at the top of `public/app.css`. The logos in `public/brand/` and the favicon are generated placeholders. Replace them with files of the same names and sizes.

## Layout

```
src/        Worker modules (router in index.js, one file per feature)
public/     Static dashboard UI, public estimate page, shared browser and Worker code
schema/     schema.sql, seed.sql, demo-seed.sql (invented Acme data), migrations/ (apply in order), rollback/
scripts/    Importers that turn JSON files into SQL, plus example JSON files
tests/      node:test suites using an in-memory SQLite database
docs/       Feature notes and import operations
```

## Importing leads

The importers read a JSON file, validate it, and write SQL that you apply with Wrangler. They do not open Nextdoor, Craigslist or Gmail, and they never send anything. Example files are in `scripts/*.example.json`. See [docs/IMPORT-OPERATIONS.md](docs/IMPORT-OPERATIONS.md).

## Privacy and data handling

- Do not commit exports of your leads, clients, builders or contacts. The `.gitignore` blocks common file names, but check before you push.
- Lead imports ignore phone numbers and emails found in post text on purpose.
- Receipt and photo files require the dashboard sign-in. Do not make the R2 bucket public.

## Notes and limitations

- The Sherwin-Williams color catalog that some installs load into the `colors` table is not included. The color picker works without it and accepts custom colors. Load your own catalog into the `colors` table if you want a searchable list.
- The Stripe integration is for test mode Checkout and stays off until its secrets are set.
- This started as an internal tool for one painting company. Expect rough edges, and open an issue or a pull request if something is hard to configure.

## License

MIT. See [LICENSE](LICENSE).
