import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { isPublicPath } from '../src/auth.js';
import { openTestDb, sampleInvoice } from './d1mem.js';

function envFor(db, { auth = false } = {}) {
  return {
    DB: db,
    AUTH_ENABLED: auth ? 'true' : 'false',
    ALLOWED_EMAILS: 'owner@example.com',
    APP_TITLE: 'Acme Painting',
    SITE_ORIGINS: 'https://example.com',
    ASSETS: { async fetch(req) { return new Response('asset ' + new URL(req.url).pathname, { headers: { 'content-type': 'text/html' } }); } },
  };
}

const boom = { prepare() { throw new Error('database should not be touched'); }, async batch() { throw new Error('database should not be touched'); } };

async function call(db, path, { method = 'GET', body, auth = false, origin } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (origin) headers.origin = origin;
  const res = await worker.fetch(new Request('https://pipeline.test' + path, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  }), envFor(db, { auth }));
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* html or other */ }
  return { status: res.status, headers: res.headers, text, data };
}

test('invoice routes are not public', () => {
  for (const path of ['/api/invoices', '/api/invoices/1', '/api/invoices/1/pdf', '/api/invoices/1/prepare-email', '/invoices', '/invoice/1']) {
    assert.equal(isPublicPath(path), false, path);
  }
  for (const path of ['/e/abc', '/api/public/lead', '/api/public/estimates/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '/auth/login', '/api/stripe/webhook', '/brand/logo-full-600.png', '/fonts/josefin-caps-500.woff2', '/estimate']) {
    assert.equal(isPublicPath(path), true, path);
  }
});

test('auth on blocks invoice reads and downloads without a session', async () => {
  for (const path of ['/api/invoices', '/api/invoices/1/pdf', '/api/invoices/1/prepare-email']) {
    const res = await call(boom, path, { method: path.endsWith('prepare-email') ? 'POST' : 'GET', auth: true, body: path.endsWith('prepare-email') ? {} : undefined });
    assert.equal(res.status, 401, path);
    assert.equal(res.data.error, 'Sign in required');
    assert.equal(res.text.includes('%PDF'), false);
  }
  const page = await call(boom, '/invoices', { auth: true });
  assert.equal(page.status, 503);
  assert.match(page.text, /Sign-in not configured/);
  assert.equal(page.text.includes('%PDF'), false);
});

test('existing public and dashboard routes still answer', async () => {
  const db = openTestDb();
  const estimatePage = await call(db, '/e/not-a-real-token');
  assert.equal(estimatePage.status, 200);
  assert.match(estimatePage.text, /asset \/estimate/);
  const missing = await call(db, '/api/public/estimates/' + 'ab'.repeat(16));
  assert.equal(missing.status, 404);
  const lead = await call(db, '/api/public/lead', { method: 'POST', body: { name: 'Nope' } });
  assert.equal(lead.status, 403);
  const hidden = await call(db, '/api/public/invoices');
  assert.equal(hidden.status, 404);
  const pipeline = await call(db, '/api/pipeline');
  assert.equal(pipeline.status, 200);
  assert.ok(Array.isArray(pipeline.data.stages));
  assert.ok(pipeline.data.stages.some((s) => s.key === 'potential'));
  const client = await call(db, '/api/clients', { method: 'POST', body: { name: 'Estimate Fixture', email: 'estimate.fixture@example.com' } });
  assert.equal(client.status, 200);
  const estimate = await call(db, '/api/estimates', { method: 'POST', body: { client_id: client.data.client.id, title: 'Fixture estimate' } });
  assert.equal(estimate.status, 200);
  assert.match(estimate.data.estimate.number, /^EST-/);
  const invoice = await call(db, '/api/invoices', { method: 'POST', body: sampleInvoice({ client_id: client.data.client.id, customer_name: 'Estimate Fixture' }) });
  assert.equal(invoice.status, 201);
  const clients = await call(db, '/api/clients');
  assert.equal(clients.data.clients.length, 1);
});
