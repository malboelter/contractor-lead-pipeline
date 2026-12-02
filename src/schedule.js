/** Schedule: events CRUD, per-event .ics, and a token-protected subscribable ICS feed. Times are Central Time wall-clock values. */
import { json, bad, body, str, getSettings, token } from './util.js';

export const EVENT_TYPES = { estimate_appt: 'Estimate Appointment', job: 'Job', followup: 'Follow-Up', other: 'Other' };
const D = /^\d{4}-\d{2}-\d{2}$/, T = /^\d{2}:\d{2}$/;
const EV_SQL = `SELECT s.*, cr.name AS crew_name, cr.lead AS crew_lead, c.name AS client_name, c.phone AS client_phone, c.address AS client_address, c.city AS client_city, e.title AS estimate_title, e.total AS estimate_total, e.status AS estimate_status
  FROM schedule_events s LEFT JOIN clients c ON c.id = s.client_id LEFT JOIN estimates e ON e.id = s.estimate_id LEFT JOIN crews cr ON cr.id = s.crew_id`;
const decorate = (r) => ({ ...r, estimate_number: r.estimate_id ? 'EST-' + (1000 + Number(r.estimate_id)) : null, type_label: EVENT_TYPES[r.type] || 'Other' });

function values(b, prev = {}) {
  const v = { ...prev };
  if ('type' in b) v.type = EVENT_TYPES[b.type] ? b.type : 'other';
  for (const k of ['title', 'location', 'notes', 'status_note']) if (k in b) v[k] = str(b[k], k === 'notes' ? 3000 : 300);
  for (const k of ['client_id', 'estimate_id', 'crew_id']) if (k in b) v[k] = Number(b[k]) || null;
  for (const k of ['start_date', 'end_date']) if (k in b) v[k] = D.test(b[k] || '') ? b[k] : null;
  for (const k of ['start_time', 'end_time']) if (k in b) v[k] = T.test(b[k] || '') ? b[k] : null;
  if ('done' in b) v.done = b.done ? 1 : 0;
  if (!v.start_date) return { error: 'Pick a start date' };
  if (!v.end_date || v.end_date < v.start_date) v.end_date = v.start_date;
  if (!v.start_time) v.end_time = null;
  if (v.start_time && v.end_time && v.end_date === v.start_date && v.end_time <= v.start_time) return { error: 'End time must be after the start time' };
  if (!v.title) v.title = EVENT_TYPES[v.type || 'other'];
  return { v };
}

export async function eventsBetween(db, from, to) {
  const { results } = await db.prepare(EV_SQL + ' WHERE s.start_date <= ? AND s.end_date >= ? ORDER BY s.start_date, s.start_time IS NOT NULL, s.start_time, s.id').bind(to, from).all();
  return results.map(decorate);
}

