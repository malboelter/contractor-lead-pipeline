import { BUILDER_STATUSES, BUILDER_TIERS, BUILDER_TYPES, firstName } from './builders.js';
import { detectGmailPlatform, gmailComposeLinks } from './gmail-compose.js';
import { becameClientModal } from './outreach-ui.js';

const STATUS_LABEL = Object.fromEntries(BUILDER_STATUSES);
export const builderListMemory = { status: 'all', type: 'all', tier: 'all', area: '', q: '' };
let renderGen = 0;

function onBuildersPage() {
  const hash = String(globalThis.location.hash || '').replace(/^#/, '');
  return hash === 'builders' || hash.startsWith('builders/') || hash.startsWith('builders?');
}

function matches(row, memory) {
  if (memory.status !== 'all' && row.status !== memory.status) return false;
  if (memory.type !== 'all' && row.builder_type !== memory.type) return false;
  if (memory.tier !== 'all' && row.tier !== memory.tier) return false;
  const area = memory.area.trim().toLowerCase();
  if (area && !`${row.areas || ''} ${row.office_city || ''}`.toLowerCase().includes(area)) return false;
  const q = memory.q.trim().toLowerCase();
  if (q) {
    const hay = [row.company, row.contact_name, row.email, row.phone, row.office_city, row.areas, row.website].join(' ').toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

function applyHashFilter() {
  const parts = String(globalThis.location.hash || '').replace(/^#/, '').split('?')[0].split('/');
  const allowed = new Set(['all', ...BUILDER_STATUSES.map(([key]) => key)]);
  if (allowed.has(parts[1])) builderListMemory.status = parts[1];
}

export async function viewBuilders(v, ctx) {
  applyHashFilter();
  const gen = ++renderGen;
  const { api, $, $$, toast, h, fmtDate, emptyState, modal, closeModal } = ctx;
  const d = await api('/api/builders');
  const template = await api('/api/builders/template');
  if (gen !== renderGen || !onBuildersPage()) return;
  let rows = d.builders || [];
  const memory = builderListMemory;
  const draw = () => {
    const counts = { target: 0, contacted: 0, meeting: 0, working: 0, not_fit: 0 };
    const scoped = rows.filter((row) => matches({ ...row, status: row.status }, { ...memory, status: 'all' }));
    for (const row of scoped) if (counts[row.status] != null) counts[row.status] += 1;
    const visible = rows.filter((row) => matches(row, memory));
    $('#bcounts').innerHTML = [['all', 'All', scoped.length], ...BUILDER_STATUSES.map(([key, label]) => [key, label, counts[key] || 0])].map(([key, label, n]) =>
      `<button type="button" data-bstatus="${key}"${memory.status === key ? ' class="on"' : ''}>${h(label)} (${n})</button>`).join('');
    $('#blist').innerHTML = visible.length ? visible.map((row) => card(row, h, fmtDate)).join('') : emptyState('builders', 'No builders in this view', 'Add a custom home builder, or clear a filter. Nothing is emailed from here.', '');
    $$('#bcounts button').forEach((btn) => (btn.onclick = () => {
      memory.status = btn.dataset.bstatus || 'all';
      draw();
    }));
    $$('[data-edit]', v).forEach((btn) => (btn.onclick = () => openForm(rows.find((row) => row.id === Number(btn.dataset.edit)))));
    $$('[data-del]', v).forEach((btn) => (btn.onclick = () => remove(btn.dataset.del)));
    $$('[data-mail]', v).forEach((btn) => (btn.onclick = () => preview(rows.find((row) => row.id === Number(btn.dataset.mail)))));
    $$('[data-set]', v).forEach((sel) => (sel.onchange = () => setStatus(sel.dataset.set, sel.value, sel)));
    $$('[data-became]', v).forEach((btn) => (btn.onclick = () => linkClient(rows.find((row) => row.id === Number(btn.dataset.became)))));
    $$('[data-open-client]', v).forEach((btn) => (btn.onclick = () => { if (ctx.openClient) ctx.openClient(btn.dataset.openClient); }));
  };
  v.innerHTML = `<div class="head"><div><h1>Builders</h1><p>Custom home builders to contact. This list is private. Nothing is emailed until you press Send in Gmail.</p></div>
    <button type="button" class="btn primary" id="addBuilder">Add builder</button></div>
    <div class="row" style="margin-bottom:10px"><div class="search" style="flex:1">${ctx.searchIcon || ''}<input id="bq" placeholder="Search company, contact, city, email" value="${h(memory.q)}"></div>
      <input id="barea" placeholder="Area" value="${h(memory.area)}" style="max-width:180px"></div>
    <div class="row" style="margin-bottom:10px">
      <select id="btype" style="max-width:220px"><option value="all">All types</option>${Object.entries(BUILDER_TYPES).map(([key, label]) => `<option value="${key}"${memory.type === key ? ' selected' : ''}>${h(label)}</option>`).join('')}</select>
      <select id="btier" style="max-width:160px"><option value="all">All priorities</option>${BUILDER_TIERS.map((tier) => `<option value="${tier}"${memory.tier === tier ? ' selected' : ''}>Priority ${tier}</option>`).join('')}</select>
    </div>
    <div class="tabs2" id="bcounts"></div>
    <div id="blist" style="margin-top:12px"></div>
    <details class="card" style="margin-top:14px"><summary><b>Builder intro email</b></summary>
      <p class="small muted">Saved for this dashboard. Merge fields: {{contact_first_name}}, {{company}}, {{area}}, {{portfolio_url}}. Editing this does not email anyone.</p>
      <label for="tplSub">Subject</label><input id="tplSub" maxlength="300" value="${h(template.subject)}">
      <label for="tplBody">Body</label><textarea id="tplBody" style="min-height:220px"></textarea>
      <label for="tplPort">Portfolio link</label><input id="tplPort" value="${h(template.portfolio_url)}">
      <p id="tplErr" class="form-error" role="alert" hidden></p>
      <div class="row" style="margin-top:10px"><span class="spacer"></span><button type="button" class="btn primary" id="tplSave">Save template</button></div>
    </details>`;
  $('#tplBody').value = template.body || '';
  const watch = (id, key) => { $(id).oninput = () => { memory[key] = $(id).value; draw(); }; };
  watch('#bq', 'q');
  watch('#barea', 'area');
  $('#btype').onchange = () => { memory.type = $('#btype').value; draw(); };
  $('#btier').onchange = () => { memory.tier = $('#btier').value; draw(); };
  $('#addBuilder').onclick = () => openForm(null);
  $('#tplSave').onclick = async () => {
    const err = $('#tplErr');
    err.hidden = true;
    try {
      const saved = await api('/api/builders/template', { method: 'PUT', body: { subject: $('#tplSub').value, body: $('#tplBody').value, portfolio_url: $('#tplPort').value } });
      template.subject = saved.subject; template.body = saved.body; template.portfolio_url = saved.portfolio_url;
      toast('Builder intro saved');
    } catch (e) { err.hidden = false; err.textContent = e.message; }
  };
  async function reload() {
    const next = ++renderGen;
    const fresh = await api('/api/builders');
    if (next !== renderGen || !onBuildersPage()) return;
    renderGen = next;
    rows = fresh.builders || [];
    draw();
  }
  async function linkClient(row) {
    if (!row) return;
    try {
      await becameClientModal(ctx, {
        title: 'Builder became a client',
        suggestName: row.contact_name || row.company || '',
        phone: row.phone || '',
        email: row.email || '',
        city: row.office_city || '',
        source: 'Builder',
        linked: row.client_id ? { id: row.client_id, name: row.client_name } : null,
        save: (body) => api('/api/builders/' + row.id + '/client', { method: 'POST', body }),
        onDone: () => reload(),
      });
    } catch (e) { toast(e.message); }
  }
  async function setStatus(id, status, sel) {
    try {
      await api('/api/builders/' + id + '/status', { method: 'POST', body: { status } });
      toast('Status saved');
      await reload();
    } catch (e) { toast(e.message); if (sel) sel.value = (rows.find((row) => row.id === Number(id)) || {}).status || sel.value; }
  }
  async function remove(id) {
    if (!confirm('Remove this builder from the list? This does not email them.')) return;
    try { await api('/api/builders/' + id, { method: 'DELETE' }); toast('Builder removed'); await reload(); }
    catch (e) { toast(e.message); }
  }
  function openForm(row) {
    const m = modal(`<button class="x" type="button" aria-label="Close">×</button><h2>${row ? 'Edit builder' : 'Add builder'}</h2>
      <form id="bForm" class="builder-form">
        <label for="bfCompany">Company</label><input id="bfCompany" required maxlength="160" value="${h(row && row.company)}">
        <div class="grid g2" style="gap:0 12px">
          <div><label for="bfWeb">Website</label><input id="bfWeb" inputmode="url" placeholder="https://" value="${h(row && row.website)}"></div>
          <div><label for="bfCity">Office city</label><input id="bfCity" maxlength="80" value="${h(row && row.office_city)}"></div>
          <div><label for="bfPhone">Phone</label><input id="bfPhone" maxlength="40" value="${h(row && row.phone)}"></div>
          <div><label for="bfEmail">Email</label><input id="bfEmail" type="email" maxlength="200" value="${h(row && row.email)}"></div>
          <div><label for="bfName">Contact name</label><input id="bfName" maxlength="80" value="${h(row && row.contact_name)}"></div>
          <div><label for="bfTitle">Contact title</label><input id="bfTitle" maxlength="80" value="${h(row && row.contact_title)}"></div>
        </div>
        <label for="bfForm">Contact form link</label><input id="bfForm" inputmode="url" value="${h(row && row.contact_form_url)}">
        <label for="bfAreas">Areas they build</label><input id="bfAreas" maxlength="300" value="${h(row && row.areas)}" placeholder="North side, Lake Example">
        <div class="grid g2" style="gap:0 12px">
          <div><label for="bfType">Type</label><select id="bfType"><option value="">Not set</option>${Object.entries(BUILDER_TYPES).map(([key, label]) => `<option value="${key}"${row && row.builder_type === key ? ' selected' : ''}>${h(label)}</option>`).join('')}</select></div>
          <div><label for="bfTier">Priority</label><select id="bfTier"><option value="">Not set</option>${BUILDER_TIERS.map((tier) => `<option${row && row.tier === tier ? ' selected' : ''}>${tier}</option>`).join('')}</select></div>
          <div><label for="bfStatus">Status</label><select id="bfStatus">${BUILDER_STATUSES.map(([key, label]) => `<option value="${key}"${(row ? row.status : 'target') === key ? ' selected' : ''}>${h(label)}</option>`).join('')}</select></div>
          <div><label for="bfNext">Next follow-up</label><input id="bfNext" type="date" value="${h(row && row.next_follow_up)}"></div>
        </div>
        <label for="bfSource">Source link</label><input id="bfSource" inputmode="url" value="${h(row && row.source_url)}">
        <label for="bfNotes">Notes</label><textarea id="bfNotes" maxlength="4000"></textarea>
        <p id="bfErr" class="form-error" role="alert" hidden></p>
        <div class="row add-post-actions"><button type="button" class="btn" id="bfCancel">Cancel</button><span class="spacer"></span><button type="submit" class="btn primary" id="bfSave">${row ? 'Save changes' : 'Add builder'}</button></div>
      </form>`);
    $('.box', m).setAttribute('role', 'dialog');
    $('#bfNotes', m).value = (row && row.notes) || '';
    $('#bfCancel', m).onclick = () => closeModal();
    $('#bForm', m).onsubmit = async (ev) => {
      ev.preventDefault();
      const err = $('#bfErr', m);
      err.hidden = true;
      const save = $('#bfSave', m);
      save.disabled = true;
      const payload = {
        company: $('#bfCompany', m).value, website: $('#bfWeb', m).value, office_city: $('#bfCity', m).value,
        phone: $('#bfPhone', m).value, email: $('#bfEmail', m).value, contact_name: $('#bfName', m).value,
        contact_title: $('#bfTitle', m).value, contact_form_url: $('#bfForm', m).value, areas: $('#bfAreas', m).value,
        builder_type: $('#bfType', m).value, tier: $('#bfTier', m).value, status: $('#bfStatus', m).value,
        next_follow_up: $('#bfNext', m).value, source_url: $('#bfSource', m).value, notes: $('#bfNotes', m).value,
      };
      try {
        const res = await api(row ? '/api/builders/' + row.id : '/api/builders', { method: row ? 'PUT' : 'POST', body: payload });
        closeModal();
        toast(res.already ? 'Already on the list' : row ? 'Builder saved' : 'Builder added');
        await reload();
      } catch (e) { save.disabled = false; err.hidden = false; err.textContent = e.message; }
    };
  }
  async function preview(row) {
    if (!row) return;
    try {
      const res = await api('/api/builders/' + row.id + '/preview-email', { method: 'POST', body: {} });
      const email = res.email;
      const platform = detectGmailPlatform(navigator.userAgent, { maxTouchPoints: navigator.maxTouchPoints || 0 });
      const mobile = platform === 'ios' || platform === 'android';
      const m = modal(`<button class="x" type="button" aria-label="Close">×</button><h2>Preview email</h2>
        <p class="small muted">Nothing is sent. ${email.to ? '' : 'No email is saved, so the To line is empty. '}Missing first name uses “there”.</p>
        <label>To</label><input id="bto" readonly>
        <label>Subject</label><input id="bsub">
        <label>Message</label><textarea id="bbody" style="min-height:240px"></textarea>
        <div class="row" style="margin-top:14px"><button type="button" class="btn" id="bcopy">Copy</button><span class="spacer"></span>
          ${mobile ? '<a class="btn primary" id="bgmail-app">Open Gmail app</a>' : ''}
          <a class="btn ${mobile ? '' : 'primary'}" id="bgmail-web" target="_blank" rel="noopener noreferrer">${mobile ? 'Open Gmail in the browser' : 'Open Gmail compose'}</a></div>`);
      $('#bto', m).value = email.to || '';
      $('#bsub', m).value = email.subject || '';
      $('#bbody', m).value = email.body || '';
      const apply = () => gmailComposeLinks({ to: $('#bto', m).value, subject: $('#bsub', m).value, body: $('#bbody', m).value }, platform);
      const links = apply();
      $('#bgmail-web', m).setAttribute('href', links.web_url);
      const app = $('#bgmail-app', m);
      if (app && links.app_url) app.setAttribute('href', links.app_url);
      $('#bsub', m).oninput = () => { const next = apply(); $('#bgmail-web', m).setAttribute('href', next.web_url); if (app && next.app_url) app.setAttribute('href', next.app_url); };
      $('#bbody', m).oninput = $('#bsub', m).oninput;
      $('#bcopy', m).onclick = async () => {
        const text = `To: ${$('#bto', m).value}\nSubject: ${$('#bsub', m).value}\n\n${$('#bbody', m).value}`;
        try { await navigator.clipboard.writeText(text); } catch { /* clipboard may be blocked */ }
        toast('Copied. Nothing was sent.');
      };
      const maybeContacted = async (event, href) => {
        if (row.status !== 'target') return;
        event.preventDefault();
        const yes = confirm('Mark as Contacted?');
        if (yes) {
          try { await api('/api/builders/' + row.id + '/status', { method: 'POST', body: { status: 'contacted' } }); toast('Marked contacted'); await reload(); }
          catch (e) { toast(e.message); }
        }
        if (mobile && event.currentTarget.id === 'bgmail-app') globalThis.location.href = href;
        else window.open(href, '_blank', 'noopener');
      };
      $('#bgmail-web', m).addEventListener('click', (event) => maybeContacted(event, $('#bgmail-web', m).getAttribute('href')));
      if (app) app.addEventListener('click', (event) => maybeContacted(event, app.getAttribute('href')));
    } catch (e) { toast(e.message); }
  }
  draw();
}

function card(row, h, fmtDate) {
  const where = [row.office_city, row.areas].filter(Boolean).join(' · ');
  return `<article class="card lead-card" id="builder-${row.id}">
    <div class="row"><span class="pill">${h(STATUS_LABEL[row.status] || row.status)}</span>${row.tier ? `<span class="pill">Priority ${h(row.tier)}</span>` : ''}${row.builder_type ? `<span class="pill">${h(BUILDER_TYPES[row.builder_type] || row.builder_type)}</span>` : ''}<span class="spacer"></span>
      <button type="button" class="btn sm" data-mail="${row.id}">Preview email</button></div>
    <h3 style="margin:10px 0 4px">${h(row.company)}</h3>
    <p class="small muted" style="margin:0">${h(row.contact_name || 'No contact name')}${row.contact_title ? ' · ' + h(row.contact_title) : ''}${where ? ' · ' + h(where) : ''}</p>
    <p class="small" style="margin:6px 0 0">${row.website ? `<a href="${h(row.website)}" target="_blank" rel="noopener noreferrer">${h(row.website)}</a>` : ''}${row.email ? ' · ' + h(row.email) : ''}${row.phone ? ' · ' + h(row.phone) : ''}</p>
    ${row.notes ? `<p style="margin:8px 0 0">${h(row.notes)}</p>` : ''}
    <p class="small muted" style="margin:6px 0 0">${row.next_follow_up ? 'Follow up ' + h(fmtDate(row.next_follow_up)) : 'No follow-up date'}${row.last_contacted_at ? ' · Last contacted ' + h(fmtDate(row.last_contacted_at)) : ''}</p>
    <div class="row" style="margin-top:8px"><label class="small" for="bst-${row.id}">Status</label>
      <select id="bst-${row.id}" data-set="${row.id}" style="max-width:220px">${BUILDER_STATUSES.map(([key, label]) => `<option value="${key}"${row.status === key ? ' selected' : ''}>${h(label)}</option>`).join('')}</select>
      <span class="spacer"></span>${row.client_id ? `<button type="button" class="btn sm" data-open-client="${h(row.client_id)}">Client: ${h(row.client_name || 'Linked')}</button>` : ''}<button type="button" class="btn sm" data-became="${row.id}">${row.client_id ? 'Change client' : 'Became client'}</button><button type="button" class="btn sm" data-edit="${row.id}">Edit</button><button type="button" class="btn sm danger" data-del="${row.id}">Delete</button></div>
  </article>`;
}

export function builderGreetingName(row) {
  return firstName(row && row.contact_name) || 'there';
}
