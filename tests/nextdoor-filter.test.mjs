import test from 'node:test';
import assert from 'node:assert/strict';
import { viewNextdoor } from '../public/nextdoor-ui.js';

function parseAttrs(raw) {
  const attrs = {};
  const re = /([:@\w-]+)(?:="([^"]*)")?/g;
  let m;
  while ((m = re.exec(raw))) if (m[1] !== '/') attrs[m[1]] = m[2] ?? '';
  return attrs;
}

class ClassList {
  constructor(el) { this.el = el; }
  has(name) { return this.el.classes.has(name); }
  add(name) { this.el.classes.add(name); this.sync(); }
  remove(name) { this.el.classes.delete(name); this.sync(); }
  toggle(name, force) {
    const on = force === undefined ? !this.el.classes.has(name) : !!force;
    if (on) this.el.classes.add(name); else this.el.classes.delete(name);
    this.sync();
    return on;
  }
  sync() { this.el.attrs.class = [...this.el.classes].join(' '); }
}

class El {
  constructor(tag, attrs = {}) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.attrs = attrs;
    this.children = [];
    this.id = attrs.id || '';
    this.classes = new Set(String(attrs.class || '').split(/\s+/).filter(Boolean));
    this.classList = new ClassList(this);
    this.onclick = null;
  }
  get dataset() {
    const out = {};
    for (const [key, value] of Object.entries(this.attrs)) {
      if (!key.startsWith('data-')) continue;
      out[key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
    }
    return out;
  }
  get textContent() {
    return this.children.map((child) => typeof child === 'string' ? child : child.textContent).join('');
  }
  set innerHTML(html) { this.children = parseHtml(html); }
  querySelector(sel) { return query(this, sel)[0] || null; }
  querySelectorAll(sel) { return query(this, sel); }
}

function parseHtml(html) {
  const root = [];
  const stack = [{ children: root }];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z0-9]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[0].startsWith('<!--')) continue;
    if (m[5] != null) {
      const text = m[5].replace(/\s+/g, ' ');
      if (text.trim()) stack.at(-1).children.push(text);
      continue;
    }
    const tag = m[2].toLowerCase();
    if (m[1]) {
      while (stack.length > 1 && stack.at(-1).tagName !== tag.toUpperCase()) stack.pop();
      if (stack.length > 1) stack.pop();
      continue;
    }
    const el = new El(tag, parseAttrs(m[3] || ''));
    stack.at(-1).children.push(el);
    if (!m[4] && !['br', 'img', 'input'].includes(tag)) stack.push(el);
  }
  return root;
}

function matchPart(el, part) {
  if (part.startsWith('#')) return el.id === part.slice(1);
  if (part.startsWith('.')) return el.classes.has(part.slice(1));
  if (part.startsWith('[') && part.endsWith(']')) return Object.prototype.hasOwnProperty.call(el.attrs, part.slice(1, -1));
  return el.tagName === part.toUpperCase();
}

function query(root, sel) {
  const parts = sel.trim().split(/\s+/);
  let nodes = [root];
  for (const part of parts) {
    const next = [];
    for (const node of nodes) {
      const walk = (el) => {
        for (const child of el.children || []) {
          if (typeof child === 'string') continue;
          if (matchPart(child, part)) next.push(child);
          walk(child);
        }
      };
      walk(node);
    }
    nodes = next;
  }
  return nodes;
}

function mount() {
  const document = new El('html');
  document.getElementById = (id) => document.querySelector('#' + id);
  const view = new El('div', { id: 'view' });
  document.children.push(view);
  globalThis.document = document;
  globalThis.location = { hash: '#nextdoor' };
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => el.querySelectorAll(sel);
  return { document, view, $, $$ };
}

function lead(id, status, site = 'nextdoor') {
  return {
    id, status, site, excerpt: 'Fixture post ' + id, post_url: site === 'craigslist' ? 'https://sampletown.craigslist.org/d/painter/' + id + '7788123456.html' : 'https://nextdoor.com/p/FilterPost' + id,
    author_name: null, neighborhood: null, city: null, posted_at: null, category: 'flooring',
    match_reason: null, note: 'Keep this note', first_seen_at: '2026-11-08 12:00:00', source: 'manual',
  };
}

