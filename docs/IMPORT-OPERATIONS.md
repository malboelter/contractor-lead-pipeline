# Lead import

Nextdoor and Craigslist posts are reviewed in the dashboard under **Leads** (`#nextdoor`). The import does not open those sites, does not message anyone, and does not create a client or an estimate.

Use your own Wrangler config (the `wrangler.jsonc` you copied from `wrangler.template.jsonc`). Do not commit that file or an API token.

## Database

Apply migrations in numeric order (see the README). `016` must be applied before importing Craigslist leads:

```bash
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <your-wrangler.jsonc> --file ./schema/migrations/016_lead_sites.sql
```

Existing Nextdoor rows stay Nextdoor. Their status, notes, and descriptions are not rewritten. Rollback of the new column only is `schema/rollback/016_lead_sites.sql`.

## Nextdoor

```bash
node scripts/import-nextdoor-leads.mjs ./nextdoor-leads.json --sql-out /tmp/nextdoor-leads.sql
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <your-wrangler.jsonc> --file /tmp/nextdoor-leads.sql
```

Links must be `https://nextdoor.com/p/…` or `https://nextdoor.com/post/…`. A sample file is `scripts/nextdoor-leads.example.json`.

## Craigslist

Use the same command with a Craigslist file, or mix both kinds of URL in one `leads` list:

```bash
node scripts/import-nextdoor-leads.mjs ./craigslist-leads.json --sql-out /tmp/craigslist-leads.sql
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <your-wrangler.jsonc> --file /tmp/craigslist-leads.sql
```

Accepted listing links:

- `https://www.craigslist.org/view/d/<slug>/<postingId>`
- `https://<city>.craigslist.org/.../<postingId>.html`

Query strings are ignored. The same posting id is one lead whether it was scanned or pasted. `posted_at` is stored as given when it is a real date. A missing date stays blank. A sample file is `scripts/craigslist-leads.example.json`.

Categories for both sites: `interior`, `exterior`, `wallpaper`, `decorative`, `cabinets`, `handyman`, `contractor`, `flooring`, or `other`.

`status`, `note`, `phone`, `email`, and `street` in the file are ignored. Re-import does not change review status, notes, or a description typed with Add post. A later scan can fill a blank posted date and can replace the generic “Manually added Craigslist post” line when no description was typed.

## Builders

Custom home builders are a private prospect list at `#builders`. Apply once:

```bash
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <your-wrangler.jsonc> --file ./schema/migrations/017_builders.sql
```

```bash
node scripts/import-builders.mjs ./builders.json --sql-out /tmp/builders.sql
npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <your-wrangler.jsonc> --file /tmp/builders.sql
```

The same website domain is one builder. With no website, the company name and office city are the key. Re-import fills blank contact fields only. It does not change status, notes, priority, or follow-up dates. A sample file is `scripts/builders.example.json`. Rollback of the builder table only is `schema/rollback/017_builders.sql`.

## Time clock

Employee hours use `schema/migrations/018_timeclock.sql`. Clock in and clock out ask the browser for a location once, with high accuracy and an eight-second timeout. If that is denied, unavailable, or it times out, the punch is still saved and marked with no location. Each punch stores its own latitude, longitude, accuracy, and time when the browser provides them. Job addresses are plain text and this app has no geocoder, so a punch is not flagged by distance from the job. The map link opens the clock coordinates in Google Maps. There is no import file and no employee sign-in. The dashboard Google account remains the only login. Rollback of the employee and time-entry tables is `schema/rollback/018_timeclock.sql`.
