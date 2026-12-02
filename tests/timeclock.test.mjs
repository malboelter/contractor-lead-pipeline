import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { isPublicPath } from '../src/auth.js';
import { chicagoDate, chicagoWeek, entryMinutes } from '../public/timeclock.js';
import { openTestDb } from './d1mem.js';

function envFor(db, { auth = false } = {}) {
  return { DB: db, AUTH_ENABLED: auth ? 'true' : 'false', ALLOWED_EMAILS: 'owner@example.com', APP_TITLE: 'Acme Painting', ASSETS: { async fetch() { return new Response('ok'); } } };
}
const boom = { prepare() { throw new Error('database should not be used'); }, async batch() { throw new Error('database should not be used'); } };
async function call(db, path, { method = 'GET', body, auth = false } = {}) {
  const res = await worker.fetch(new Request('https://pipeline.test' + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  }), envFor(db, { auth }));
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* csv */ }
  return { status: res.status, data, text, headers: res.headers };
}

test('clock in and out follow one open shift, and the week uses Chicago time', async () => {
  assert.equal(isPublicPath('/api/employees'), false);
  assert.equal(isPublicPath('/api/timeclock/export.csv'), false);
  assert.equal((await call(boom, '/api/employees', { auth: true })).status, 401);
  assert.equal((await call(boom, '/api/time-entries/clock-in', { method: 'POST', auth: true, body: { employee_id: 1 } })).status, 401);
  const sundayNight = '2026-11-09T04:00:00.000Z';
  const mondayDawn = '2026-11-09T12:00:00.000Z';
  assert.equal(chicagoDate(sundayNight), '2026-11-08');
  assert.equal(chicagoDate('2026-11-09T06:30:00.000Z'), '2026-11-09');
  assert.equal(chicagoWeek(sundayNight).end, '2026-11-08');
  assert.notEqual(chicagoWeek(sundayNight).start, chicagoWeek('2026-11-09T06:30:00.000Z').start);
  assert.equal(entryMinutes({ clock_in_at: sundayNight, clock_out_at: mondayDawn, break_minutes: 0 }), 8 * 60);
  const db = openTestDb();
  const emp = await call(db, '/api/employees', { method: 'POST', body: { name: 'Fixture Painter', hourly_rate_cents: 2000 } });
  assert.equal(emp.status, 200);
  const id = emp.data.employee.id;
  const client = await call(db, '/api/clients', { method: 'POST', body: { name: 'Time Client' } });
  const estimate = await call(db, '/api/estimates', { method: 'POST', body: { client_id: client.data.client.id, title: 'Clock job' } });
  await call(db, '/api/estimates/' + estimate.data.estimate.id + '/status', { method: 'POST', body: { action: 'accepted' } });
  const inn = await call(db, '/api/time-entries/clock-in', { method: 'POST', body: { employee_id: id } });
  assert.equal(inn.status, 200);
  assert.equal((await call(db, '/api/time-entries/clock-in', { method: 'POST', body: { employee_id: id } })).status, 400);
  const out = await call(db, '/api/time-entries/clock-out', { method: 'POST', body: { employee_id: id } });
  assert.equal(out.status, 200);
  assert.ok(out.data.entry.clock_out_at);
  const manual = await call(db, '/api/time-entries', { method: 'POST', body: { employee_id: id, estimate_id: estimate.data.estimate.id, clock_in_at: sundayNight, clock_out_at: mondayDawn, break_minutes: 0, notes: 'Overnight fixture' } });
  assert.equal(manual.status, 200);
  assert.equal(manual.data.entry.edited, false);
  assert.equal(manual.data.entry.minutes, 480);
  const edited = await call(db, '/api/time-entries/' + manual.data.entry.id, { method: 'PUT', body: { clock_in_at: sundayNight, clock_out_at: mondayDawn, break_minutes: 30, notes: 'Edited fixture' } });
  assert.equal(edited.data.entry.edited, true);
  assert.equal(edited.data.entry.minutes, 450);
  const week = await call(db, '/api/timeclock/week?date=' + sundayNight);
  const person = week.data.people.find((row) => row.employee_id === id);
  assert.equal(person.minutes, 450);
  assert.equal(person.overtime_hours, 0);
  const next = await call(db, '/api/timeclock/week?date=2026-11-09T18:00:00.000Z');
  assert.equal(next.data.people.find((row) => row.employee_id === id).minutes, 0);
  const expenses = await call(db, '/api/estimates/' + estimate.data.estimate.id + '/expenses');
  assert.equal(expenses.data.total_cents, 0);
  assert.equal(expenses.data.labor.minutes, 450);
  assert.equal(expenses.data.labor.cost_cents, 15000);
  const located = await call(db, '/api/time-entries/clock-in', { method: 'POST', body: { employee_id: id, location: { lat: 39.781, lng: -89.65, accuracy_m: 12, captured_at: '2026-11-09T15:00:00.000Z' } } });
  assert.equal(located.status, 200);
  assert.equal(located.data.entry.clock_in_location.lat, 39.781);
  assert.equal(located.data.entry.clock_in_location.lng, -89.65);
  assert.equal(located.data.entry.clock_in_location.accuracy_m, 12);
  assert.equal(located.data.entry.clock_in_location.location_status, null);
  const noPlace = await call(db, '/api/time-entries/clock-out', { method: 'POST', body: { employee_id: id, location: { location_status: 'denied' } } });
  assert.equal(noPlace.status, 200);
  assert.equal(noPlace.data.entry.clock_out_location.location_status, 'denied');
  assert.equal(noPlace.data.entry.clock_out_location.lat, null);
  const csv = await call(db, '/api/timeclock/export.csv?from=2026-11-02&to=2099-12-31');
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(csv.text, /in_lat,in_lng,in_accuracy_m,in_location_status/);
  assert.match(csv.text, /39.781/);
  assert.match(csv.text, /denied/);
  assert.match(csv.text, /Fixture Painter/);
  assert.match(csv.text, /Edited fixture/);
  assert.equal((await call(db, '/api/employees/' + id, { method: 'PUT', body: { name: 'Fixture Painter', hourly_rate_cents: 2000, active: false } })).status, 200);
});
