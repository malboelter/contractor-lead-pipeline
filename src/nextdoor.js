// Dashboard review list for Nextdoor posts. Import does not change status or notes.
import { json, bad, body, str } from './util.js';
import { LEAD_STATUSES, normalizeLeadBatch, normalizeManualPost } from '../public/nextdoor-leads.js';
import { linkClient, outreachReady, preserveLeadReachOut, recordLeadOutreach } from './outreach.js';

const KEEP_MANUAL = (column) => `CASE WHEN nextdoor_leads.source = 'manual' THEN COALESCE(nextdoor_leads.${column}, excluded.${column}) ELSE COALESCE(excluded.${column}, nextdoor_leads.${column}) END`;

const UPSERT_SET = `
  post_url = excluded.post_url,
  author_name = ${KEEP_MANUAL('author_name')},
  neighborhood = ${KEEP_MANUAL('neighborhood')},
  city = ${KEEP_MANUAL('city')},
  posted_at = ${KEEP_MANUAL('posted_at')},
  excerpt = CASE WHEN nextdoor_leads.excerpt_locked = 1 THEN nextdoor_leads.excerpt ELSE excluded.excerpt END,
  category = ${KEEP_MANUAL('category')},
  match_reason = ${KEEP_MANUAL('match_reason')},
  last_seen_at = datetime('now'),
  updated_at = datetime('now')`;

const UPSERT = `INSERT INTO nextdoor_leads (
  post_key, post_url, author_name, neighborhood, city, posted_at, excerpt, category, match_reason, site
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(post_key) DO UPDATE SET ${UPSERT_SET}`;