function harness(rows) {
  const leads = rows.map((row) => ({ ...row }));
  let holdGet = null;
  let heldGets = 0;
  const ui = mount();
  const toasts = [];
  const api = (path, opts = {}) => {
    if (opts.method === 'POST' && /\/status$/.test(path)) {
      const id = Number(path.split('/')[3]);
      const row = leads.find((item) => item.id === id);
      if (row) row.status = opts.body.status;
      return Promise.resolve({ lead: row ? { ...row } : null });
    }
    const body = () => ({
      leads: leads.map((item) => ({ ...item })),
      counts: {
        new: leads.filter((item) => item.status === 'new').length,
        reached_out: leads.filter((item) => item.status === 'reached_out').length,
        passed: leads.filter((item) => item.status === 'passed').length,
      },
    });
    if (holdGet) {
      heldGets += 1;
      return holdGet.then(body);
    }
    return Promise.resolve(body());
  };
  const ctx = {
    api, $: ui.$, $$: ui.$$, toast: (msg) => toasts.push(msg),
    h: (value) => String(value ?? ''),
    fmtDate: (value) => value || '',
    fmtDT: (value) => value || '',
    emptyState: (_icon, title) => `<p class="empty">${title}</p>`,
    modal() { return ui.document; },
    closeModal() {},
  };
  return {
    ui, ctx, toasts, leads,
    tab: (name) => ui.$$('#nf button').find((button) => button.dataset.f === name),
    siteTab: (name) => ui.$$('#nsite button').find((button) => button.dataset.site === name),
    selected: () => ui.$$('#nf button').filter((button) => button.classList.has('on')).map((button) => button.dataset.f),
    selectedSite: () => ui.$$('#nsite button').filter((button) => button.classList.has('on')).map((button) => button.dataset.site),
    hold(promise) { holdGet = promise; },
    held: () => heldGets,
  };
}

async function flush() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

async function show(page) {
  await viewNextdoor(page.ui.view, page.ctx);
  await flush();
}

test('passing the last new post stays on New and shows the empty view', async () => {
  const page = harness([lead(7, 'new')]);
  await show(page);
  page.tab('new').onclick();
  assert.deepEqual(page.selected(), ['new']);
  const pass = page.ui.$$('[data-st]').find((button) => button.dataset.st === 'passed');
  pass.onclick();
  await flush();
  assert.deepEqual(page.selected(), ['new']);
  assert.match(page.tab('new').textContent, /New \(0\)/);
  assert.match(page.tab('passed').textContent, /Passed \(1\)/);
  assert.match(page.tab('all').textContent, /All \(1\)/);
  assert.equal(page.ui.$('#nlist').textContent.includes('Fixture post 7'), false);
  assert.match(page.ui.$('#nlist').textContent, /No leads in this view/);
  assert.equal(page.leads[0].status, 'passed');
  assert.equal(page.leads[0].note, 'Keep this note');
  assert.equal(page.ui.$('#addPost') != null, true);
  assert.equal(globalThis.location.hash, '#nextdoor');
});

test('marking reached out keeps New selected when other new posts remain', async () => {
  const page = harness([lead(1, 'new'), lead(2, 'new')]);
  await show(page);
  page.tab('new').onclick();
  const reach = page.ui.$$('[data-st]').find((button) => button.dataset.id === '1' && button.dataset.st === 'reached_out');
  reach.onclick();
  await flush();
  assert.deepEqual(page.selected(), ['new']);
  assert.match(page.tab('new').textContent, /New \(1\)/);
  assert.match(page.tab('reached_out').textContent, /Reached out \(1\)/);
  assert.equal(page.ui.$('#nlist').textContent.includes('Fixture post 1'), false);
  assert.match(page.ui.$('#nlist').textContent, /Fixture post 2/);
});

test('a tab chosen while the status save is refreshing is the tab that remains', async () => {
  const page = harness([lead(4, 'new'), lead(5, 'passed')]);
  await show(page);
  page.tab('new').onclick();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  page.hold(gate);
  page.ui.$$('[data-st]').find((button) => button.dataset.st === 'passed').onclick();
  await flush();
  assert.equal(page.held() > 0, true);
  page.tab('passed').onclick();
  assert.deepEqual(page.selected(), ['passed']);
  release();
  await flush();
  assert.deepEqual(page.selected(), ['passed']);
  assert.match(page.ui.$('#nlist').textContent, /Fixture post 4/);
  assert.match(page.ui.$('#nlist').textContent, /Fixture post 5/);
  assert.doesNotMatch(page.tab('all').attrs.class || '', /\bon\b/);
});

