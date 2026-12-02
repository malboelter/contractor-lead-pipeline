import { LEAD_CATEGORIES } from './nextdoor-leads.js';
import { becameClientModal } from './outreach-ui.js';

const LABEL = { new: 'New', reached_out: 'Reached out', passed: 'Passed' };
const SITE_LABEL = { nextdoor: 'Nextdoor', craigslist: 'Craigslist' };
const FILTERS = ['all', 'new', 'reached_out', 'passed'];
const SITES = ['all', 'nextdoor', 'craigslist'];
let selectedFilter = 'new';
let selectedSite = 'all';
let keepSelectedFilter = false;
let renderGen = 0;

function siteOf(lead) {
  return lead && lead.site === 'craigslist' ? 'craigslist' : 'nextdoor';
}

function leadsHashParts() {
  return String(globalThis.location.hash || '').replace(/^#/, '').split('?')[0].split('/').filter(Boolean);
}

function onNextdoorPage() {
  const root = leadsHashParts()[0] || '';
  return root === 'nextdoor' || root === 'craigslist';
}

function applyHashFilter() {
  const parts = leadsHashParts();
  const root = parts[0] || '';
  const keep = keepSelectedFilter;
  keepSelectedFilter = false;
  if (root === 'craigslist') {
    selectedSite = 'craigslist';
    if (FILTERS.includes(parts[1])) selectedFilter = parts[1];
    else if (!keep) selectedFilter = 'new';
    return;
  }
  if (root !== 'nextdoor') return;
  if (FILTERS.includes(parts[1])) selectedFilter = parts[1];
  else if (!keep) selectedFilter = 'new';
  if (SITES.includes(parts[2])) selectedSite = parts[2];
  else if (!keep && !parts[1]) selectedSite = 'all';
}

export async function viewNextdoor(v, ctx, highlightId) {
  applyHashFilter();
  const gen = ++renderGen;
  const { api, $, $$, toast, h, fmtDate, fmtDT, emptyState, modal, closeModal } = ctx;
  const d = await api('/api/nextdoor-leads');
  if (gen !== renderGen || !onNextdoorPage()) return;
  const leads = d.leads || [];
  let f = FILTERS.includes(selectedFilter) ? selectedFilter : 'new';
  let site = SITES.includes(selectedSite) ? selectedSite : 'all';
  const inSite = () => leads.filter((lead) => site === 'all' || siteOf(lead) === site);
  const countsFor = (rows) => ({
    all: rows.length,
    new: rows.filter((lead) => lead.status === 'new').length,
    reached_out: rows.filter((lead) => lead.status === 'reached_out').length,
    passed: rows.filter((lead) => lead.status === 'passed').length,
  });
  const tab = (key, label) => `<button type="button" data-f="${key}"${f === key ? ' class="on"' : ''}>${label}</button>`;
  const siteTab = (key, label) => `<button type="button" data-site="${key}"${site === key ? ' class="on"' : ''}>${label}</button>`;
  const paintTabs = () => {
    const counts = countsFor(inSite());
    const siteCounts = {
      all: leads.length,
      nextdoor: leads.filter((lead) => siteOf(lead) === 'nextdoor').length,
      craigslist: leads.filter((lead) => siteOf(lead) === 'craigslist').length,
    };
    $('#nf').innerHTML = [
      tab('all', 'All (' + counts.all + ')'),
      tab('new', 'New (' + counts.new + ')'),
      tab('reached_out', 'Reached out (' + counts.reached_out + ')'),
      tab('passed', 'Passed (' + counts.passed + ')'),
    ].join('');
    $('#nsite').innerHTML = [
      siteTab('all', 'All sources (' + siteCounts.all + ')'),
      siteTab('nextdoor', 'Nextdoor (' + siteCounts.nextdoor + ')'),
      siteTab('craigslist', 'Craigslist (' + siteCounts.craigslist + ')'),
    ].join('');
    $$('#nf button').forEach((b) => (b.onclick = () => {
      selectedFilter = FILTERS.includes(b.dataset.f) ? b.dataset.f : 'all';
      f = selectedFilter;
      paintTabs();
      draw();
    }));
    $$('#nsite button').forEach((b) => (b.onclick = () => {
      selectedSite = SITES.includes(b.dataset.site) ? b.dataset.site : 'all';
      site = selectedSite;
      paintTabs();
      draw();
    }));
  };
  v.innerHTML = `<div class="head"><div><h1>Leads</h1><p>Nextdoor and Craigslist posts someone might need painted, papered, or similar work. Handyman, contractor, and flooring posts can be saved here so you can decide. These are not clients, and nothing is messaged from here.</p></div>
    <button type="button" class="btn primary" id="addPost">Add post</button></div>
    <div class="tabs2" id="nsite"></div>
    <div class="tabs2" id="nf" style="margin-top:8px"></div>
    <div id="nlist"></div>`;
  const draw = () => {
    const rows = inSite().filter((lead) => f === 'all' || lead.status === f);
    $('#nlist').innerHTML = rows.length ? rows.map((lead) => card(lead, h, fmtDate, fmtDT)).join('') : emptyState('nextdoor', 'No leads in this view', 'Use Add post for one you found, or wait for the daily import. Open the post, then mark it reached out or passed.', '');
    $$('[data-st]', v).forEach((b) => (b.onclick = () => setStatus(b.dataset.id, b.dataset.st)));
    $$('[data-note]', v).forEach((b) => (b.onclick = () => saveNote(b.dataset.note, $('#note-' + b.dataset.note).value)));
    $$('[data-became]', v).forEach((b) => (b.onclick = () => linkClient(leads.find((lead) => String(lead.id) === b.dataset.became))));
    $$('[data-open-client]', v).forEach((b) => (b.onclick = () => { if (ctx.openClient) ctx.openClient(b.dataset.openClient); }));
    if (highlightId) document.getElementById('lead-' + highlightId)?.scrollIntoView({ block: 'nearest' });
  };
  paintTabs();
  $('#addPost').onclick = () => openAdd(ctx);
  async function setStatus(id, status) {
    const genAtClick = gen;
    try {
      await api('/api/nextdoor-leads/' + id + '/status', { method: 'POST', body: { status } });
      toast(status === 'new' ? 'Moved back to new' : status === 'reached_out' ? 'Marked reached out' : 'Passed');
      if (genAtClick !== renderGen || !onNextdoorPage()) return;
      routeRefresh();
    } catch (e) { toast(e.message); }
  }
  async function linkClient(lead) {
    if (!lead) return;
    const site = siteOf(lead);
    try {
      await becameClientModal(ctx, {
        title: site === 'craigslist' ? 'Craigslist lead became a client' : 'Nextdoor lead became a client',
        suggestName: lead.author_name || '',
        city: lead.city || '',
        source: site === 'craigslist' ? 'Craigslist' : 'Nextdoor',
        linked: lead.client_id ? { id: lead.client_id, name: lead.client_name } : null,
        save: (body) => api('/api/nextdoor-leads/' + lead.id + '/client', { method: 'POST', body }),
        onDone: () => routeRefresh(lead.id),
      });
    } catch (e) { toast(e.message); }
  }
  async function saveNote(id, note) {
    try {
      await api('/api/nextdoor-leads/' + id + '/note', { method: 'PUT', body: { note } });
      toast('Note saved');
    } catch (e) { toast(e.message); }
  }
  function routeRefresh(id) { keepSelectedFilter = true; viewNextdoor(v, ctx, id); }
  draw();
}

function openAdd(ctx) {
  const { api, $, toast, h, modal, closeModal } = ctx;
  const categories = Object.entries(LEAD_CATEGORIES).map(([key, label]) => `<option value="${h(key)}">${h(label)}</option>`).join('');
  let pending = false;
  const onKey = (e) => { if (e.key === 'Escape' && !pending) finish(); };
  const finish = () => { document.removeEventListener('keydown', onKey); closeModal(); };
  const m = modal(`<button class="x" type="button" aria-label="Close">×</button>
    <h2 id="addPostTitle">Add post</h2>
    <p class="muted" style="margin-top:-4px">Paste a Nextdoor post or a Craigslist listing you found. This saves it as New for review. It does not message anyone or add a client.</p>
    <form id="addPostForm" class="add-post-form">
      <label for="nd-url">Post link</label>
      <input id="nd-url" name="url" type="url" inputmode="url" autocomplete="off" required placeholder="https://nextdoor.com/p/… or a Craigslist listing">
      <label for="nd-desc">Short description <span class="muted">(optional)</span></label>
      <textarea id="nd-desc" name="description" maxlength="500" placeholder="What the post is asking for. Leave this blank if you only have the link."></textarea>
      <label for="nd-name">Name on the post <span class="muted">(optional)</span></label>
      <input id="nd-name" name="author_name" maxlength="80" autocomplete="off">
      <label for="nd-hood">Neighborhood <span class="muted">(optional)</span></label>
      <input id="nd-hood" name="neighborhood" maxlength="80" autocomplete="off">
      <label for="nd-cat">Service <span class="muted">(optional)</span></label>
      <select id="nd-cat" name="category"><option value="">Not specified</option>${categories}</select>
      <p class="small muted" style="margin:6px 0 0">A category only describes the post. It does not mean the company takes that trade.</p>
      <label for="nd-note">Note <span class="muted">(optional)</span></label>
      <textarea id="nd-note" name="note" maxlength="500" placeholder="Anything you want to remember. This is not sent."></textarea>
      <p id="nd-err" class="form-error" role="alert" hidden></p>
      <div class="row add-post-actions">
        <button type="button" class="btn" id="nd-cancel">Cancel</button>
        <span class="spacer"></span>
        <button type="submit" class="btn primary" id="nd-save">Save as new</button>
      </div>
    </form>`);
  const box = $('.box', m);
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'addPostTitle');
  const form = $('#addPostForm', m);
  const err = $('#nd-err', m);
  const save = $('#nd-save', m);
  const cancel = $('#nd-cancel', m);
  const showErr = (msg) => { err.hidden = !msg; err.textContent = msg || ''; };
  form.addEventListener('input', () => { if (!pending) showErr(''); });
  const guard = () => { if (!pending) finish(); };
  m.onclick = (e) => { if (e.target === m) guard(); };
  $('.x', m).onclick = guard;
  cancel.onclick = guard;
  document.addEventListener('keydown', onKey);
  $('#nd-url', m).focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (pending) return;
    showErr('');
    const url = $('#nd-url', m).value.trim();
    if (!url) { showErr('Paste the Nextdoor post link.'); $('#nd-url', m).focus(); return; }
    pending = true;
    save.disabled = true;
    cancel.disabled = true;
    save.textContent = 'Saving…';
    form.setAttribute('aria-busy', 'true');
    try {
      const res = await api('/api/nextdoor-leads', { method: 'POST', body: {
        url,
        description: $('#nd-desc', m).value,
        author_name: $('#nd-name', m).value,
        neighborhood: $('#nd-hood', m).value,
        category: $('#nd-cat', m).value,
        note: $('#nd-note', m).value,
      } });
      finish();
      toast(res.already ? 'Already tracked' : 'Saved as new');
      const view = document.getElementById('view');
      if (view) viewNextdoor(view, ctx, res.lead && res.lead.id);
    } catch (ex) {
      pending = false;
      save.disabled = false;
      cancel.disabled = false;
      save.textContent = 'Save as new';
      form.removeAttribute('aria-busy');
      showErr(ex.message || 'Could not save that post.');
      $('#nd-url', m).focus();
    }
  };
}

