/** Today outreach counts. D1 stores UTC. Day and month boundaries are America/Chicago. */
import { logEvent, str, STAGE_KEYS, stageLabel } from './util.js';

export const OUTREACH_TZ = 'America/Chicago';
const CONTACT_KINDS = new Set(['call', 'text', 'email', 'meeting', 'other']);
const SOURCE_META = [
  ['nextdoor', 'Nextdoor', '#nextdoor/reached_out/nextdoor'],
  ['craigslist', 'Craigslist', '#nextdoor/reached_out/craigslist'],
  ['builders', 'Builders', '#builders/contacted'],
  ['partners', 'Referral partners', '#partners'],
];

export function chicagoDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: OUTREACH_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function chicagoMonthLabel(day) {
  return new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
}

function realDay(day) {
  const [year, month, date] = day.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, date));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === date;
}

/** Stored UTC datetime, or a Chicago calendar date (YYYY-MM-DD), as a Chicago day. */
export function chicagoDayOf(stored) {
  if (stored == null || stored === '') return null;
  const value = String(stored).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return realDay(value) ? value : null;
  const iso = value.includes('T') ? value : value.replace(' ', 'T');
  const withZone = /[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z';
  const date = new Date(withZone);
  if (Number.isNaN(date.getTime())) return null;
  return chicagoDate(date);
}

export function inChicagoDay(stored, day) {
  return chicagoDayOf(stored) === day;
}

export function inChicagoMonth(stored, month) {
  const day = chicagoDayOf(stored);
  return !!day && day.slice(0, 7) === month;
}

/** Noon in Chicago on a calendar date, as UTC 'YYYY-MM-DD HH:MM:SS'. Noon is not skipped by DST. */
export function utcSqlForChicagoNoon(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) || !realDay(day)) return null;
  const start = Date.parse(day + 'T00:00:00Z');
  for (let t = start - 20 * 3600000; t <= start + 20 * 3600000; t += 60000) {
    const date = new Date(t);
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: OUTREACH_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date);
    const get = (type) => parts.find((part) => part.type === type).value;
    if (`${get('year')}-${get('month')}-${get('day')}` === day && get('hour') === '12' && get('minute') === '00') {
      return date.toISOString().replace('T', ' ').slice(0, 19);
    }
  }
  return null;
}

