import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/index.js';
import { importNextdoorLeads } from '../src/nextdoor.js';
import {
  chicagoDate, chicagoDayOf, inChicagoMonth, partnerEventIsOutreach, summarizeOutreach, utcSqlForChicagoNoon,
} from '../src/outreach.js';
import { outreachCardHtml } from '../public/outreach-ui.js';
import { openTestDb } from './d1mem.js';

function envFor(db) {
  return {
    DB: db,
    AUTH_ENABLED: 'false',
    ALLOWED_EMAILS: 'owner@example.com',
    APP_TITLE: 'Acme Painting',
    ASSETS: { async fetch() { return new Response('ok'); } },
  };
}

async function call(db, path, { method = 'GET', body, auth = false } = {}) {
  const res = await worker.fetch(new Request('https://pipeline.test' + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  }), auth ? { ...envFor(db), AUTH_ENABLED: 'true' } : envFor(db));
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

const NOW = new Date('2026-11-10T18:00:00Z'); // noon CST, after the November fallback
const byKey = (summary, key) => summary.sources.find((row) => row.key === key);

test('Chicago day and month follow Central Time across DST', () => {
  assert.equal(chicagoDayOf('2026-03-01 05:59:59'), '2026-02-28');
  assert.equal(chicagoDayOf('2026-03-01 06:00:00'), '2026-03-01');
  assert.equal(chicagoDayOf('2026-03-08 05:59:59'), '2026-03-07');
  assert.equal(chicagoDayOf('2026-03-08 06:00:00'), '2026-03-08');
  assert.equal(chicagoDayOf('2026-03-09 04:59:59'), '2026-03-08');
  assert.equal(chicagoDayOf('2026-03-09 05:00:00'), '2026-03-09');
  assert.equal(chicagoDayOf('2026-04-01 04:59:59'), '2026-03-31');
  assert.equal(chicagoDayOf('2026-04-01 05:00:00'), '2026-04-01');
  assert.equal(inChicagoMonth('2026-03-01 05:59:59', '2026-02'), true);
  assert.equal(inChicagoMonth('2026-03-01 06:00:00', '2026-03'), true);
  assert.equal(inChicagoMonth('2026-04-01 04:59:59', '2026-03'), true);
  assert.equal(inChicagoMonth('2026-04-01 05:00:00', '2026-04'), true);

  assert.equal(chicagoDayOf('2026-11-01 04:59:59'), '2026-10-31');
  assert.equal(chicagoDayOf('2026-11-01 05:00:00'), '2026-11-01');
  assert.equal(chicagoDayOf('2026-11-02 05:59:59'), '2026-11-01');
  assert.equal(chicagoDayOf('2026-11-02 06:00:00'), '2026-11-02');
  assert.equal(chicagoDayOf('2026-12-01 05:59:59'), '2026-11-30');
  assert.equal(chicagoDayOf('2026-12-01 06:00:00'), '2026-12-01');
  assert.equal(inChicagoMonth('2026-11-01 04:59:59', '2026-10'), true);
  assert.equal(inChicagoMonth('2026-11-01 05:00:00', '2026-11'), true);
  assert.equal(inChicagoMonth('2026-12-01 05:59:59', '2026-11'), true);
  assert.equal(inChicagoMonth('2026-12-01 06:00:00', '2026-12'), true);

  assert.equal(chicagoDayOf('2026-11-10'), '2026-11-10');
  assert.equal(chicagoDayOf('2026-02-31'), null);
  const noon = utcSqlForChicagoNoon('2026-11-10');
  assert.equal(chicagoDayOf(noon), '2026-11-10');
  const springNoon = utcSqlForChicagoNoon('2026-03-08');
  assert.equal(chicagoDayOf(springNoon), '2026-03-08');
  const fallNoon = utcSqlForChicagoNoon('2026-11-01');
  assert.equal(chicagoDayOf(fallNoon), '2026-11-01');
});

