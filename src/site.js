// Public endpoints for the marketing site (your marketing site).
// CORS is limited to SITE_ORIGINS (comma-separated). After a lead is saved,
// notifyWebsiteLead emails the owner when the EMAIL binding is configured.
// A send failure never blocks the save.
import { json, bad, str, logEvent } from './util.js';
import { notifyWebsiteLead } from './site-alert.js';

const SERVICES = { interior: 'Interior painting', exterior: 'Exterior painting', wallpaper: 'Wallpaper', decorative: 'Decorative walls', other: 'Not sure yet' };
const TIMELINES = { asap: 'As soon as possible', '1-3m': 'In 1–3 months', '3-6m': 'In 3–6 months', planning: 'Just planning' };

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  const list = String(env.SITE_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.includes(origin) ? origin : null;
}
function cors(res, origin) {
  if (origin) {
    res.headers.set('Access-Control-Allow-Origin', origin);
    res.headers.set('Vary', 'Origin');
    res.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.headers.set('Access-Control-Allow-Headers', 'content-type');
    res.headers.set('Access-Control-Max-Age', '86400');
  }
  return res;
}
const ctDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
async function sha(s) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32); }

export async function siteApi(request, env, path) {
  const origin = allowedOrigin(request, env);
  if (request.method === 'OPTIONS') return cors(new Response(null, { status: origin ? 204 : 403 }), origin);
  if (path === '/api/public/colors' && request.method === 'GET') {
    const { results } = await env.DB.prepare(`SELECT number, code, name, hex, family, lrv, interior, exterior FROM colors WHERE brand = 'Sherwin-Williams' AND archived = 0 ORDER BY number`).all();
    const res = new Response(JSON.stringify({ brand: 'Sherwin-Williams', fields: ['number', 'code', 'name', 'hex', 'family', 'lrv', 'interior', 'exterior'], colors: results.map((c) => [c.number, c.code, c.name, c.hex, c.family, c.lrv, c.interior, c.exterior]) }),
      { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=86400' } });
    return cors(res, origin || (String(env.SITE_ORIGINS || '') ? null : '*'));
  }
  if (path === '/api/public/lead' && request.method === 'POST') {
    if (!origin) return bad('Not allowed', 403);
    let b; try { b = await request.json(); } catch { return cors(bad('Please try again.'), origin); }
    const fail = (msg, status = 400) => cors(bad(msg, status), origin);
    // Honeypot + minimum fill time: quietly accept bots without saving anything.
    if (str(b.website) || (Number(b.elapsed_ms) || 0) < 2500) return cors(json({ ok: true }), origin);
    const name = str(b.name, 120), email = str(b.email, 200), phone = str(b.phone, 40);
    if (!name) return fail('Please share your name.');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fail('Please enter a valid email address.');
    if (!b.consent) return fail('Please check the consent box so we can contact you.');
    const services = (Array.isArray(b.services) ? b.services : []).filter((s) => SERVICES[s]).slice(0, 5);
    const timeline = TIMELINES[b.timeline] ? b.timeline : null;
    const details = str(b.details, 3000), address = str(b.address, 300), town = str(b.town, 100);
    // Rate limit: 4 requests per IP per hour, 60 per day overall.
    const db = env.DB;
    const ipHash = await sha((request.headers.get('CF-Connecting-IP') || 'unknown') + '|clp-lead');
    const [mine, all, same] = await Promise.all([
      db.prepare(`SELECT COUNT(*) AS n FROM site_lead_log WHERE ip_hash = ? AND created_at > datetime('now', '-1 hour')`).bind(ipHash).first(),
      db.prepare(`SELECT COUNT(*) AS n FROM site_lead_log WHERE created_at > datetime('now', '-1 day')`).first(),
      db.prepare(`SELECT COUNT(*) AS n FROM clients WHERE source = 'Website' AND lower(email) = lower(?) AND created_at > datetime('now', '-1 hour')`).bind(email).first(),
    ]);
    if (mine.n >= 4 || all.n >= 60 || same.n >= 3) return fail('We have received several requests from you already. Please try again a little later.', 429);
    const svcText = services.map((s) => SERVICES[s]).join(', ') || 'Not specified';
    const notes = [`Website request · ${svcText}`, timeline ? `Timeline: ${TIMELINES[timeline]}` : null, details ? `Details: ${details}` : null].filter(Boolean).join('\n');
    const ins = await db.prepare(`INSERT INTO clients (name, email, phone, address, city, source, notes, stage) VALUES (?, ?, ?, ?, ?, 'Website', ?, 'potential')`).bind(name, email, phone, address, town, notes).run();
    const cid = ins.meta.last_row_id;
    await db.batch([
      db.prepare(`INSERT INTO client_events (client_id, kind, body) VALUES (?, 'system', ?)`).bind(cid, 'Created from website estimate request as Potential Clients'),
      db.prepare(`INSERT INTO client_events (client_id, kind, body) VALUES (?, 'note', ?)`).bind(cid, `Website estimate request\nServices: ${svcText}\nTimeline: ${timeline ? TIMELINES[timeline] : 'Not specified'}\nTown: ${town || '—'}${address ? '\nAddress: ' + address : ''}${phone ? '\nPhone: ' + phone : ''}\n\n${details || '(no details)'}`),
      db.prepare(`INSERT INTO todos (client_id, title, due_date) VALUES (?, ?, ?)`).bind(cid, `New website lead: ${name}${town ? ' (' + town + ')' : ''}`, ctDate()),
      db.prepare(`INSERT INTO site_lead_log (ip_hash) VALUES (?)`).bind(ipHash),
      db.prepare(`DELETE FROM site_lead_log WHERE created_at < datetime('now', '-2 days')`),
    ]);
    await notifyWebsiteLead(env, {
      id: cid,
      name,
      email,
      phone,
      address,
      city: town,
      services: svcText,
      timeline: timeline ? TIMELINES[timeline] : '',
      details,
    });
    return cors(json({ ok: true }), origin);
  }
  return null;
}