// ---------- iCalendar ----------
const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
function fold(line) {
  const out = []; let cur = '';
  for (const ch of line) { if (new TextEncoder().encode(cur + ch).length > 74) { out.push(cur); cur = ' ' + ch; } else cur += ch; }
  out.push(cur); return out.join('\r\n');
}
const ymd = (d) => d.replace(/-/g, '');
const addDay = (d, n = 1) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const stamp = (s) => (s ? String(s).replace(/[-:]/g, '').replace(' ', 'T').slice(0, 15) + 'Z' : new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z');
const VTZ = ['BEGIN:VTIMEZONE', 'TZID:America/Chicago', 'BEGIN:DAYLIGHT', 'TZOFFSETFROM:-0600', 'TZOFFSETTO:-0500', 'TZNAME:CDT', 'DTSTART:19700308T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0600', 'TZNAME:CST', 'DTSTART:19701101T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD', 'END:VTIMEZONE'];

function vevent(e, host, company) {
  const L = ['BEGIN:VEVENT', `UID:clp-event-${e.id}@${host}`, `DTSTAMP:${stamp(e.updated_at)}`];
  if (e.start_time) {
    L.push(`DTSTART;TZID=America/Chicago:${ymd(e.start_date)}T${e.start_time.replace(':', '')}00`);
    const endT = e.end_time || (() => { const [hh, mm] = e.start_time.split(':').map(Number); const t = Math.min(23 * 60 + 59, hh * 60 + mm + 60); return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); })();
    L.push(`DTEND;TZID=America/Chicago:${ymd(e.end_date)}T${endT.replace(':', '')}00`);
  } else {
    L.push(`DTSTART;VALUE=DATE:${ymd(e.start_date)}`, `DTEND;VALUE=DATE:${ymd(addDay(e.end_date))}`);
  }
  const who = e.client_name ? ` · ${e.client_name}` : '';
  L.push(`SUMMARY:${esc((e.type === 'job' ? '🎨 ' : e.type === 'estimate_appt' ? '📋 ' : e.type === 'followup' ? '📞 ' : '') + e.title + who)}`);
  const loc = e.location || [e.client_address, e.client_city].filter(Boolean).join(', ');
  if (loc) L.push(`LOCATION:${esc(loc)}`);
  const desc = [EVENT_TYPES[e.type], e.crew_name && `Crew: ${e.crew_name}${e.crew_lead ? ' (' + e.crew_lead + ')' : ''}`, e.client_name && `Client: ${e.client_name}${e.client_phone ? ' · ' + e.client_phone : ''}`, e.estimate_id && `Estimate: EST-${1000 + e.estimate_id}${e.estimate_title ? ' · ' + e.estimate_title : ''}`, e.notes, company && `From ${company} (Paint Bot)`].filter(Boolean).join('\n');
  L.push(`DESCRIPTION:${esc(desc)}`, `CATEGORIES:${esc(EVENT_TYPES[e.type] || 'Other')}`, 'TRANSP:' + (e.start_time ? 'OPAQUE' : 'TRANSPARENT'));
  if (e.done) L.push('STATUS:CONFIRMED');
  L.push('END:VEVENT');
  return L;
}
function calendar(events, host, name, company) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Contractor Lead Pipeline//Schedule//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(name)}`, 'X-WR-TIMEZONE:America/Chicago', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H', ...VTZ];
  for (const e of events) L.push(...vevent(e, host, company));
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
const icsResponse = (text, filename, inline = false) => new Response(text, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${filename}"`, 'cache-control': 'no-store' } });

/** Public subscribable feed: /ics/<token>/schedule.ics (token lives in settings; rotate it from the Schedule tab). */
export async function icsFeed(env, url, tok) {
  const s = await getSettings(env.DB);
  if (!s.ics_token || tok !== s.ics_token) return bad('Not found', 404);
  const from = new Date(); from.setUTCDate(from.getUTCDate() - 90);
  const { results } = await env.DB.prepare(EV_SQL + ' WHERE s.end_date >= ? ORDER BY s.start_date LIMIT 2000').bind(from.toISOString().slice(0, 10)).all();
  return icsResponse(calendar(results, url.hostname, `${s.company_name || 'Acme Painting'} Schedule`, s.company_name), 'schedule.ics', true);
}

export async function scheduleApi(request, env, url, path) {
  const db = env.DB, m = request.method;
  let r;
  if (path === '/api/schedule' && m === 'GET') {
    const from = D.test(url.searchParams.get('from') || '') ? url.searchParams.get('from') : new Date().toISOString().slice(0, 10);
    const to = D.test(url.searchParams.get('to') || '') ? url.searchParams.get('to') : addDay(from, 42);
    const s = await getSettings(db);
    return json({ events: await eventsBetween(db, from, to), types: EVENT_TYPES, feed_path: s.ics_token ? `/ics/${s.ics_token}/schedule.ics` : null });
  }
  if (path === '/api/schedule' && m === 'POST') {
    const { v, error } = values(await body(request), { type: 'other' });
    if (error) return bad(error);
    if (v.estimate_id && !v.client_id) { const e = await db.prepare('SELECT client_id FROM estimates WHERE id = ?').bind(v.estimate_id).first(); if (e) v.client_id = e.client_id; }
    const res = await db.prepare('INSERT INTO schedule_events (type, title, client_id, estimate_id, start_date, end_date, start_time, end_time, location, notes, done, crew_id, status_note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(v.type, v.title, v.client_id ?? null, v.estimate_id ?? null, v.start_date, v.end_date, v.start_time ?? null, v.end_time ?? null, v.location ?? null, v.notes ?? null, v.done || 0, v.crew_id ?? null, v.status_note ?? null).run();
    const id = res.meta.last_row_id;
    if (v.client_id) await db.prepare('INSERT INTO client_events (client_id, kind, body) VALUES (?, ?, ?)').bind(v.client_id, 'system', `Scheduled ${EVENT_TYPES[v.type]}: ${v.title} on ${v.start_date}${v.end_date !== v.start_date ? ' to ' + v.end_date : ''}${v.start_time ? ' at ' + v.start_time : ''}`).run();
    return json({ event: decorate(await db.prepare(EV_SQL + ' WHERE s.id = ?').bind(id).first()) });
  }
  if (path === '/api/schedule/feed/rotate' && m === 'POST') {
    await db.prepare("INSERT INTO settings (key, value) VALUES ('ics_token', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(token()).run();
    const s = await getSettings(db);
    return json({ feed_path: `/ics/${s.ics_token}/schedule.ics` });
  }
  if ((r = path.match(/^\/api\/schedule\/(\d+)\.ics$/)) && m === 'GET') {
    const e = await db.prepare(EV_SQL + ' WHERE s.id = ?').bind(Number(r[1])).first();
    if (!e) return bad('Not found', 404);
    const s = await getSettings(db);
    const fname = (e.title + (e.client_name ? '-' + e.client_name : '')).replace(/[^\w-]+/g, '-').replace(/-+/g, '-').slice(0, 60) + '.ics';
    return icsResponse(calendar([e], url.hostname, s.company_name || 'Acme Painting', s.company_name), fname);
  }
  if ((r = path.match(/^\/api\/schedule\/(\d+)$/))) {
    const id = Number(r[1]);
    const prev = await db.prepare('SELECT * FROM schedule_events WHERE id = ?').bind(id).first();
    if (!prev) return bad('Not found', 404);
    if (m === 'PATCH') {
      const { v, error } = values(await body(request), prev);
      if (error) return bad(error);
      await db.prepare(`UPDATE schedule_events SET type = ?, title = ?, client_id = ?, estimate_id = ?, start_date = ?, end_date = ?, start_time = ?, end_time = ?, location = ?, notes = ?, done = ?, crew_id = ?, status_note = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(v.type, v.title, v.client_id ?? null, v.estimate_id ?? null, v.start_date, v.end_date, v.start_time ?? null, v.end_time ?? null, v.location ?? null, v.notes ?? null, v.done || 0, v.crew_id ?? null, v.status_note ?? null, id).run();
      return json({ event: decorate(await db.prepare(EV_SQL + ' WHERE s.id = ?').bind(id).first()) });
    }
    if (m === 'DELETE') { await db.prepare('DELETE FROM schedule_events WHERE id = ?').bind(id).run(); return json({ ok: true }); }
  }
  return null;
}