test('counts are distinct records inside the Chicago day and month', () => {
  const summary = summarizeOutreach({
    now: NOW,
    leads: [
      { id: 1, site: 'nextdoor', status: 'reached_out', reached_out_at: '2026-11-10 15:00:00', client_id: 9 },
      { id: 2, site: 'nextdoor', status: 'passed', reached_out_at: null, client_id: null },
      { id: 3, site: 'craigslist', status: 'reached_out', reached_out_at: '2026-11-02 18:00:00', client_id: null },
      { id: 4, site: 'nextdoor', status: 'reached_out', reached_out_at: null, status_changed_at: null, client_id: 4 },
      { id: 5, site: 'nextdoor', status: 'reached_out', reached_out_at: null, status_changed_at: '2026-11-10 20:00:00', client_id: null },
      { id: 6, site: 'nextdoor', status: 'passed', reached_out_at: null, status_changed_at: '2026-11-10 20:00:00', client_id: 6 },
      { id: 7, site: 'nextdoor', status: 'new', reached_out_at: null, client_id: 7 },
      { id: 8, site: 'craigslist', status: 'new', reached_out_at: null, client_id: null },
    ],
    events: [
      { kind: 'nextdoor', record_id: 1, occurred_at: '2026-11-10 15:00:00' },
      { kind: 'nextdoor', record_id: 1, occurred_at: '2026-11-10 22:00:00' },
      { kind: 'nextdoor', record_id: 2, occurred_at: '2026-10-15 18:00:00' },
      { kind: 'craigslist', record_id: 3, occurred_at: '2026-11-02 18:00:00' },
      { kind: 'craigslist', record_id: 8, occurred_at: '2026-11-10 05:30:00' },
    ],
    builders: [
      { id: 1, status: 'contacted', last_contacted_at: '2026-11-10', reached_out_at: '2026-11-10 16:00:00', client_id: 3 },
      { id: 2, status: 'meeting', last_contacted_at: '2026-11-03', reached_out_at: null, client_id: null },
      { id: 3, status: 'contacted', last_contacted_at: null, reached_out_at: null, client_id: 8 },
      { id: 4, status: 'target', last_contacted_at: null, reached_out_at: null, client_id: 1 },
    ],
    partnerEvents: [
      { partner_id: 1, kind: 'call', body: 'Called about a listing', source: 'manual', occurred_at: '2026-11-10 15:00:00' },
      { partner_id: 1, kind: 'email', body: 'Email copied: hello', source: 'auto', occurred_at: '2026-11-10 16:00:00' },
      { partner_id: 2, kind: 'email', body: 'Mailbox, outgoing (invoice): November note', source: 'inbox', occurred_at: '2026-11-04 18:00:00' },
      { partner_id: 3, kind: 'email', body: 'Mailbox, received (partner relationship): thanks', source: 'inbox', occurred_at: '2026-11-10 15:00:00' },
      { partner_id: 4, kind: 'system', body: 'Referred client: Fixture', source: 'manual', occurred_at: '2026-11-10 15:00:00' },
      { partner_id: 5, kind: 'note', body: 'Birthday in March', source: 'manual', occurred_at: '2026-11-10 15:00:00' },
      { partner_id: 2, kind: 'email', body: 'Email received: hello', source: 'inbox', occurred_at: '2026-11-10 17:00:00' },
    ],
    referredPartnerIds: [1, 3, 4],
  });
  assert.equal(summary.today, '2026-11-10');
  assert.equal(summary.month, '2026-11');
  const nd = byKey(summary, 'nextdoor');
  const cl = byKey(summary, 'craigslist');
  const builders = byKey(summary, 'builders');
  const partners = byKey(summary, 'partners');
  assert.equal(nd.today, 2);
  assert.equal(nd.month, 2);
  assert.equal(nd.converted, 2);
  assert.equal(nd.undated, 1);
  assert.equal(cl.today, 0);
  assert.equal(cl.month, 2);
  assert.equal(cl.converted, 0);
  assert.equal(builders.today, 1);
  assert.equal(builders.month, 2);
  assert.equal(builders.converted, 2);
  assert.equal(builders.undated, 1);
  assert.equal(partners.today, 1);
  assert.equal(partners.month, 2);
  assert.equal(partners.converted, 1);
  assert.equal(summary.today_total, 4);
  assert.equal(summary.month_total, 8);
  assert.equal(summary.converted_total, 5);
  assert.equal(partnerEventIsOutreach({ kind: 'email', body: 'Mailbox, received (quote): hi' }), false);
  assert.equal(partnerEventIsOutreach({ kind: 'email', body: 'Email sent: hello' }), true);
  assert.equal(nd.href, '#nextdoor/reached_out/nextdoor');
  assert.equal(cl.href, '#nextdoor/reached_out/craigslist');
  assert.equal(builders.href, '#builders/contacted');
  assert.equal(partners.href, '#partners');
});

