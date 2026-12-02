import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';
import { gate, isPublicPath } from '../src/auth.js';
import { addManualNextdoorLead, importNextdoorLeads, leadsToSql } from '../src/nextdoor.js';
import { canonicalCraigslistPost, canonicalNextdoorPost, MANUAL_CRAIGSLIST_EXCERPT, MANUAL_EXCERPT, normalizeLeadInput, normalizeManualPost } from '../public/nextdoor-leads.js';
import { openTestDb } from './d1mem.js';

const boom = { prepare() { throw new Error('database should not be used'); }, async batch() { throw new Error('database should not be used'); } };

function envFor(db, { auth = false } = {}) {
  return { DB: db, AUTH_ENABLED: auth ? 'true' : 'false', ALLOWED_EMAILS: 'owner@example.com', APP_TITLE: 'Acme Painting', ASSETS: { async fetch() { return new Response('ok'); } } };
}
async function call(db, path, { method = 'GET', body, auth = false } = {}) {
  const res = await worker.fetch(new Request('https://pipeline.test' + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  }), envFor(db, { auth }));
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

const post = (over = {}) => ({
  url: 'https://www.nextdoor.com/p/FixturePost01?utm_source=share',
  author_name: 'Fixture Neighbor',
  neighborhood: 'Example Hills',
  city: 'Springfield',
  posted_at: '2026-11-08T15:04:00Z',
  excerpt: 'Looking for a painter for a living room. Fixture only.',
  category: 'interior',
  match_reason: 'Asked for a painter',
  ...over,
});

test('only real Nextdoor post URLs are accepted', () => {
  const ok = canonicalNextdoorPost('https://nextdoor.com/p/FixturePost01/?from_share=1');
  assert.equal(ok.ok, true);
  assert.equal(ok.post_url, 'https://nextdoor.com/p/FixturePost01');
  assert.equal(ok.post_key, 'p:FixturePost01');
  assert.equal(canonicalNextdoorPost('https://www.nextdoor.com/post/fixture_post_2').post_key, 'post:fixture_post_2');
  for (const bad of [
    'javascript:alert(1)',
    'http://nextdoor.com/p/FixturePost01',
    'https://nextdoor.com.evil.example/p/FixturePost01',
    'https://evil.example/p/FixturePost01',
    'https://user' + ':pass@nextdoor.com/p/FixturePost01',
    'https://nextdoor.com/neighborhood/example-hills',
    'https://nextdoor.com/p/short',
    'https://nextdoor.com/p/FixturePost01/comment',
  ]) {
    assert.equal(canonicalNextdoorPost(bad).ok, false, bad);
  }
  const ignored = normalizeLeadInput({ ...post(), status: 'passed', note: 'do not keep', phone: '555-0100', email: 'a@b.c', street: '1 Secret St' });
  assert.equal(ignored.ok, true);
  assert.equal(ignored.lead.status, undefined);
  assert.equal(ignored.lead.note, undefined);
  assert.equal(ignored.lead.phone, undefined);
});

