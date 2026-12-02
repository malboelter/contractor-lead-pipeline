// Private builder prospect list. Import fills blanks only and does not send email.
import { json, bad, body, getSettings } from './util.js';
import {
  BUILDER_STATUSES, DEFAULT_BUILDER_BODY, DEFAULT_BUILDER_SUBJECT, DEFAULT_PORTFOLIO_URL,
  normalizeBuilder, normalizeBuilderStatus, renderBuilderEmail,
} from '../public/builders.js';
import { todayISO } from '../public/invoice-money.js';
import { linkClient, outreachReady, recordBuilderOutreach } from './outreach.js';

const STATUS_KEYS = new Set(BUILDER_STATUSES.map(([key]) => key));

async function ready(db) {
  const row = await db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'builders'`).first();
  return !!row;
}

function publicBuilder(row) {
  return {
    id: row.id,
    company: row.company,
    website: row.website,
    phone: row.phone,
    email: row.email,
    contact_form_url: row.contact_form_url,
    contact_name: row.contact_name,
    contact_title: row.contact_title,
    office_city: row.office_city,
    areas: row.areas,
    builder_type: row.builder_type,
    tier: row.tier,
    status: row.status,
    last_contacted_at: row.last_contacted_at,
    next_follow_up: row.next_follow_up,
    notes: row.notes,
    source_url: row.source_url,
    dedupe_key: row.dedupe_key,
    reached_out_at: row.reached_out_at || null,
    client_id: row.client_id || null,
    client_name: row.client_name || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function templateFrom(db) {
  const settings = await getSettings(db);
  return {
    subject: settings.builder_intro_subject || DEFAULT_BUILDER_SUBJECT,
    body: settings.builder_intro_body || DEFAULT_BUILDER_BODY,
    portfolio_url: settings.portfolio_url || DEFAULT_PORTFOLIO_URL,
  };
}

async function saveSetting(db, key, value) {
  await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, value).run();
}

export async function buildersApi(request, env, url, path) {
  const db = env.DB;
  const m = request.method;
  if (!(await ready(db))) return bad('Apply schema/migrations/017_builders.sql first.', 503);
  if (path === '/api/builders/template' && m === 'GET') return json(await templateFrom(db));
  if (path === '/api/builders/template' && m === 'PUT') {
    const b = await body(request);
    const subject = String(b.subject ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
    const text = String(b.body ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
    const portfolio = String(b.portfolio_url ?? '').trim();
    if (!subject || subject.length > 300) return bad('Subject is required.');
    if (!text || text.length > 8000) return bad('Email body is required.');
    let portfolioUrl;
    try { portfolioUrl = new URL(portfolio); } catch { return bad('Portfolio link must be an https URL.'); }
    if (portfolioUrl.protocol !== 'https:' || portfolioUrl.username || portfolioUrl.password) return bad('Portfolio link must be an https URL.');
    await saveSetting(db, 'builder_intro_subject', subject.slice(0, 300));
    await saveSetting(db, 'builder_intro_body', text.slice(0, 8000));
    await saveSetting(db, 'portfolio_url', portfolioUrl.toString().slice(0, 300));
    return json(await templateFrom(db));
  }
  if (path === '/api/builders' && m === 'GET') {
    const linked = await outreachReady(db);
    const sql = linked
      ? `SELECT b.*, c.name AS client_name FROM builders b LEFT JOIN clients c ON c.id = b.client_id ORDER BY CASE b.tier WHEN 'A' THEN 0 WHEN 'B' THEN 1 WHEN 'C' THEN 2 ELSE 3 END, b.company COLLATE NOCASE, b.id LIMIT 500`
      : `SELECT * FROM builders ORDER BY CASE tier WHEN 'A' THEN 0 WHEN 'B' THEN 1 WHEN 'C' THEN 2 ELSE 3 END, company COLLATE NOCASE, id LIMIT 500`;
    const { results } = await db.prepare(sql).all();
    const counts = { target: 0, contacted: 0, meeting: 0, working: 0, not_fit: 0 };
    for (const row of results) if (counts[row.status] != null) counts[row.status] += 1;
    return json({ builders: results.map(publicBuilder), counts });
  }
  if (path === '/api/builders' && m === 'POST') {
    const parsed = normalizeBuilder(await body(request));
    if (!parsed.ok) return bad(parsed.error);
    const existing = await db.prepare('SELECT * FROM builders WHERE dedupe_key = ?').bind(parsed.builder.dedupe_key).first();
    if (existing) return json({ already: true, created: false, builder: publicBuilder(existing) });
    const b = parsed.builder;
    const res = await db.prepare(`INSERT INTO builders (
      company, website, phone, email, contact_form_url, contact_name, contact_title, office_city, areas,
      builder_type, tier, status, next_follow_up, notes, source_url, dedupe_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(b.company, b.website, b.phone, b.email, b.contact_form_url, b.contact_name, b.contact_title, b.office_city, b.areas, b.builder_type, b.tier, b.status, b.next_follow_up, b.notes, b.source_url, b.dedupe_key).run();
    const id = res.meta.last_row_id;
    if (b.status === 'contacted') {
      const created = await db.prepare('SELECT * FROM builders WHERE id = ?').bind(id).first();
      await recordBuilderOutreach(db, created);
      await db.prepare('UPDATE builders SET last_contacted_at = ? WHERE id = ?').bind(todayISO(), id).run();
    }
    const row = await db.prepare('SELECT * FROM builders WHERE id = ?').bind(id).first();
    return json({ already: false, created: true, builder: publicBuilder(row) });
  }
  const preview = path.match(/^\/api\/builders\/(\d+)\/preview-email$/);
  if (preview && m === 'POST') {
    const row = await db.prepare('SELECT * FROM builders WHERE id = ?').bind(Number(preview[1])).first();
    if (!row) return bad('Builder not found', 404);
    const template = await templateFrom(db);
    return json({ email: renderBuilderEmail(template, row, template.portfolio_url), sends_email: false });
  }
  const one = path.match(/^\/api\/builders\/(\d+)$/);
  if (one) {
    const id = Number(one[1]);
    const row = await db.prepare('SELECT * FROM builders WHERE id = ?').bind(id).first();
    if (!row) return bad('Builder not found', 404);
    if (m === 'GET') return json({ builder: publicBuilder(row) });
    if (m === 'DELETE') {
      if (await outreachReady(db)) await db.prepare(`DELETE FROM outreach_events WHERE kind = 'builder' AND record_id = ?`).bind(id).run();
      await db.prepare('DELETE FROM builders WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
    if (m === 'PUT') {
      const parsed = normalizeBuilder(await body(request));
      if (!parsed.ok) return bad(parsed.error);
      const other = await db.prepare('SELECT id FROM builders WHERE dedupe_key = ? AND id <> ?').bind(parsed.builder.dedupe_key, id).first();
      if (other) return bad('Another builder already uses that website, or that company and city.');
      const b = parsed.builder;
      await db.prepare(`UPDATE builders SET
        company = ?, website = ?, phone = ?, email = ?, contact_form_url = ?, contact_name = ?, contact_title = ?,
        office_city = ?, areas = ?, builder_type = ?, tier = ?, status = ?, next_follow_up = ?, notes = ?, source_url = ?,
        dedupe_key = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(b.company, b.website, b.phone, b.email, b.contact_form_url, b.contact_name, b.contact_title, b.office_city, b.areas, b.builder_type, b.tier, b.status, b.next_follow_up, b.notes, b.source_url, b.dedupe_key, id).run();
      if (b.status === 'contacted' && row.status !== 'contacted') {
        await recordBuilderOutreach(db, row);
        await db.prepare('UPDATE builders SET last_contacted_at = ? WHERE id = ?').bind(todayISO(), id).run();
      }
      const saved = await db.prepare('SELECT * FROM builders WHERE id = ?').bind(id).first();
      return json({ builder: publicBuilder(saved) });
    }
  }
  const statusPath = path.match(/^\/api\/builders\/(\d+)\/status$/);
  if (statusPath && m === 'POST') {
    const id = Number(statusPath[1]);
    const row = await db.prepare('SELECT * FROM builders WHERE id = ?').bind(id).first();
    if (!row) return bad('Builder not found', 404);
    const status = normalizeBuilderStatus((await body(request)).status);
    if (!status || !STATUS_KEYS.has(status)) return bad('Status is not one of the builder statuses.');
    if (status === 'contacted' && row.status !== 'contacted') await recordBuilderOutreach(db, row);
    const contacted = status === 'contacted' ? todayISO() : row.last_contacted_at;
    await db.prepare(`UPDATE builders SET status = ?, last_contacted_at = ?, updated_at = datetime('now') WHERE id = ?`).bind(status, contacted, id).run();
    const saved = await db.prepare('SELECT * FROM builders WHERE id = ?').bind(id).first();
    return json({ builder: publicBuilder(saved) });
  }
  const clientPath = path.match(/^\/api\/builders\/(\d+)\/client$/);
  if (clientPath && m === 'POST') {
    const id = Number(clientPath[1]);
    const row = await db.prepare('SELECT * FROM builders WHERE id = ?').bind(id).first();
    if (!row) return bad('Builder not found', 404);
    const saved = await linkClient(db, 'builders', id, await body(request), { source: 'Builder', why: 'Added from a builder' });
    if (!saved.ok) return bad(saved.error, saved.status || 400);
    const next = await db.prepare('SELECT b.*, c.name AS client_name FROM builders b LEFT JOIN clients c ON c.id = b.client_id WHERE b.id = ?').bind(id).first();
    return json({ builder: publicBuilder(next), client: saved.client });
  }
  return null;
}

function sqlQuote(value) {
  if (value == null) return 'NULL';
  return "'" + String(value).replace(/'/g, "''") + "'";
}

const FILL = (column) => `COALESCE(NULLIF(builders.${column}, ''), excluded.${column})`;

/** SQL for wrangler d1 execute. Re-import does not change status, notes, priority, or follow-up dates. */
export function buildersToSql(rows) {
  return rows.map((row) => `INSERT INTO builders (
  company, website, phone, email, contact_form_url, contact_name, contact_title, office_city, areas,
  builder_type, tier, status, next_follow_up, notes, source_url, dedupe_key
) VALUES (${[row.company, row.website, row.phone, row.email, row.contact_form_url, row.contact_name, row.contact_title, row.office_city, row.areas, row.builder_type, row.tier, row.status, row.next_follow_up, row.notes, row.source_url, row.dedupe_key].map(sqlQuote).join(', ')})
ON CONFLICT(dedupe_key) DO UPDATE SET
  website = ${FILL('website')},
  phone = ${FILL('phone')},
  email = ${FILL('email')},
  contact_form_url = ${FILL('contact_form_url')},
  contact_name = ${FILL('contact_name')},
  contact_title = ${FILL('contact_title')},
  office_city = ${FILL('office_city')},
  areas = ${FILL('areas')},
  builder_type = ${FILL('builder_type')},
  source_url = ${FILL('source_url')},
  updated_at = datetime('now');`).join('\n');
}

export function normalizeBuilderBatch(payload) {
  const list = Array.isArray(payload) ? payload : payload && Array.isArray(payload.builders) ? payload.builders : null;
  if (!list) return { ok: false, error: 'JSON must be { "builders": [ ... ] }.' };
  if (!list.length) return { ok: false, error: 'The builders list is empty.' };
  if (list.length > 200) return { ok: false, error: 'Import at most 200 builders at a time.' };
  const builders = [];
  const errors = [];
  list.forEach((raw, i) => {
    const one = normalizeBuilder(raw);
    if (!one.ok) errors.push('Builder ' + (i + 1) + ': ' + one.error);
    else builders.push(one.builder);
  });
  if (errors.length) return { ok: false, error: errors[0], errors };
  return { ok: true, builders };
}
