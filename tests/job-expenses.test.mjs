import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { gate, isPublicPath } from '../src/auth.js';
import { openTestDb, sampleInvoice } from './d1mem.js';

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const pdf = new TextEncoder().encode('%PDF-1.4 fixture receipt');
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);

function envFor(db, { auth = false, photos = null } = {}) {
  const env = { DB: db, AUTH_ENABLED: auth ? 'true' : 'false', ALLOWED_EMAILS: 'owner@example.com', APP_TITLE: 'Acme Painting', ASSETS: { async fetch() { return new Response('ok'); } } };
  if (photos) env.PHOTOS = photos;
  return env;
}
const boom = { prepare() { throw new Error('database should not be used'); }, async batch() { throw new Error('database should not be used'); } };

async function call(db, path, { method, body, auth = false, photos = null, raw = null, type = null } = {}) {
  const headers = {};
  let payload;
  if (raw) { method = method || 'POST'; headers['content-type'] = type || 'application/octet-stream'; payload = raw; }
  else if (body) { method = method || 'POST'; headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  method = method || 'GET';
  const res = await worker.fetch(new Request('https://pipeline.test' + path, { method, headers, body: payload }), envFor(db, { auth, photos }));
  const buf = new Uint8Array(await res.arrayBuffer());
  let data = null;
  try { data = JSON.parse(new TextDecoder().decode(buf)); } catch { /* file */ }
  return { status: res.status, data, buf, headers: res.headers };
}

async function acceptedJob(db, title = 'Hallway job') {
  const client = await call(db, '/api/clients', { method: 'POST', body: { name: 'Fixture Client ' + title, source: 'Website' } });
  const estimate = await call(db, '/api/estimates', { method: 'POST', body: { client_id: client.data.client.id, title, lead_source: 'nextdoor', referred_by_name: 'Pat Example' } });
  const id = estimate.data.estimate.id;
  const accepted = await call(db, '/api/estimates/' + id + '/status', { method: 'POST', body: { action: 'accepted' } });
  return { clientId: client.data.client.id, id, total: accepted.data.estimate.total, token: accepted.data.estimate.share_token, status: accepted.data.estimate.status };
}

test('costs stay on one job, reject bad amounts, and survive status changes', async () => {
  const db = openTestDb();
  const jobA = await acceptedJob(db, 'Job A');
  const jobB = await acceptedJob(db, 'Job B');
  const draft = await call(db, '/api/estimates', { method: 'POST', body: { client_id: jobA.clientId, title: 'Still a quote' } });
  const blocked = await call(db, '/api/estimates/' + draft.data.estimate.id + '/expenses', { method: 'POST', body: { description: 'Too early', amount: '5.00' } });
  assert.equal(blocked.status, 400);
  const bad = await call(db, '/api/estimates/' + jobA.id + '/expenses', { method: 'POST', body: { description: 'Primer', amount: '-3' } });
  assert.equal(bad.status, 400);
  assert.equal((await call(db, '/api/estimates/' + jobA.id + '/expenses', { method: 'POST', body: { description: '', amount: '4' } })).status, 400);
  assert.equal((await call(db, '/api/estimates/' + jobA.id + '/expenses', { method: 'POST', body: { description: 'Primer', amount: '0' } })).status, 400);
  assert.equal((await call(db, '/api/estimates/' + jobA.id + '/expenses', { method: 'POST', body: { description: 'Primer', amount: 'abc' } })).status, 400);
  const added = await call(db, '/api/estimates/' + jobA.id + '/expenses', { method: 'POST', body: { description: 'Primer <script>', amount: '$12.50', vendor: 'Fixture Store', spent_on: '2026-11-08' } });
  assert.equal(added.status, 200);
  assert.equal(added.data.expense.amount_cents, 1250);
  assert.equal(added.data.total_cents, 1250);
  const second = await call(db, '/api/estimates/' + jobA.id + '/expenses', { method: 'POST', body: { description: 'Dump fee', amount: '1.005' } });
  assert.equal(second.data.expense.amount_cents, 101);
  assert.equal(second.data.total_cents, 1351);
  const edited = await call(db, '/api/job-expenses/' + added.data.expense.id, { method: 'PUT', body: { description: 'Primer', amount: '10.00', vendor: 'Fixture Store' } });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.total_cents, 1101);
  const other = await call(db, '/api/estimates/' + jobB.id + '/expenses');
  assert.equal(other.data.total_cents, 0);
  assert.equal(other.data.expenses.length, 0);
  const quote = await call(db, '/api/estimates/' + jobA.id);
  assert.equal(quote.data.estimate.total, jobA.total);
  assert.equal(quote.data.estimate.status, 'accepted');
  assert.equal(quote.data.estimate.lead_source, 'nextdoor');
  assert.equal(quote.data.estimate.referred_by_name, 'Pat Example');
  const done = await call(db, '/api/estimates/' + jobA.id + '/status', { method: 'POST', body: { action: 'completed' } });
  assert.equal(done.data.estimate.status, 'completed');
  assert.equal(done.data.estimate.total, jobA.total);
  const still = await call(db, '/api/estimates/' + jobA.id + '/expenses');
  assert.equal(still.data.total_cents, 1101);
  assert.equal(still.data.editable, true);
  const reopened = await call(db, '/api/estimates/' + jobA.id + '/status', { method: 'POST', body: { action: 'draft' } });
  assert.equal(reopened.data.estimate.status, 'draft');
  const kept = await call(db, '/api/estimates/' + jobA.id + '/expenses');
  assert.equal(kept.data.expenses.length, 2);
  assert.equal(kept.data.editable, false);
  assert.equal((await call(db, '/api/estimates/' + jobA.id + '/expenses', { method: 'POST', body: { description: 'After reopen', amount: '2' } })).status, 400);
  const copy = await call(db, '/api/estimates/' + jobA.id + '/duplicate', { method: 'POST' });
  const copied = await call(db, '/api/estimates/' + copy.data.estimate.id + '/expenses');
  assert.equal(copied.data.expenses.length, 0);
  const pub = await call(db, '/api/public/estimates/' + jobA.token);
  assert.equal(pub.status, 200);
  assert.equal(JSON.stringify(pub.data).includes('Primer'), false);
  assert.equal(JSON.stringify(pub.data).includes('Fixture Store'), false);
  const invoice = await call(db, '/api/invoices', { method: 'POST', body: sampleInvoice({ client_id: jobA.clientId, customer_name: 'Fixture Client Job A' }) });
  assert.equal(invoice.status, 201);
  const again = await call(db, '/api/invoices/' + invoice.data.invoice.id);
  assert.equal(JSON.stringify(again.data).includes('Primer'), false);
  assert.equal(again.data.invoice.total_cents, invoice.data.invoice.total_cents);
});

