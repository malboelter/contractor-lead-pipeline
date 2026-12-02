import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { invoicesOutKpi } from '../src/extras.js';
import { openTestDb, sampleInvoice } from './d1mem.js';

function envFor(db) {
  return {
    DB: db,
    AUTH_ENABLED: 'false',
    ALLOWED_EMAILS: 'owner@example.com',
    APP_TITLE: 'Acme Painting',
    ASSETS: { async fetch() { return new Response('asset', { headers: { 'content-type': 'text/html' } }); } },
  };
}

async function call(db, path, { method = 'GET', body } = {}) {
  const res = await worker.fetch(new Request('https://pipeline.test' + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  }), envFor(db));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || path + ' ' + res.status);
  return data;
}

async function issued(db, body) {
  const created = await call(db, '/api/invoices', { method: 'POST', body });
  const id = created.invoice.id;
  await call(db, '/api/invoices/' + id + '/status', { method: 'POST', body: { status: 'issued' } });
  return (await call(db, '/api/invoices/' + id)).invoice;
}

test('invoices out counts issued unpaid balances only', async () => {
  const db = openTestDb();
  const draft = await call(db, '/api/invoices', { method: 'POST', body: sampleInvoice({ customer_name: 'Draft Fixture', items: [{ description: 'Draft work', quantity: '1', rate: '999.00' }] }) });
  assert.equal(draft.invoice.status, 'draft');
  assert.ok(draft.invoice.balance_cents > 0);

  const open = await issued(db, sampleInvoice({ customer_name: 'Open Fixture', items: [{ description: 'Hall walls', quantity: '2', rate: '200.00' }] }));
  assert.equal(open.balance_cents, 40000);

  const partial = await issued(db, sampleInvoice({
    customer_name: 'Partial Fixture',
    items: [{ description: 'Trim', quantity: '1', rate: '300.00' }],
    paid: '100.00',
  }));
  assert.equal(partial.status, 'issued');
  assert.equal(partial.balance_cents, 20000);

  const settled = await issued(db, sampleInvoice({
    customer_name: 'Settled Fixture',
    items: [{ description: 'Touch up', quantity: '1', rate: '80.00' }],
    paid: '80.00',
  }));
  assert.equal(settled.status, 'issued');
  assert.equal(settled.balance_cents, 0);

  const paid = await issued(db, sampleInvoice({ customer_name: 'Paid Fixture', items: [{ description: 'Ceiling', quantity: '1', rate: '50.00' }] }));
  await call(db, '/api/invoices/' + paid.id + '/status', { method: 'POST', body: { status: 'paid' } });

  const voided = await issued(db, sampleInvoice({ customer_name: 'Void Fixture', items: [{ description: 'Cancelled room', quantity: '1', rate: '70.00' }] }));
  await call(db, '/api/invoices/' + voided.id + '/status', { method: 'POST', body: { status: 'void' } });

  const kpi = await invoicesOutKpi(db);
  assert.deepEqual(kpi, { count: 2, balance_cents: 60000 });

  const edited = await call(db, '/api/invoices/' + partial.id, { method: 'PUT', body: sampleInvoice({
    customer_name: 'Partial Fixture',
    items: [{ description: 'Trim', quantity: '1', rate: '300.00' }],
    paid: '250.00',
  }) });
  assert.equal(edited.invoice.status, 'issued');
  assert.equal(edited.invoice.balance_cents, 5000);
  assert.deepEqual(await invoicesOutKpi(db), { count: 2, balance_cents: 45000 });

  await call(db, '/api/invoices/' + open.id + '/status', { method: 'POST', body: { status: 'paid' } });
  assert.deepEqual(await invoicesOutKpi(db), { count: 1, balance_cents: 5000 });
});

test('today dashboard returns the invoices out aggregate beside estimates', async () => {
  const db = openTestDb();
  await db.prepare(`INSERT INTO settings (key, value) VALUES ('weather_cache', ?)`).bind(JSON.stringify({
    key: '39.78,-89.65',
    at: Date.now(),
    data: [{ date: '2026-11-08', high: 62, low: 40, rain: 0, code: 1 }],
  })).run();
  await issued(db, sampleInvoice({ customer_name: 'Dash Fixture', items: [{ description: 'Office', quantity: '1', rate: '125.50' }] }));
  const dash = await call(db, '/api/today/dashboard');
  assert.equal(dash.kpis.estimates_out.count, 0);
  assert.deepEqual(dash.kpis.invoices_out, { count: 1, balance_cents: 12550 });
  assert.equal(Object.keys(dash.kpis).indexOf('invoices_out'), Object.keys(dash.kpis).indexOf('estimates_out') + 1);
});