test('re-import dedupes and keeps human status and notes', async () => {
  const db = openTestDb();
  const first = await importNextdoorLeads(db, { leads: [post(), post({ url: 'https://nextdoor.com/p/FixturePost01' })] });
  assert.equal(first.ok, true);
  let list = await call(db, '/api/nextdoor-leads');
  assert.equal(list.data.leads.length, 1);
  assert.equal(list.data.counts.new, 1);
  const id = list.data.leads[0].id;
  const marked = await call(db, '/api/nextdoor-leads/' + id + '/status', { method: 'POST', body: { status: 'reached_out' } });
  assert.equal(marked.data.lead.status, 'reached_out');
  await call(db, '/api/nextdoor-leads/' + id + '/note', { method: 'PUT', body: { note: 'Left a message on the post. Fixture.' } });
  const again = await importNextdoorLeads(db, { leads: [post({ excerpt: 'Updated excerpt: still looking for a painter. <script>alert(1)</script>', status: 'passed', note: 'wipe' })] });
  assert.equal(again.ok, true);
  list = await call(db, '/api/nextdoor-leads');
  assert.equal(list.data.leads.length, 1);
  assert.equal(list.data.leads[0].status, 'reached_out');
  assert.equal(list.data.leads[0].note, 'Left a message on the post. Fixture.');
  assert.match(list.data.leads[0].excerpt, /Updated excerpt/);
  assert.equal(list.data.leads[0].post_url, 'https://nextdoor.com/p/FixturePost01');
  const undone = await call(db, '/api/nextdoor-leads/' + id + '/status', { method: 'POST', body: { status: 'new' } });
  assert.equal(undone.data.lead.status, 'new');
  const passed = await call(db, '/api/nextdoor-leads/' + id + '/status', { method: 'POST', body: { status: 'passed' } });
  assert.equal(passed.data.lead.status, 'passed');
  const bad = await importNextdoorLeads(db, { leads: [{ url: 'https://example.com/p/FixturePost01', excerpt: 'nope' }] });
  assert.equal(bad.ok, false);
  list = await call(db, '/api/nextdoor-leads?status=passed');
  assert.equal(list.data.leads.length, 1);
});

test('generated SQL preserves status the same way', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema/migrations/011_nextdoor_leads.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../schema/migrations/013_nextdoor_manual.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../schema/migrations/016_lead_sites.sql', import.meta.url), 'utf8'));
  const lead = normalizeLeadInput(post()).lead;
  db.exec(leadsToSql([lead]));
  db.prepare(`UPDATE nextdoor_leads SET status = 'reached_out', note = 'keep me' WHERE post_key = ?`).run(lead.post_key);
  const refreshed = { ...lead, excerpt: "O'Brien still needs a painter" };
  db.exec(leadsToSql([refreshed]));
  const row = db.prepare('SELECT status, note, excerpt, COUNT(*) AS n FROM nextdoor_leads').get();
  assert.equal(row.n, 1);
  assert.equal(row.status, 'reached_out');
  assert.equal(row.note, 'keep me');
  assert.match(row.excerpt, /O'Brien/);
});

