import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { gate, isPublicPath } from '../src/auth.js';
import { addManualNextdoorLead } from '../src/nextdoor.js';
import { normalizeLeadInput } from '../public/nextdoor-leads.js';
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
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('review categories include handyman, contractor, and flooring without creating a job', async () => {
  for (const category of ['handyman', 'contractor', 'flooring']) {
    const parsed = normalizeLeadInput({ url: 'https://nextdoor.com/p/TradePost0001', excerpt: 'Fixture request.', category });
    assert.equal(parsed.ok, true, category);
    assert.equal(parsed.lead.category, category);
  }
  assert.equal(normalizeLeadInput({ url: 'https://nextdoor.com/p/TradePost0001', excerpt: 'Fixture request.', category: 'plumbing' }).ok, false);
  const db = openTestDb();
  const saved = await addManualNextdoorLead(db, { url: 'https://nextdoor.com/p/FloorPost0001', category: 'flooring', author_name: 'Post Author' });
  assert.equal(saved.ok, true);
  assert.equal(saved.lead.category, 'flooring');
  assert.equal(saved.lead.author_name, 'Post Author');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM clients').first()).n, 0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM estimates').first()).n, 0);
});

test('each estimate keeps its own source, and old rows stay unknown', async () => {
  const db = openTestDb();
  const partner = await db.prepare(`INSERT INTO partners (name, type) VALUES ('Fixture Realtor', 'realtor')`).run();
  const partnerId = partner.meta.last_row_id;
  const client = await call(db, '/api/clients', { method: 'POST', body: { name: 'Fixture Client', source: 'Website', referred_by_partner_id: partnerId } });
  assert.equal(client.status, 200);
  const clientId = client.data.client.id;
  const first = await call(db, '/api/estimates', { method: 'POST', body: {
    client_id: clientId,
    title: 'Hallway wallpaper',
    notes: 'Keep this scope',
    lead_source: 'nextdoor',
    lead_source_detail: 'Springfield group',
    referred_by_name: 'Pat Example',
  } });
  assert.equal(first.status, 200);
  assert.equal(first.data.estimate.lead_source, 'nextdoor');
  assert.equal(first.data.estimate.lead_source_detail, 'Springfield group');
  assert.equal(first.data.estimate.referred_by_name, 'Pat Example');
  assert.equal(first.data.estimate.referred_by_partner_id, null);
  const bare = await call(db, '/api/estimates', { method: 'POST', body: { client_id: clientId, title: 'Older style job' } });
  assert.equal(bare.status, 200);
  assert.equal(bare.data.estimate.lead_source, null);
  assert.equal(bare.data.estimate.referred_by_name, null);
  const untouched = await call(db, '/api/estimates/' + bare.data.estimate.id, { method: 'PUT', body: { title: 'Older style job', notes: 'Still no source', items: [{ description: 'Paint a wall', quantity: 1, rate: 10 }] } });
  assert.equal(untouched.status, 200);
  assert.equal(untouched.data.estimate.lead_source, null);
  assert.equal(untouched.data.estimate.notes, 'Still no source');
  const patched = await call(db, '/api/estimates/' + bare.data.estimate.id + '/source', { method: 'PATCH', body: { lead_source: 'website', referred_by_partner_id: partnerId, referred_by_name: '' } });
  assert.equal(patched.status, 200);
  assert.equal(patched.data.estimate.lead_source, 'website');
  assert.equal(patched.data.estimate.source_partner_name, 'Fixture Realtor');
  assert.equal(patched.data.estimate.notes, 'Still no source');
  const firstAgain = await call(db, '/api/estimates/' + first.data.estimate.id);
  assert.equal(firstAgain.data.estimate.lead_source, 'nextdoor');
  assert.equal(firstAgain.data.estimate.referred_by_name, 'Pat Example');
  assert.equal(firstAgain.data.estimate.notes, null);
  const clientAgain = await call(db, '/api/clients/' + clientId);
  assert.equal(clientAgain.data.client.source, 'Website');
  assert.equal(clientAgain.data.client.referred_by_partner_id, partnerId);
  const listed = clientAgain.data.estimates.map((e) => e.lead_source).sort();
  assert.deepEqual(listed, ['nextdoor', 'website']);
  const bad = await call(db, '/api/estimates/' + first.data.estimate.id + '/source', { method: 'PATCH', body: { lead_source: 'plumbing', referred_by_name: 'Nope' } });
  assert.equal(bad.status, 400);
  assert.equal((await call(db, '/api/estimates/' + first.data.estimate.id)).data.estimate.lead_source, 'nextdoor');
  const missingPartner = await call(db, '/api/estimates/' + first.data.estimate.id + '/source', { method: 'PATCH', body: { lead_source: 'referral', referred_by_partner_id: 99999 } });
  assert.equal(missingPartner.status, 400);
  const copy = await call(db, '/api/estimates/' + first.data.estimate.id + '/duplicate', { method: 'POST' });
  assert.equal(copy.status, 200);
  assert.equal(copy.data.estimate.lead_source, 'nextdoor');
  assert.equal(copy.data.estimate.referred_by_name, 'Pat Example');
  assert.notEqual(copy.data.estimate.id, first.data.estimate.id);
  assert.equal((await call(db, '/api/estimates/' + bare.data.estimate.id)).data.estimate.lead_source, 'website');
  await call(db, '/api/clients/' + clientId, { method: 'PATCH', body: { source: 'Changed contact source' } });
  assert.equal((await call(db, '/api/estimates/' + first.data.estimate.id)).data.estimate.lead_source, 'nextdoor');
  const pub = await call(db, '/api/public/estimates/' + first.data.estimate.share_token);
  assert.equal(pub.status, 200);
  assert.equal(pub.data.estimate.lead_source, undefined);
  assert.equal(JSON.stringify(pub.data).includes('Pat Example'), false);
  assert.equal(JSON.stringify(pub.data).includes('Springfield group'), false);
});

test('job source changes stay behind sign-in', async () => {
  assert.equal(isPublicPath('/api/estimates'), false);
  assert.equal(isPublicPath('/api/estimates/1/source'), false);
  const denied = await call(boom, '/api/estimates/1/source', { method: 'PATCH', auth: true, body: { lead_source: 'nextdoor' } });
  assert.equal(denied.status, 401);
  const foreign = await gate(
    new Request('https://pipeline.test/api/estimates/1/source', { method: 'PATCH', headers: { origin: 'https://evil.example' } }),
    {},
    new URL('https://pipeline.test/api/estimates/1/source'),
    { email: 'owner@example.com' },
  );
  assert.equal(foreign.status, 403);
});
