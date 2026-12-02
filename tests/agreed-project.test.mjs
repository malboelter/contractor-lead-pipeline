import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { openTestDb } from './d1mem.js';
import { parseAgreedAmount, projectValue } from '../public/project-value.js';
import { todayDashboard } from '../src/extras.js';

function envFor(db, extra = {}) {
  return {
    DB: db,
    AUTH_ENABLED: 'false',
    ALLOWED_EMAILS: 'owner@example.com',
    APP_TITLE: 'Acme Painting',
    ASSETS: { async fetch() { return new Response('asset', { headers: { 'content-type': 'text/html' } }); } },
    ...extra,
  };
}

async function raw(db, path, { method = 'GET', body, env } = {}) {
  const res = await worker.fetch(new Request('https://pipeline.test' + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  }), env || envFor(db));
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function call(db, path, opts = {}) {
  const { status, data } = await raw(db, path, opts);
  if (status < 200 || status >= 300) throw new Error((data && data.error) || path + ' ' + status);
  return data;
}

async function addEstimate(db, clientId, { title = 'Interior paint', rate = 2500, status } = {}) {
  const created = await call(db, '/api/estimates', { method: 'POST', body: { client_id: clientId, title } });
  const id = created.estimate.id;
  await call(db, '/api/estimates/' + id, { method: 'PUT', body: { title, items: [{ description: 'Walls', quantity: 1, rate, unit: 'job' }], markup_pct: 0, tax_pct: 0, deposit_pct: 0, minimum_job: 0 } });
  if (status && status !== 'draft') {
    await call(db, '/api/estimates/' + id + '/status', { method: 'POST', body: { action: status } });
  }
  return (await call(db, '/api/estimates/' + id)).estimate;
}

test('parseAgreedAmount accepts dollars, blanks, and rejects negatives', () => {
  assert.deepEqual(parseAgreedAmount(''), { ok: true, value: null });
  assert.deepEqual(parseAgreedAmount(null), { ok: true, value: null });
  assert.deepEqual(parseAgreedAmount('1,200.50'), { ok: true, value: 1200.5 });
  assert.deepEqual(parseAgreedAmount('$2400'), { ok: true, value: 2400 });
  assert.equal(parseAgreedAmount('-10').ok, false);
  assert.equal(parseAgreedAmount('abc').ok, false);
});

test('projectValue prefers an accepted estimate and never adds the agreed amount', () => {
  const agreed = { agreed_amount: 1800 };
  const none = projectValue(agreed, []);
  assert.equal(none.source, 'agreed');
  assert.equal(none.amount, 1800);

  const won = projectValue(agreed, [
    { id: 1, status: 'sent', total: 900 },
    { id: 2, status: 'accepted', total: 2500 },
  ]);
  assert.equal(won.source, 'estimate');
  assert.equal(won.amount, 2500);
  assert.equal(won.agreed_amount, 1800);
  assert.notEqual(won.amount, 2500 + 1800);

  const fromList = projectValue({ agreed_amount: 1800, accepted_total: 3200, latest_total: 50, latest_status: 'draft' }, []);
  assert.equal(fromList.source, 'estimate');
  assert.equal(fromList.amount, 3200);
});

test('020 leaves existing client rows in place with null agreed fields', async () => {
  const db = openTestDb();
  const before = await call(db, '/api/clients', { method: 'POST', body: { name: 'Existing Client', notes: 'Keep me', stage: 'potential' } });
  const row = await db.prepare('SELECT * FROM clients WHERE id = ?').bind(before.client.id).first();
  assert.equal(row.name, 'Existing Client');
  assert.equal(row.notes, 'Keep me');
  assert.equal(row.stage, 'potential');
  assert.equal(row.agreed_amount, null);
  assert.equal(row.agreed_note, null);
  const empty = await db.prepare('SELECT COUNT(*) AS n FROM project_supplies').first();
  assert.equal(empty.n, 0);
});

test('moving to in process can record an agreed amount, note, and supplies', async () => {
  const db = openTestDb();
  const created = await call(db, '/api/clients', { method: 'POST', body: { name: 'No Estimate Job', stage: 'potential' } });
  const id = created.client.id;
  const moved = await call(db, `/api/clients/${id}/stage`, { method: 'POST', body: {
    stage: 'in_process',
    agreed_amount: '2,400',
    agreed_note: 'agreed via text',
    supplies: [
      { item: 'Ceiling white gallons', qty: '2', note: 'Sherwin' },
      { item: 'Drop cloths' },
    ],
  } });
  assert.equal(moved.client.stage, 'in_process');
  assert.equal(moved.client.agreed_amount, 2400);
  assert.equal(moved.client.agreed_note, 'agreed via text');
  assert.equal(moved.supplies.length, 2);

  const pipe = await call(db, '/api/pipeline');
  const card = pipe.clients.find((c) => c.id === id);
  assert.equal(card.project_amount, 2400);
  assert.equal(card.project_amount_source, 'agreed');
  assert.equal(card.supplies_open, 2);

  const list = await call(db, '/api/clients');
  const row = list.clients.find((c) => c.id === id);
  assert.equal(row.project_amount, 2400);
  assert.equal(row.project_amount_source, 'agreed');
  assert.equal(row.supplies_open, 2);
});

