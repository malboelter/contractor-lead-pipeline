/** Agreed/discussed amount and supplies-to-pick-up for in-process projects. */
import { json, bad, body, str, logEvent } from './util.js';
import { hasColumn } from './outreach.js';
import { parseAgreedAmount, projectValue } from '../public/project-value.js';
import { money } from '../public/calc.js';

let readyCache = null;
export function resetProjectReady() { readyCache = null; }

export async function projectReady(db) {
  if (readyCache === true) return true;
  try {
    if (!(await hasColumn(db, 'clients', 'agreed_amount'))) return false;
    await db.prepare('SELECT item, qty, note, picked_up FROM project_supplies LIMIT 0').first();
    readyCache = true;
    return true;
  } catch { return false; }
}

export function stagePipelineValue(client, estimatesForClient) {
  const v = projectValue(client, estimatesForClient);
  return v.source ? v.amount : 0;
}

export async function suppliesOpenCounts(db, clientIds) {
  const ids = [...new Set((clientIds || []).map(Number).filter((n) => n > 0))];
  const map = new Map();
  if (!ids.length || !(await projectReady(db))) return map;
  const ph = ids.map(() => '?').join(',');
  const rows = await db.prepare(`SELECT client_id, COUNT(*) AS n FROM project_supplies WHERE client_id IN (${ph}) AND picked_up = 0 GROUP BY client_id`).bind(...ids).all();
  for (const r of rows.results || []) map.set(Number(r.client_id), Number(r.n) || 0);
  return map;
}

export async function listSupplies(db, clientId) {
  if (!(await projectReady(db))) return [];
  const rows = await db.prepare('SELECT * FROM project_supplies WHERE client_id = ? ORDER BY sort, id').bind(clientId).all();
  return rows.results || [];
}

export async function saveAgreed(db, clientId, { amount, note, why = 'updated' } = {}) {
  if (!(await projectReady(db))) return { ok: true, skipped: true };
  const parsed = argumentsGiven(amount) ? parseAgreedAmount(amount) : null;
  if (parsed && !parsed.ok) return parsed;
  const hasNote = argumentsGiven(note);
  if (!parsed && !hasNote) return { ok: true, skipped: true };
  const cur = await db.prepare('SELECT agreed_amount, agreed_note FROM clients WHERE id = ?').bind(clientId).first();
  if (!cur) return { ok: false, error: 'Client not found' };
  const nextAmt = parsed ? parsed.value : cur.agreed_amount;
  const nextNote = hasNote ? (str(note, 200) || null) : cur.agreed_note;
  const changed = (nextAmt ?? null) !== (cur.agreed_amount ?? null) || (nextNote || null) !== (cur.agreed_note || null);
  if (!changed) return { ok: true, skipped: true };
  await db.prepare(`UPDATE clients SET agreed_amount = ?, agreed_note = ?, agreed_at = CASE WHEN ? IS NOT NULL THEN datetime('now') ELSE agreed_at END, updated_at = datetime('now') WHERE id = ?`)
    .bind(nextAmt, nextNote, nextAmt, clientId).run();
  const bits = [];
  if (parsed) bits.push(nextAmt == null ? 'cleared agreed amount' : `agreed amount ${money(nextAmt)}`);
  if (hasNote && nextNote) bits.push(nextNote);
  await logEvent(db, clientId, 'system', `${bits.join(' · ') || 'Agreed amount updated'} (${why})`);
  return { ok: true };
}

function argumentsGiven(v) { return v !== undefined; }

export function normalizeSupply(b = {}) {
  const item = str(b.item, 200);
  if (!item) return { ok: false, error: 'Enter a supply item.' };
  return { ok: true, item, qty: str(b.qty, 40) || null, note: str(b.note, 200) || null };
}

export async function addSupplies(db, clientId, items, why = 'added') {
  if (!(await projectReady(db))) return { ok: true, skipped: true, added: 0 };
  const list = Array.isArray(items) ? items : [];
  let added = 0;
  const max = await db.prepare('SELECT COALESCE(MAX(sort), 0) AS s FROM project_supplies WHERE client_id = ?').bind(clientId).first();
  let sort = Number(max && max.s) || 0;
  const countRow = await db.prepare('SELECT COUNT(*) AS n FROM project_supplies WHERE client_id = ?').bind(clientId).first();
  if ((Number(countRow && countRow.n) || 0) + list.length > 100) return { ok: false, error: 'Too many supply items on this project.' };
  for (const raw of list) {
    if (!raw || (raw.item == null && raw.qty == null && raw.note == null)) continue;
    const n = normalizeSupply(raw);
    if (!n.ok) return n;
    sort += 1;
    await db.prepare(`INSERT INTO project_supplies (client_id, item, qty, note, sort) VALUES (?, ?, ?, ?, ?)`).bind(clientId, n.item, n.qty, n.note, sort).run();
    added += 1;
  }
  if (added) await logEvent(db, clientId, 'system', `Added ${added} project ${added === 1 ? 'supply' : 'supplies'} (${why})`);
  return { ok: true, added };
}

