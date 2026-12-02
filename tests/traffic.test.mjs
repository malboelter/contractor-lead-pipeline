import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { buildTraffic, classifySource, windowFor, emptyBuckets, shapeRum, shapeZone, formsSection, trafficApi, _clearTrafficCache, SITE_HOSTS } from '../src/traffic.js';
import { trafficHtml, countryName, bucketLabel, fullLabel, chart, seriesTable } from '../public/traffic-ui.js';
import { openTestDb } from './d1mem.js';

const NOW = Date.parse('2026-11-16T23:30:00Z'); // 5:30 PM CT
const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ctx = { h, fmtDT: (s) => s, emptyState: (i, t, x) => `<div class="empty-state"><b>${t}</b><p>${x}</p></div>`, icon: () => '' };

test('referrer hosts group into friendly sources', () => {
  assert.equal(classifySource(''), 'Direct / unknown');
  assert.equal(classifySource('www.google.com'), 'Google');
  assert.equal(classifySource('google.co.uk'), 'Google');
  assert.equal(classifySource('com.google.android.gm'), 'Gmail');
  assert.equal(classifySource('l.facebook.com'), 'Facebook');
  assert.equal(classifySource('m.facebook.com'), 'Facebook');
  assert.equal(classifySource('nextdoor.com'), 'Nextdoor');
  assert.equal(classifySource('sampletown.craigslist.org'), 'Craigslist');
  assert.equal(classifySource('com.twitter.android'), 'X (Twitter)');
  assert.equal(classifySource('pipeline.example.com'), 'Your pipeline dashboard');
  assert.equal(classifySource('example.com'), 'Your own site');
  assert.equal(classifySource('notgoogle.example'), 'notgoogle.example');
  assert.equal(classifySource('google.com.evil.example'), 'google.com.evil.example');
});

test('windows and buckets: 24h hourly, 7d/30d by Central-Time day', () => {
  const w24 = windowFor('24h', NOW);
  assert.equal(w24.hours, 24);
  assert.equal(emptyBuckets(w24).length, 25, '24 hours across 25 partial clock hours');
  const w7 = windowFor('7d', NOW);
  const b7 = emptyBuckets(w7);
  assert.equal(b7[0], '2026-11-09'); assert.equal(b7[b7.length - 1], '2026-11-16');
  assert.equal(windowFor('bogus', NOW).range, '7d');
  assert.equal(emptyBuckets(windowFor('30d', NOW)).length, 31);
});

test('RUM groups are shaped, sources merged and evening UTC hours land on the Central day', () => {
  const win = windowFor('7d', NOW);
  const g = (count, visits, dims) => ({ count, sum: { visits }, dimensions: dims });
  const out = shapeRum({
    totals: [{ count: 12, sum: { visits: 9 }, avg: { sampleInterval: 1 } }],
    internal: [{ count: 3 }],
    series: [g(5, 4, { datetimeHour: '2026-11-16T03:00:00Z' }), g(7, 5, { datetimeHour: '2026-11-16T15:00:00Z' })],
    pages: [g(10, 8, { requestPath: '/' })],
    refs: [g(6, 6, { refererHost: '' }), g(2, 2, { refererHost: 'www.google.com' }), g(1, 1, { refererHost: 'google.com' }), g(3, 0, { refererHost: 'example.com' })],
    countries: [g(12, 9, { countryName: 'US' })], devices: [], browsers: [], os: [],
  }, win);
  assert.deepEqual(out.totals, { pageviews: 12, visits: 9 });
  assert.equal(out.series.find((b) => b.t === '2026-11-15').pageviews, 5); // 9 PM CT Nov 15
  assert.equal(out.series.find((b) => b.t === '2026-11-16').pageviews, 7);
  assert.deepEqual(out.sources.find((s) => s.source === 'Google'), { source: 'Google', pageviews: 3, visits: 3 });
  assert.equal(out.referrers.length, 3, 'empty referrer is not listed as a site');
});

test('zone groups total up countries and crawler classes', () => {
  const z = shapeZone([
    { dimensions: { t: '2026-11-15' }, sum: { requests: 100, pageViews: 20, cachedRequests: 50, threats: 0, countryMap: [{ clientCountryName: 'US', requests: 90 }, { clientCountryName: 'DE', requests: 10 }], ipClassMap: [{ ipType: 'clean', requests: 80 }, { ipType: 'searchEngine', requests: 20 }] }, uniq: { uniques: 7 } },
    { dimensions: { t: '2026-11-16' }, sum: { requests: 50, pageViews: 5, cachedRequests: 10, threats: 0, countryMap: [{ clientCountryName: 'US', requests: 50 }], ipClassMap: [] }, uniq: { uniques: 3 } },
  ], windowFor('7d', NOW));
  assert.equal(z.totals.requests, 150); assert.equal(z.totals.uniques_sum, 10);
  assert.deepEqual(z.countries[0], { code: 'US', requests: 140 });
});

