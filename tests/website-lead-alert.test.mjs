import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { openTestDb } from './d1mem.js';
import { buildLeadAlert, headerSafe, clientPipelineUrl, notifyWebsiteLead } from '../src/site-alert.js';

function envFor(db, extra = {}) {
  return {
    DB: db,
    AUTH_ENABLED: 'false',
    ALLOWED_EMAILS: 'owner@example.com',
    APP_TITLE: 'Acme Painting',
    SITE_ORIGINS: 'https://example.com',
    ASSETS: { async fetch(req) { return new Response('asset ' + new URL(req.url).pathname, { headers: { 'content-type': 'text/html' } }); } },
    ...extra,
  };
}

const leadBody = {
  name: 'Alert Fixture',
  email: 'alert.fixture@example.com',
  phone: '(555) 010-1234',
  town: 'Exampletown',
  address: '1 Test Lane',
  services: ['exterior', 'wallpaper'],
  timeline: '3-6m',
  details: 'Need exterior paint and wallpaper after a recent purchase.',
  consent: true,
  elapsed_ms: 3000,
};

async function postLead(db, { body = leadBody, origin = 'https://example.com', extraEnv = {} } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (origin) headers.origin = origin;
  const res = await worker.fetch(new Request('https://pipeline.test/api/public/lead', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  }), envFor(db, extraEnv));
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, data, text };
}

test('headerSafe strips CR/LF so names cannot inject email headers', () => {
  assert.equal(headerSafe('Jane\r\nBcc: other@example.com'), 'Jane Bcc: other@example.com');
});

test('buildLeadAlert includes contact fields and a pipeline deep link', () => {
  const alert = buildLeadAlert({
    id: 12,
    name: 'Alert Fixture',
    phone: '(555) 010-1234',
    email: 'alert.fixture@example.com',
    services: 'Exterior painting, Wallpaper',
    timeline: 'In 3–6 months',
    city: 'Exampletown',
    address: '1 Test Lane',
    details: 'Need exterior paint and wallpaper after a recent purchase.',
  });
  assert.equal(alert.to, 'owner@example.com');
  assert.equal(alert.from.email, 'website@example.com');
  assert.equal(alert.replyTo, 'alert.fixture@example.com');
  assert.equal(alert.subject, 'New website inquiry: Alert Fixture (Exampletown)');
  assert.match(alert.text, /Name: Alert Fixture/);
  assert.match(alert.text, /Phone: \(555\) 010-1234/);
  assert.match(alert.text, /Email: alert\.fixture@example\.com/);
  assert.match(alert.text, /Service requested: Exterior painting, Wallpaper/);
  assert.match(alert.text, /Message:/);
  assert.match(alert.text, /Need exterior paint and wallpaper after a recent purchase\./);
  assert.match(alert.text, /Address: 1 Test Lane/);
  assert.match(alert.text, /City \/ town: Exampletown/);
  assert.match(alert.text, /https:\/\/pipeline\.example\.com\/#clients\/12/);
  assert.equal(clientPipelineUrl(12), 'https://pipeline.example.com/#clients/12');
  assert.match(alert.html, /Open this contact in the pipeline/);
});

test('notifyWebsiteLead never throws and reports skipped when EMAIL is missing', async () => {
  const missing = await notifyWebsiteLead({}, { name: 'X' });
  assert.deepEqual(missing, { sent: false, skipped: true });
  const failing = {
    EMAIL: { async send() { throw new Error('destination not verified'); } },
  };
  const result = await notifyWebsiteLead(failing, { name: 'X', email: 'x@example.com' });
  assert.equal(result.sent, false);
  assert.match(result.error, /destination not verified/);
});

test('a valid website lead is saved and emails the owner', async () => {
  const db = openTestDb();
  const sent = [];
  const EMAIL = { async send(msg) { sent.push(msg); } };
  const res = await postLead(db, { extraEnv: { EMAIL } });
  assert.equal(res.status, 200);
  assert.equal(res.data.ok, true);
  const client = await db.prepare(`SELECT id, name, source, stage, city FROM clients WHERE email = ?`).bind(leadBody.email).first();
  assert.equal(client.source, 'Website');
  assert.equal(client.stage, 'potential');
  assert.equal(client.city, 'Exampletown');
  const todo = await db.prepare(`SELECT title FROM todos WHERE client_id = ?`).bind(client.id).first();
  assert.match(todo.title, /New website lead: Alert Fixture \(Exampletown\)/);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'owner@example.com');
  assert.equal(sent[0].subject, 'New website inquiry: Alert Fixture (Exampletown)');
  assert.match(sent[0].text, /Service requested: Exterior painting, Wallpaper/);
  assert.match(sent[0].text, new RegExp(`#clients/${client.id}`));
});

test('a send failure never blocks saving the inquiry', async () => {
  const db = openTestDb();
  let calls = 0;
  const EMAIL = { async send() { calls += 1; throw Object.assign(new Error('Email Routing destination is not verified'), { code: 123 }); } };
  const res = await postLead(db, { extraEnv: { EMAIL } });
  assert.equal(res.status, 200);
  assert.equal(res.data.ok, true);
  assert.equal(calls, 1);
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM clients WHERE email = ?`).bind(leadBody.email).first();
  assert.equal(row.n, 1);
});

test('honeypot and too-fast fills are accepted without saving or emailing', async () => {
  const db = openTestDb();
  const sent = [];
  const EMAIL = { async send(msg) { sent.push(msg); } };
  const pot = await postLead(db, { body: { ...leadBody, website: 'http://spam.example' }, extraEnv: { EMAIL } });
  assert.equal(pot.status, 200);
  assert.equal(pot.data.ok, true);
  const fast = await postLead(db, { body: { ...leadBody, elapsed_ms: 200 }, extraEnv: { EMAIL } });
  assert.equal(fast.status, 200);
  assert.equal(fast.data.ok, true);
  const n = await db.prepare(`SELECT COUNT(*) AS n FROM clients`).first();
  assert.equal(n.n, 0);
  assert.equal(sent.length, 0);
});

test('a lead without a matching origin is rejected and does not email', async () => {
  const db = openTestDb();
  const sent = [];
  const EMAIL = { async send(msg) { sent.push(msg); } };
  const res = await postLead(db, { origin: null, extraEnv: { EMAIL } });
  assert.equal(res.status, 403);
  const n = await db.prepare(`SELECT COUNT(*) AS n FROM clients`).first();
  assert.equal(n.n, 0);
  assert.equal(sent.length, 0);
});

test('a lead is still saved when the EMAIL binding is not configured', async () => {
  const db = openTestDb();
  const res = await postLead(db);
  assert.equal(res.status, 200);
  assert.equal(res.data.ok, true);
  const n = await db.prepare(`SELECT COUNT(*) AS n FROM clients WHERE source = 'Website'`).first();
  assert.equal(n.n, 1);
});