function showPosted(s, fmtDate) {
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return fmtDate(s);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' });
}

function card(lead, h, fmtDate, fmtDT) {
  const where = [lead.neighborhood, lead.city].filter(Boolean).join(', ');
  const when = showPosted(lead.posted_at, fmtDate);
  const actions = lead.status === 'new'
    ? `<button type="button" class="btn sm primary" data-id="${lead.id}" data-st="reached_out">Mark reached out</button><button type="button" class="btn sm" data-id="${lead.id}" data-st="passed">Pass</button>`
    : `<button type="button" class="btn sm" data-id="${lead.id}" data-st="new">Back to new</button>`
      + (lead.status === 'passed' ? `<button type="button" class="btn sm primary" data-id="${lead.id}" data-st="reached_out">Mark reached out</button>` : `<button type="button" class="btn sm" data-id="${lead.id}" data-st="passed">Pass</button>`);
  const clientBtn = lead.client_id
    ? `<button type="button" class="btn sm" data-open-client="${h(lead.client_id)}">Client: ${h(lead.client_name || 'Linked')}</button><button type="button" class="btn sm" data-became="${lead.id}">Change client</button>`
    : `<button type="button" class="btn sm" data-became="${lead.id}">Became client</button>`;
  return `<article class="card lead-card" id="lead-${h(lead.id)}">
    <div class="row"><span class="pill ${h(lead.status)}">${LABEL[lead.status] || h(lead.status)}</span><span class="pill">${h(SITE_LABEL[siteOf(lead)])}</span>${lead.source === 'manual' ? '<span class="pill">Added by you</span>' : ''}${lead.category ? `<span class="pill">${h(LEAD_CATEGORIES[lead.category] || lead.category)}</span>` : ''}<span class="spacer"></span><a class="btn sm" href="${h(lead.post_url)}" target="_blank" rel="noopener noreferrer">Open post</a></div>
    <p style="margin:10px 0 6px">${h(lead.excerpt)}</p>
    <p class="small muted" style="margin:0">${h(lead.author_name || 'Name not provided')}${where ? ' · ' + h(where) : ''}${when ? ' · posted ' + h(when) : ''}</p>
    ${lead.match_reason ? `<p class="small" style="margin:6px 0 0">Why it matched: ${h(lead.match_reason)}</p>` : ''}
    <p class="small muted" style="margin:6px 0 0">First seen ${h(fmtDT(lead.first_seen_at) || lead.first_seen_at || '')}</p>
    <label for="note-${lead.id}">Note</label>
    <div class="row"><textarea id="note-${lead.id}" style="min-height:64px" maxlength="500">${h(lead.note || '')}</textarea></div>
    <div class="row" style="margin-top:8px">${actions}<button type="button" class="btn sm" data-note="${lead.id}">Save note</button>${clientBtn}</div>
  </article>`;
}