test('a client can move to in process without an amount and add supplies later', async () => {
  const db = openTestDb();
  const created = await call(db, '/api/clients', { method: 'POST', body: { name: 'Later Amount' } });
  const id = created.client.id;
  await call(db, `/api/clients/${id}/stage`, { method: 'POST', body: { stage: 'in_process' } });
  const client = (await call(db, `/api/clients/${id}`)).client;
  assert.equal(client.stage, 'in_process');
  assert.equal(client.agreed_amount, null);

  await call(db, `/api/clients/${id}/agreement`, { method: 'PATCH', body: { agreed_amount: '1500.25', agreed_note: 'discussed on site' } });
  const added = await call(db, `/api/clients/${id}/supplies`, { method: 'POST', body: { item: 'Painter tape', qty: '3 rolls' } });
  assert.equal(added.supplies.length, 1);
  const sid = added.supplies[0].id;
  const edited = await call(db, `/api/clients/${id}/supplies/${sid}`, { method: 'PATCH', body: { item: "Painter's tape", qty: '4 rolls', note: 'blue' } });
  assert.equal(edited.supply.item, "Painter's tape");
  await call(db, `/api/clients/${id}/supplies/${sid}`, { method: 'PATCH', body: { picked_up: true } });
  const after = await call(db, `/api/clients/${id}/supplies`);
  assert.equal(after.supplies_open, 0);
  assert.equal(after.supplies[0].picked_up, 1);

  await call(db, `/api/clients/${id}/supplies`, { method: 'POST', body: { item: 'Stir sticks' } });
  const listed = await call(db, `/api/clients/${id}`);
  assert.equal(listed.supplies_open, 1);
  const toRemove = listed.supplies.find((s) => s.item === 'Stir sticks');
  await call(db, `/api/clients/${id}/supplies/${toRemove.id}`, { method: 'DELETE' });
  assert.equal((await call(db, `/api/clients/${id}`)).supplies_open, 0);

  const pipe = await call(db, '/api/pipeline');
  const card = pipe.clients.find((c) => c.id === id);
  assert.equal(card.project_amount, 1500.25);
  assert.equal(card.supplies_open, 0);
});

test('rejects a negative agreed amount and empty supply items', async () => {
  const db = openTestDb();
  const created = await call(db, '/api/clients', { method: 'POST', body: { name: 'Reject Bad Amount' } });
  const id = created.client.id;
  const neg = await raw(db, `/api/clients/${id}/stage`, { method: 'POST', body: { stage: 'in_process', agreed_amount: '-20' } });
  assert.equal(neg.status, 400);
  const still = (await call(db, `/api/clients/${id}`)).client;
  assert.equal(still.stage, 'potential');
  assert.equal(still.agreed_amount, null);

  await call(db, `/api/clients/${id}/stage`, { method: 'POST', body: { stage: 'in_process' } });
  const blank = await raw(db, `/api/clients/${id}/supplies`, { method: 'POST', body: { item: '  ' } });
  assert.equal(blank.status, 400);
});

test('accepted estimate is the project total and is not added to the agreed amount', async () => {
  const db = openTestDb();
  const created = await call(db, '/api/clients', { method: 'POST', body: { name: 'Has Estimate' } });
  const id = created.client.id;
  const est = await addEstimate(db, id, { title: 'Full interior', rate: 3200, status: 'accepted' });
  assert.equal(est.total, 3200);

  await call(db, `/api/clients/${id}/stage`, { method: 'POST', body: {
    stage: 'in_process',
    agreed_amount: '1800',
    agreed_note: 'earlier text number',
  } });

  const pipe = await call(db, '/api/pipeline');
  const card = pipe.clients.find((c) => c.id === id);
  assert.equal(card.project_amount_source, 'estimate');
  assert.equal(card.project_amount, 3200);
  assert.equal(card.agreed_amount, 1800);
  assert.notEqual(card.project_amount, 5000);

  const today = await todayDashboard(db);
  const inProcess = today.pipeline.find((s) => s.key === 'in_process');
  assert.equal(inProcess.value, 3200);

  const report = await call(db, '/api/reports');
  const inRep = report.stages.find((s) => s.key === 'in_process');
  assert.equal(inRep.value, 3200);
});

test('Today and reports include an agreed amount only when there is no accepted estimate', async () => {
  const db = openTestDb();
  const a = await call(db, '/api/clients', { method: 'POST', body: { name: 'Agreed Only' } });
  await call(db, `/api/clients/${a.client.id}/stage`, { method: 'POST', body: { stage: 'in_process', agreed_amount: '900' } });
  const b = await call(db, '/api/clients', { method: 'POST', body: { name: 'Estimate Only' } });
  await addEstimate(db, b.client.id, { title: 'Exterior', rate: 1100, status: 'accepted' });
  await call(db, `/api/clients/${b.client.id}/stage`, { method: 'POST', body: { stage: 'in_process' } });

  const today = await todayDashboard(db);
  const inProcess = today.pipeline.find((s) => s.key === 'in_process');
  assert.equal(inProcess.count, 2);
  assert.equal(inProcess.value, 2000);
  assert.equal(today.kpis.booked_month.value, 1100);
  assert.equal(today.kpis.open_pipeline.value, 1100);
  // agreed amount must not flow into booked_month
  assert.notEqual(today.kpis.booked_month.value, 2000);

  const report = await call(db, '/api/reports');
  const inRep = report.stages.find((s) => s.key === 'in_process');
  assert.equal(inRep.value, 2000);
});

test('new agreement and supplies routes require sign-in when auth is on', async () => {
  const db = openTestDb();
  const created = await call(db, '/api/clients', { method: 'POST', body: { name: 'Auth Client' } });
  const env = envFor(db, { AUTH_ENABLED: 'true' });
  const agree = await raw(db, `/api/clients/${created.client.id}/agreement`, { method: 'PATCH', body: { agreed_amount: '10' }, env });
  const supplies = await raw(db, `/api/clients/${created.client.id}/supplies`, { method: 'POST', body: { item: 'Tape' }, env });
  assert.equal(agree.status, 401);
  assert.equal(supplies.status, 401);
});
