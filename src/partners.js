/** Referral partners, activity logs (partners + clients), and the future inbox-sync hook. Nothing here sends email or texts. */
import { json, bad, body, str, getSettings } from './util.js';
import { PARTNER_TYPES } from './ai.js';

export const CONTACT_KINDS = ['call', 'text', 'email', 'meeting', 'other'];
const PARTNER_FIELDS = ['name', 'company', 'type', 'phone', 'email', 'notes', 'personal_notes'];

/** Accepts ISO / datetime strings (client sends UTC ISO). Returns 'YYYY-MM-DD HH:MM:SS' UTC or null. */
export function sqlTime(v) {
  if (!v) return null;
  const d = new Date(String(v));
  if (isNaN(d)) return null;
  if (d.getTime() > Date.now() + 36 * 3600 * 1000) return null; // no far-future log entries
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

export function thresholds(settings) {
  const g = Math.max(1, Number(settings.partner_green_days) || 30);
  const r = Math.max(g + 1, Number(settings.partner_red_days) || 60);
  return { green: g, red: r };
}
export function staleness(days, never, t) {
  if (never) return 'never';
  return days < t.green ? 'green' : days <= t.red ? 'yellow' : 'red';
}

const LIST_SQL = `SELECT p.*,
  (SELECT COUNT(*) FROM clients c WHERE c.referred_by_partner_id = p.id) AS referrals,
  (SELECT COUNT(DISTINCT c.id) FROM clients c JOIN estimates e ON e.client_id = c.id WHERE c.referred_by_partner_id = p.id AND e.status IN ('accepted','completed')) AS referrals_won,
  (SELECT coalesce(SUM(e.total),0) FROM estimates e JOIN clients c ON c.id = e.client_id WHERE c.referred_by_partner_id = p.id AND e.status IN ('accepted','completed')) AS referral_revenue,
  CAST(julianday('now') - julianday(coalesce(p.last_connected_at, p.created_at)) AS INTEGER) AS days_since
  FROM partners p`;

export async function listPartners(db, settings) {
  const t = thresholds(settings);
  const { results } = await db.prepare(LIST_SQL).all();
  const rows = results.map((p) => ({ ...p, status: staleness(p.days_since, !p.last_connected_at, t), referral_revenue: Math.round(p.referral_revenue * 100) / 100 }));
  // Most overdue first: never-contacted, then by days since last contact.
  rows.sort((a, b) => (!b.last_connected_at - !a.last_connected_at) || b.days_since - a.days_since || a.name.localeCompare(b.name));
  return { partners: rows, thresholds: t };
}

export async function refreshLastConnected(db, pid) {
  await db.prepare(`UPDATE partners SET last_connected_at = (SELECT max(occurred_at) FROM partner_events WHERE partner_id = ?1 AND kind IN ('call','text','email','meeting','other')), updated_at = datetime('now') WHERE id = ?1`).bind(pid).run();
}

export async function logPartnerEvent(db, pid, kind, text, { at = null, source = 'manual', external_id = null } = {}) {
  const occurred = sqlTime(at) || new Date().toISOString().replace('T', ' ').slice(0, 19);
  const res = await db.prepare('INSERT OR IGNORE INTO partner_events (partner_id, kind, body, source, external_id, occurred_at) VALUES (?, ?, ?, ?, ?, ?)').bind(pid, kind, text, source, external_id, occurred).run();
  if (CONTACT_KINDS.includes(kind)) await refreshLastConnected(db, pid);
  return res;
}

function partnerValues(b) {
  const o = {};
  for (const f of PARTNER_FIELDS) if (f in b) o[f] = str(b[f], f === 'notes' || f === 'personal_notes' ? 5000 : 300);
  if ('type' in o) o.type = PARTNER_TYPES[o.type] ? o.type : 'other';
  return o;
}

/** Returns a Response, or null if the path is not handled here. */
export async function partnersApi(request, env, url, path, db) {
  const m = request.method;
  let r;
  if (path === '/api/partners' && m === 'GET') {
    const settings = await getSettings(db);
    return json({ ...(await listPartners(db, settings)), types: PARTNER_TYPES });
  }
  if (path === '/api/partners' && m === 'POST') {
    const v = partnerValues(await body(request));
    if (!v.name) return bad('Name is required');
    const res = await db.prepare('INSERT INTO partners (name, company, type, phone, email, notes, personal_notes) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(v.name, v.company ?? null, v.type || 'other', v.phone ?? null, v.email ?? null, v.notes ?? null, v.personal_notes ?? null).run();
    const id = res.meta.last_row_id;
    await logPartnerEvent(db, id, 'system', 'Partner added');
    return json({ partner: await db.prepare('SELECT * FROM partners WHERE id = ?').bind(id).first() });
  }
  if ((r = path.match(/^\/api\/partners\/(\d+)$/))) {
    const id = Number(r[1]);
    if (m === 'GET') {
      const settings = await getSettings(db);
      const p = await db.prepare(LIST_SQL + ' WHERE p.id = ?').bind(id).first();
      if (!p) return bad('Partner not found', 404);
      const t = thresholds(settings);
      const [ev, cl] = await Promise.all([
        db.prepare('SELECT * FROM partner_events WHERE partner_id = ? ORDER BY occurred_at DESC, id DESC LIMIT 300').bind(id).all(),
        db.prepare(`SELECT c.id, c.name, c.stage, c.created_at,
          (SELECT coalesce(SUM(e.total),0) FROM estimates e WHERE e.client_id = c.id AND e.status IN ('accepted','completed')) AS revenue,
          (SELECT e.status FROM estimates e WHERE e.client_id = c.id ORDER BY e.id DESC LIMIT 1) AS latest_status
          FROM clients c WHERE c.referred_by_partner_id = ? ORDER BY c.created_at DESC`).bind(id).all(),
      ]);
      return json({ partner: { ...p, status: staleness(p.days_since, !p.last_connected_at, t) }, thresholds: t, events: ev.results, clients: cl.results, types: PARTNER_TYPES });
    }
    if (m === 'PATCH') {
      const v = partnerValues(await body(request));
      if ('name' in v && !v.name) return bad('Name is required');
      const keys = Object.keys(v);
      if (keys.length) await db.prepare(`UPDATE partners SET ${keys.map((k) => k + ' = ?').join(', ')}, updated_at = datetime('now') WHERE id = ?`).bind(...keys.map((k) => v[k]), id).run();
      return json({ partner: await db.prepare('SELECT * FROM partners WHERE id = ?').bind(id).first() });
    }
    if (m === 'DELETE') {
      await db.batch([
        db.prepare('UPDATE clients SET referred_by_partner_id = NULL WHERE referred_by_partner_id = ?').bind(id),
        db.prepare('DELETE FROM partner_events WHERE partner_id = ?').bind(id),
        db.prepare('DELETE FROM partners WHERE id = ?').bind(id),
      ]);
      return json({ ok: true });
    }
  }
  if ((r = path.match(/^\/api\/partners\/(\d+)\/events$/)) && m === 'POST') {
    const id = Number(r[1]);
    const b = await body(request);
    const kind = [...CONTACT_KINDS, 'note'].includes(b.kind) ? b.kind : 'other';
    const text = str(b.body, 5000) || '';
    if (b.at && !sqlTime(b.at)) return bad('That date is not valid (or is in the future)');
    if (!(await db.prepare('SELECT id FROM partners WHERE id = ?').bind(id).first())) return bad('Partner not found', 404);
    await logPartnerEvent(db, id, kind, text, { at: b.at, source: b.auto ? 'auto' : 'manual' });
    return json({ ok: true });
  }
  if ((r = path.match(/^\/api\/partners\/(\d+)\/events\/(\d+)$/)) && m === 'DELETE') {
    await db.prepare('DELETE FROM partner_events WHERE id = ? AND partner_id = ?').bind(Number(r[2]), Number(r[1])).run();
    await refreshLastConnected(db, Number(r[1]));
    return json({ ok: true });
  }
  // Future inbox sync hook (dormant). A mail-sync job could POST messages here; matched to partners by email address.
  if (path === '/api/integrations/inbox' && m === 'POST') {
    if (!env.INBOX_HOOK_SECRET) return bad('Inbox sync is not set up yet. Set the INBOX_HOOK_SECRET worker secret to enable this hook.', 501);
    if (request.headers.get('x-inbox-secret') !== env.INBOX_HOOK_SECRET) return bad('Forbidden', 403);
    const b = await body(request);
    const msgs = Array.isArray(b.messages) ? b.messages.slice(0, 200) : [];
    let logged = 0;
    for (const msg of msgs) {
      const addrs = [msg.from, ...(Array.isArray(msg.to) ? msg.to : [msg.to])].map((x) => String(x || '').toLowerCase().match(/[^\s<>"]+@[^\s<>"]+/)).filter(Boolean).map((x) => x[0]);
      if (!addrs.length) continue;
      const p = await db.prepare(`SELECT id FROM partners WHERE lower(email) IN (${addrs.map(() => '?').join(',')}) LIMIT 1`).bind(...addrs).first();
      if (!p) continue;
      const res = await logPartnerEvent(db, p.id, 'email', `${msg.direction === 'in' ? 'Email received' : 'Email sent'}: ${str(msg.subject, 300) || '(no subject)'}`, { at: msg.at, source: 'inbox', external_id: str(msg.external_id, 300) });
      if (res.meta && res.meta.changes) logged++;
    }
    return json({ ok: true, logged });
  }
  return null;
}

export async function partnersDue(db, settings, limit = 8) {
  const { partners } = await listPartners(db, settings);
  return partners.filter((p) => p.status !== 'green').slice(0, limit).map((p) => ({ id: p.id, name: p.name, company: p.company, type: p.type, phone: p.phone, email: p.email, status: p.status, days_since: p.days_since, last_connected_at: p.last_connected_at }));
}
