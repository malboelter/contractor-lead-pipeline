#!/usr/bin/env node
// Validate a builder prospect JSON file and write SQL for wrangler d1 execute.
// Does not visit websites or send email.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { buildersToSql, normalizeBuilderBatch } from '../src/builders.js';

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
  console.log(`Usage: node scripts/import-builders.mjs <builders.json> --sql-out <file.sql> [--apply --config <wrangler.jsonc>]

JSON shape: { "builders": [ { "company", "website?", "office_city?", "phone?", "email?", "contact_name?", "contact_title?", "contact_form_url?", "areas?", "builder_type?", "tier?", "source_url?", "notes?" } ] }
The same website domain, or the same company and city when there is no website, is one builder.
Re-import fills blank contact fields only. It does not change status, notes, priority, or follow-up dates.
Then, with your existing Wrangler login and config (do not commit them):

  npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <wrangler.jsonc> --file <file.sql>

Apply schema/migrations/017_builders.sql once before the first import. See IMPORT-OPERATIONS.md.`);
  process.exit(file ? 0 : 1);
}
let payload;
try { payload = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.error('Could not read JSON:', e.message); process.exit(1); }
const parsed = normalizeBuilderBatch(payload);
if (!parsed.ok) {
  console.error(parsed.error);
  for (const err of parsed.errors || []) if (err !== parsed.error) console.error(err);
  process.exit(1);
}
const sql = '-- Builder import. Does not change status, notes, priority, or follow-up dates.\n' + buildersToSql(parsed.builders) + '\n';
const out = flags['sql-out'];
if (!out && !flags.apply) { console.error('Pass --sql-out <file.sql>.'); process.exit(1); }
if (out) {
  writeFileSync(out, sql);
  console.log('Wrote ' + parsed.builders.length + ' builder statement(s) to ' + out);
}
if (flags.apply) {
  if (!flags.config || !out) { console.error('--apply requires --config and --sql-out. No default config is used.'); process.exit(1); }
  const child = spawnSync('npx', ['-y', 'wrangler@3.114.17', 'd1', 'execute', 'lead-pipeline-db', '--remote', '--config', flags.config, '--file', out], { stdio: 'inherit' });
  process.exit(child.status == null ? 1 : child.status);
}