test('receipt files are private, typed, sized, and tied to one job', async () => {
  const db = openTestDb();
  const jobA = await acceptedJob(db, 'Receipt job');
  const jobB = await acceptedJob(db, 'Other job');
  const cost = await call(db, '/api/estimates/' + jobA.id + '/expenses', { method: 'POST', body: { description: 'Tape', amount: '3.25' } });
  const otherCost = await call(db, '/api/estimates/' + jobB.id + '/expenses', { method: 'POST', body: { description: 'Other tape', amount: '9.00' } });
  const crossed = await call(db, '/api/estimates/' + jobA.id + '/receipts?expense_id=' + otherCost.data.expense.id, { raw: png, type: 'image/png', name: 'note.png' });
  assert.equal(crossed.status, 404);
  const html = await call(db, '/api/estimates/' + jobA.id + '/receipts', { raw: new TextEncoder().encode('<html><script>alert(1)</script></html>'), type: 'text/html', name: 'x.html' });
  assert.equal(html.status, 400);
  const svg = await call(db, '/api/estimates/' + jobA.id + '/receipts', { raw: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), type: 'image/svg+xml', name: '../x.svg' });
  assert.equal(svg.status, 400);
  const mismatch = await call(db, '/api/estimates/' + jobA.id + '/receipts', { raw: jpeg, type: 'image/png', name: 'photo.png' });
  assert.equal(mismatch.status, 400);
  const big = new Uint8Array(1_000_001);
  big.set(pdf);
  const tooBig = await call(db, '/api/estimates/' + jobA.id + '/receipts', { raw: big, type: 'application/pdf', name: 'big.pdf' });
  assert.equal(tooBig.status, 400);
  const saved = await call(db, '/api/estimates/' + jobA.id + '/receipts?expense_id=' + cost.data.expense.id + '&filename=' + encodeURIComponent('../../secret receipt.pdf'), { raw: pdf, type: 'application/pdf' });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.receipt.estimate_id, jobA.id);
  assert.equal(saved.data.receipt.expense_id, cost.data.expense.id);
  assert.equal(saved.data.receipt.filename.includes('/'), false);
  assert.equal(saved.data.receipt.filename.endsWith('.pdf'), true);
  const file = await call(db, saved.data.receipt.url);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  assert.match(file.headers.get('content-disposition'), /^inline; filename="[^"]+\.pdf"$/);
  assert.equal(new TextDecoder().decode(file.buf).includes('%PDF-1.4'), true);
  const download = await call(db, saved.data.receipt.download_url);
  assert.match(download.headers.get('content-disposition'), /^attachment;/);
  const listed = await call(db, '/api/estimates/' + jobB.id + '/expenses');
  assert.equal(listed.data.receipts.length, 0);
  const removed = await call(db, '/api/job-expenses/' + cost.data.expense.id, { method: 'DELETE' });
  assert.equal(removed.status, 200);
  assert.equal(removed.data.receipts.length, 0);
  assert.equal((await call(db, saved.data.receipt.url)).status, 404);
  const quote = await call(db, '/api/estimates/' + jobA.id);
  assert.equal(quote.data.estimate.total, jobA.total);
  await call(db, '/api/estimates/' + jobA.id, { method: 'DELETE' });
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM job_expenses').first()).n, 1);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM job_receipts').first()).n, 0);
});

