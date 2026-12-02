import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import worker from '../src/index.js';
import { isPublicPath } from '../src/auth.js';
import { importGmailReview } from '../src/gmail-review.js';
import { normalizeGmailSuggestion } from '../public/gmail-review.js';
import { openTestDb } from './d1mem.js';

const boom = { prepare() { throw new Error('database should not be used'); } };
function envFor(db, { auth = false } = {}) {
  return { DB: db, AUTH_ENABLED: auth ? 'true' : 'false', ALLOWED_EMAILS: 'owner@example.com', APP_TITLE: 'Acme Painting', ASSETS: { async fetch() { return new Response('ok'); } } };
}
async function call(db, path, { method = 'GET', body, auth = false } = {}) {
  const res = await worker.fetch(new Request('https://pipeline.test' + path, {
    method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  }), envFor(db, { auth }));
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}
const thread = (id) => ({ message_id: id, thread_id: id, thread_url: 'https://mail.google.com/mail/u/0/#all/' + id });
const message = (over = {}) => ({ ...thread('abc123def4567890'), email: 'fixture.client@example.com', direction: 'in', occurred_at: '2026-11-08T15:00:00Z', subject: 'Paint the living room', summary: 'Asked about interior painting.', purpose: 'service_inquiry', ...over });
const suggestion = (over = {}) => ({ ...thread('bbb123def4567890'), email: 'fixture.realtor@example.com', display_name: 'Fixture Realtor', role: 'partner', partner_type: 'realtor', evidence: 'Listing needs paint before photos.', occurred_at: '2026-11-07T18:00:00Z', purpose: 'partner_relationship', ...over });

async function seedClient(db, email = 'fixture.client@example.com') {
  await db.prepare(`INSERT INTO clients (name, email, stage) VALUES ('Fixture Client', ?, 'potential')`).bind(email).run();
}

test('known email is logged once and is not described as sent by the app', async () => {
  const db = openTestDb();
  await seedClient(db);
  const first = await importGmailReview(db, { messages: [message(), message()], suggestions: [] });
  assert.equal(first.ok, true);
  assert.equal(first.logged, 1);
  const again = await importGmailReview(db, { messages: [message({ summary: 'Same message again' })], suggestions: [] });
  assert.equal(again.ok, true);
  const rows = (await db.prepare('SELECT * FROM gmail_messages').all()).results;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].direction, 'in');
  assert.equal(rows[0].summary, 'Asked about interior painting.');
  const ev = (await db.prepare(`SELECT body, key FROM client_events WHERE key LIKE 'gmail:%'`).all()).results;
  assert.equal(ev.length, 1);
  assert.match(ev[0].body, /Mailbox, received/);
  assert.doesNotMatch(ev[0].body, /bot|assistant sent|email sent by/i);
  const clients = await db.prepare('SELECT COUNT(*) AS n FROM clients').first();
  assert.equal(clients.n, 1);
});

test('outgoing mail stays outgoing and a partner match does not invent a client', async () => {
  const db = openTestDb();
  await db.prepare(`INSERT INTO partners (name, email, type) VALUES ('Fixture Partner', 'fixture.partner@example.com', 'realtor')`).run();
  const incoming = await importGmailReview(db, { messages: [message({ ...thread('ccc123def4567890'), email: 'fixture.partner@example.com', direction: 'in' })], suggestions: [] });
  assert.equal(incoming.logged, 1);
  let partner = await db.prepare('SELECT last_connected_at FROM partners').first();
  assert.equal(partner.last_connected_at, null);
  await importGmailReview(db, { messages: [message({ ...thread('ddd123def4567890'), email: 'Fixture.Partner@example.com', direction: 'out', subject: 'Following up' })], suggestions: [] });
  partner = await db.prepare('SELECT last_connected_at FROM partners').first();
  assert.ok(partner.last_connected_at);
  const ev = (await db.prepare(`SELECT body FROM partner_events WHERE source = 'inbox' ORDER BY id`).all()).results;
  assert.equal(ev.length, 2);
  assert.match(ev[1].body, /Mailbox, outgoing/);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM clients').first()).n, 0);
  const dup = await db.prepare('SELECT COUNT(*) AS n FROM gmail_messages').first();
  assert.equal(dup.n, 2);
});

test('suggestions stay out of the book until accepted, and review state survives reimport', async () => {
  const db = openTestDb();
  await seedClient(db);
  const badName = normalizeGmailSuggestion(suggestion({ display_name: 'fixture.realtor' }));
  assert.equal(badName.ok, false);
  const promo = await importGmailReview(db, { messages: [], suggestions: [suggestion({ purpose: 'promotion' })] });
  assert.equal(promo.ok, false);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gmail_suggestions').first()).n, 0);
  const made = await importGmailReview(db, { messages: [], suggestions: [suggestion(), suggestion({ email: 'fixture.client@example.com', display_name: 'Fixture Client', role: 'client', message_id: 'eee123def4567890', thread_id: 'eee123def4567890', thread_url: 'https://mail.google.com/mail/u/0/#all/eee123def4567890' })] });
  assert.equal(made.ok, true);
  let list = await call(db, '/api/gmail-review');
  assert.equal(list.data.suggestions.length, 1);
  assert.equal(list.data.suggestions[0].email, 'fixture.realtor@example.com');
  const id = list.data.suggestions[0].id;
  await call(db, '/api/gmail-suggestions/' + id + '/note', { method: 'PUT', body: { note: 'Call next week. Fixture.' } });
  await call(db, '/api/gmail-suggestions/' + id + '/status', { method: 'POST', body: { status: 'passed' } });
  await importGmailReview(db, { messages: [], suggestions: [suggestion({ evidence: 'Updated evidence about the listing.', status: 'new', note: 'wipe' })] });
  list = await call(db, '/api/gmail-review');
  assert.equal(list.data.suggestions.length, 1);
  assert.equal(list.data.suggestions[0].status, 'passed');
  assert.equal(list.data.suggestions[0].note, 'Call next week. Fixture.');
  assert.match(list.data.suggestions[0].evidence, /Updated evidence/);
  await call(db, '/api/gmail-suggestions/' + id + '/status', { method: 'POST', body: { status: 'new' } });
  const accepted = await call(db, '/api/gmail-suggestions/' + id + '/status', { method: 'POST', body: { status: 'accepted' } });
  assert.equal(accepted.data.suggestion.status, 'accepted');
  const partners = (await db.prepare(`SELECT name, email, type FROM partners`).all()).results;
  assert.equal(partners.length, 1);
  assert.equal(partners[0].name, 'Fixture Realtor');
  assert.equal(partners[0].type, 'realtor');
  await call(db, '/api/gmail-suggestions/' + id + '/status', { method: 'POST', body: { status: 'accepted' } });
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM partners').first()).n, 1);
});