test('leaving the page while a status save is open does not pull the view back', async () => {
  const page = harness([lead(9, 'new')]);
  await show(page);
  page.tab('new').onclick();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  page.hold(gate);
  page.ui.$$('[data-st]').find((button) => button.dataset.st === 'passed').onclick();
  await flush();
  globalThis.location.hash = '#clients';
  page.ui.view.innerHTML = '<p>Clients</p>';
  release();
  await flush();
  assert.equal(globalThis.location.hash, '#clients');
  assert.match(page.ui.view.textContent, /Clients/);
  assert.equal(page.leads[0].status, 'passed');
});

test('Craigslist plus New stays selected after Pass', async () => {
  const page = harness([lead(3, 'new', 'craigslist'), lead(4, 'new', 'nextdoor')]);
  try {
    await show(page);
    page.siteTab('craigslist').onclick();
    page.tab('new').onclick();
    assert.deepEqual(page.selectedSite(), ['craigslist']);
    assert.deepEqual(page.selected(), ['new']);
    page.ui.$$('[data-st]').find((button) => button.dataset.st === 'passed').onclick();
    await flush();
    assert.deepEqual(page.selectedSite(), ['craigslist']);
    assert.deepEqual(page.selected(), ['new']);
    assert.match(page.tab('new').textContent, /New \(0\)/);
    assert.equal(page.ui.$('#nlist').textContent.includes('Fixture post 3'), false);
    assert.equal(page.ui.$('#nlist').textContent.includes('Fixture post 4'), false);
    assert.match(page.ui.$('#nlist').textContent, /No leads in this view/);
    page.siteTab('nextdoor').onclick();
    assert.match(page.ui.$('#nlist').textContent, /Fixture post 4/);
    assert.match(page.ui.$('#nlist').textContent, /Nextdoor/);
  } finally {
    page.siteTab('all').onclick();
    page.tab('all').onclick();
  }
});


test('opening Leads lands on New without clicking a tab', async () => {
  const page = harness([lead(11, 'new'), lead(12, 'passed')]);
  globalThis.location.hash = '#nextdoor';
  await show(page);
  assert.deepEqual(page.selected(), ['new']);
  assert.deepEqual(page.selectedSite(), ['all']);
  assert.match(page.ui.$('#nlist').textContent, /Fixture post 11/);
  assert.equal(page.ui.$('#nlist').textContent.includes('Fixture post 12'), false);
});

test('opening #craigslist lands on New and the Craigslist source tab', async () => {
  const page = harness([lead(13, 'new', 'craigslist'), lead(14, 'new', 'nextdoor'), lead(15, 'passed', 'craigslist')]);
  globalThis.location.hash = '#craigslist';
  await show(page);
  assert.deepEqual(page.selected(), ['new']);
  assert.deepEqual(page.selectedSite(), ['craigslist']);
  assert.match(page.ui.$('#nlist').textContent, /Fixture post 13/);
  assert.equal(page.ui.$('#nlist').textContent.includes('Fixture post 14'), false);
  assert.equal(page.ui.$('#nlist').textContent.includes('Fixture post 15'), false);
});

test('a hash with a status and source keeps that filter', async () => {
  const page = harness([lead(16, 'new'), lead(17, 'reached_out')]);
  globalThis.location.hash = '#nextdoor/reached_out/nextdoor';
  await show(page);
  assert.deepEqual(page.selected(), ['reached_out']);
  assert.deepEqual(page.selectedSite(), ['nextdoor']);
  assert.match(page.ui.$('#nlist').textContent, /Fixture post 17/);
  assert.equal(page.ui.$('#nlist').textContent.includes('Fixture post 16'), false);
});

test('after switching to All, a status action stays on All', async () => {
  const page = harness([lead(18, 'new'), lead(19, 'passed')]);
  globalThis.location.hash = '#nextdoor';
  await show(page);
  page.tab('all').onclick();
  assert.deepEqual(page.selected(), ['all']);
  page.ui.$$('[data-st]').find((button) => button.dataset.id === '18' && button.dataset.st === 'reached_out').onclick();
  await flush();
  assert.deepEqual(page.selected(), ['all']);
  assert.match(page.ui.$('#nlist').textContent, /Fixture post 18/);
  assert.match(page.ui.$('#nlist').textContent, /Fixture post 19/);
});
