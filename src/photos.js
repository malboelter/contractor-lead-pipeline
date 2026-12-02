/** Job photos. Uses the R2 binding PHOTOS when present; falls back to D1 (base64 in photo_blobs) so the feature works before R2 is enabled. */
import { json, bad, body, str } from './util.js';

const MAX_BYTES = 1400000; // photos are resized in the browser (about 1600px JPEG), so they are usually 150–500 KB
const MIMES = ['image/jpeg', 'image/png', 'image/webp'];

function toB64(buf) {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b64) { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }

export const photoMeta = (p) => ({ id: p.id, client_id: p.client_id, estimate_id: p.estimate_id, caption: p.caption, show_client: !!p.show_client, width: p.width, height: p.height, bytes: p.bytes, storage: p.storage, created_at: p.created_at, url: `/api/photos/${p.id}/raw` });

export async function listPhotos(db, { clientId, estimateId }) {
  const q = estimateId ? db.prepare('SELECT * FROM photos WHERE estimate_id = ? ORDER BY sort, id').bind(estimateId) : db.prepare('SELECT * FROM photos WHERE client_id = ? ORDER BY created_at DESC, id DESC').bind(clientId);
  return (await q.all()).results.map(photoMeta);
}

async function servePhoto(env, p, cache = 'private, max-age=86400') {
  let data = null;
  if (p.storage === 'r2') { if (!env.PHOTOS) return bad('Photo storage is not connected', 503); const o = await env.PHOTOS.get(p.r2_key); if (!o) return bad('Photo missing', 404); data = o.body; }
  else { const b = await env.DB.prepare('SELECT data FROM photo_blobs WHERE photo_id = ?').bind(p.id).first(); if (!b) return bad('Photo missing', 404); data = fromB64(b.data); }
  return new Response(data, { headers: { 'content-type': p.mime, 'cache-control': cache, 'x-content-type-options': 'nosniff' } });
}

export async function deletePhotoRows(env, rows) {
  for (const p of rows) {
    if (p.storage === 'r2' && env.PHOTOS && p.r2_key) await env.PHOTOS.delete(p.r2_key).catch(() => {});
  }
  if (rows.length) await env.DB.batch(rows.flatMap((p) => [env.DB.prepare('DELETE FROM photo_blobs WHERE photo_id = ?').bind(p.id), env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(p.id)]));
}

/** Public: only photos on this estimate that are marked "show to client". */
export async function publicPhoto(env, tok, photoId) {
  const p = await env.DB.prepare('SELECT p.* FROM photos p JOIN estimates e ON e.id = p.estimate_id WHERE e.share_token = ? AND p.id = ? AND p.show_client = 1').bind(tok, photoId).first();
  if (!p) return bad('Not found', 404);
  return servePhoto(env, p, 'public, max-age=3600');
}
export async function publicPhotoList(db, estimateId, tok) {
  const { results } = await db.prepare('SELECT id, caption, width, height FROM photos WHERE estimate_id = ? AND show_client = 1 ORDER BY sort, id').bind(estimateId).all();
  return results.map((p) => ({ id: p.id, caption: p.caption, width: p.width, height: p.height, url: `/api/public/estimates/${tok}/photos/${p.id}` }));
}

export async function photosApi(request, env, url, path) {
  const db = env.DB, m = request.method;
  let r;
  if (path === '/api/photos' && m === 'POST') {
    const clientId = Number(url.searchParams.get('client_id')) || null;
    let estimateId = Number(url.searchParams.get('estimate_id')) || null;
    let cid = clientId;
    if (estimateId) { const e = await db.prepare('SELECT client_id FROM estimates WHERE id = ?').bind(estimateId).first(); if (!e) return bad('Estimate not found', 404); cid = e.client_id; }
    if (!cid || !(await db.prepare('SELECT id FROM clients WHERE id = ?').bind(cid).first())) return bad('Client not found', 404);
    const mime = (request.headers.get('content-type') || '').split(';')[0].trim();
    if (!MIMES.includes(mime)) return bad('Upload a JPEG, PNG or WebP image');
    const buf = await request.arrayBuffer();
    if (!buf.byteLength) return bad('Empty upload');
    if (buf.byteLength > MAX_BYTES) return bad('That photo is too large after resizing (max 1.4 MB)');
    const caption = str(url.searchParams.get('caption'), 300);
    const show = url.searchParams.get('show_client') === '0' ? 0 : 1;
    const w = Number(url.searchParams.get('w')) || null, h = Number(url.searchParams.get('h')) || null;
    const storage = env.PHOTOS ? 'r2' : 'd1';
    const sort = estimateId ? ((await db.prepare('SELECT coalesce(max(sort),0) + 1 AS s FROM photos WHERE estimate_id = ?').bind(estimateId).first()).s) : 0;
    const res = await db.prepare('INSERT INTO photos (client_id, estimate_id, storage, mime, width, height, bytes, caption, show_client, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(cid, estimateId, storage, mime, w, h, buf.byteLength, caption, show, sort).run();
    const id = res.meta.last_row_id;
    try {
      if (storage === 'r2') { const key = `clients/${cid}/${estimateId || 'general'}/${id}-${crypto.randomUUID().slice(0, 8)}`; await env.PHOTOS.put(key, buf, { httpMetadata: { contentType: mime } }); await db.prepare('UPDATE photos SET r2_key = ? WHERE id = ?').bind(key, id).run(); }
      else await db.prepare('INSERT INTO photo_blobs (photo_id, data) VALUES (?, ?)').bind(id, toB64(buf)).run();
    } catch (e) { await db.prepare('DELETE FROM photos WHERE id = ?').bind(id).run(); throw e; }
    return json({ photo: photoMeta(await db.prepare('SELECT * FROM photos WHERE id = ?').bind(id).first()) });
  }
  if ((r = path.match(/^\/api\/photos\/(\d+)\/raw$/)) && m === 'GET') {
    const p = await db.prepare('SELECT * FROM photos WHERE id = ?').bind(Number(r[1])).first();
    if (!p) return bad('Not found', 404);
    return servePhoto(env, p);
  }
  if ((r = path.match(/^\/api\/photos\/(\d+)$/))) {
    const id = Number(r[1]);
    const p = await db.prepare('SELECT * FROM photos WHERE id = ?').bind(id).first();
    if (!p) return bad('Not found', 404);
    if (m === 'PATCH') {
      const b = await body(request);
      const sets = [], args = [];
      if ('caption' in b) { sets.push('caption = ?'); args.push(str(b.caption, 300)); }
      if ('show_client' in b) { sets.push('show_client = ?'); args.push(b.show_client ? 1 : 0); }
      if ('estimate_id' in b) { const eid = Number(b.estimate_id) || null; if (eid) { const e = await db.prepare('SELECT client_id FROM estimates WHERE id = ?').bind(eid).first(); if (!e || e.client_id !== p.client_id) return bad('That estimate belongs to another client'); } sets.push('estimate_id = ?'); args.push(eid); }
      if (sets.length) await db.prepare(`UPDATE photos SET ${sets.join(', ')} WHERE id = ?`).bind(...args, id).run();
      return json({ photo: photoMeta(await db.prepare('SELECT * FROM photos WHERE id = ?').bind(id).first()) });
    }
    if (m === 'DELETE') { await deletePhotoRows(env, [p]); return json({ ok: true }); }
  }
  return null;
}