test('a November outreach just before midnight Central stays in November', () => {
  const summary = summarizeOutreach({
    now: new Date('2026-12-01T05:30:00Z'),
    leads: [{ id: 1, site: 'nextdoor', status: 'passed', reached_out_at: '2026-12-01 05:30:00' }],
    events: [{ kind: 'nextdoor', record_id: 1, occurred_at: '2026-12-01 05:30:00' }],
  });
  assert.equal(summary.today, '2026-11-30');
  assert.equal(byKey(summary, 'nextdoor').today, 1);
  assert.equal(byKey(summary, 'nextdoor').month, 1);
  assert.equal(summary.month, '2026-11');
  const next = summarizeOutreach({
    now: new Date('2026-12-01T06:30:00Z'),
    leads: [{ id: 1, site: 'nextdoor', status: 'reached_out', reached_out_at: '2026-12-01 05:30:00' }],
    events: [{ kind: 'nextdoor', record_id: 1, occurred_at: '2026-12-01 05:30:00' }],
  });
  assert.equal(next.today, '2026-12-01');
  assert.equal(byKey(next, 'nextdoor').today, 0);
  assert.equal(byKey(next, 'nextdoor').month, 0);
  assert.equal(byKey(next, 'nextdoor').converted, 0);
});

test('migration 019 is additive and the card links each source', () => {
  const sql = readFileSync(new URL('../schema/migrations/019_outreach.sql', import.meta.url), 'utf8');
  const rollback = readFileSync(new URL('../schema/rollback/019_outreach.sql', import.meta.url), 'utf8');
  const statements = sql.replace(/--[^\n]*/g, '');
  assert.doesNotMatch(statements, /\bUPDATE\b/i);
  assert.doesNotMatch(statements, /\bDELETE\b/i);
  assert.match(sql, /reached_out_at/);
  assert.match(sql, /outreach_events/);
  assert.match(rollback, /DROP TABLE IF EXISTS outreach_events/);
  assert.match(rollback, /DROP COLUMN reached_out_at/);
  const html = outreachCardHtml({
    ready: true,
    month_label: 'November',
    today_total: 4,
    month_total: 8,
    converted_total: 3,
    undated: { nextdoor: 2, craigslist: 0, builders: 1, partners: 0 },
    sources: [
      { key: 'nextdoor', label: 'Nextdoor', href: '#nextdoor/reached_out/nextdoor', today: 1, month: 3, converted: 1 },
      { key: 'craigslist', label: 'Craigslist', href: '#nextdoor/reached_out/craigslist', today: 1, month: 2, converted: 0 },
      { key: 'builders', label: 'Builders', href: '#builders/contacted', today: 1, month: 2, converted: 1 },
      { key: 'partners', label: 'Referral partners', href: '#partners', today: 1, month: 1, converted: 1 },
    ],
  }, (value) => String(value ?? ''));
  assert.match(html, /Outreach/);
  assert.match(html, /href="#nextdoor\/reached_out\/nextdoor"/);
  assert.match(html, /href="#nextdoor\/reached_out\/craigslist"/);
  assert.match(html, /href="#builders\/contacted"/);
  assert.match(html, /href="#partners"/);
  assert.match(html, /3 older reach-outs/);
  assert.match(html, />4</);
});

