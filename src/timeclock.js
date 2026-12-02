// Private employee time clock. Sign-in stays the dashboard Google account.
import { json, bad, body } from './util.js';
import { chicagoDate, chicagoWeek, csvEscape, entryMinutes, summarizeWeek } from '../public/timeclock.js';

function clean(value, max) {
  if (value == null) return '';
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function when(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  return date.toISOString();
}

async function ready(db) {
  const row = await db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'employees'`).first();
  return !!row;
}

function publicEmployee(row) {
  return {
    id: row.id, name: row.name, phone: row.phone, email: row.email,
    hourly_rate_cents: row.hourly_rate_cents == null ? null : Number(row.hourly_rate_cents),
    active: !!row.active, created_at: row.created_at, updated_at: row.updated_at,
  };
}

function publicEntry(row) {
  const spot = (prefix) => ({
    lat: row[prefix + '_lat'],
    lng: row[prefix + '_lng'],
    accuracy_m: row[prefix + '_accuracy_m'],
    captured_at: row[prefix + '_captured_at'],
    location_status: row[prefix + '_location_status'],
  });
  return {
    id: row.id, employee_id: row.employee_id, estimate_id: row.estimate_id,
    clock_in_at: row.clock_in_at, clock_out_at: row.clock_out_at,
    break_minutes: Number(row.break_minutes) || 0, notes: row.notes,
    edited: !!row.edited, edited_at: row.edited_at,
    minutes: entryMinutes(row),
    clock_in_location: spot('in'),
    clock_out_location: spot('out'),
    created_at: row.created_at, updated_at: row.updated_at,
  };
}

function locationFix(raw) {
  const blank = { lat: null, lng: null, accuracy_m: null, captured_at: null, location_status: null };
  if (!raw || typeof raw !== 'object') return blank;
  const named = ['denied', 'unavailable', 'timeout'].includes(raw.location_status) ? raw.location_status : null;
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  const ok = Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  if (!ok) return { ...blank, location_status: named || (raw.lat != null || raw.lng != null ? 'unavailable' : null) };
  let accuracy = Number(raw.accuracy_m);
  if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100000) accuracy = null;
  return { lat, lng, accuracy_m: accuracy, captured_at: when(raw.captured_at) || new Date().toISOString(), location_status: null };
}

function rateCents(value) {
  if (value == null || value === '') return { ok: true, value: null };
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 1000000) return { ok: false, error: 'Hourly rate must be a whole number of cents, or blank.' };
  return { ok: true, value: n };
}

async function openEntry(db, employeeId) {
  return db.prepare('SELECT * FROM time_entries WHERE employee_id = ? AND clock_out_at IS NULL').bind(employeeId).first();
}

export async function laborForEstimate(db, estimateId) {
  const table = await db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'time_entries'`).first();
  if (!table) return null;
  const { results } = await db.prepare(`SELECT te.clock_in_at, te.clock_out_at, te.break_minutes, e.hourly_rate_cents
    FROM time_entries te JOIN employees e ON e.id = te.employee_id
    WHERE te.estimate_id = ? AND te.clock_out_at IS NOT NULL`).bind(estimateId).all();
  let minutes = 0;
  let cost = 0;
  for (const row of results) {
    const mins = entryMinutes(row);
    if (mins == null) continue;
    minutes += mins;
    const rate = Number(row.hourly_rate_cents);
    if (Number.isFinite(rate) && rate > 0) cost += Math.round(mins / 60 * rate);
  }
  return { minutes, hours: Math.round(minutes) / 60, cost_cents: cost, entries: results.length };
}

function csvFor(entries, employees) {
  const names = new Map(employees.map((emp) => [emp.id, emp.name]));
  const header = ['employee', 'clock_in_chicago', 'clock_out_chicago', 'break_minutes', 'hours', 'estimate_id', 'notes', 'edited', 'in_lat', 'in_lng', 'in_accuracy_m', 'in_location_status', 'out_lat', 'out_lng', 'out_accuracy_m', 'out_location_status'];
  const lines = [header.join(',')];
  for (const entry of entries) {
    const minutes = entryMinutes(entry);
    lines.push([
      csvEscape(names.get(entry.employee_id) || ''),
      csvEscape(entry.clock_in_at),
      csvEscape(entry.clock_out_at || ''),
      entry.break_minutes || 0,
      minutes == null ? '' : (Math.round(minutes / 60 * 100) / 100),
      entry.estimate_id || '',
      csvEscape(entry.notes || ''),
      entry.edited ? 'yes' : '',
      entry.in_lat ?? '',
      entry.in_lng ?? '',
      entry.in_accuracy_m ?? '',
      csvEscape(entry.in_location_status || ''),
      entry.out_lat ?? '',
      entry.out_lng ?? '',
      entry.out_accuracy_m ?? '',
      csvEscape(entry.out_location_status || ''),
    ].join(','));
  }
  return lines.join('\n') + '\n';
}

