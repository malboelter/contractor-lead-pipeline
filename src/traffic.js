/** Website Traffic tab, server side. Reads Cloudflare analytics for your public website with a
 * read-only Analytics token kept as the Worker secret CF_ANALYTICS_TOKEN. The token never leaves the Worker.
 * Config vars: SITE_HOSTS (comma list, e.g. "example.com,www.example.com"), DASHBOARD_HOST (e.g. "pipeline.example.com"),
 * TRAFFIC_ACCOUNT_ID, TRAFFIC_ZONE_ID, TRAFFIC_SITE_TAG (Cloudflare account id, zone id and Web Analytics site tag). */
import { json, bad } from './util.js';

// Cloudflare account id / zone id / Web Analytics site tag. Not secrets, but set them with vars (see wrangler.template.jsonc).
export const TRAFFIC_DEFAULTS = { account: '', zone: '', site: '' };
export const RANGES = { '24h': 24, '7d': 24 * 7, '30d': 24 * 30 };
export const INTERNAL_REFERRERS = ['pipeline.example.com'];
// The zone-wide Web Analytics beacon also runs on the pipeline dashboard; count only the public site.
export const SITE_HOSTS = ['example.com', 'www.example.com'];
const list = (v) => String(v || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
export const siteHosts = (env = {}) => (list(env.SITE_HOSTS).length ? list(env.SITE_HOSTS) : SITE_HOSTS);
export const dashboardHosts = (env = {}) => (list(env.DASHBOARD_HOST).length ? list(env.DASHBOARD_HOST) : INTERNAL_REFERRERS);
// Automated headless browsers (site checks, crawlers) run the beacon too; they are not people.
export const BOT_BROWSERS = ['ChromeHeadless', 'HeadlessChrome', 'PhantomJS'];
const GQL = 'https://api.cloudflare.com/client/v4/graphql';
const TZ = 'America/Chicago';
const CACHE_MS = 5 * 60 * 1000;
const memo = new Map();

const SOURCE_RULES = [
  ['Gmail', /^com\.google\.android\.gm$|(^|\.)mail\.google\.com$/],
  ['Google sign-in', /^accounts\.google\.com$/],
  ['Google', /(^|\.)google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$|(^|\.)googleusercontent\.com$|^com\.google\./],
  ['Bing', /(^|\.)bing\.com$/],
  ['DuckDuckGo', /(^|\.)duckduckgo\.com$/],
  ['Yahoo', /(^|\.)yahoo\.com$/],
  ['Facebook', /(^|\.)facebook\.com$|(^|\.)fb\.me$|(^|\.)fb\.com$|^com\.facebook\./],
  ['Instagram', /(^|\.)instagram\.com$/],
  ['Nextdoor', /(^|\.)nextdoor\.com$/],
  ['Craigslist', /(^|\.)craigslist\.org$/],
  ['Yelp', /(^|\.)yelp\.com$/],
  ['Houzz', /(^|\.)houzz\.com$/],
  ['Angi', /(^|\.)angi\.com$|(^|\.)angieslist\.com$/],
  ['Thumbtack', /(^|\.)thumbtack\.com$/],
  ['X (Twitter)', /^com\.twitter\.android$|(^|\.)t\.co$|(^|\.)twitter\.com$|(^|\.)x\.com$/],
  ['Messages / SMS app', /^com\.google\.android\.apps\.messaging$|^com\.samsung\.android\.messaging$/],
  ['LinkedIn', /(^|\.)linkedin\.com$|(^|\.)lnkd\.in$/],
];

/** Group a referrer host into a friendly source name. Empty host = typed/bookmarked/app links ("Direct"). */
export function classifySource(host, env = {}) {
  const h = String(host || '').trim().toLowerCase().replace(/^www\./, '');
  if (!h) return 'Direct / unknown';
  if (dashboardHosts(env).includes(h)) return 'Your pipeline dashboard';
  if (siteHosts(env).some((s) => s.replace(/^www\./, '') === h)) return 'Your own site';
  for (const [name, re] of SOURCE_RULES) if (re.test(h)) return name;
  return h;
}

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
export const ctDay = (d) => dayFmt.format(new Date(d));

export function windowFor(range, now = Date.now()) {
  const key = RANGES[range] ? range : '7d';
  const hours = RANGES[key];
  const end = new Date(Math.floor(now / 60000) * 60000);
  const start = new Date(end.getTime() - hours * 3600 * 1000);
  return { range: key, hours, start: start.toISOString(), end: end.toISOString() };
}

/** Empty buckets for the window: hourly (UTC hour ISO) for 24h, Central-Time days otherwise. */
export function emptyBuckets(win) {
  const out = [];
  const s = new Date(win.start).getTime(), e = new Date(win.end).getTime();
  if (win.hours <= 24) {
    for (let t = Math.floor(s / 3600000) * 3600000; t < e; t += 3600000) out.push(new Date(t).toISOString().slice(0, 13) + ':00:00Z');
  } else {
    let last = '';
    for (let t = s; t <= e; t += 3600000) { const d = ctDay(t); if (d !== last) { out.push(d); last = d; } }
    const ed = ctDay(e); if (out[out.length - 1] !== ed) out.push(ed);
  }
  return out;
}
export function bucketOf(win, isoTime) {
  return win.hours <= 24 ? new Date(isoTime).toISOString().slice(0, 13) + ':00:00Z' : ctDay(isoTime);
}

function cleanError(errors) {
  const list = Array.isArray(errors) ? errors : [errors];
  const authz = list.some((e) => e && ((e.extensions && e.extensions.code === 'authz') || /permission|not authorized|authentication/i.test(String(e.message || e))));
  const msg = list.map((e) => String((e && e.message) || e || '')).join('; ')
    .replace(/com\.cloudflare\.api\.token\.[A-Za-z0-9]+/g, 'the analytics token')
    .replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 240);
  return { authz, message: msg || 'Cloudflare analytics error' };
}