test('website form submissions are counted from D1 only within the window', async () => {
  const db = openTestDb();
  await db.prepare(`INSERT INTO clients (name, source, stage, created_at) VALUES ('Web One', 'Website', 'potential', '2026-11-16 18:00:00'), ('Web Old', 'Website', 'potential', '2026-10-01 12:00:00'), ('Manual', 'Referral', 'potential', '2026-11-16 18:00:00')`).run();
  const f = await formsSection(db, windowFor('7d', NOW));
  assert.equal(f.total, 1); assert.equal(f.recent[0].name, 'Web One');
  assert.equal(f.series.find((b) => b.t === '2026-11-16').submissions, 1);
});

test('without a token: no Cloudflare call, honest setup state, forms still shown', async () => {
  let called = 0;
  const db = openTestDb();
  const d = await buildTraffic({ DB: db }, '7d', { now: NOW, fetchImpl: async () => { called++; return new Response('{}'); } });
  assert.equal(called, 0);
  assert.equal(d.configured, false); assert.equal(d.rum.ok, false); assert.equal(d.zone.ok, false); assert.equal(d.forms.ok, true);
  const html = trafficHtml(d, ctx);
  assert.match(html, /Connect Cloudflare analytics/);
  assert.match(html, /Account Analytics · Read/);
  assert.doesNotMatch(html, /Page views<\/div><div class="v">\d/);
});

test('token is sent only to the Cloudflare GraphQL API, filters to the public site, and is never returned', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, auth: init.headers.authorization, body: JSON.parse(init.body) });
    const q = JSON.parse(init.body).query;
    if (q.includes('zones')) return new Response(JSON.stringify({ data: null, errors: [{ message: "Actor 'com.cloudflare.api.token.abc123' does not have permission", extensions: { code: 'authz' } }] }));
    const gr = (c, v, d) => ({ count: c, sum: { visits: v }, avg: { sampleInterval: 1 }, dimensions: d });
    return new Response(JSON.stringify({ data: { viewer: { accounts: [{ totals: [gr(4, 3)], internal: [], series: [gr(4, 3, { datetimeHour: '2026-11-16T20:00:00Z' })], pages: [gr(4, 3, { requestPath: '/painting/' })], refs: [gr(4, 3, { refererHost: 'nextdoor.com' })], countries: [gr(4, 3, { countryName: 'US' })], devices: [gr(4, 3, { deviceType: 'mobile' })], browsers: [gr(4, 3, { userAgentBrowser: 'MobileSafari' })], os: [] }] } } }));
  };
  const d = await buildTraffic({ DB: openTestDb(), CF_ANALYTICS_TOKEN: 'sekret-token-value' }, '24h', { now: NOW, fetchImpl });
  assert.ok(seen.every((s) => s.url === 'https://api.cloudflare.com/client/v4/graphql' && s.auth === 'Bearer sekret-token-value'));
  const rumCall = seen.find((s) => s.body.query.includes('rumPageloadEventsAdaptiveGroups'));
  assert.deepEqual(rumCall.body.variables.f.AND[0].requestHost_in, SITE_HOSTS);
  assert.ok(rumCall.body.variables.f.AND[0].userAgentBrowser_notin.includes('ChromeHeadless'));
  assert.equal(rumCall.body.variables.f.AND[1].refererHost_neq, 'pipeline.example.com');
  const text = JSON.stringify(d);
  assert.doesNotMatch(text, /sekret-token-value/);
  assert.doesNotMatch(text, /abc123/);
  assert.equal(d.rum.ok, true); assert.equal(d.rum.sources[0].source, 'Nextdoor');
  assert.equal(d.zone.ok, false); assert.equal(d.zone.needs_permission, true);
  const html = trafficHtml(d, ctx);
  assert.match(html, /Nextdoor/); assert.match(html, /United States/); assert.match(html, /Zone · Analytics · Read/);
});