test('nextdoor routes stay behind dashboard sign-in', async () => {
  assert.equal(isPublicPath('/api/nextdoor-leads'), false);
  assert.equal(isPublicPath('/nextdoor'), false);
  const denied = await call(boom, '/api/nextdoor-leads', { auth: true });
  assert.equal(denied.status, 401);
  assert.equal(denied.data.error, 'Sign in required');
  const dir = mkdtempSync(join(tmpdir(), 'nd-'));
  const json = join(dir, 'leads.json');
  const sql = join(dir, 'leads.sql');
  writeFileSync(json, JSON.stringify({ leads: [post()] }));
  const child = spawnSync(process.execPath, ['scripts/import-nextdoor-leads.mjs', json, '--sql-out', sql], { cwd: new URL('..', import.meta.url).pathname, encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  assert.match(readFileSync(sql, 'utf8'), /Fixture Neighbor/);
  assert.doesNotMatch(readFileSync(sql, 'utf8'), /status = 'passed'|CLOUDFLARE|api_token/i);
});

const manualUrl = 'https://www.nextdoor.com/p/ManualPost01?utm_source=share&ref=ios#sheet';

test('a pasted post is saved as new, and a link alone stays honest', async () => {
  const db = openTestDb();
  const clientsBefore = (await db.prepare('SELECT COUNT(*) AS n FROM clients').first()).n;
  const full = await call(db, '/api/nextdoor-leads', { method: 'POST', body: {
    url: manualUrl,
    description: 'Hallway wallpaper request. <script>alert(1)</script>',
    author_name: 'Fixture Neighbor',
    neighborhood: 'Example Hills',
    category: 'wallpaper',
    note: 'Saw this while browsing. Fixture.',
    status: 'passed',
    posted_at: '2020-01-01',
    city: 'Invented City',
    phone: '555-0100',
    email: 'person@example.com',
  } });
  assert.equal(full.status, 200);
  assert.equal(full.data.created, true);
  assert.equal(full.data.lead.status, 'new');
  assert.equal(full.data.lead.source, 'manual');
  assert.equal(full.data.lead.post_url, 'https://nextdoor.com/p/ManualPost01');
  assert.equal(full.data.lead.author_name, 'Fixture Neighbor');
  assert.equal(full.data.lead.neighborhood, 'Example Hills');
  assert.equal(full.data.lead.city, null);
  assert.equal(full.data.lead.posted_at, null);
  assert.equal(full.data.lead.category, 'wallpaper');
  assert.match(full.data.lead.excerpt, /Hallway wallpaper/);
  assert.match(full.data.lead.excerpt, /<script>/);
  assert.equal(full.data.lead.note, 'Saw this while browsing. Fixture.');
  const only = await call(db, '/api/nextdoor-leads', { method: 'POST', body: { url: 'https://nextdoor.com/post/LinkOnlyPost9' } });
  assert.equal(only.data.created, true);
  assert.equal(only.data.lead.excerpt, MANUAL_EXCERPT);
  assert.equal(only.data.lead.author_name, null);
  assert.equal(only.data.lead.posted_at, null);
  assert.equal(only.data.lead.note, null);
  assert.equal(only.data.lead.status, 'new');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM clients').first()).n, clientsBefore);
});

test('bad links are rejected and a duplicate keeps the review', async () => {
  const db = openTestDb();
  for (const url of [
    '',
    '   ',
    'javascript:alert(1)',
    'data:text/html,hi',
    'http://nextdoor.com/p/ManualPost01',
    'https://nextdoor.com.evil.example/p/ManualPost01',
    'https://evil.example/p/ManualPost01',
    'https://user' + ':pass@nextdoor.com/p/ManualPost01',
    'https://nextdoor.com/',
    'https://nextdoor.com/profile/someone',
    'https://nextdoor.com/neighborhood/example-hills',
    'https://ads.nextdoor.com/p/ManualPost01',
    'https://nextdoor.com/p/ManualPost01\n',
    'x'.repeat(2001),
  ]) {
    const bad = await call(db, '/api/nextdoor-leads', { method: 'POST', body: { url, description: 'nope' } });
    assert.notEqual(bad.status, 200, url);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM nextdoor_leads').first()).n, 0);
  }
  const huge = normalizeManualPost({ url: 'https://nextdoor.com/p/ManualPost01', description: 'y'.repeat(501) });
  assert.equal(huge.ok, false);
  assert.match(huge.error, /too long/);
  const first = await addManualNextdoorLead(db, { url: manualUrl, description: 'Keep this description', note: 'Keep this note', author_name: 'Typed Name', category: 'interior' });
  assert.equal(first.created, true);
  await call(db, '/api/nextdoor-leads/' + first.lead.id + '/status', { method: 'POST', body: { status: 'reached_out' } });
  const again = await call(db, '/api/nextdoor-leads', { method: 'POST', body: {
    url: 'https://nextdoor.com/p/ManualPost01?share=1',
    description: 'Replacement description',
    note: 'Replacement note',
    author_name: 'Other Name',
    status: 'passed',
  } });
  assert.equal(again.status, 200);
  assert.equal(again.data.already, true);
  assert.equal(again.data.created, false);
  assert.equal(again.data.lead.status, 'reached_out');
  assert.equal(again.data.lead.note, 'Keep this note');
  assert.equal(again.data.lead.excerpt, 'Keep this description');
  assert.equal(again.data.lead.author_name, 'Typed Name');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM nextdoor_leads').first()).n, 1);
  const flooring = await addManualNextdoorLead(db, { url: 'https://nextdoor.com/p/FloorOnlyPost1', description: 'LVP in the kitchen. Fixture.', category: 'flooring' });
  assert.equal(flooring.created, true);
  assert.equal(flooring.lead.category, 'flooring');
  assert.equal(flooring.lead.status, 'new');
  assert.equal(canonicalNextdoorPost('https://nextdoor.com/p/ManualPost01').post_key, canonicalNextdoorPost('https://WWW.Nextdoor.com/P/ManualPost01?x=1').post_key);
  assert.notEqual(canonicalNextdoorPost('https://nextdoor.com/p/manualpost01').post_key, 'p:ManualPost01');
});

test('a later scan keeps a typed description and can fill a link-only card', async () => {
  const db = openTestDb();
  const typed = await addManualNextdoorLead(db, { url: 'https://nextdoor.com/p/ManualPost01', description: 'Typed hallway note', author_name: 'Typed Name', category: 'wallpaper', note: 'Call tomorrow' });
  await call(db, '/api/nextdoor-leads/' + typed.lead.id + '/status', { method: 'POST', body: { status: 'passed' } });
  const scanned = await importNextdoorLeads(db, { leads: [post({
    url: 'https://nextdoor.com/p/ManualPost01?from=scan',
    excerpt: 'Scanner excerpt should not replace the typed note',
    author_name: 'Scan Name',
    city: 'Springfield',
    posted_at: '2026-11-08T15:04:00Z',
    category: 'exterior',
    match_reason: 'Asked for a painter',
    status: 'new',
    note: 'wipe',
  })] });
  assert.equal(scanned.ok, true);
  let row = await db.prepare(`SELECT * FROM nextdoor_leads WHERE post_key = 'p:ManualPost01'`).first();
  assert.equal(row.excerpt, 'Typed hallway note');
  assert.equal(row.author_name, 'Typed Name');
  assert.equal(row.city, 'Springfield');
  assert.equal(row.posted_at, '2026-11-08T15:04:00Z');
  assert.equal(row.category, 'wallpaper');
  assert.equal(row.match_reason, 'Asked for a painter');
  assert.equal(row.status, 'passed');
  assert.equal(row.note, 'Call tomorrow');
  assert.equal(row.source, 'manual');
  const bare = await addManualNextdoorLead(db, { url: 'https://nextdoor.com/p/LinkOnlyPost9', note: 'Just the link' });
  await importNextdoorLeads(db, { leads: [post({ url: 'https://nextdoor.com/p/LinkOnlyPost9?from=scan', excerpt: 'Real excerpt from the scan', author_name: 'Scan Neighbor', note: 'wipe' })] });
  row = await db.prepare(`SELECT * FROM nextdoor_leads WHERE post_key = 'p:LinkOnlyPost9'`).first();
  assert.equal(row.excerpt, 'Real excerpt from the scan');
  assert.equal(row.author_name, 'Scan Neighbor');
  assert.equal(row.note, 'Just the link');
  assert.equal(row.status, 'new');
  assert.equal(bare.lead.excerpt, MANUAL_EXCERPT);
  const sqlDb = new DatabaseSync(':memory:');
  sqlDb.exec(readFileSync(new URL('../schema/migrations/011_nextdoor_leads.sql', import.meta.url), 'utf8'));
  sqlDb.exec(readFileSync(new URL('../schema/migrations/013_nextdoor_manual.sql', import.meta.url), 'utf8'));
  sqlDb.exec(readFileSync(new URL('../schema/migrations/016_lead_sites.sql', import.meta.url), 'utf8'));
  sqlDb.prepare(`INSERT INTO nextdoor_leads (post_key, post_url, excerpt, note, status, source, excerpt_locked) VALUES ('p:ManualPost01', 'https://nextdoor.com/p/ManualPost01', 'Typed hallway note', 'Call tomorrow', 'passed', 'manual', 1)`).run();
  const lead = normalizeLeadInput(post({ url: 'https://nextdoor.com/p/ManualPost01?from=scan', excerpt: "O'Brien scan text" })).lead;
  sqlDb.exec(leadsToSql([lead]));
  const kept = sqlDb.prepare(`SELECT excerpt, note, status FROM nextdoor_leads WHERE post_key = 'p:ManualPost01'`).get();
  assert.equal(kept.excerpt, 'Typed hallway note');
  assert.equal(kept.note, 'Call tomorrow');
  assert.equal(kept.status, 'passed');
});

test('two saves of the same post cannot duplicate it, and sign-in still gates the route', async () => {
  const db = openTestDb();
  const url = 'https://nextdoor.com/p/RacePost0001';
  const [a, b] = await Promise.all([
    addManualNextdoorLead(db, { url, description: 'First click', note: 'First note' }),
    addManualNextdoorLead(db, { url: url + '?dup=1', description: 'Second click', note: 'Second note' }),
  ]);
  assert.equal(a.ok && b.ok, true);
  assert.equal(Number(a.created) + Number(b.created), 1);
  const rows = await db.prepare('SELECT excerpt, note, status FROM nextdoor_leads').all();
  assert.equal(rows.results.length, 1);
  assert.ok(['First click', 'Second click'].includes(rows.results[0].excerpt));
  assert.ok(['First note', 'Second note'].includes(rows.results[0].note));
  assert.equal(rows.results[0].status, 'new');
  const denied = await call(boom, '/api/nextdoor-leads', { method: 'POST', auth: true, body: { url } });
  assert.equal(denied.status, 401);
  assert.equal(denied.data.error, 'Sign in required');
  const foreign = await gate(
    new Request('https://pipeline.test/api/nextdoor-leads', { method: 'POST', headers: { origin: 'https://evil.example' } }),
    {},
    new URL('https://pipeline.test/api/nextdoor-leads'),
    { email: 'owner@example.com' },
  );
  assert.equal(foreign.status, 403);
  const same = await gate(
    new Request('https://pipeline.test/api/nextdoor-leads', { method: 'POST', headers: { origin: 'https://pipeline.test' } }),
    {},
    new URL('https://pipeline.test/api/nextdoor-leads'),
    { email: 'owner@example.com' },
  );
  assert.equal(same, null);
});

const cityListing = 'https://sampletown.craigslist.org/hnp/lbs/d/Sampletown-Painter-Needed/7788123456.html?lang=en#title';
const wwwListing = 'https://www.craigslist.org/view/d/sampletown-painter-needed/7788123456?utm_source=share';

test('Craigslist listings dedupe with Nextdoor rows left unchanged', async () => {
  const city = canonicalCraigslistPost(cityListing);
  const www = canonicalCraigslistPost(wwwListing);
  assert.equal(city.ok && www.ok, true);
  assert.equal(city.post_key, 'cl:7788123456');
  assert.equal(www.post_key, city.post_key);
  assert.equal(city.post_url, 'https://sampletown.craigslist.org/hnp/lbs/d/sampletown-painter-needed/7788123456.html');
  assert.equal(www.post_url, 'https://www.craigslist.org/view/d/sampletown-painter-needed/7788123456');
  for (const bad of [
    'https://sampletown.craigslist.org/search/jjj?query=painter',
    'https://www.craigslist.org/',
    'https://www.craigslist.org/view/d/slug-only',
    'https://craigslist.org.evil.example/view/d/painter/7788123456',
    'https://user' + ':pass@sampletown.craigslist.org/d/painter/7788123456.html',
    'http://sampletown.craigslist.org/d/painter/7788123456.html',
    'javascript:alert(1)',
  ]) assert.equal(canonicalCraigslistPost(bad).ok, false, bad);
  const db = openTestDb();
  const nd = await addManualNextdoorLead(db, { url: 'https://nextdoor.com/p/KeepNextdoor1', description: 'Keep this Nextdoor note', note: 'Nextdoor review' });
  await call(db, '/api/nextdoor-leads/' + nd.lead.id + '/status', { method: 'POST', body: { status: 'reached_out' } });
  const when = '2026-11-08T18:52:00-06:00';
  const imported = await importNextdoorLeads(db, { leads: [
    { url: cityListing, excerpt: 'Need a painter for two rooms. Fixture.', category: 'interior', posted_at: when, city: 'Sampletown' },
    { url: wwwListing, excerpt: 'Need a painter for two rooms. Fixture.', category: 'interior', posted_at: when },
  ] });
  assert.equal(imported.ok, true);
  const rows = await db.prepare('SELECT site, post_key, posted_at, status, note FROM nextdoor_leads ORDER BY id').all();
  assert.equal(rows.results.length, 2);
  assert.equal(rows.results[0].site, 'nextdoor');
  assert.equal(rows.results[0].status, 'reached_out');
  assert.equal(rows.results[0].note, 'Nextdoor review');
  assert.equal(rows.results[1].site, 'craigslist');
  assert.equal(rows.results[1].post_key, 'cl:7788123456');
  assert.equal(rows.results[1].posted_at, when);
  assert.equal(rows.results[1].status, 'new');
  const manual = await call(db, '/api/nextdoor-leads', { method: 'POST', body: { url: 'https://chicago.craigslist.org/chc/sks/d/chicago-lvp-floor/6677001122.html', category: 'flooring' } });
  assert.equal(manual.status, 200);
  assert.equal(manual.data.created, true);
  assert.equal(manual.data.lead.site, 'craigslist');
  assert.equal(manual.data.lead.excerpt, MANUAL_CRAIGSLIST_EXCERPT);
  assert.equal(manual.data.lead.posted_at, null);
  assert.equal(manual.data.lead.status, 'new');
  await call(db, '/api/nextdoor-leads/' + manual.data.lead.id + '/note', { method: 'PUT', body: { note: 'Craigslist note stays' } });
  await call(db, '/api/nextdoor-leads/' + manual.data.lead.id + '/status', { method: 'POST', body: { status: 'passed' } });
  const again = await importNextdoorLeads(db, { leads: [{ url: 'https://www.craigslist.org/view/d/chicago-lvp-floor/6677001122', excerpt: 'Scanner text should replace the generic line', category: 'flooring', posted_at: '2026-11-09', note: 'wipe', status: 'new' }] });
  assert.equal(again.ok, true);
  const kept = await db.prepare(`SELECT excerpt, note, status, posted_at, site FROM nextdoor_leads WHERE post_key = 'cl:6677001122'`).first();
  assert.equal(kept.excerpt, 'Scanner text should replace the generic line');
  assert.equal(kept.note, 'Craigslist note stays');
  assert.equal(kept.status, 'passed');
  assert.equal(kept.posted_at, '2026-11-09');
  assert.equal(kept.site, 'craigslist');
  const typed = await addManualNextdoorLead(db, { url: 'https://www.craigslist.org/view/d/keep-my-words/6677001122', description: 'My Craigslist description' });
  assert.equal(typed.already, true);
  assert.equal((await db.prepare(`SELECT excerpt, note FROM nextdoor_leads WHERE post_key = 'cl:6677001122'`).first()).excerpt, 'Scanner text should replace the generic line');
  const locked = await addManualNextdoorLead(db, { url: 'https://seattle.craigslist.org/see/hss/d/seattle-handyman/5566007788.html', description: 'Typed handyman request', category: 'handyman' });
  await importNextdoorLeads(db, { leads: [{ url: 'https://seattle.craigslist.org/see/hss/d/seattle-handyman/5566007788.html', excerpt: 'Do not replace typed text', category: 'handyman', note: 'wipe' }] });
  const typedRow = await db.prepare(`SELECT excerpt, note, status, category FROM nextdoor_leads WHERE post_key = 'cl:5566007788'`).first();
  assert.equal(typedRow.excerpt, 'Typed handyman request');
  assert.equal(typedRow.category, 'handyman');
  assert.equal(typedRow.status, 'new');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM clients').first()).n, 0);
  assert.equal(normalizeManualPost({ url: 'https://example.com/view/d/nope/7788123456' }).ok, false);
});