export async function nextdoorReady(db) {
  const row = await db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'nextdoor_leads'`).first();
  return !!row;
}

async function manualColumnsReady(db) {
  try {
    await db.prepare('SELECT source, excerpt_locked, site FROM nextdoor_leads LIMIT 0').first();
    return true;
  } catch { return false; }
}

export async function importNextdoorLeads(db, payload) {
  const parsed = normalizeLeadBatch(payload);
  if (!parsed.ok) return parsed;
  if (!(await nextdoorReady(db))) return { ok: false, error: 'Apply schema/migrations/011_nextdoor_leads.sql first.' };
  if (!(await manualColumnsReady(db))) return { ok: false, error: 'Apply schema/migrations/016_lead_sites.sql first.' };
  for (const lead of parsed.leads) {
    await db.prepare(UPSERT).bind(
      lead.post_key, lead.post_url, lead.author_name, lead.neighborhood, lead.city, lead.posted_at, lead.excerpt, lead.category, lead.match_reason, lead.site || 'nextdoor',
    ).run();
  }
  return { ok: true, count: parsed.leads.length };
}

const MANUAL_INSERT = `INSERT INTO nextdoor_leads (
  post_key, post_url, author_name, neighborhood, city, posted_at, excerpt, category, match_reason, note, site, source, excerpt_locked, status
) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, NULL, ?, ?, 'manual', ?, 'new')
ON CONFLICT(post_key) DO NOTHING`;

/** Save one post the user pasted. A duplicate returns the existing row and changes nothing. */
export async function addManualNextdoorLead(db, raw) {
  const parsed = normalizeManualPost(raw);
  if (!parsed.ok) return parsed;
  if (!(await nextdoorReady(db))) return { ok: false, error: 'Apply schema/migrations/011_nextdoor_leads.sql first.' };
  if (!(await manualColumnsReady(db))) return { ok: false, error: 'Apply schema/migrations/016_lead_sites.sql first.', status: 503 };
  const lead = parsed.lead;
  const result = await db.prepare(MANUAL_INSERT).bind(
    lead.post_key, lead.post_url, lead.author_name, lead.neighborhood, lead.excerpt, lead.category, lead.note, lead.site || 'nextdoor', lead.excerpt_locked,
  ).run();
  const row = await db.prepare('SELECT * FROM nextdoor_leads WHERE post_key = ?').bind(lead.post_key).first();
  const created = Number(result.meta && result.meta.changes) > 0;
  return { ok: true, created, already: !created, lead: publicLead(row) };
}

function sqlQuote(value) {
  if (value == null) return 'NULL';
  return "'" + String(value).replace(/'/g, "''") + "'";
}

/** SQL for wrangler d1 execute. Status, note, and first_seen_at are not written. */
export function leadsToSql(leads) {
  return leads.map((lead) => `INSERT INTO nextdoor_leads (
  post_key, post_url, author_name, neighborhood, city, posted_at, excerpt, category, match_reason, site
) VALUES (${[lead.post_key, lead.post_url, lead.author_name, lead.neighborhood, lead.city, lead.posted_at, lead.excerpt, lead.category, lead.match_reason, lead.site || 'nextdoor'].map(sqlQuote).join(', ')})
ON CONFLICT(post_key) DO UPDATE SET ${UPSERT_SET};`).join('\n');
}

function publicLead(row) {
  return {
    id: row.id,
    post_url: row.post_url,
    author_name: row.author_name,
    neighborhood: row.neighborhood,
    city: row.city,
    posted_at: row.posted_at,
    excerpt: row.excerpt,
    category: row.category,
    match_reason: row.match_reason,
    status: row.status,
    note: row.note,
    first_seen_at: row.first_seen_at,
    last_seen_at: row.last_seen_at,
    status_changed_at: row.status_changed_at,
    reached_out_at: row.reached_out_at || null,
    client_id: row.client_id || null,
    client_name: row.client_name || null,
    source: row.source === 'manual' ? 'manual' : 'scan',
    site: row.site === 'craigslist' ? 'craigslist' : 'nextdoor',
  };
}

function leadListSql(linked) {
  return linked
    ? 'SELECT l.*, c.name AS client_name FROM nextdoor_leads l LEFT JOIN clients c ON c.id = l.client_id'
    : 'SELECT * FROM nextdoor_leads';
}

export async function nextdoorApi(request, env, url, path) {
  const db = env.DB;
  if (!(await nextdoorReady(db))) return bad('Nextdoor leads are not set up yet. Apply schema/migrations/011_nextdoor_leads.sql, then reload.', 503);
  const m = request.method;
  if (path === '/api/nextdoor-leads' && m === 'GET') {
    const status = url.searchParams.get('status');
    const linked = await outreachReady(db);
    let sql = leadListSql(linked);
    const args = [];
    if (status && LEAD_STATUSES.includes(status)) { sql += linked ? ' WHERE l.status = ?' : ' WHERE status = ?'; args.push(status); }
    sql += linked ? ' ORDER BY l.last_seen_at DESC, l.id DESC LIMIT 500' : ' ORDER BY last_seen_at DESC, id DESC LIMIT 500';
    const { results } = await db.prepare(sql).bind(...args).all();
    const counts = { new: 0, reached_out: 0, passed: 0 };
    const all = await db.prepare(`SELECT status, COUNT(*) AS n FROM nextdoor_leads GROUP BY status`).all();
    for (const row of all.results) if (counts[row.status] != null) counts[row.status] = Number(row.n) || 0;
    return json({ leads: results.map(publicLead), counts });
  }
  if (path === '/api/nextdoor-leads' && m === 'POST') {
    const saved = await addManualNextdoorLead(db, await body(request));
    if (!saved.ok) return bad(saved.error, saved.status || 400);
    return json({ lead: saved.lead, created: saved.created, already: saved.already });
  }
  const one = path.match(/^\/api\/nextdoor-leads\/(\d+)(?:\/(status|note|client))?$/);
  if (!one) return bad('Not found', 404);
  const id = Number(one[1]);
  const action = one[2] || '';
  const linked = await outreachReady(db);
  const existing = await db.prepare(`SELECT * FROM nextdoor_leads WHERE id = ?`).bind(id).first();
  if (!existing) return bad('Lead not found', 404);
  if (action === 'client' && m === 'POST') {
    const saved = await linkClient(db, 'nextdoor_leads', id, await body(request), {
      source: existing.site === 'craigslist' ? 'Craigslist' : 'Nextdoor',
      why: existing.site === 'craigslist' ? 'Added from a Craigslist lead' : 'Added from a Nextdoor lead',
    });
    if (!saved.ok) return bad(saved.error, saved.status || 400);
    const row = await db.prepare(leadListSql(true) + ' WHERE l.id = ?').bind(id).first();
    return json({ lead: publicLead(row), client: saved.client });
  }
  if (action === 'status' && m === 'POST') {
    const b = await body(request);
    const status = String(b.status || '');
    if (!LEAD_STATUSES.includes(status)) return bad('Status must be new, reached out, or passed.');
    if (existing.status === 'reached_out' && status !== 'reached_out') await preserveLeadReachOut(db, existing);
    await db.prepare(`UPDATE nextdoor_leads SET status = ?, status_changed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).bind(status, id).run();
    if (status === 'reached_out' && existing.status !== 'reached_out') await recordLeadOutreach(db, existing);
    const row = await db.prepare(leadListSql(linked) + (linked ? ' WHERE l.id = ?' : ' WHERE id = ?')).bind(id).first();
    return json({ lead: publicLead(row) });
  }
  if (action === 'note' && m === 'PUT') {
    const b = await body(request);
    const note = str(b.note, 500);
    await db.prepare(`UPDATE nextdoor_leads SET note = ?, updated_at = datetime('now') WHERE id = ?`).bind(note, id).run();
    const row = await db.prepare(leadListSql(linked) + (linked ? ' WHERE l.id = ?' : ' WHERE id = ?')).bind(id).first();
    return json({ lead: publicLead(row) });
  }
  return bad('Not found', 404);
}
