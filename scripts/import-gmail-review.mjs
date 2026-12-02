#!/usr/bin/env node
// Validate a Gmail review JSON file and write SQL for wrangler d1 execute.
// Does not read Gmail, copy session cookies, or send mail.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { normalizeGmailReview } from '../public/gmail-review.js';
import { gmailReviewToSql } from '../src/gmail-review.js';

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
  console.log(`Usage: node scripts/import-gmail-review.mjs <review.json> --sql-out <file.sql> [--apply --config <wrangler.jsonc>]

JSON: { "messages": [ ... ], "suggestions": [ ... ] }
messages match an existing client or partner by the exact email. They are not created.
Message purpose may be service_inquiry, partner_relationship, quote, estimate, invoice, payment, scheduling, or project.
suggestions are new people to review. Their purpose stays service_inquiry or partner_relationship.
An empty messages and suggestions list is a successful no-op: no SQL file is written.
Promotions, newsletters, personal mail, and marketing are rejected.
Status and notes in the file are ignored.

  npx -y wrangler@3.114.17 d1 execute lead-pipeline-db --remote --config <wrangler.jsonc> --file <file.sql>

Apply schema/migrations/012_gmail_review.sql once before the first import.`);
  process.exit(file ? 0 : 1);
}
let payload;
try { payload = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.error('Could not read JSON:', e.message); process.exit(1); }
const parsed = normalizeGmailReview(payload);
if (!parsed.ok) {
  console.error(parsed.error);
  for (const err of parsed.errors || []) if (err !== parsed.error) console.error(err);
  process.exit(1);
}
if (parsed.empty) {
  console.log('No qualifying Gmail records. No SQL file written. The database was not changed.');
  if (parsed.scan) console.log('Scan metadata (not imported): ' + JSON.stringify(parsed.scan));
  process.exit(0);
}
const sql = '-- Gmail review import. Does not send mail or reset review state.\n' + gmailReviewToSql(parsed).join(';\n') + ';\n';
const out = flags['sql-out'];
if (!out && !flags.apply) { console.error('Pass --sql-out <file.sql>.'); process.exit(1); }
if (out) {
  writeFileSync(out, sql);
  console.log('Wrote ' + parsed.messages.length + ' message(s) and ' + parsed.suggestions.length + ' suggestion(s) to ' + out);
}
if (flags.apply) {
  if (!flags.config || !out) { console.error('--apply requires --config and --sql-out. No default config is used.'); process.exit(1); }
  const child = spawnSync('npx', ['-y', 'wrangler@3.114.17', 'd1', 'execute', 'lead-pipeline-db', '--remote', '--config', flags.config, '--file', out], { stdio: 'inherit' });
  process.exit(child.status == null ? 1 : child.status);
}