test('an existing photo bucket stores a larger receipt, and sign-in still gates the files', async () => {
  const db = openTestDb();
  const store = new Map();
  const photos = {
    async put(key, body) { store.set(key, body); },
    async get(key) { return store.has(key) ? { body: store.get(key) } : null; },
    async delete(key) { store.delete(key); },
  };
  const jobA = await acceptedJob(db, 'R2 job');
  const bytes = new Uint8Array(1_200_000);
  bytes.set(png);
  const saved = await call(db, '/api/estimates/' + jobA.id + '/receipts?filename=store-receipt.png', { raw: bytes, type: 'image/png', photos });
  assert.equal(saved.status, 200, saved.data && saved.data.error);
  assert.equal(saved.data.receipt.bytes, 1_200_000);
  assert.equal(saved.data.max_bytes, 8_000_000);
  assert.equal(store.size, 1);
  const file = await call(db, saved.data.receipt.url, { photos });
  assert.equal(file.status, 200);
  assert.equal(file.buf.length, 1_200_000);
  assert.equal(file.buf[0], 0x89);
  const denied = await call(boom, '/api/estimates/1/expenses', { auth: true });
  assert.equal(denied.status, 401);
  const deniedFile = await call(boom, '/api/job-receipts/1/file', { auth: true });
  assert.equal(deniedFile.status, 401);
  assert.equal(isPublicPath('/api/estimates/1/expenses'), false);
  assert.equal(isPublicPath('/api/job-receipts/1/file'), false);
  const foreign = await gate(
    new Request('https://pipeline.test/api/estimates/1/expenses', { method: 'POST', headers: { origin: 'https://evil.example' } }),
    {},
    new URL('https://pipeline.test/api/estimates/1/expenses'),
    { email: 'owner@example.com' },
  );
  assert.equal(foreign.status, 403);
});
