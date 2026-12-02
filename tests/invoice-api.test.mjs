import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/index.js';
import { openTestDb, sampleInvoice } from './d1mem.js';

const logo = readFileSync(new URL('../public/brand/logo-full-600.png', import.meta.url));

function envFor(db, { auth = false } = {}) {
  return {
    DB: db,
    AUTH_ENABLED: auth ? 'true' : 'false',
    ALLOWED_EMAILS: 'owner@example.com',
    APP_TITLE: 'Acme Painting',
    ASSETS: { async fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === '/brand/logo-full-600.png') return new Response(logo, { headers: { 'content-type': 'image/png' } });
      return new Response('asset ' + path, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    } },
  };
}

async function call(db, path, { method = 'GET', body, auth = false } = {}) {
  const res = await worker.fetch(new Request('https://pipeline.test' + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  }), envFor(db, { auth }));
  const buf = new Uint8Array(await res.arrayBuffer());
  const type = res.headers.get('content-type') || '';
  let data = null;
  if (type.includes('json')) data = JSON.parse(new TextDecoder().decode(buf));
  return { status: res.status, headers: res.headers, buf, type, data };
}

async function seedSettings(db, rows) {
  for (const [key, value] of Object.entries(rows)) {
    await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').bind(key, value).run();
  }
}

test('create, edit, list, and customer linkage', async () => {
  const db = openTestDb();
  const client = await call(db, '/api/clients', { method: 'POST', body: {
    name: 'Riley Quinn', email: 'riley.quinn@example.com', phone: '(555) 010-0199', address: '1 Test Lane', city: 'Exampletown',
  } });
  assert.equal(client.status, 200);
  const created = await call(db, '/api/invoices', { method: 'POST', body: sampleInvoice({ client_id: client.data.client.id }) });
  assert.equal(created.status, 201);
  const inv = created.data.invoice;
  assert.equal(inv.number, 'INV-1001');
  assert.equal(inv.status, 'draft');
  assert.equal(inv.client_id, client.data.client.id);
  assert.equal(inv.subtotal_cents, 8000);
  assert.equal(inv.tax_cents, 0);
  assert.equal(inv.balance_cents, 8000);
  assert.equal(inv.customer_name, 'Riley Quinn');

  const edited = await call(db, '/api/invoices/' + inv.id, { method: 'PUT', body: sampleInvoice({
    client_id: client.data.client.id,
    items: [{ description: 'Hallway & trim', quantity: '1', rate: '125.50' }],
    paid: '25.50',
  }) });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.invoice.number, 'INV-1001');
  assert.equal(edited.data.invoice.total_cents, 12550);
  assert.equal(edited.data.invoice.paid_cents, 2550);
  assert.equal(edited.data.invoice.balance_cents, 10000);
  assert.equal(edited.data.invoice.items[0].description, 'Hallway & trim');

  const list = await call(db, '/api/invoices?client_id=' + client.data.client.id);
  assert.equal(list.data.invoices.length, 1);
  assert.equal(list.data.invoices[0].number, 'INV-1001');
  assert.equal(new URL('https://pipeline.test/api/invoices?client_id=' + client.data.client.id).searchParams.has('customer_email'), false);

  const removed = await call(db, '/api/clients/' + client.data.client.id, { method: 'DELETE' });
  assert.equal(removed.status, 200);
  const kept = await call(db, '/api/invoices/' + inv.id);
  assert.equal(kept.data.invoice.client_id, null);
  assert.equal(kept.data.invoice.customer_name, 'Riley Quinn');
  assert.equal(kept.data.invoice.customer_email, 'riley.quinn@example.com');
});

test('invoice numbers stay unique across saves', async () => {
  const db = openTestDb();
  const numbers = [];
  for (let i = 0; i < 20; i++) {
    const res = await call(db, '/api/invoices', { method: 'POST', body: sampleInvoice({ customer_name: 'Fixture ' + i }) });
    assert.equal(res.status, 201);
    numbers.push(res.data.invoice.number);
  }
  assert.equal(new Set(numbers).size, 20);
  assert.equal(numbers[0], 'INV-1001');
  assert.equal(numbers[19], 'INV-1020');
});

test('settings placeholders are not copied or overwritten', async () => {
  const db = openTestDb();
  await seedSettings(db, {
    company_name: 'Acme Painting',
    owner_name: 'Your Name',
    company_email: 'hello@example.com',
    company_phone: '(555) 555-0100',
    company_address: 'City, State',
    tax_pct: '7',
  });
  const first = await call(db, '/api/invoices', { method: 'POST', body: sampleInvoice() });
  assert.equal(first.data.invoice.biz_owner, 'Alex Owner');
  assert.equal(first.data.invoice.biz_email, 'owner@example.com');
  assert.equal(first.data.invoice.biz_phone, '(555) 555-0100');
  assert.equal(first.data.invoice.biz_place, 'Springfield, IL');
  assert.equal(first.data.invoice.tax_cents, 0);
  const phone = await db.prepare(`SELECT value FROM settings WHERE key = 'company_phone'`).first();
  const owner = await db.prepare(`SELECT value FROM settings WHERE key = 'owner_name'`).first();
  assert.equal(phone.value, '(555) 555-0100');
  assert.equal(owner.value, 'Your Name');

  await db.prepare(`UPDATE settings SET value = ? WHERE key = 'company_phone'`).bind('(612) 555-0144').run();
  const again = await call(db, '/api/invoices/' + first.data.invoice.id);
  assert.equal(again.data.invoice.biz_phone, '(555) 555-0100');
  const second = await call(db, '/api/invoices', { method: 'POST', body: sampleInvoice({ customer_name: 'Second Fixture' }) });
  assert.equal(second.data.invoice.biz_phone, '(612) 555-0144');
  const still = await call(db, '/api/invoices/' + first.data.invoice.id);
  assert.equal(still.data.invoice.biz_phone, '(555) 555-0100');
});