export async function timeclockApi(request, env, url, path) {
  const db = env.DB;
  const m = request.method;
  if (!(await ready(db))) return bad('Apply schema/migrations/018_timeclock.sql first.', 503);
  if (path === '/api/employees' && m === 'GET') {
    const { results } = await db.prepare('SELECT * FROM employees ORDER BY active DESC, name COLLATE NOCASE, id').all();
    const open = (await db.prepare('SELECT * FROM time_entries WHERE clock_out_at IS NULL').all()).results;
    return json({ employees: results.map(publicEmployee), open: open.map(publicEntry) });
  }
  if (path === '/api/employees' && m === 'POST') {
    const b = await body(request);
    const name = clean(b.name, 80);
    if (!name) return bad('Employee name is required.');
    const rate = rateCents(b.hourly_rate_cents);
    if (!rate.ok) return bad(rate.error);
    const res = await db.prepare('INSERT INTO employees (name, phone, email, hourly_rate_cents, active) VALUES (?, ?, ?, ?, 1)')
      .bind(name, clean(b.phone, 40) || null, clean(b.email, 200) || null, rate.value).run();
    const row = await db.prepare('SELECT * FROM employees WHERE id = ?').bind(res.meta.last_row_id).first();
    return json({ employee: publicEmployee(row) });
  }
  const emp = path.match(/^\/api\/employees\/(\d+)$/);
  if (emp && m === 'PUT') {
    const id = Number(emp[1]);
    const row = await db.prepare('SELECT * FROM employees WHERE id = ?').bind(id).first();
    if (!row) return bad('Employee not found', 404);
    const b = await body(request);
    const name = clean(b.name, 80);
    if (!name) return bad('Employee name is required.');
    const rate = rateCents(b.hourly_rate_cents);
    if (!rate.ok) return bad(rate.error);
    const active = b.active === false || b.active === 0 ? 0 : 1;
    if (!active && await openEntry(db, id)) return bad('Clock this person out before deactivating them.');
    await db.prepare(`UPDATE employees SET name = ?, phone = ?, email = ?, hourly_rate_cents = ?, active = ?, updated_at = datetime('now') WHERE id = ?`)
      .bind(name, clean(b.phone, 40) || null, clean(b.email, 200) || null, rate.value, active, id).run();
    return json({ employee: publicEmployee(await db.prepare('SELECT * FROM employees WHERE id = ?').bind(id).first()) });
  }
  if (path === '/api/time-entries/clock-in' && m === 'POST') {
    const b = await body(request);
    const employeeId = Number(b.employee_id);
    const employee = await db.prepare('SELECT * FROM employees WHERE id = ?').bind(employeeId).first();
    if (!employee || !employee.active) return bad('Choose an active employee.');
    if (await openEntry(db, employeeId)) return bad('That person is already clocked in.');
    let estimateId = Number(b.estimate_id) || null;
    if (estimateId && !(await db.prepare('SELECT id FROM estimates WHERE id = ?').bind(estimateId).first())) return bad('That job was not found.', 404);
    if (!estimateId) estimateId = null;
    const now = new Date().toISOString();
    const fix = locationFix(b.location);
    const res = await db.prepare(`INSERT INTO time_entries (
      employee_id, estimate_id, clock_in_at, break_minutes, in_lat, in_lng, in_accuracy_m, in_captured_at, in_location_status
    ) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)`)
      .bind(employeeId, estimateId, now, fix.lat, fix.lng, fix.accuracy_m, fix.captured_at, fix.location_status).run();
    return json({ entry: publicEntry(await db.prepare('SELECT * FROM time_entries WHERE id = ?').bind(res.meta.last_row_id).first()) });
  }
  if (path === '/api/time-entries/clock-out' && m === 'POST') {
    const b = await body(request);
    const open = await openEntry(db, Number(b.employee_id));
    if (!open) return bad('That person is not clocked in.');
    const now = new Date().toISOString();
    const fix = locationFix(b.location);
    await db.prepare(`UPDATE time_entries SET clock_out_at = ?, out_lat = ?, out_lng = ?, out_accuracy_m = ?, out_captured_at = ?, out_location_status = ?, updated_at = datetime('now') WHERE id = ?`)
      .bind(now, fix.lat, fix.lng, fix.accuracy_m, fix.captured_at, fix.location_status, open.id).run();
    return json({ entry: publicEntry(await db.prepare('SELECT * FROM time_entries WHERE id = ?').bind(open.id).first()) });
  }
  if (path === '/api/time-entries' && m === 'POST') {
    const b = await body(request);
    const employee = await db.prepare('SELECT id FROM employees WHERE id = ?').bind(Number(b.employee_id)).first();
    if (!employee) return bad('Employee not found', 404);
    const clockIn = when(b.clock_in_at);
    const clockOut = when(b.clock_out_at);
    if (!clockIn || !clockOut) return bad('Enter both a clock-in and a clock-out time.');
    const breakMinutes = Number(b.break_minutes) || 0;
    if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes > 24 * 60) return bad('Break minutes are not valid.');
    if (entryMinutes({ clock_in_at: clockIn, clock_out_at: clockOut, break_minutes: breakMinutes }) == null) return bad('Clock-out must be after clock-in, and the break cannot be longer than the shift.');
    let estimateId = Number(b.estimate_id) || null;
    if (estimateId && !(await db.prepare('SELECT id FROM estimates WHERE id = ?').bind(estimateId).first())) return bad('That job was not found.', 404);
    if (!estimateId) estimateId = null;
    const res = await db.prepare(`INSERT INTO time_entries (employee_id, estimate_id, clock_in_at, clock_out_at, break_minutes, notes)
      VALUES (?, ?, ?, ?, ?, ?)`).bind(employee.id, estimateId, clockIn, clockOut, breakMinutes, clean(b.notes, 500) || null).run();
    return json({ entry: publicEntry(await db.prepare('SELECT * FROM time_entries WHERE id = ?').bind(res.meta.last_row_id).first()) });
  }
  const edit = path.match(/^\/api\/time-entries\/(\d+)$/);
  if (edit && m === 'PUT') {
    const id = Number(edit[1]);
    const row = await db.prepare('SELECT * FROM time_entries WHERE id = ?').bind(id).first();
    if (!row) return bad('Time entry not found', 404);
    const b = await body(request);
    const clockIn = when(b.clock_in_at || row.clock_in_at);
    const clockOut = b.clock_out_at === null || b.clock_out_at === '' ? null : when(b.clock_out_at || row.clock_out_at);
    if (!clockIn || (b.clock_out_at && !clockOut)) return bad('Those times are not valid.');
    const breakMinutes = b.break_minutes == null ? Number(row.break_minutes) || 0 : Number(b.break_minutes);
    if (!Number.isInteger(breakMinutes) || breakMinutes < 0) return bad('Break minutes are not valid.');
    if (clockOut && entryMinutes({ clock_in_at: clockIn, clock_out_at: clockOut, break_minutes: breakMinutes }) == null) return bad('Clock-out must be after clock-in, and the break cannot be longer than the shift.');
    let estimateId = b.estimate_id === undefined ? row.estimate_id : (Number(b.estimate_id) || null);
    if (estimateId && !(await db.prepare('SELECT id FROM estimates WHERE id = ?').bind(estimateId).first())) return bad('That job was not found.', 404);
    await db.prepare(`UPDATE time_entries SET clock_in_at = ?, clock_out_at = ?, break_minutes = ?, notes = ?, estimate_id = ?, edited = 1, edited_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`)
      .bind(clockIn, clockOut, breakMinutes, b.notes == null ? row.notes : (clean(b.notes, 500) || null), estimateId, id).run();
    return json({ entry: publicEntry(await db.prepare('SELECT * FROM time_entries WHERE id = ?').bind(id).first()) });
  }
  if (path === '/api/timeclock/week' && m === 'GET') {
    const anchor = url.searchParams.get('date') || new Date().toISOString();
    const week = chicagoWeek(anchor);
    const { results } = await db.prepare(`SELECT * FROM time_entries WHERE clock_in_at >= ? AND clock_in_at < ?`).bind(week.start + 'T00:00:00.000Z', shiftDay(week.end, 2)).all();
    const employees = (await db.prepare('SELECT * FROM employees').all()).results;
    const inWeek = results.filter((entry) => {
      const day = chicagoDate(entry.clock_in_at);
      return day >= week.start && day <= week.end;
    });
    return json({ week, people: summarizeWeek(inWeek, employees, week), entries: inWeek.map(publicEntry) });
  }
  if (path === '/api/timeclock/export.csv' && m === 'GET') {
    const from = url.searchParams.get('from') || chicagoWeek(new Date()).start;
    const to = url.searchParams.get('to') || chicagoWeek(new Date()).end;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return bad('Use YYYY-MM-DD dates.');
    const { results } = await db.prepare('SELECT * FROM time_entries ORDER BY clock_in_at, id').all();
    const employees = (await db.prepare('SELECT * FROM employees').all()).results;
    const rows = results.filter((entry) => {
      const day = chicagoDate(entry.clock_in_at);
      return day >= from && day <= to;
    });
    return new Response(csvFor(rows, employees), { headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="timeclock-' + from + '-to-' + to + '.csv"',
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    } });
  }
  return null;
}

function shiftDay(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10) + 'T00:00:00.000Z';
}