async function gql(env, query, variables, fetchImpl) {
  const res = await fetchImpl(GQL, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + env.CF_ANALYTICS_TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  let d = null; try { d = await res.json(); } catch { d = null; }
  if (!res.ok && !(d && d.errors)) return { error: { authz: res.status === 401 || res.status === 403, message: 'Cloudflare analytics HTTP ' + res.status } };
  if (d && d.errors && d.errors.length) return { error: cleanError(d.errors), data: d.data };
  return { data: d && d.data };
}

const RUM_Q = `query($a:String!,$f:AccountRumPageloadEventsAdaptiveGroupsFilter_InputObject!,$i:AccountRumPageloadEventsAdaptiveGroupsFilter_InputObject!){viewer{accounts(filter:{accountTag:$a}){
 totals:rumPageloadEventsAdaptiveGroups(limit:1,filter:$f){count sum{visits} avg{sampleInterval}}
 internal:rumPageloadEventsAdaptiveGroups(limit:1,filter:$i){count}
 series:rumPageloadEventsAdaptiveGroups(limit:1000,filter:$f,orderBy:[datetimeHour_ASC]){count sum{visits} dimensions{datetimeHour}}
 pages:rumPageloadEventsAdaptiveGroups(limit:15,filter:$f,orderBy:[count_DESC]){count sum{visits} dimensions{requestPath}}
 refs:rumPageloadEventsAdaptiveGroups(limit:50,filter:$f,orderBy:[count_DESC]){count sum{visits} dimensions{refererHost}}
 countries:rumPageloadEventsAdaptiveGroups(limit:25,filter:$f,orderBy:[count_DESC]){count sum{visits} dimensions{countryName}}
 devices:rumPageloadEventsAdaptiveGroups(limit:6,filter:$f,orderBy:[count_DESC]){count sum{visits} dimensions{deviceType}}
 browsers:rumPageloadEventsAdaptiveGroups(limit:8,filter:$f,orderBy:[count_DESC]){count sum{visits} dimensions{userAgentBrowser}}
 os:rumPageloadEventsAdaptiveGroups(limit:8,filter:$f,orderBy:[count_DESC]){count sum{visits} dimensions{userAgentOS}}
}}}`;

const row = (g, key, name) => ({ [name]: (g.dimensions && g.dimensions[key]) || '', pageviews: g.count || 0, visits: (g.sum && g.sum.visits) || 0 });

export function shapeRum(acct, win, env = {}) {
  const a = acct || {};
  const t = (a.totals && a.totals[0]) || { count: 0, sum: { visits: 0 } };
  const buckets = new Map(emptyBuckets(win).map((k) => [k, { t: k, pageviews: 0, visits: 0 }]));
  for (const g of a.series || []) {
    const k = bucketOf(win, g.dimensions.datetimeHour);
    const b = buckets.get(k) || (buckets.set(k, { t: k, pageviews: 0, visits: 0 }), buckets.get(k));
    b.pageviews += g.count || 0; b.visits += (g.sum && g.sum.visits) || 0;
  }
  const srcMap = new Map();
  const referrers = (a.refs || []).map((g) => row(g, 'refererHost', 'host'));
  for (const r of referrers) {
    const s = classifySource(r.host, env);
    const cur = srcMap.get(s) || { source: s, pageviews: 0, visits: 0 };
    cur.pageviews += r.pageviews; cur.visits += r.visits; srcMap.set(s, cur);
  }
  return {
    ok: true,
    totals: { pageviews: t.count || 0, visits: (t.sum && t.sum.visits) || 0 },
    sample_interval: (t.avg && t.avg.sampleInterval) || 1,
    internal_pageviews: (a.internal && a.internal[0] && a.internal[0].count) || 0,
    series: [...buckets.values()],
    pages: (a.pages || []).map((g) => row(g, 'requestPath', 'path')),
    sources: [...srcMap.values()].sort((x, y) => y.visits - x.visits || y.pageviews - x.pageviews),
    referrers: referrers.filter((r) => r.host),
    countries: (a.countries || []).map((g) => row(g, 'countryName', 'code')),
    devices: (a.devices || []).map((g) => row(g, 'deviceType', 'name')),
    browsers: (a.browsers || []).map((g) => row(g, 'userAgentBrowser', 'name')),
    os: (a.os || []).map((g) => row(g, 'userAgentOS', 'name')),
  };
}

async function rumSection(env, win, ids, fetchImpl) {
  const internal = dashboardHosts(env);
  const base = { datetime_geq: win.start, datetime_lt: win.end, siteTag: ids.site, requestHost_in: siteHosts(env), userAgentBrowser_notin: BOT_BROWSERS };
  const f = { AND: [base, ...internal.map((h) => ({ refererHost_neq: h }))] };
  const i = { AND: [base, { refererHost_in: internal }] };
  const r = await gql(env, RUM_Q, { a: ids.account, f, i }, fetchImpl);
  if (r.error) return { ok: false, needs_permission: r.error.authz, error: r.error.message };
  const acct = r.data && r.data.viewer && r.data.viewer.accounts && r.data.viewer.accounts[0];
  return shapeRum(acct, win, env);
}

const ZONE_SUM = 'sum{requests pageViews cachedRequests threats countryMap{clientCountryName requests} ipClassMap{ipType requests}} uniq{uniques}';
export function zoneQuery(win) {
  return win.hours <= 24
    ? `query($z:String!,$s:Time!,$e:Time!){viewer{zones(filter:{zoneTag:$z}){g:httpRequests1hGroups(limit:48,filter:{datetime_geq:$s,datetime_lt:$e},orderBy:[datetime_ASC]){dimensions{t:datetime} ${ZONE_SUM}}}}}`
    : `query($z:String!,$s:Date!,$e:Date!){viewer{zones(filter:{zoneTag:$z}){g:httpRequests1dGroups(limit:40,filter:{date_geq:$s,date_leq:$e},orderBy:[date_ASC]){dimensions{t:date} ${ZONE_SUM}}}}}`;
}

export function shapeZone(groups, win) {
  const totals = { requests: 0, page_views: 0, cached: 0, threats: 0, uniques_sum: 0 };
  const countries = new Map(), classes = new Map(), series = [];
  for (const g of groups || []) {
    const s = g.sum || {};
    totals.requests += s.requests || 0; totals.page_views += s.pageViews || 0; totals.cached += s.cachedRequests || 0; totals.threats += s.threats || 0;
    const u = (g.uniq && g.uniq.uniques) || 0; totals.uniques_sum += u;
    series.push({ t: g.dimensions.t, requests: s.requests || 0, page_views: s.pageViews || 0, uniques: u });
    for (const c of s.countryMap || []) countries.set(c.clientCountryName, (countries.get(c.clientCountryName) || 0) + (c.requests || 0));
    for (const c of s.ipClassMap || []) classes.set(c.ipType, (classes.get(c.ipType) || 0) + (c.requests || 0));
  }
  return {
    ok: true,
    granularity: win.hours <= 24 ? 'hour' : 'day (UTC)',
    totals,
    series,
    countries: [...countries].map(([code, requests]) => ({ code, requests })).sort((a, b) => b.requests - a.requests).slice(0, 25),
    ip_classes: [...classes].map(([type, requests]) => ({ type, requests })).sort((a, b) => b.requests - a.requests),
  };
}

async function zoneSection(env, win, ids, fetchImpl) {
  const daily = win.hours > 24;
  const vars = daily ? { z: ids.zone, s: win.start.slice(0, 10), e: win.end.slice(0, 10) } : { z: ids.zone, s: win.start, e: win.end };
  const r = await gql(env, zoneQuery(win), vars, fetchImpl);
  if (r.error) return { ok: false, needs_permission: r.error.authz, error: r.error.message };
  const z = r.data && r.data.viewer && r.data.viewer.zones && r.data.viewer.zones[0];
  return shapeZone(z && z.g, win);
}

/** Website form submissions saved by /api/public/lead (clients.source = 'Website'). Our own data. */
export async function formsSection(db, win) {
  const startSql = win.start.slice(0, 19).replace('T', ' ');
  const endSql = win.end.slice(0, 19).replace('T', ' ');
  const { results } = await db.prepare(`SELECT id, name, city, created_at FROM clients WHERE source = 'Website' AND created_at >= ? AND created_at < ? ORDER BY created_at DESC LIMIT 200`).bind(startSql, endSql).all();
  const buckets = new Map(emptyBuckets(win).map((k) => [k, { t: k, submissions: 0 }]));
  for (const r of results) {
    const iso = String(r.created_at).replace(' ', 'T') + (String(r.created_at).endsWith('Z') ? '' : 'Z');
    const b = buckets.get(bucketOf(win, iso)); if (b) b.submissions += 1;
  }
  return { ok: true, total: results.length, series: [...buckets.values()], recent: results.slice(0, 10).map((r) => ({ id: r.id, name: r.name, city: r.city, created_at: r.created_at })) };
}

export async function buildTraffic(env, range, { now = Date.now(), fetchImpl = globalThis.fetch.bind(globalThis) } = {}) {
  const win = windowFor(range, now);
  const ids = { account: env.TRAFFIC_ACCOUNT_ID || TRAFFIC_DEFAULTS.account, zone: env.TRAFFIC_ZONE_ID || TRAFFIC_DEFAULTS.zone, site: env.TRAFFIC_SITE_TAG || TRAFFIC_DEFAULTS.site };
  const configured = !!(env.CF_ANALYTICS_TOKEN && String(env.CF_ANALYTICS_TOKEN).trim());
  const notSet = { ok: false, needs_token: true, error: 'Analytics token not connected yet' };
  const [rum, zone, forms] = await Promise.all([
    configured ? rumSection(env, win, ids, fetchImpl).catch((e) => ({ ok: false, error: 'Could not reach Cloudflare analytics' })) : notSet,
    configured ? zoneSection(env, win, ids, fetchImpl).catch((e) => ({ ok: false, error: 'Could not reach Cloudflare analytics' })) : notSet,
    formsSection(env.DB, win).catch(() => ({ ok: false, error: 'Could not read website form submissions' })),
  ]);
  return { ...win, timezone: TZ, generated_at: new Date(now).toISOString(), configured, site: siteHosts(env)[0].replace(/^www\./, ''), rum, zone, forms };
}

export async function trafficApi(request, env, url, path) {
  if (path !== '/api/traffic') return null;
  if (request.method !== 'GET') return bad('Method not allowed', 405);
  const range = RANGES[url.searchParams.get('range')] ? url.searchParams.get('range') : '7d';
  const hit = memo.get(range);
  let data;
  if (hit && Date.now() - hit.at < CACHE_MS && url.searchParams.get('fresh') !== '1') {
    // Cloudflare numbers are cached for 5 minutes; form submissions always come fresh from D1.
    const win = windowFor(range);
    data = { ...hit.data, cached: true, forms: await formsSection(env.DB, win).catch(() => ({ ok: false, error: 'Could not read website form submissions' })) };
  } else {
    data = await buildTraffic(env, range);
    if (data.rum.ok || data.zone.ok) memo.set(range, { at: Date.now(), data });
  }
  return json(data);
}
export function _clearTrafficCache() { memo.clear(); }
