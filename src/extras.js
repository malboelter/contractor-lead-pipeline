/** Color catalog, structured estimate colors, crews, weather (Open-Meteo, cached in D1), and the redesigned Today dashboard data. */
import { json, bad, body, str, getSettings, STAGES } from './util.js';
import { stagePipelineValue } from './project.js';
import { eventsBetween } from './schedule.js';
import { loadOutreach } from './outreach.js';

export const SHEENS = ['Flat', 'Matte', 'Eggshell', 'Satin', 'Semi-Gloss', 'Gloss'];
const TZ = 'America/Chicago';
const ctDay = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: TZ });
const addDay = (d, n = 1) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const utc = (s) => new Date(String(s).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? '' : 'Z'));
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export async function colorsForEstimates(db, ids) {
  if (!ids.length) return new Map();
  const out = new Map();
  for (let i = 0; i < ids.length; i += 80) {
    const part = ids.slice(i, i + 80);
    const { results } = await db.prepare(`SELECT ec.*, coalesce(ec.hex, c.hex) AS hex, coalesce(ec.name, c.name) AS name, c.code AS code, c.family AS family
      FROM estimate_colors ec LEFT JOIN colors c ON c.brand = ec.brand AND c.number = ec.color_number WHERE ec.estimate_id IN (${part.map(() => '?').join(',')}) ORDER BY ec.sort, ec.id`).bind(...part).all();
    for (const r of results) { if (!out.has(r.estimate_id)) out.set(r.estimate_id, []); out.get(r.estimate_id).push({ ...r, code: r.code || (r.color_number ? r.color_number.replace(/^SW/, 'SW ') : null) }); }
  }
  return out;
}