test('/api/traffic requires sign-in and only answers GET', async () => {
  const env = { DB: openTestDb(), AUTH_ENABLED: 'true', ALLOWED_EMAILS: 'owner@example.com', ASSETS: { async fetch() { return new Response('ok'); } } };
  const res = await worker.fetch(new Request('https://pipeline.test/api/traffic?range=7d'), env);
  assert.ok([401, 302, 303].includes(res.status), 'status ' + res.status);
  _clearTrafficCache();
  const post = await trafficApi(new Request('https://x/api/traffic', { method: 'POST' }), { DB: openTestDb() }, new URL('https://x/api/traffic'), '/api/traffic');
  assert.equal(post.status, 405);
  const ok = await worker.fetch(new Request('https://pipeline.test/api/traffic?range=30d'), { ...env, AUTH_ENABLED: 'false' });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.range, '30d'); assert.equal(body.configured, false);
});

test('UI helpers', () => {
  assert.equal(countryName('US'), 'United States');
  assert.equal(countryName(''), 'Unknown');
  assert.equal(bucketLabel('2026-11-16', '7d'), 'Nov 16');
  assert.match(bucketLabel('2026-11-16T23:00:00Z', '24h'), /5 PM/);
});

test('visits chart shows value labels, tooltips and a newest-first per-day table', () => {
  const series = [{ t: '2026-11-14', visits: 3, pageviews: 5 }, { t: '2026-11-15', visits: 1234, pageviews: 1500 }, { t: '2026-11-16', visits: 0, pageviews: 0 }];
  const c = chart(h, series, '7d', [['visits', 'Visits'], ['pageviews', 'Page views']], { labels: true });
  assert.match(c, /<em class="k0">1,234<\/em>/);
  assert.match(c, /<em class="k1">1,500<\/em>/);
  assert.match(c, /data-tip="Sun, Nov 15\|Visits: 1,234\|Page views: 1,500"/);
  assert.equal((c.match(/class="tr-col"/g) || []).length, 3);
  assert.doesNotMatch(chart(h, series, '7d', [['visits', 'Visits']]), /<em /, 'labels are opt-in');
  const t = seriesTable(h, series, '7d', [['visits', 'Visits'], ['pageviews', 'Page views']]);
  const order = [...t.matchAll(/<td>(\w{3}, Nov \d+)[^<]*<\/td>/g)].map((m) => m[1]);
  assert.deepEqual(order, ['Mon, Nov 16', 'Sun, Nov 15', 'Sat, Nov 14']);
  assert.match(t, /Mon, Nov 16 \(so far\)/); assert.match(t, /Sat, Nov 14 \(partial day\)/);
  assert.match(t, /<td>Total<\/td><td>1,237<\/td><td>1,505<\/td>/);
  assert.match(seriesTable(h, [{ t: '2026-11-16T23:00:00Z', visits: 1, pageviews: 2 }], '24h', [['visits', 'Visits']]), /<th>Hour<\/th>.*Mon, Nov 16 · 5 PM<\/td>/s);
  assert.equal(fullLabel('2026-11-16', '7d'), 'Mon, Nov 16');
  assert.equal(seriesTable(h, [], '7d', []), '');
});

test('traffic page renders the per-day table under the chart when there is data', async () => {
  const fetchImpl = async (url, init) => {
    const q = JSON.parse(init.body).query;
    if (q.includes('zones')) return new Response(JSON.stringify({ data: { viewer: { zones: [{ g: [] }] } } }));
    const gr = (c, v, d) => ({ count: c, sum: { visits: v }, avg: { sampleInterval: 1 }, dimensions: d });
    return new Response(JSON.stringify({ data: { viewer: { accounts: [{ totals: [gr(9, 6)], internal: [], series: [gr(4, 3, { datetimeHour: '2026-11-15T20:00:00Z' }), gr(5, 3, { datetimeHour: '2026-11-16T20:00:00Z' })], pages: [], refs: [], countries: [], devices: [], browsers: [], os: [] }] } } }));
  };
  const d = await buildTraffic({ DB: openTestDb(), CF_ANALYTICS_TOKEN: 'x' }, '7d', { now: NOW, fetchImpl });
  const html = trafficHtml(d, ctx);
  assert.match(html, /Visits and page views by day/);
  assert.match(html, /class="tr-table"/);
  assert.match(html, /<td>Mon, Nov 16 \(so far\)<\/td><td>3<\/td><td>5<\/td>/);
  assert.match(html, /<td>Sun, Nov 15<\/td><td>3<\/td><td>4<\/td>/);
});