test('download does not change status and zero balance does not mark paid', async () => {
  const db = openTestDb();
  const created = await call(db, '/api/invoices', { method: 'POST', body: sampleInvoice({ paid: '80.00' }) });
  assert.equal(created.data.invoice.status, 'draft');
  assert.equal(created.data.invoice.balance_cents, 0);
  const logs = [];
  const orig = console.log;
  console.log = (...a) => logs.push(a.map(String).join(' '));
  let pdf;
  try { pdf = await call(db, '/api/invoices/' + created.data.invoice.id + '/pdf'); }
  finally { console.log = orig; }
  assert.equal(pdf.status, 200);
  assert.equal(pdf.type, 'application/pdf');
  assert.equal(pdf.headers.get('content-disposition'), 'attachment; filename="INV-1001.pdf"');
  assert.equal(String.fromCharCode(...pdf.buf.slice(0, 5)), '%PDF-');
  assert.equal(logs.join('\n').includes('riley.quinn@example.com'), false);
  assert.equal(pdf.headers.get('content-disposition').includes('Quinn'), false);
  const after = await call(db, '/api/invoices/' + created.data.invoice.id);
  assert.equal(after.data.invoice.status, 'draft');
  assert.equal(after.data.invoice.issued_at, null);
});

test('status changes are explicit and paid or void invoices lock edits', async () => {
  const db = openTestDb();
  const created = await call(db, '/api/invoices', { method: 'POST', body: sampleInvoice() });
  const id = created.data.invoice.id;
  const issued = await call(db, '/api/invoices/' + id + '/status', { method: 'POST', body: { status: 'issued' } });
  assert.equal(issued.data.invoice.status, 'issued');
  assert.ok(issued.data.invoice.issued_at);
  const pdf = await call(db, '/api/invoices/' + id + '/pdf');
  assert.equal(pdf.status, 200);
  const still = await call(db, '/api/invoices/' + id);
  assert.equal(still.data.invoice.status, 'issued');
  const paid = await call(db, '/api/invoices/' + id + '/status', { method: 'POST', body: { status: 'paid' } });
  assert.equal(paid.data.invoice.status, 'paid');
  const locked = await call(db, '/api/invoices/' + id, { method: 'PUT', body: sampleInvoice({ notes: 'changed' }) });
  assert.equal(locked.status, 409);
  const reopened = await call(db, '/api/invoices/' + id + '/status', { method: 'POST', body: { status: 'draft' } });
  assert.equal(reopened.data.invoice.status, 'draft');
  const saved = await call(db, '/api/invoices/' + id, { method: 'PUT', body: sampleInvoice({ notes: 'changed after reopen' }) });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.invoice.notes, 'changed after reopen');
});

test('prepare-email does not send or mark the invoice', async () => {
  const db = openTestDb();
  const client = await call(db, '/api/clients', { method: 'POST', body: { name: 'Riley Quinn', email: 'riley.quinn@example.com' } });
  const created = await call(db, '/api/invoices', { method: 'POST', body: sampleInvoice({ client_id: client.data.client.id }) });
  const before = await db.prepare('SELECT COUNT(*) AS n FROM client_events').first();
  const prep = await call(db, '/api/invoices/' + created.data.invoice.id + '/prepare-email', { method: 'POST', body: {} });
  assert.equal(prep.status, 200);
  assert.equal(prep.data.email.sends_email, false);
  assert.equal(prep.data.email.attaches_pdf, false);
  assert.equal(prep.data.email.app_install_detected, false);
  assert.match(prep.data.email.body, /not attached/i);
  assert.match(prep.data.email.gmail_url, /^https:\/\/mail\.google\.com\/mail\/\?view=cm/);
  assert.match(prep.data.email.links.ios_app_url, /^googlegmail:\/\/co\?/);
  assert.equal(prep.data.invoice_status, 'draft');
  const after = await db.prepare('SELECT COUNT(*) AS n FROM client_events').first();
  assert.equal(after.n, before.n);
  const row = await call(db, '/api/invoices/' + created.data.invoice.id);
  assert.equal(row.data.invoice.status, 'draft');
});

test('bad invoice input is rejected', async () => {
  const db = openTestDb();
  const res = await call(db, '/api/invoices', { method: 'POST', body: sampleInvoice({ customer_email: 'nope', items: [] }) });
  assert.equal(res.status, 400);
  assert.match(res.data.error, /email|line item/i);
});
