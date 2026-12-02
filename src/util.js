export function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}
export function bad(msg, status = 400) { return json({ error: msg }, status); }
export async function body(request) { try { return await request.json(); } catch { return {}; } }
export function str(v, max = 2000) { if (v === undefined || v === null) return null; const s = String(v).trim(); return s ? s.slice(0, max) : null; }
export function token() { const a = new Uint8Array(16); crypto.getRandomValues(a); return [...a].map((b) => b.toString(16).padStart(2, '0')).join(''); }
export const STAGES = [
  { key: 'potential', label: 'Potential Clients' },
  { key: 'estimate_sent', label: 'Estimates Sent' },
  { key: 'in_process', label: 'Projects In Process' },
  { key: 'past', label: 'Past Clients' },
  { key: 'lost', label: 'Lost / Archived' },
];
export const STAGE_KEYS = STAGES.map((s) => s.key);
export const stageLabel = (k) => (STAGES.find((s) => s.key === k) || { label: k }).label;
export async function getSettings(db) {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  const o = {}; for (const r of results) o[r.key] = r.value; return o;
}
export async function logEvent(db, clientId, kind, bodyText, key = null) {
  return db.prepare('INSERT INTO client_events (client_id, kind, key, body) VALUES (?, ?, ?, ?)').bind(clientId, kind, key, bodyText).run();
}