test('an existing client invoice can be logged, and an invoice does not create a stranger', async () => {
  const db = openTestDb();
  await seedClient(db);
  const before = (await db.prepare('SELECT COUNT(*) AS n FROM clients').first()).n;
  const logged = await importGmailReview(db, { messages: [message({
    ...thread('fff123def4567890'),
    direction: 'out',
    purpose: 'invoice',
    subject: 'Wallpaper invoice',
    summary: 'Wallpaper invoice for the hallway.',
  })], suggestions: [] });
  assert.equal(logged.ok, true);
  assert.equal(logged.logged, 1);
  const row = await db.prepare(`SELECT direction, subject FROM gmail_messages WHERE message_id = 'fff123def4567890'`).first();
  assert.equal(row.direction, 'out');
  assert.equal(row.subject, 'Wallpaper invoice');
  const ev = await db.prepare(`SELECT body FROM client_events WHERE key = 'gmail:fff123def4567890'`).first();
  assert.match(ev.body, /Mailbox, outgoing \(invoice\)/);
  assert.doesNotMatch(ev.body, /sent by|bot/i);
  const dup = await importGmailReview(db, { messages: [message({ ...thread('fff123def4567890'), purpose: 'invoice', direction: 'out', subject: 'Wallpaper invoice' })], suggestions: [] });
  assert.equal(dup.ok, true);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gmail_messages').first()).n, 1);
  const stranger = await importGmailReview(db, {
    messages: [message({ ...thread('aaa123def4567890'), email: 'unknown.invoice@example.com', purpose: 'invoice', direction: 'out', subject: 'Wallpaper invoice' })],
    suggestions: [suggestion({ purpose: 'invoice', email: 'unknown.invoice@example.com', display_name: 'Unknown Invoice', role: 'client', message_id: '999123def4567890', thread_id: '999123def4567890', thread_url: 'https://mail.google.com/mail/u/0/#all/999123def4567890' })],
  });
  assert.equal(stranger.ok, false);
  assert.match(stranger.error, /does not create a new contact/);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM clients').first()).n, before);
  const unmatched = await importGmailReview(db, { messages: [message({ ...thread('aaa123def4567890'), email: 'unknown.invoice@example.com', purpose: 'invoice', direction: 'out', subject: 'Wallpaper invoice' })], suggestions: [] });
  assert.equal(unmatched.ok, true);
  assert.equal(unmatched.logged, 0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM clients').first()).n, before);
  assert.equal((await db.prepare(`SELECT COUNT(*) AS n FROM gmail_messages WHERE email = 'unknown.invoice@example.com'`).first()).n, 0);
  const promo = await importGmailReview(db, { messages: [message({ purpose: 'promotion' })], suggestions: [] });
  assert.equal(promo.ok, false);
  assert.match(promo.error, /Promotions, newsletters/);
});

test('a day with no qualifying mail is a no-op and does not write SQL', async () => {
  const untouched = { prepare() { throw new Error('database should not be used'); } };
  const empty = await importGmailReview(untouched, { scan: { seen: 14, qualifying: 0, coverage: 'newer_than:1d' }, messages: [], suggestions: [] });
  assert.equal(empty.ok, true);
  assert.equal(empty.imported, false);
  assert.equal(empty.logged, 0);
  assert.deepEqual(empty.scan, { seen: 14, qualifying: 0, coverage: 'newer_than:1d' });
  const dir = mkdtempSync(join(tmpdir(), 'gmail-empty-'));
  const json = join(dir, 'empty.json');
  const sql = join(dir, 'should-not-exist.sql');
  writeFileSync(json, JSON.stringify({ messages: [], suggestions: [] }));
  const child = spawnSync(process.execPath, ['scripts/import-gmail-review.mjs', json, '--sql-out', sql, '--apply', '--config', 'missing.jsonc'], { cwd: new URL('..', import.meta.url).pathname, encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  assert.match(child.stdout, /No qualifying Gmail records/);
  assert.match(child.stdout, /database was not changed/);
  assert.equal(existsSync(sql), false);
  assert.doesNotMatch(child.stdout + child.stderr, /wrangler|CLOUDFLARE/i);
});

test('bad links and locked routes do not import or bypass sign-in', async () => {
  const db = openTestDb();
  const bad = await importGmailReview(db, { messages: [message({ thread_url: 'https://evil.example/mail/#all/abc123def4567890' })], suggestions: [] });
  assert.equal(bad.ok, false);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gmail_messages').first()).n, 0);
  assert.equal(isPublicPath('/api/gmail-review'), false);
  const denied = await call(boom, '/api/gmail-review', { auth: true });
  assert.equal(denied.status, 401);
});
