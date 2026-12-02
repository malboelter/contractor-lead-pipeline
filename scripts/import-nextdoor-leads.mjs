#!/usr/bin/env node
// Validate a JSON file of Nextdoor posts and write SQL for wrangler d1 execute.
// Does not read browser cookies, call Nextdoor, or send messages.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { normalizeLeadBatch } from '../public/nextdoor-leads.js';
import { leadsToSql } from '../src/nextdoor.js';

const flags = { apply: false, help: false, 'sql-out': '', config: '' };
const positional = [];
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--help') flags.help = true;
  else if (a === '--apply') flags.apply = true;
  else if (a === '--sql-out' || a === '--config') flags[a.slice(2)] = process.argv[++i] || '';
  else if (!a.startsWith('--')) positional.push(a);
}
const file = positional[0];
if (!file || flags.help) {
  console.log(`Usage: node scripts/import-nextdoor-leads.mjs <leads.json> --sql-out <file.sql> [--apply --config <wrangler.jsonc>]

JSON shape: { "leads": [ { "url", "excerpt", "author_name?", "neighborhood?", "city?", "posted_at?", "category?", "match_reason?" } ] }
Nextdoor URLs are https://nextdoor.com/p/… or /post/….
Craigslist URLs are https://www.craigslist.org/view/d/<slug>/<postingId> or https://<city>.craigslist.org/.../<postingId>.html.
The same Craigslist posting id is one lead. posted_at is stored as given when it is a real date.
category may be interior, exterior, wallpaper, decorative, cabinets, handyman, contractor, flooring, or other.
handyman, contractor, and flooring are review labels. They do not create a client or accept a job.
Status and notes in the file are ignored. Re-import does not reset review state.
A description typed with Add post is kept. Blank details on a hand-added post can be filled from the scan.
Then, with your existing Wrangler login and config (do not commit them):

  npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <wrangler.jsonc> --file <file.sql>

Apply schema/migrations/016_lead_sites.sql once before Craigslist rows. See IMPORT-OPERATIONS.md.`);
  process.exit(file ? 0 : 1);
}

let payload;
try { payload = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.error('Could not read JSON:', e.message); process.exit(1); }
const parsed = normalizeLeadBatch(payload);
if (!parsed.ok) {
  console.error(parsed.error);
  for (const err of parsed.errors || []) if (err !== parsed.error) console.error(err);
  process.exit(1);
}
const sql = '-- Nextdoor leads import. Does not change status, note, or first_seen_at. A description typed in Add post is kept.\n' + leadsToSql(parsed.leads) + '\n';
const out = flags['sql-out'];
if (!out && !flags.apply) {
  console.error('Pass --sql-out <file.sql> to write the import, or --apply with --config.');
  process.exit(1);
}
if (out) {
  writeFileSync(out, sql);
  console.log('Wrote ' + parsed.leads.length + ' lead statement(s) to ' + out);
}
if (flags.apply) {
  const config = flags.config;
  if (!config) { console.error('--apply requires --config pointing at your wrangler jsonc. No default config is used.'); process.exit(1); }
  const sqlFile = out || '';
  if (!sqlFile) { console.error('--apply also needs --sql-out so the SQL file is explicit.'); process.exit(1); }
  const child = spawnSync('npx', ['-y', 'wrangler@3.114.17', 'd1', 'execute', 'lead-pipeline-db', '--remote', '--config', config, '--file', sqlFile], { stdio: 'inherit' });
  process.exit(child.status == null ? 1 : child.status);
}
