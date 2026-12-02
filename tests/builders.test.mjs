import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';
import { isPublicPath } from '../src/auth.js';
import { buildersToSql, normalizeBuilderBatch } from '../src/builders.js';
import { builderDedupeKey, renderBuilderEmail, DEFAULT_BUILDER_BODY, DEFAULT_PORTFOLIO_URL } from '../public/builders.js';
import { gmailComposeLinks } from '../public/gmail-compose.js';
import { viewBuilders, builderListMemory } from '../public/builders-ui.js';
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

const sample = {
  company: 'Fixture Custom Homes',
  website: 'https://www.fixturecustomhomes.example/about',
  office_city: 'Springfield',
  areas: 'North side',
  contact_name: 'Pat Example',
  email: 'pat@fixturecustomhomes.example',
  phone: '(555) 010-0199',
  builder_type: 'custom/luxury',
  tier: 'A',
};

test('builder dedupe, edits, and auth stay private', async () => {
  assert.equal(isPublicPath('/api/builders'), false);
  assert.equal(isPublicPath('/builders'), false);
  const denied = await call(boom, '/api/builders', { auth: true });
  assert.equal(denied.status, 401);
  const db = openTestDb();
  const template = await call(db, '/api/builders/template');
  assert.equal(template.status, 200);
  assert.match(template.data.subject, /\{\{company\}\}/);
  assert.equal(template.data.portfolio_url, DEFAULT_PORTFOLIO_URL);
  assert.match(template.data.body, /Alex Owner/);
  const created = await call(db, '/api/builders', { method: 'POST', body: sample });
  assert.equal(created.status, 200);
  assert.equal(created.data.created, true);
  assert.equal(created.data.builder.status, 'target');
  assert.equal(created.data.builder.builder_type, 'custom');
  assert.equal(created.data.builder.dedupe_key, 'web:fixturecustomhomes.example');
  const again = await call(db, '/api/builders', { method: 'POST', body: { ...sample, notes: 'do not wipe', status: 'working', phone: '(555) 010-0100' } });
  assert.equal(again.data.already, true);
  assert.equal(again.data.builder.notes, null);
  assert.equal(again.data.builder.status, 'target');
  assert.equal(again.data.builder.phone, '(555) 010-0199');
  const edited = await call(db, '/api/builders/' + created.data.builder.id, { method: 'PUT', body: { ...sample, notes: 'Met at a parade of homes.', contact_name: 'Pat Example', tier: 'B' } });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.builder.notes, 'Met at a parade of homes.');
  assert.equal(edited.data.builder.tier, 'B');
  const status = await call(db, '/api/builders/' + created.data.builder.id + '/status', { method: 'POST', body: { status: 'contacted' } });
  assert.equal(status.data.builder.status, 'contacted');
  assert.match(status.data.builder.last_contacted_at, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(status.data.builder.notes, 'Met at a parade of homes.');
  const preview = await call(db, '/api/builders/' + created.data.builder.id + '/preview-email', { method: 'POST', body: {} });
  assert.equal(preview.data.sends_email, false);
  assert.equal(preview.data.email.to, sample.email);
  assert.match(preview.data.email.subject, /Fixture Custom Homes/);
  assert.match(preview.data.email.body, /Hi Pat,/);
  assert.match(preview.data.email.body, /North side/);
  assert.equal(preview.data.email.body.includes('{{company}}'), false);
  const nasty = renderBuilderEmail({ subject: 'Hi {{company}}', body: DEFAULT_BUILDER_BODY }, { company: 'Acme <script>', contact_name: '', areas: 'Riverton' }, DEFAULT_PORTFOLIO_URL);
  assert.match(nasty.body, /Hi there,/);
  assert.match(nasty.subject, /Acme <script>/);
  assert.equal(nasty.subject.includes('<script>'), true);
  const links = gmailComposeLinks(nasty, 'desktop');
  assert.equal(links.sends_email, false);
  assert.match(links.web_url, /^https:\/\/mail\.google\.com\/mail\//);
  assert.equal(links.web_url.includes('<script>'), false);
  const list = await call(db, '/api/builders');
  assert.equal(list.data.counts.contacted, 1);
  const removed = await call(db, '/api/builders/' + created.data.builder.id, { method: 'DELETE' });
  assert.equal(removed.status, 200);
  assert.equal((await call(db, '/api/builders')).data.builders.length, 0);
  assert.equal(builderDedupeKey({ company: 'Acme Homes, LLC', office_city: 'Elmwood' }), builderDedupeKey({ company: 'acme homes llc', office_city: 'elmwood' }));
});

test('import fills blanks and keeps review notes', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema/schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../schema/migrations/017_builders.sql', import.meta.url), 'utf8'));
  const parsed = normalizeBuilderBatch({ builders: [sample, { ...sample, website: 'https://fixturecustomhomes.example', phone: '555-0199' }] });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.builders.length, 2);
  assert.equal(parsed.builders[0].dedupe_key, parsed.builders[1].dedupe_key);
  db.exec(buildersToSql([parsed.builders[0]]));
  db.prepare(`UPDATE builders SET status = 'meeting', notes = 'Keep this note', tier = 'A' WHERE dedupe_key = ?`).run(parsed.builders[0].dedupe_key);
  const refresh = { ...parsed.builders[0], phone: '(555) 010-7777', notes: 'wipe', status: 'target', tier: 'C', email: 'new@fixturecustomhomes.example' };
  db.exec(buildersToSql([refresh]));
  const row = db.prepare('SELECT status, notes, tier, phone, email, COUNT(*) AS n FROM builders').get();
  assert.equal(row.n, 1);
  assert.equal(row.status, 'meeting');
  assert.equal(row.notes, 'Keep this note');
  assert.equal(row.tier, 'A');
  assert.equal(row.phone, '(555) 010-0199');
  assert.equal(row.email, sample.email);
  const blankPhone = { ...parsed.builders[0], phone: null, email: null };
  db.prepare(`UPDATE builders SET phone = NULL, email = NULL WHERE dedupe_key = ?`).run(parsed.builders[0].dedupe_key);
  db.exec(buildersToSql([blankPhone.phone == null ? { ...parsed.builders[0], phone: '(555) 010-2222', email: 'office@fixturecustomhomes.example', notes: 'wipe' } : refresh]));
  const filled = db.prepare('SELECT phone, email, notes, status FROM builders').get();
  assert.equal(filled.phone, '(555) 010-2222');
  assert.equal(filled.email, 'office@fixturecustomhomes.example');
  assert.equal(filled.notes, 'Keep this note');
  assert.equal(filled.status, 'meeting');
  const dir = mkdtempSync(join(tmpdir(), 'builders-'));
  const json = join(dir, 'builders.json');
  const sql = join(dir, 'builders.sql');
  writeFileSync(json, JSON.stringify({ builders: [sample] }));
  const child = spawnSync(process.execPath, ['scripts/import-builders.mjs', json, '--sql-out', sql], { cwd: new URL('..', import.meta.url).pathname, encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  const text = readFileSync(sql, 'utf8');
  assert.match(text, /web:fixturecustomhomes\.example/);
  assert.doesNotMatch(text, /status = 'target'|CLOUDFLARE|api_token/i);
});

function el(tag, attrs = {}) {
  const node = {
    tag, attrs, children: [], id: attrs.id || '', value: attrs.value || '',
    classList: { has(name) { return String(node.attrs.class || '').split(/\s+/).includes(name); } },
    get dataset() {
      const out = {};
      for (const [key, value] of Object.entries(node.attrs)) if (key.startsWith('data-')) out[key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
      return out;
    },
    set innerHTML(html) { node.children = parse(html); },
    querySelector(sel) { return query(node, sel)[0] || null; },
    querySelectorAll(sel) { return query(node, sel); },
  };
  return node;
}
function parse(html) {
  const root = [];
  const stack = [{ children: root }];
  const re = /<(\/?)([a-zA-Z0-9]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[5] != null) { if (m[5].trim()) stack.at(-1).children.push(m[5]); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) { while (stack.length > 1 && stack.at(-1).tag !== tag) stack.pop(); if (stack.length > 1) stack.pop(); continue; }
    const attrs = {};
    const are = /([:@\w-]+)(?:="([^"]*)")?/g;
    let a;
    while ((a = are.exec(m[3] || ''))) if (a[1] !== '/') attrs[a[1]] = a[2] ?? '';
    const child = el(tag, attrs);
    stack.at(-1).children.push(child);
    if (!m[4] && !['input', 'br'].includes(tag)) stack.push(child);
  }
  return root;
}
function query(root, sel) {
  const parts = sel.trim().split(/\s+/);
  let nodes = [root];
  for (const part of parts) {
    const next = [];
    for (const node of nodes) {
      const walk = (item) => {
        for (const child of item.children || []) {
          if (typeof child === 'string') continue;
          const ok = part.startsWith('#') ? child.id === part.slice(1)
            : part.startsWith('[') ? Object.prototype.hasOwnProperty.call(child.attrs, part.slice(1, -1))
            : child.tag === part;
          if (ok) next.push(child);
          walk(child);
        }
      };
      walk(node);
    }
    nodes = next;
  }
  return nodes;
}