export function utcSql(value) {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return utcSqlForChicagoNoon(text);
  const iso = text.includes('T') ? text : text.replace(' ', 'T');
  const withZone = /[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z';
  const date = new Date(withZone);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().replace('T', ' ').slice(0, 19);
}

/** A partner activity is a reach-out when we called, texted, emailed, met, or otherwise contacted them. Incoming mail is not. */
export function partnerEventIsOutreach(event) {
  if (!event || !CONTACT_KINDS.has(event.kind)) return false;
  const body = String(event.body || '').trim();
  if (/^Mailbox, received\b/i.test(body)) return false;
  if (/^Email received:/i.test(body)) return false;
  return true;
}

function blank() {
  return { today: 0, month: 0, converted: 0, undated: 0 };
}

function addDay(set, stored) {
  const day = chicagoDayOf(stored);
  if (day) set.add(day);
}

function tally(bucket, days, today, month) {
  if (days.has(today)) bucket.today += 1;
  for (const day of days) {
    if (day.slice(0, 7) === month) { bucket.month += 1; break; }
  }
}

/**
 * Count distinct records. `now` is a Date. Historical rows with no saved time
 * stay out of today and month. Conversion counts a reached-out record that is
 * linked to a client (a referred client, for a partner).
 */
export function summarizeOutreach({ leads = [], events = [], builders = [], partnerEvents = [], referredPartnerIds = [], now = new Date() } = {}) {
  const today = chicagoDate(now);
  const month = today.slice(0, 7);
  const sources = { nextdoor: blank(), craigslist: blank(), builders: blank(), partners: blank() };
  const byRecord = new Map();
  for (const event of events) {
    const key = event.kind + ':' + event.record_id;
    if (!byRecord.has(key)) byRecord.set(key, []);
    byRecord.get(key).push(event.occurred_at);
  }
  for (const lead of leads) {
    const key = lead.site === 'craigslist' ? 'craigslist' : 'nextdoor';
    const days = new Set();
    for (const at of byRecord.get(key + ':' + lead.id) || []) addDay(days, at);
    addDay(days, lead.reached_out_at);
    // status_changed_at is rewritten on every status change. It is the latest
    // reach-out time only while the lead is still marked reached out.
    if (!days.size && lead.status === 'reached_out') addDay(days, lead.status_changed_at);
    tally(sources[key], days, today, month);
    const reached = days.size > 0 || lead.status === 'reached_out' || !!lead.reached_out_at;
    if (reached && !days.size) sources[key].undated += 1;
    if (reached && lead.client_id) sources[key].converted += 1;
  }
  for (const builder of builders) {
    const days = new Set();
    for (const at of byRecord.get('builder:' + builder.id) || []) addDay(days, at);
    addDay(days, builder.reached_out_at);
    // last_contacted_at is the Chicago date stored when status was set to contacted.
    addDay(days, builder.last_contacted_at);
    tally(sources.builders, days, today, month);
    const reached = days.size > 0 || builder.status === 'contacted' || !!builder.reached_out_at;
    if ((builder.status === 'contacted' || builder.reached_out_at) && !days.size) sources.builders.undated += 1;
    if (reached && builder.client_id) sources.builders.converted += 1;
  }
  const partnerDays = new Map();
  for (const event of partnerEvents) {
    if (!partnerEventIsOutreach(event)) continue;
    const id = Number(event.partner_id);
    if (!partnerDays.has(id)) partnerDays.set(id, new Set());
    addDay(partnerDays.get(id), event.occurred_at);
  }
  const referred = new Set(referredPartnerIds.map(Number));
  for (const [id, days] of partnerDays) {
    tally(sources.partners, days, today, month);
    if (days.size && referred.has(id)) sources.partners.converted += 1;
  }
  const list = SOURCE_META.map(([key, label, href]) => ({ key, label, href, ...sources[key] }));
  const sum = (field) => list.reduce((total, row) => total + row[field], 0);
  return {
    ready: true,
    timezone: OUTREACH_TZ,
    today,
    month,
    month_label: chicagoMonthLabel(today),
    today_total: sum('today'),
    month_total: sum('month'),
    converted_total: sum('converted'),
    undated: {
      nextdoor: sources.nextdoor.undated,
      craigslist: sources.craigslist.undated,
      builders: sources.builders.undated,
      partners: 0,
    },
    sources: list,
  };
}

export async function outreachReady(db) {
  try {
    await db.prepare('SELECT id, kind, record_id, occurred_at FROM outreach_events LIMIT 0').first();
    await db.prepare('SELECT reached_out_at, client_id FROM nextdoor_leads LIMIT 0').first();
    await db.prepare('SELECT reached_out_at, client_id FROM builders LIMIT 0').first();
    return true;
  } catch { return false; }
}

export async function hasColumn(db, table, column) {
  try {
    await db.prepare(`SELECT ${column} FROM ${table} LIMIT 0`).first();
    return true;
  } catch { return false; }
}

async function hasOutreachEvent(db, kind, recordId) {
  const row = await db.prepare('SELECT id FROM outreach_events WHERE kind = ? AND record_id = ? LIMIT 1').bind(kind, recordId).first();
  return !!row;
}

export async function recordLeadOutreach(db, lead) {
  if (!(await outreachReady(db))) return;
  const kind = lead.site === 'craigslist' ? 'craigslist' : 'nextdoor';
  await db.prepare(`INSERT INTO outreach_events (kind, record_id, occurred_at) VALUES (?, ?, datetime('now'))`).bind(kind, lead.id).run();
  await db.prepare(`UPDATE nextdoor_leads SET reached_out_at = COALESCE(reached_out_at, datetime('now')) WHERE id = ?`).bind(lead.id).run();
}

/** Keep a reach-out time that status_changed_at still holds, before a later status change overwrites it. */
export async function preserveLeadReachOut(db, lead) {
  if (!(await outreachReady(db))) return;
  if (lead.status !== 'reached_out') return;
  const kind = lead.site === 'craigslist' ? 'craigslist' : 'nextdoor';
  if (await hasOutreachEvent(db, kind, lead.id)) return;
  const at = utcSql(lead.status_changed_at);
  if (!at) return;
  await db.prepare('INSERT INTO outreach_events (kind, record_id, occurred_at) VALUES (?, ?, ?)').bind(kind, lead.id, at).run();
  await db.prepare('UPDATE nextdoor_leads SET reached_out_at = COALESCE(reached_out_at, ?) WHERE id = ?').bind(at, lead.id).run();
}

export async function recordBuilderOutreach(db, builder) {
  if (!(await outreachReady(db))) return;
  if (!(await hasOutreachEvent(db, 'builder', builder.id))) {
    const previous = builder.last_contacted_at && builder.last_contacted_at !== chicagoDate() ? utcSql(builder.last_contacted_at) : null;
    if (previous) await db.prepare(`INSERT INTO outreach_events (kind, record_id, occurred_at) VALUES ('builder', ?, ?)`).bind(builder.id, previous).run();
  }
  await db.prepare(`INSERT INTO outreach_events (kind, record_id, occurred_at) VALUES ('builder', ?, datetime('now'))`).bind(builder.id).run();
  await db.prepare(`UPDATE builders SET reached_out_at = COALESCE(reached_out_at, datetime('now')) WHERE id = ?`).bind(builder.id).run();
}

export async function loadOutreach(db, now = new Date()) {
  if (!(await outreachReady(db))) {
    const today = chicagoDate(now);
    const empty = summarizeOutreach({ now });
    empty.ready = false;
    empty.today_total = 0;
    empty.month_total = 0;
    empty.converted_total = 0;
    empty.today = today;
    empty.month = today.slice(0, 7);
    empty.month_label = chicagoMonthLabel(today);
    for (const row of empty.sources) { row.today = 0; row.month = 0; row.converted = 0; row.undated = 0; }
    empty.undated = { nextdoor: 0, craigslist: 0, builders: 0, partners: 0 };
    return empty;
  }
  const [leads, events, builders, partnerEvents, referrals] = await Promise.all([
    db.prepare('SELECT id, site, status, status_changed_at, reached_out_at, client_id FROM nextdoor_leads').all(),
    db.prepare('SELECT kind, record_id, occurred_at FROM outreach_events').all(),
    db.prepare('SELECT id, status, last_contacted_at, reached_out_at, client_id FROM builders').all(),
    db.prepare('SELECT partner_id, kind, body, source, occurred_at FROM partner_events').all(),
    db.prepare('SELECT referred_by_partner_id AS id FROM clients WHERE referred_by_partner_id IS NOT NULL').all(),
  ]);
  return summarizeOutreach({
    leads: leads.results,
    events: events.results,
    builders: builders.results,
    partnerEvents: partnerEvents.results,
    referredPartnerIds: referrals.results.map((row) => row.id),
    now,
  });
}

export async function linkClient(db, table, id, raw, { source, why }) {
  if (table !== 'nextdoor_leads' && table !== 'builders') return { ok: false, error: 'Not found', status: 404 };
  if (!(await hasColumn(db, table, 'client_id'))) return { ok: false, error: 'Apply schema/migrations/019_outreach.sql first.', status: 503 };
  const row = await db.prepare(`SELECT id FROM ${table} WHERE id = ?`).bind(id).first();
  if (!row) return { ok: false, error: 'Not found', status: 404 };
  let clientId = null;
  if (raw && raw.clear) {
    clientId = null;
  } else if (raw && raw.client_id != null && raw.client_id !== '') {
    clientId = Number(raw.client_id);
    if (!clientId || !(await db.prepare('SELECT id FROM clients WHERE id = ?').bind(clientId).first())) return { ok: false, error: 'That client is not in the list.' };
  } else {
    const name = str(raw && raw.name, 200);
    if (!name) return { ok: false, error: 'Choose a client, or enter a name for a new one.' };
    const stage = STAGE_KEYS.includes(raw && raw.stage) ? raw.stage : 'potential';
    const res = await db.prepare('INSERT INTO clients (name, email, phone, address, city, source, notes, stage) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(name, str(raw.email, 200), str(raw.phone, 50), str(raw.address, 300), str(raw.city, 100), str(raw.source, 100) || source, str(raw.notes, 5000), stage).run();
    clientId = res.meta.last_row_id;
    await logEvent(db, clientId, 'system', `${why} as ${stageLabel(stage)}`);
  }
  await db.prepare(`UPDATE ${table} SET client_id = ? WHERE id = ?`).bind(clientId, id).run();
  const client = clientId ? await db.prepare('SELECT id, name FROM clients WHERE id = ?').bind(clientId).first() : null;
  return { ok: true, client_id: clientId, client };
}