export async function decorateClients(db, clients, { estimatesByClient } = {}) {
  const rows = clients || [];
  if (!rows.length) return rows;
  const counts = await suppliesOpenCounts(db, rows.map((c) => c.id));
  return rows.map((c) => {
    const est = estimatesByClient ? (estimatesByClient.get(c.id) || []) : undefined;
    const value = projectValue({
      agreed_amount: c.agreed_amount,
      latest_total: c.latest_total,
      latest_status: c.latest_status,
    }, est);
    return {
      ...c,
      supplies_open: counts.get(Number(c.id)) || 0,
      project_amount: value.source ? value.amount : null,
      project_amount_source: value.source,
    };
  });
}

export async function projectApi(request, url, env, user) {
  const path = url.pathname;
  const db = env.DB;
  const m = path.match(/^\/api\/clients\/(\d+)\/supplies(?:\/(\d+))?$/);
  const agree = path.match(/^\/api\/clients\/(\d+)\/agreement$/);
  if (!m && !agree) return null;
  if (!(await projectReady(db))) return bad('Project agreement is not available yet.', 503);

  if (agree) {
    const id = Number(agree[1]);
    const c = await db.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first();
    if (!c) return bad('Not found', 404);
    if (request.method === 'GET') {
      const supplies = await listSupplies(db, id);
      return json({ client: c, supplies, supplies_open: supplies.filter((s) => !s.picked_up).length, ...projectValue(c) });
    }
    if (request.method === 'PATCH' || request.method === 'POST') {
      const b = await body(request);
      const saved = await saveAgreed(db, id, { amount: b.agreed_amount, note: b.agreed_note, why: 'edited' });
      if (!saved.ok) return bad(saved.error, 400);
      const client = await db.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first();
      return json({ ok: true, client });
    }
    return bad('Method not allowed', 405);
  }

  const clientId = Number(m[1]);
  const supplyId = m[2] ? Number(m[2]) : null;
  const c = await db.prepare('SELECT id FROM clients WHERE id = ?').bind(clientId).first();
  if (!c) return bad('Not found', 404);

  if (!supplyId && request.method === 'GET') {
    const supplies = await listSupplies(db, clientId);
    return json({ supplies, supplies_open: supplies.filter((s) => !s.picked_up).length });
  }
  if (!supplyId && request.method === 'POST') {
    const b = await body(request);
    const items = Array.isArray(b.items) ? b.items : [b];
    const added = await addSupplies(db, clientId, items, 'checklist');
    if (!added.ok) return bad(added.error, 400);
    return json({ ok: true, added: added.added, supplies: await listSupplies(db, clientId) });
  }
  if (supplyId && (request.method === 'PATCH' || request.method === 'POST')) {
    const row = await db.prepare('SELECT * FROM project_supplies WHERE id = ? AND client_id = ?').bind(supplyId, clientId).first();
    if (!row) return bad('Not found', 404);
    const b = await body(request);
    const next = { item: row.item, qty: row.qty, note: row.note };
    if (b.item != null || b.qty != null || b.note != null) {
      const n = normalizeSupply({ item: b.item != null ? b.item : row.item, qty: b.qty !== undefined ? b.qty : row.qty, note: b.note !== undefined ? b.note : row.note });
      if (!n.ok) return bad(n.error, 400);
      next.item = n.item; next.qty = n.qty; next.note = n.note;
    }
    let picked = Number(row.picked_up) ? 1 : 0;
    let pickedAt = row.picked_up_at;
    if (b.picked_up !== undefined) {
      picked = b.picked_up ? 1 : 0;
      pickedAt = picked ? (row.picked_up_at || null) : null;
      if (picked && !row.picked_up) pickedAt = null; // set below with datetime
    }
    if (b.picked_up !== undefined && picked && !row.picked_up) {
      await db.prepare(`UPDATE project_supplies SET item = ?, qty = ?, note = ?, picked_up = 1, picked_up_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`)
        .bind(next.item, next.qty, next.note, supplyId).run();
    } else if (b.picked_up !== undefined && !picked) {
      await db.prepare(`UPDATE project_supplies SET item = ?, qty = ?, note = ?, picked_up = 0, picked_up_at = NULL, updated_at = datetime('now') WHERE id = ?`)
        .bind(next.item, next.qty, next.note, supplyId).run();
    } else {
      await db.prepare(`UPDATE project_supplies SET item = ?, qty = ?, note = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(next.item, next.qty, next.note, supplyId).run();
    }
    return json({ ok: true, supply: await db.prepare('SELECT * FROM project_supplies WHERE id = ?').bind(supplyId).first() });
  }
  if (supplyId && request.method === 'DELETE') {
    const row = await db.prepare('SELECT id FROM project_supplies WHERE id = ? AND client_id = ?').bind(supplyId, clientId).first();
    if (!row) return bad('Not found', 404);
    await db.prepare('DELETE FROM project_supplies WHERE id = ?').bind(supplyId).run();
    return json({ ok: true });
  }
  return bad('Method not allowed', 405);
}