test('changing a builder status keeps the selected status filter', async () => {
  const db = openTestDb();
  await call(db, '/api/builders', { method: 'POST', body: { company: 'Target Homes', office_city: 'Elmwood', builder_type: 'production' } });
  await call(db, '/api/builders', { method: 'POST', body: { company: 'Other Homes', office_city: 'Elmwood', builder_type: 'production' } });
  builderListMemory.status = 'all';
  builderListMemory.type = 'all';
  builderListMemory.tier = 'all';
  builderListMemory.q = '';
  builderListMemory.area = '';
  const document = el('html');
  document.getElementById = (id) => document.querySelector('#' + id);
  const view = el('div', { id: 'view' });
  document.children.push(view);
  globalThis.document = document;
  globalThis.location = { hash: '#builders' };
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => root.querySelectorAll(sel);
  const ctx = {
    api(path, opts = {}) {
      return worker.fetch(new Request('https://pipeline.test' + path, {
        method: opts.method || 'GET',
        headers: opts.body ? { 'content-type': 'application/json' } : {},
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      }), envFor(db)).then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
        return data;
      });
    },
    $, $$, toast() {}, h: (value) => String(value ?? ''), fmtDate: (value) => value || '',
    emptyState: (_i, title) => `<p class="empty">${title}</p>`,
    modal() { return document; }, closeModal() {}, icon() { return ''; }, searchIcon: '',
  };
  await viewBuilders(view, ctx);
  const statusBtn = (key) => document.querySelectorAll('#bcounts button').find((button) => button.dataset.bstatus === key);
  statusBtn('target').onclick();
  assert.equal(builderListMemory.status, 'target');
  assert.equal(document.querySelectorAll('#bcounts button').find((button) => button.classList.has('on')).dataset.bstatus, 'target');
  const select = document.querySelectorAll('[data-set]')[0];
  select.value = 'contacted';
  select.onchange();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(builderListMemory.status, 'target');
  assert.equal(document.querySelectorAll('#bcounts button').find((button) => button.classList.has('on')).dataset.bstatus, 'target');
  assert.match(statusBtn('target').children.join(''), /Target \(1\)/);
  assert.match(statusBtn('contacted').children.join(''), /Contacted \(1\)/);
});