test('saving a reach-out keeps the time, and a client link does not change the review', async () => {
  const db = openTestDb();
  const denied = await call(db, '/api/today/dashboard', { auth: true });
  assert.equal(denied.status, 401);
  const post = {
    url: 'https://nextdoor.com/p/OutreachPost01',
    author_name: 'Fixture Neighbor',
    neighborhood: 'Example Hills',
    excerpt: 'Looking for a painter. Fixture only.',
    category: 'interior',
  };
  const imported = await importNextdoorLeads(db, { leads: [post] });
  assert.equal(imported.ok, true);
  await db.prepare(`UPDATE nextdoor_leads SET source = 'manual', note = 'Keep this note', excerpt_locked = 1 WHERE post_key = 'p:OutreachPost01'`).run();
  let list = await call(db, '/api/nextdoor-leads');
  const id = list.data.leads[0].id;
  const marked = await call(db, '/api/nextdoor-leads/' + id + '/status', { method: 'POST', body: { status: 'reached_out' } });
  assert.equal(marked.data.lead.status, 'reached_out');
  assert.ok(marked.data.lead.reached_out_at);
  const again = await call(db, '/api/nextdoor-leads/' + id + '/status', { method: 'POST', body: { status: 'reached_out' } });
  assert.equal(again.data.lead.reached_out_at, marked.data.lead.reached_out_at);
  const passed = await call(db, '/api/nextdoor-leads/' + id + '/status', { method: 'POST', body: { status: 'passed' } });
  assert.equal(passed.data.lead.status, 'passed');
  assert.equal(passed.data.lead.reached_out_at, marked.data.lead.reached_out_at);
  assert.equal(passed.data.lead.note, 'Keep this note');
  const relink = await call(db, '/api/nextdoor-leads/' + id + '/status', { method: 'POST', body: { status: 'reached_out' } });
  assert.equal(relink.data.lead.reached_out_at, marked.data.lead.reached_out_at);
  const created = await call(db, '/api/nextdoor-leads/' + id + '/client', { method: 'POST', body: { name: 'Fixture Client', source: 'Nextdoor', city: 'Springfield' } });
  assert.equal(created.status, 200);
  assert.equal(created.data.lead.status, 'reached_out');
  assert.equal(created.data.lead.note, 'Keep this note');
  assert.equal(created.data.lead.source, 'manual');
  assert.equal(created.data.client.name, 'Fixture Client');
  const fixtureClientId = created.data.client.id;
  const picked = await call(db, '/api/clients', { method: 'POST', body: { name: 'Existing Fixture' } });
  const linked = await call(db, '/api/nextdoor-leads/' + id + '/client', { method: 'POST', body: { client_id: picked.data.client.id } });
  assert.equal(linked.data.lead.client_id, picked.data.client.id);
  assert.equal(linked.data.lead.note, 'Keep this note');
  assert.equal(linked.data.lead.status, 'reached_out');
  const cleared = await call(db, '/api/nextdoor-leads/' + id + '/client', { method: 'POST', body: { clear: true } });
  assert.equal(cleared.data.lead.client_id, null);
  assert.equal(cleared.data.lead.status, 'reached_out');
  await call(db, '/api/nextdoor-leads/' + id + '/client', { method: 'POST', body: { client_id: picked.data.client.id } });
  const removed = await call(db, '/api/clients/' + picked.data.client.id, { method: 'DELETE' });
  assert.equal(removed.status, 200);
  list = await call(db, '/api/nextdoor-leads');
  const afterDelete = list.data.leads.find((lead) => lead.id === id);
  assert.equal(afterDelete.client_id, null);
  assert.equal(afterDelete.note, 'Keep this note');
  assert.equal(afterDelete.source, 'manual');
  const reimported = await importNextdoorLeads(db, { leads: [{ ...post, excerpt: 'Updated excerpt', status: 'new', note: 'wipe' }] });
  assert.equal(reimported.ok, true);
  list = await call(db, '/api/nextdoor-leads');
  const kept = list.data.leads.find((lead) => lead.id === id);
  assert.equal(kept.status, 'reached_out');
  assert.equal(kept.note, 'Keep this note');
  assert.equal(kept.source, 'manual');
  assert.equal(kept.reached_out_at, marked.data.lead.reached_out_at);
  assert.match(kept.excerpt, /Looking for a painter/);
  await call(db, '/api/nextdoor-leads/' + id + '/client', { method: 'POST', body: { client_id: fixtureClientId } });

  await db.prepare(`INSERT INTO nextdoor_leads (post_key, post_url, excerpt, site, status, source, note) VALUES ('p:UndatedPost01', 'https://nextdoor.com/p/UndatedPost01', 'No time saved', 'nextdoor', 'reached_out', 'manual', 'leave me')`).run();
  const craig = await importNextdoorLeads(db, { leads: [{
    url: 'https://sampletown.craigslist.org/hnp/lbs/d/sampletown-painter-needed/7788123999.html',
    excerpt: 'Craigslist fixture painter',
    category: 'interior',
    site: 'craigslist',
  }] });
  assert.equal(craig.ok, true);
  const craigRow = (await call(db, '/api/nextdoor-leads')).data.leads.find((lead) => lead.site === 'craigslist');
  await call(db, '/api/nextdoor-leads/' + craigRow.id + '/status', { method: 'POST', body: { status: 'reached_out' } });

  const builder = await call(db, '/api/builders', { method: 'POST', body: { company: 'Outreach Homes', office_city: 'Elmwood', contact_name: 'Pat Fixture', email: 'pat@outreachhomes.example' } });
  const builderId = builder.data.builder.id;
  const contacted = await call(db, '/api/builders/' + builderId + '/status', { method: 'POST', body: { status: 'contacted' } });
  assert.equal(contacted.data.builder.status, 'contacted');
  assert.ok(contacted.data.builder.reached_out_at);
  assert.equal(contacted.data.builder.notes, null);
  const builderClient = await call(db, '/api/builders/' + builderId + '/client', { method: 'POST', body: { name: 'Builder Fixture Client', phone: '(555) 010-0101', email: 'pat@outreachhomes.example', city: 'Elmwood' } });
  assert.equal(builderClient.data.builder.status, 'contacted');
  assert.equal(builderClient.data.builder.client_name, 'Builder Fixture Client');
  await db.prepare(`INSERT INTO builders (company, dedupe_key, status, notes) VALUES ('Old Homes', 'name:old homes|elmwood', 'contacted', 'Keep builder note')`).run();

  const partner = await call(db, '/api/partners', { method: 'POST', body: { name: 'Fixture Realtor', type: 'realtor' } });
  const partnerId = partner.data.partner.id;
  await call(db, '/api/partners/' + partnerId + '/events', { method: 'POST', body: { kind: 'call', body: 'Called the office' } });
  await call(db, '/api/partners/' + partnerId + '/events', { method: 'POST', body: { kind: 'note', body: 'Not a reach-out' } });
  const quiet = await call(db, '/api/partners', { method: 'POST', body: { name: 'Quiet Partner', type: 'other' } });
  await call(db, '/api/clients', { method: 'POST', body: { name: 'Referred Fixture', referred_by_partner_id: partnerId } });
  await call(db, '/api/clients', { method: 'POST', body: { name: 'Unreached Referral', referred_by_partner_id: quiet.data.partner.id } });
  await db.prepare(`INSERT INTO partner_events (partner_id, kind, body, source, occurred_at) VALUES (?, 'email', 'Mailbox, received (partner relationship): thanks', 'inbox', datetime('now'))`).bind(quiet.data.partner.id).run();

  await db.prepare(`INSERT INTO settings (key, value) VALUES ('weather_cache', ?)`).bind(JSON.stringify({
    key: '39.78,-89.65', at: Date.now(), data: [{ date: chicagoDate(), high: 55, low: 40, rain: 10, code: 1 }],
  })).run();
  const dash = await call(db, '/api/today/dashboard');
  assert.equal(dash.status, 200);
  const outreach = dash.data.outreach;
  assert.equal(outreach.ready, true);
  assert.equal(outreach.timezone, 'America/Chicago');
  assert.equal(outreach.today, chicagoDate());
  const liveNd = byKey(outreach, 'nextdoor');
  const liveCl = byKey(outreach, 'craigslist');
  const liveB = byKey(outreach, 'builders');
  const liveP = byKey(outreach, 'partners');
  assert.equal(liveNd.today, 1);
  assert.equal(liveNd.converted, 1);
  assert.equal(liveNd.undated, 1);
  assert.equal(liveCl.today, 1);
  assert.equal(liveB.today, 1);
  assert.equal(liveB.converted, 1);
  assert.equal(liveB.undated, 1);
  assert.equal(liveP.today, 1);
  assert.equal(liveP.converted, 1);
  assert.equal(outreach.today_total, liveNd.today + liveCl.today + liveB.today + liveP.today);
  const oldNote = await db.prepare(`SELECT notes, status FROM builders WHERE dedupe_key = 'name:old homes|elmwood'`).first();
  assert.equal(oldNote.notes, 'Keep builder note');
  assert.equal(oldNote.status, 'contacted');
});