async function weather(db, s) {
  const lat = Number(s.weather_lat) || 39.78, lon = Number(s.weather_lon) || -89.65, th = Number(s.weather_threshold_f) || 50;
  const key = `${lat},${lon}`;
  let cache = null; try { cache = JSON.parse(s.weather_cache || 'null'); } catch {}
  let data = cache && cache.key === key && Date.now() - cache.at < 2 * 3600 * 1000 ? cache.data : null;
  let error = null;
  if (!data) {
    try {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&temperature_unit=fahrenheit&timezone=America%2FChicago&forecast_days=7`;
      const r = await fetch(u, { cf: { cacheTtl: 3600 } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      data = j.daily.time.map((d, i) => ({ date: d, high: Math.round(j.daily.temperature_2m_max[i]), low: Math.round(j.daily.temperature_2m_min[i]), rain: j.daily.precipitation_probability_max ? j.daily.precipitation_probability_max[i] : null, code: j.daily.weather_code ? j.daily.weather_code[i] : null }));
      await db.prepare("INSERT INTO settings (key, value) VALUES ('weather_cache', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify({ key, at: Date.now(), data })).run();
    } catch (e) { error = 'Forecast unavailable right now'; data = cache ? cache.data : null; }
  }
  if (!data) return { error, threshold: th, place: s.weather_place || s.weather_zip, days: [] };
  const today = ctDay();
  const days = data.filter((d) => d.date >= today).slice(0, 5).map((d) => ({ ...d, good: d.high >= th && (d.rain == null || d.rain < 50), dow: new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }), long: new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) }));
  const good = days.filter((d) => d.good);
  const names = (a) => a.map((d) => (d.date === today ? 'today' : d.long));
  const list = (a) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  let summary;
  if (!days.length) summary = 'No forecast yet.';
  else if (!good.length) summary = `No good exterior days in the next ${days.length} days. Highs stay under ${th}°F or rain is likely.`;
  else if (good.length === days.length) summary = `All ${days.length} days look good for exterior work.`;
  else {
    const lastGood = days.map((d) => d.good).lastIndexOf(true);
    const n = names(good); const g = list(n);
    summary = `${g[0].toUpperCase() + g.slice(1)} ${good.length === 1 ? 'is the' : 'are the'} ${lastGood < days.length - 1 ? 'last ' : ''}good exterior day${good.length === 1 ? '' : 's'} this stretch.`;
  }
  return { threshold: th, place: s.weather_place || s.weather_zip, zip: s.weather_zip, days, summary, error, source: 'Open-Meteo' };
}

/** Issued invoices that still have a balance. Draft, paid, void, and zero balances are not outstanding. */
export async function invoicesOutKpi(db) {
  const table = await db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'invoices'`).first();
  if (!table) return { count: 0, balance_cents: 0 };
  const row = await db.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(balance_cents), 0) AS balance_cents FROM invoices WHERE status = 'issued' AND balance_cents > 0`).first();
  return { count: Number(row && row.count) || 0, balance_cents: Number(row && row.balance_cents) || 0 };
}

/** Redesigned Today dashboard data (computed in one pass; tiny data volume). */
export async function todayDashboard(db) {
  const s = await getSettings(db);
  const today = ctDay(), tomorrow = addDay(today), month = today.slice(0, 7);
  const [est, cl, crews] = await Promise.all([
    db.prepare(`SELECT e.id, e.client_id, e.title, e.status, e.total, e.sent_at, e.accepted_at, e.job_type, e.job_input, e.view_count, c.name AS client_name, c.city AS client_city, c.address AS client_address, c.stage AS client_stage, c.email AS client_email, c.phone AS client_phone FROM estimates e JOIN clients c ON c.id = e.client_id`).all(),
    db.prepare('SELECT id, stage, agreed_amount FROM clients').all(),
    db.prepare('SELECT * FROM crews WHERE active = 1 ORDER BY sort, name').all(),
  ]);
  const E = est.results;
  const open = E.filter((e) => ['draft', 'sent', 'accepted'].includes(e.status));
  const stagesUsed = new Set(open.map((e) => e.status));
  const booked = E.filter((e) => ['accepted', 'completed'].includes(e.status) && e.accepted_at && ctDay(utc(e.accepted_at)).slice(0, 7) === month);
  const sent = E.filter((e) => e.status === 'sent').map((e) => ({ id: e.id, client_id: e.client_id, client_name: e.client_name, title: e.title, total: e.total, sent_at: e.sent_at, days: Math.max(0, Math.floor((Date.now() - utc(e.sent_at || new Date().toISOString())) / 86400000)), view_count: e.view_count, summary: jobSummary(e) })).sort((a, b) => b.days - a.days);
  const goal = Number(s.monthly_goal) || 0;
  const bookedSum = r2(booked.reduce((a, e) => a + (Number(e.total) || 0), 0));

  // Pipeline by stage: accepted/completed estimate total, else agreed amount if no estimate, else latest estimate total. Never sum both.
  const byClient = new Map();
  for (const e of E) { const arr = byClient.get(e.client_id) || []; arr.push(e); byClient.set(e.client_id, arr); }
  const pipeline = STAGES.filter((x) => x.key !== 'lost').map((st) => { const cs = cl.results.filter((c) => c.stage === st.key); return { key: st.key, label: st.label, count: cs.length, value: r2(cs.reduce((a, c) => a + stagePipelineValue(c, byClient.get(c.id) || []), 0)) }; });

  // On site today + tomorrow's paint.
  const evToday = await eventsBetween(db, today, today);
  const evTomorrow = await eventsBetween(db, tomorrow, tomorrow);
  const jobIds = [...new Set([...evToday, ...evTomorrow].filter((e) => e.estimate_id).map((e) => e.estimate_id))];
  const colors = await colorsForEstimates(db, jobIds);
  const crewById = new Map(crews.results.map((c) => [c.id, c]));
  const estById = new Map(E.map((e) => [e.id, e]));
  const dayCount = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000) + 1;
  const onSite = evToday.filter((e) => e.type === 'job').map((ev) => {
    const total = dayCount(ev.start_date, ev.end_date), day = dayCount(ev.start_date, today);
    const est2 = ev.estimate_id ? estById.get(ev.estimate_id) : null;
    const status = ev.done ? 'Done' : day === total ? 'Wraps today' : day === 1 ? 'Started' : 'On track';
    return { id: ev.id, title: ev.title, client_id: ev.client_id, client_name: ev.client_name, town: ev.client_city || '', location: ev.location || [ev.client_address, ev.client_city].filter(Boolean).join(', '),
      description: (est2 && jobSummary(est2)) || ev.notes || '', note: ev.status_note || (ev.notes ? String(ev.notes).split('\n')[0].slice(0, 80) : ''), crew: ev.crew_id ? crewById.get(ev.crew_id) || null : null,
      day, total, status, estimate_id: ev.estimate_id, start_time: ev.start_time, colors: (colors.get(ev.estimate_id) || []).map(colorChip) };
  });
  const otherToday = evToday.filter((e) => e.type !== 'job').map((e) => ({ id: e.id, type: e.type, type_label: e.type_label, title: e.title, client_id: e.client_id, client_name: e.client_name, start_time: e.start_time, end_time: e.end_time, location: e.location || [e.client_address, e.client_city].filter(Boolean).join(', ') }));
  const pickup = [];
  const seenEst = new Set();
  for (const ev of evTomorrow.filter((e) => e.type === 'job' && e.estimate_id && !seenEst.has(e.estimate_id) && seenEst.add(e.estimate_id))) for (const c of colors.get(ev.estimate_id) || []) pickup.push({ key: `${tomorrow}:${c.id}`, ...colorChip(c), gallons: c.gallons, product: c.product, job: ev.client_name || ev.title, event_id: ev.id, starts_tomorrow: ev.start_date === tomorrow });

  const wraps = onSite.filter((j) => j.status === 'Wraps today').length;
  const crewsOut = new Set(onSite.map((j) => (j.crew ? 'c' + j.crew.id : 'e' + j.id))).size;
  const followNeeded = sent.filter((x) => x.days >= 3).length;
  const parts = [];
  if (onSite.length) parts.push(`${crewsOut} crew${crewsOut === 1 ? '' : 's'} on site`);
  if (wraps) parts.push(`${wraps} job${wraps === 1 ? '' : 's'} wrap${wraps === 1 ? 's' : ''} up`);
  if (followNeeded) parts.push(`${followNeeded} estimate${followNeeded === 1 ? '' : 's'} need${followNeeded === 1 ? 's' : ''} a follow up`);
  const summary = parts.length ? parts.join(', ').replace(/, ([^,]*)$/, parts.length > 2 ? ', and $1' : ' and $1') + '.' : (E.length ? 'Nothing scheduled today. A good day to follow up and line up the next job.' : 'Welcome to Acme Painting. Log your first lead to get started.');

  return {
    today, tomorrow, summary,
    kpis: {
      open_pipeline: { value: r2(open.reduce((a, e) => a + (Number(e.total) || 0), 0)), jobs: open.length, stages: stagesUsed.size },
      booked_month: { value: bookedSum, count: booked.length, goal, pct: goal ? Math.min(1, bookedSum / goal) : null, month_label: new Date(today + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' }) },
      estimates_out: { count: sent.length, value: r2(sent.reduce((a, e) => a + (Number(e.total) || 0), 0)), oldest_days: sent.length ? sent[0].days : null },
      invoices_out: await invoicesOutKpi(db),
    },
    outreach: await loadOutreach(db),
    on_site: onSite, other_today: otherToday, waiting: sent, pipeline, paint_pickup: pickup, weather: await weather(db, s), crews_count: crews.results.length,
  };
}
const colorChip = (c) => ({ id: c.id, brand: c.brand, number: c.color_number, code: c.code, name: c.name, hex: c.hex, sheen: c.sheen, gallons: c.gallons, area: c.area });
function jobSummary(e) {
  let j = null; try { j = e.job_input ? JSON.parse(e.job_input) : null; } catch {}
  const rooms = j && Array.isArray(j.rooms) ? j.rooms.map((r) => String(r.name || '').trim()).filter(Boolean) : [];
  const type = e.job_type ? e.job_type[0].toUpperCase() + e.job_type.slice(1) : '';
  if (j && j.description) { const d = String(j.description).split(/[.\n]/)[0].trim(); if (d) return d.length > 90 ? d.slice(0, 89) + '…' : d; }
  if (rooms.length) return `${type ? type + ' · ' : ''}${rooms.slice(0, 4).join(', ')}${rooms.length > 4 ? ` +${rooms.length - 4}` : ''}`;
  return e.title || type;
}

export async function extrasApi(request, env, url, path) {
  const db = env.DB, m = request.method;
  let r;
  if (path === '/api/colors' && m === 'GET') {
    const brand = url.searchParams.get('brand') || 'Sherwin-Williams';
    const { results } = await db.prepare('SELECT number, code, name, hex, family, lrv, interior, exterior, archived FROM colors WHERE brand = ? ORDER BY archived, number').bind(brand).all();
    // Compact arrays keep the full catalog small (about 120 KB) so the picker can search instantly in the browser.
    return new Response(JSON.stringify({ brand, fields: ['number', 'code', 'name', 'hex', 'family', 'lrv', 'interior', 'exterior', 'archived'], colors: results.map((c) => [c.number, c.code, c.name, c.hex, c.family, c.lrv, c.interior, c.exterior, c.archived]), source: 'Sherwin-Williams public color service (api.sherwin-williams.com/shared-color-service)' }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, max-age=86400' } });
  }
  if ((r = path.match(/^\/api\/estimates\/(\d+)\/paint-colors$/)) && m === 'PUT') {
    const id = Number(r[1]);
    if (!(await db.prepare('SELECT id FROM estimates WHERE id = ?').bind(id).first())) return bad('Estimate not found', 404);
    const b = await body(request);
    const list = (Array.isArray(b.colors) ? b.colors : []).slice(0, 40);
    const stmts = [db.prepare('DELETE FROM estimate_colors WHERE estimate_id = ?').bind(id)];
    list.forEach((c, i) => {
      const num = str(c.number || c.color_number, 20); const hex = /^#?[0-9a-f]{6}$/i.test(c.hex || '') ? String(c.hex).replace('#', '').toUpperCase() : null;
      const g = Number(c.gallons); 
      stmts.push(db.prepare('INSERT INTO estimate_colors (estimate_id, brand, color_number, name, hex, sheen, product, area, gallons, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, str(c.brand, 60) || 'Sherwin-Williams', num ? num.toUpperCase().replace(/\s+/g, '') : null, str(c.name, 100), hex, SHEENS.includes(c.sheen) ? c.sheen : str(c.sheen, 30), str(c.product, 100), str(c.area, 100), Number.isFinite(g) && g > 0 ? Math.round(g * 4) / 4 : null, i));
    });
    await db.batch(stmts);
    return json({ colors: (await colorsForEstimates(db, [id])).get(id) || [] });
  }
  if (path === '/api/crews' && m === 'GET') return json({ crews: (await db.prepare('SELECT * FROM crews ORDER BY active DESC, sort, name').all()).results });
  if (path === '/api/crews' && m === 'POST') {
    const b = await body(request); const name = str(b.name, 60); if (!name) return bad('Crew name is required');
    const res = await db.prepare('INSERT INTO crews (name, lead, phone, sort) VALUES (?, ?, ?, ?)').bind(name, str(b.lead, 80), str(b.phone, 40), Number(b.sort) || 0).run();
    return json({ crew: await db.prepare('SELECT * FROM crews WHERE id = ?').bind(res.meta.last_row_id).first() });
  }
  if ((r = path.match(/^\/api\/crews\/(\d+)$/))) {
    const id = Number(r[1]);
    if (m === 'PATCH') { const b = await body(request); const sets = [], args = []; for (const k of ['name', 'lead', 'phone']) if (k in b) { sets.push(k + ' = ?'); args.push(str(b[k], 80)); } if ('active' in b) { sets.push('active = ?'); args.push(b.active ? 1 : 0); } if ('name' in b && !str(b.name)) return bad('Crew name is required'); if (sets.length) await db.prepare(`UPDATE crews SET ${sets.join(', ')} WHERE id = ?`).bind(...args, id).run(); return json({ crew: await db.prepare('SELECT * FROM crews WHERE id = ?').bind(id).first() }); }
    if (m === 'DELETE') { await db.batch([db.prepare('UPDATE schedule_events SET crew_id = NULL WHERE crew_id = ?').bind(id), db.prepare('DELETE FROM crews WHERE id = ?').bind(id)]); return json({ ok: true }); }
  }
  if (path === '/api/today/dashboard' && m === 'GET') return json(await todayDashboard(db));
  return null;
}