test('builder email joins areas naturally and falls back when none', async () => {
  const { renderBuilderEmail, joinAreas, DEFAULT_BUILDER_BODY } = await import('../public/builders.js');
  assert.equal(joinAreas('Maple Grove, Medina'), 'Maple Grove and Medina');
  assert.equal(joinAreas('A, B, C, D'), 'A, B and C');
  const tpl = { subject: 'x', body: DEFAULT_BUILDER_BODY };
  const one = renderBuilderEmail(tpl, { company: 'Acme Homes', areas: 'Maple Grove, Medina' }, '');
  assert.match(one.body, /following Acme Homes' work around Maple Grove and Medina, and/);
  const none = renderBuilderEmail(tpl, { company: 'Acme Homes', areas: '', office_city: null }, '');
  assert.match(none.body, /work around your area, and/);
  assert.doesNotMatch(DEFAULT_BUILDER_BODY, /[\u2013\u2014]/);
});

test('builder email possessive drops the extra s after names ending in s', async () => {
  const { renderBuilderEmail, DEFAULT_BUILDER_BODY, DEFAULT_BUILDER_SUBJECT } = await import('../public/builders.js');
  const tpl = { subject: "Wallpaper & decorative wall partner for {{company}}'s homes", body: DEFAULT_BUILDER_BODY };
  const s = renderBuilderEmail(tpl, { company: 'Pillar Homes', areas: 'Springfield' }, '');
  assert.match(s.body, /following Pillar Homes' work/);
  assert.match(s.subject, /for Pillar Homes' homes/);
  const up = renderBuilderEmail(tpl, { company: 'ACME BUILDERS', areas: 'Springfield' }, '');
  assert.match(up.body, /following ACME BUILDERS' work/);
  const n = renderBuilderEmail(tpl, { company: 'Hendel Homes Inc', areas: 'Springfield' }, '');
  assert.match(n.body, /following Hendel Homes Inc's work/);
  assert.match(n.subject, /for Hendel Homes Inc's homes/);
});
