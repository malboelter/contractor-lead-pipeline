import { computeTotals, money, round2 } from './calc.js';
import { formatCents } from './invoice-money.js?v=h11';
import { viewInvoice, viewInvoices } from './invoices-ui.js?v=h11';
import { viewNextdoor } from './nextdoor-ui.js?v=h24';
import { outreachCardHtml } from './outreach-ui.js?v=h23';
import { JOB_SOURCES } from './job-source.js?v=h16';
import { mountJobExpenses } from './job-expenses-ui.js?v=h18';
import { viewBuilders } from './builders-ui.js?v=h23';
import { viewTimeclock } from './timeclock-ui.js?v=h22';
import { viewGmail } from './gmail-ui.js?v=h14';
import { viewTraffic } from './traffic-ui.js?v=h28';

const S = { boot: null };
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CAT = { labor: 'Labor Rates', sqft: 'Area & Linear Rates', material: 'Materials', addon: 'Add-Ons', wallpaper: 'Wallpaper', decorative: 'Decorative Walls' };
const JOB_TYPES = { interior: 'Interior', exterior: 'Exterior', both: 'Interior + exterior', wallpaper: 'Wallpaper', decorative: 'Decorative walls' };
const ESTATUS = { draft: 'Draft', sent: 'Sent', accepted: 'Accepted', declined: 'Declined', completed: 'Completed' };
const stageLabel = (k) => (S.boot.stages.find((s) => s.key === k) || { label: k }).label;

async function api(path, opts = {}) {
  const res = await fetch(path, { method: opts.method || 'GET', headers: opts.body ? { 'content-type': 'application/json' } : {}, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.signin) { location.href = data.signin; throw new Error('Signing you in…'); }
  if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
  return data;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 2600); }
function fmtDate(s) { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T') + (String(s).length <= 10 ? 'T12:00:00' : 'Z')); if (isNaN(d)) return s; return d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', timeZone: 'America/Chicago' }); }
function fmtDT(s) { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T') + 'Z'); if (isNaN(d)) return s; return d.toLocaleString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }) + ' CT'; }
function daysSince(s) { if (!s) return 0; return Math.max(0, Math.floor((Date.now() - new Date(String(s).replace(' ', 'T') + 'Z')) / 86400000)); }
const estLink = (tok) => location.origin + '/e/' + tok;
const firstLine = (t, n = 70) => { const l = String(t || '').split(/\n/).map((x) => x.trim()).find(Boolean) || ''; return l.length > n ? l.slice(0, n - 1) + '…' : l; };
const pastSummary = (n, t) => (n ? `${n} past job${n === 1 ? '' : 's'} · ${money(t)} lifetime` : '');
function jobProvenance(e) {
  const channel = JOB_SOURCES[e.lead_source] || '';
  const detail = String(e.lead_source_detail || '').trim();
  const partner = (S.boot.partners || []).find((p) => Number(p.id) === Number(e.referred_by_partner_id));
  const who = [...new Set([partner && partner.name, String(e.referred_by_name || '').trim()].filter(Boolean))];
  const parts = [];
  if (channel) parts.push(channel);
  if (detail) parts.push(detail);
  if (who.length) parts.push('Referred by ' + who.join(', '));
  return parts.join(' · ');
}
// Company name as live text.
function brandify(text) { return h(text || ''); }
function wordmarkHtml(name) { return h(name || ''); }
const payPill = (e) => e.payment_status === 'paid' ? '<span class="pill ok">💳 Paid in full</span>' : e.payment_status === 'deposit_paid' ? `<span class="pill ok">💳 Deposit paid${e.amount_paid ? ' · ' + money(e.amount_paid) : ''}</span>` : '';
const estBadges = (e) => `${payPill(e)}${e.signed_at ? '<span class="pill signed">✍️ Signed</span>' : ''}${e.view_count ? `<span class="pill viewed" title="Last viewed ${h(fmtDT(e.viewed_last_at))}">👀 Viewed${e.view_count > 1 ? ' ' + e.view_count + '×' : ''}</span>` : ''}`;
const NOTE_ICON = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2h7l3 3v9H3z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M5.5 7h5M5.5 9.5h5M5.5 12h3" stroke="currentColor" stroke-width="1.4"/></svg>';
function closeModal() { $('#modal').classList.add('hidden'); $('#modal').innerHTML = ''; }
function closeDrawer() { $('#drawer').classList.add('hidden'); $('#drawer').innerHTML = ''; }
function modal(html) { const m = $('#modal'); m.innerHTML = `<div class="box">${html}</div>`; m.classList.remove('hidden'); m.onclick = (e) => { if (e.target === m) closeModal(); }; $('.x', m)?.addEventListener('click', closeModal); return m; }

function projectCardValueHtml(c) {
  const parts = [];
  const pill = (st) => st ? ` <span class="pill ${st}">${ESTATUS[st] || st}</span>` : '';
  if (c.project_amount_source === 'estimate') {
    const useLatestTitle = c.latest_status === 'accepted' || c.latest_status === 'completed' || !c.accepted_total;
    const label = useLatestTitle && c.latest_title ? h(c.latest_title) : 'Accepted estimate';
    parts.push(`<div class="sub">${label} · <b>${money(c.project_amount)}</b>${useLatestTitle ? pill(c.latest_status) : pill('accepted')}</div>`);
    if (c.agreed_amount != null && Number(c.agreed_amount) !== Number(c.project_amount)) {
      parts.push(`<div class="sub muted">Discussed ${money(c.agreed_amount)}${c.agreed_note ? ' · ' + h(c.agreed_note) : ''}</div>`);
    }
  } else if (c.project_amount_source === 'agreed') {
    parts.push(`<div class="sub">Agreed <b>${money(c.project_amount)}</b>${c.agreed_note ? ' · ' + h(c.agreed_note) : ''}</div>`);
    if (c.latest_title) parts.push(`<div class="sub muted">${h(c.latest_title)}${c.latest_total != null ? ' · ' + money(c.latest_total) : ''}${pill(c.latest_status)}</div>`);
  } else if (c.latest_title) {
    parts.push(`<div class="sub">${h(c.latest_title)}${c.latest_total ? ' · <b>' + money(c.latest_total) + '</b>' : ''}${pill(c.latest_status)}</div>`);
  }
  if (c.past_jobs) parts.push(`<div class="sub pj">★ ${h(pastSummary(c.past_jobs, c.lifetime_total))}</div>`);
  const open = Number(c.supplies_open) || 0;
  if (open > 0) parts.push(`<div class="sub supply-count">${open} ${open === 1 ? 'supply' : 'supplies'} to pick up</div>`);
  return parts.join('');
}

function supplyEditorRow(s = {}) {
  return `<div class="supply-edit"><input name="item" placeholder="Item" value="${h(s.item || '')}"><input name="qty" placeholder="Qty" value="${h(s.qty || '')}" style="width:88px"><input name="note" placeholder="Note (optional)" value="${h(s.note || '')}"><button type="button" class="btn sm supply-del" title="Remove">×</button></div>`;
}
function readSupplyEdits(root) {
  return $$('.supply-edit', root).map((row) => ({
    item: ($('input[name=item]', row)?.value || '').trim(),
    qty: ($('input[name=qty]', row)?.value || '').trim(),
    note: ($('input[name=note]', row)?.value || '').trim(),
  })).filter((s) => s.item);
}
function bindSupplyEditor(root) {
  const list = $('#supplyList', root);
  const bindDel = () => $$('.supply-del', list).forEach((b) => { b.onclick = () => b.closest('.supply-edit').remove(); });
  $('#supplyAdd', root).onclick = () => { list.insertAdjacentHTML('beforeend', supplyEditorRow()); bindDel(); };
  bindDel();
}

function promptInProcessMove(client) {
  return new Promise((resolve) => {
    const accepted = client && (client.accepted_total != null && client.accepted_total !== '' || (Number(client.past_jobs) > 0 && client.project_amount_source === 'estimate'));
    const acceptedAmt = client && (client.accepted_total ?? (client.project_amount_source === 'estimate' ? client.project_amount : null));
    const hint = accepted
      ? `<p class="muted">This client has an accepted estimate of ${money(acceptedAmt)}. The project card will show that total. You can still note a discussed amount and list supplies to pick up.</p>`
      : `<p class="muted">Optional. Use this when you agreed on a price (for example by text) and there is no estimate yet. You can add or change it later, and list supplies to pick up.</p>`;
    const m = modal(`<button class="x">×</button>
      <h2>Move to Projects in Process</h2>
      ${hint}
      <label>Agreed amount (optional)</label>
      <input name="agreed_amount" inputmode="decimal" placeholder="e.g. 2400" value="${client && client.agreed_amount != null ? h(client.agreed_amount) : ''}">
      <label>Note (optional)</label>
      <input name="agreed_note" maxlength="200" placeholder="e.g. agreed via text" value="${h((client && client.agreed_note) || '')}">
      <div class="row" style="margin-top:14px;align-items:center"><h3 style="margin:0">Supplies to pick up</h3><span class="spacer"></span><button type="button" class="btn sm" id="supplyAdd">+ Add item</button></div>
      <div id="supplyList">${supplyEditorRow()}</div>
      <div class="row" style="margin-top:16px"><span class="spacer"></span>
        <button class="btn" id="cancel">Cancel</button>
        <button class="btn primary" id="save">Move to Projects in Process</button>
      </div>`);
    bindSupplyEditor(m);
    const done = (v) => { closeModal(); resolve(v); };
    $('#cancel', m).onclick = () => done(null);
    $('.x', m).onclick = () => done(null);
    m.onclick = (e) => { if (e.target === m) done(null); };
    $('#save', m).onclick = () => resolve({
      agreed_amount: $('input[name=agreed_amount]', m).value,
      agreed_note: $('input[name=agreed_note]', m).value,
      supplies: readSupplyEdits(m),
    });
  });
}

async function moveClient(id, stage, { client, onDone, onCancel } = {}) {
  const cur = client || {};
  if (stage === 'in_process' && cur.stage !== 'in_process') {
    const payload = await promptInProcessMove(cur);
    if (!payload) { if (onCancel) onCancel(); return false; }
    try {
      await api(`/api/clients/${id}/stage`, { method: 'POST', body: { stage, agreed_amount: payload.agreed_amount, agreed_note: payload.agreed_note, supplies: payload.supplies } });
      closeModal();
      toast('Moved to ' + stageLabel(stage));
      if (onDone) onDone();
      return true;
    } catch (e) { toast(e.message); return false; }
  }
  await api(`/api/clients/${id}/stage`, { method: 'POST', body: { stage } });
  toast('Moved to ' + stageLabel(stage));
  if (onDone) onDone();
  return true;
}

function clientsAmountCell(c) {
  if (c.project_amount != null && c.project_amount_source === 'agreed') return `${money(c.project_amount)} <span class="pill">Agreed</span>`;
  if (c.project_amount != null && c.project_amount_source === 'estimate') return `${money(c.project_amount)}${c.latest_status ? ` <span class="pill ${c.latest_status}">${ESTATUS[c.latest_status] || ''}</span>` : ''}`;
  if (c.latest_total != null) return money(c.latest_total) + (c.latest_status ? ` <span class="pill ${c.latest_status}">${ESTATUS[c.latest_status] || ''}</span>` : '');
  return '<span class="muted">None</span>';
}


// ---------------- Router ----------------
async function route() {
  const hash = location.hash.replace(/^#/, '') || 'today';
  const [tab, arg] = hash.split('/');
  const navTab = tab === 'estimate' ? 'estimates' : tab === 'invoice' ? 'invoices' : tab === 'craigslist' ? 'nextdoor' : tab;
  const invoiceCtx = () => ({ api, $, $$, toast, fmtDate, modal, closeModal, S, emptyState, icon });
  drawNav(navTab);
  const v = $('#view');
  v.innerHTML = '<div class="loading">Loading…</div>';
  try {
    if (tab === 'today') await viewToday(v);
    else if (tab === 'pipeline') await viewPipeline(v);
    else if (tab === 'clients') { await viewClients(v); if (/^\d+$/.test(arg || '')) await openClient(arg); }
    else if (tab === 'estimates') await viewEstimates(v);
    else if (tab === 'estimate') await viewEstimate(v, arg);
    else if (tab === 'invoices') await viewInvoices(v, invoiceCtx());
    else if (tab === 'invoice') await viewInvoice(v, arg, invoiceCtx());
    else if (tab === 'nextdoor' || tab === 'craigslist') await viewNextdoor(v, { api, $, $$, toast, h, fmtDate, fmtDT, emptyState, icon, modal, closeModal, openClient });
    else if (tab === 'builders') await viewBuilders(v, { api, $, $$, toast, h, fmtDate, emptyState, icon, modal, closeModal, searchIcon: SEARCH_ICON, openClient });
    else if (tab === 'timeclock') await viewTimeclock(v, { api, $, $$, toast, h, emptyState, icon, modal, closeModal });
    else if (tab === 'gmail') await viewGmail(v, { api, $, $$, toast, h, fmtDT, emptyState, icon, openClient, openPartner });
    else if (tab === 'traffic') await viewTraffic(v, { api, $, $$, toast, h, fmtDT, emptyState, icon });
    else if (tab === 'partners') await viewPartners(v);
    else if (tab === 'reports') await viewReports(v);
    else if (tab === 'schedule') await viewSchedule(v);
    else if (tab === 'colors') await viewColors(v);
    else if (tab === 'admin') await viewAdmin(v);
    else location.hash = '#today';
  } catch (e) { v.innerHTML = `<div class="card">Failed to load: ${h(e.message)}</div>`; }
}
async function reloadBoot() { S.boot = await api('/api/bootstrap'); if (S.boot.user && S.boot.user.auth && !$('#signOut')) $('.side-foot')?.insertAdjacentHTML('beforeend', `<a id="signOut" class="side-note" href="/auth/logout" title="${S.boot.user.email}">Sign out</a>`); const cr = (S.boot.crews || []).filter((c) => c.active).length; $('#sideNote').textContent = cr ? `${cr} active crew${cr === 1 ? '' : 's'}` : 'Pipeline & estimates'; }

// ---------------- Pipeline ----------------
async function viewPipeline(v) {
  const d = await api('/api/pipeline');
  const main = ['potential', 'estimate_sent', 'in_process', 'past'];
  const by = {}; for (const s of d.stages) by[s.key] = [];
  for (const c of d.clients) (by[c.stage] || (by[c.stage] = [])).push(c);
  const card = (c) => `<div class="pcard" draggable="true" data-id="${c.id}">
      <div class="nm">${h(c.name)}</div>
      <div class="sub">${h([c.address, c.city].filter(Boolean).join(', ') || c.phone || c.email || '')}</div>
      ${projectCardValueHtml(c)}
      ${c.personal_notes ? `<div class="pnote" title="${h(c.personal_notes)}">${NOTE_ICON} ${h(firstLine(c.personal_notes, 48))}</div>` : ''}
      <div class="sub">${daysSince(c.stage_changed_at)}d in stage</div>
      <select data-move="${c.id}">${d.stages.map((s) => `<option value="${s.key}" ${s.key === c.stage ? 'selected' : ''}>${s.key === c.stage ? 'Move…' : '→ ' + h(s.label)}</option>`).join('')}</select>
    </div>`;
  v.innerHTML = `
  <div class="head"><div><h1>Pipeline</h1><p>Drag a card or use Move to change its stage. Sending an estimate moves the client to Estimates Sent automatically.</p></div>
  <div class="row"><input id="pq" placeholder="Search clients…" style="width:220px"><button class="btn primary" id="addClient">+ Add Client</button></div></div>
  <div class="board">${main.map((k) => `<div class="col ${k}" data-stage="${k}"><div class="col-h"><span>${h(stageLabel(k))}</span><span class="count">${by[k].length}</span></div>
    ${k === 'potential' ? '<button class="btn sm" data-add="potential" style="width:100%;justify-content:center">+ Add Client</button>' : ''}
    ${by[k].map(card).join('') || '<div class="empty small">Empty</div>'}</div>`).join('')}</div>
  <details class="lost-wrap card"><summary><b>Lost / Archived</b> (${by.lost.length})</summary><div class="col lost" data-stage="lost" style="margin-top:10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:8px;min-height:60px">${by.lost.map(card).join('') || '<div class="empty small">Empty</div>'}</div></details>`;
  const move = (id, stage) => {
    const c = d.clients.find((x) => String(x.id) === String(id));
    return moveClient(id, stage, { client: c, onDone: route, onCancel: route });
  };
  $('#addClient').onclick = () => clientModal({ onSaved: route });
  $$('[data-add]', v).forEach((b) => (b.onclick = () => clientModal({ stage: b.dataset.add, onSaved: route })));
  $$('[data-move]', v).forEach((s) => { s.onclick = (e) => e.stopPropagation(); s.onchange = () => move(s.dataset.move, s.value); });
  $$('.pcard', v).forEach((c) => {
    c.onclick = (e) => { if (e.target.tagName !== 'SELECT') openClient(c.dataset.id); };
    c.ondragstart = (e) => e.dataTransfer.setData('text/plain', c.dataset.id);
  });
  $$('.col', v).forEach((col) => {
    col.ondragover = (e) => { e.preventDefault(); col.classList.add('over'); };
    col.ondragleave = () => col.classList.remove('over');
    col.ondrop = (e) => { e.preventDefault(); col.classList.remove('over'); const id = e.dataTransfer.getData('text/plain'); if (id) move(id, col.dataset.stage); };
  });
  $('#pq').oninput = (e) => { const q = e.target.value.toLowerCase(); $$('.pcard', v).forEach((c) => (c.style.display = c.textContent.toLowerCase().includes(q) ? '' : 'none')); };
}

// ---------------- Clients ----------------
async function viewClients(v) {
  const d = await api('/api/clients');
  v.innerHTML = `<div class="head"><div><h1>Clients</h1><p>${d.clients.length} clients</p></div>
    <div class="row"><input id="cq" placeholder="Search name, email, phone, address, notes…" style="width:280px"><select id="cs" style="width:auto"><option value="">All Stages</option>${S.boot.stages.map((s) => `<option value="${s.key}">${h(s.label)}</option>`).join('')}</select><button class="btn primary" id="addClient">+ Add Client</button></div></div>
    <div class="card"><table><thead><tr><th>Name</th><th>Contact</th><th>Address</th><th>Stage</th><th class="num">Latest Estimate</th></tr></thead><tbody id="ctb"></tbody></table></div>`;
  const draw = () => {
    const q = $('#cq').value.toLowerCase(), st = $('#cs').value;
    const rows = d.clients.filter((c) => (!st || c.stage === st) && (!q || [c.name, c.email, c.phone, c.address, c.city, c.personal_notes].join(' ').toLowerCase().includes(q)));
    $('#ctb').innerHTML = rows.map((c) => `<tr class="click" data-id="${c.id}"><td><b>${h(c.name)}</b>${c.past_jobs ? `<div class="small pj">★ ${h(pastSummary(c.past_jobs, c.lifetime_total))}</div>` : ''}${c.personal_notes ? `<div class="pnote" title="${h(c.personal_notes)}">${NOTE_ICON} ${h(firstLine(c.personal_notes))}</div>` : ''}</td><td class="small">${h(c.email || '')}<br>${h(c.phone || '')}</td><td class="small">${h([c.address, c.city].filter(Boolean).join(', '))}</td><td><span class="pill ${c.stage}">${h(stageLabel(c.stage))}</span></td><td class="num">${clientsAmountCell(c)}${Number(c.supplies_open) ? `<div class="small supply-count">${Number(c.supplies_open)} to pick up</div>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No clients yet. Add one to get started.</td></tr>';
    $$('#ctb tr.click').forEach((r) => (r.onclick = () => openClient(r.dataset.id)));
  };
  if (S.clientQuery) { $('#cq').value = S.clientQuery; S.clientQuery = ''; }
  $('#cq').oninput = draw; $('#cs').onchange = draw; draw();
  $('#addClient').onclick = () => clientModal({ onSaved: route });
}

function clientForm(c = {}) {
  return `<div class="grid g2" style="gap:0 14px">
    <div><label>Name *</label><input name="name" value="${h(c.name)}" required></div>
    <div><label>Phone</label><input name="phone" value="${h(c.phone)}"></div>
    <div><label>Email</label><input name="email" type="email" value="${h(c.email)}"></div>
    <div><label>Lead Source</label><input name="source" value="${h(c.source)}" placeholder="Referral, Google, Facebook, yard sign…"></div>
    <div><label>Referred By (Partner)</label><select name="referred_by_partner_id"><option value="">None</option>${(S.boot.partners || []).map((p) => `<option value="${p.id}" ${Number(c.referred_by_partner_id) === p.id ? 'selected' : ''}>${h(p.name)}${p.company ? ' · ' + h(p.company) : ''}</option>`).join('')}</select></div>
    <div></div>
    <div><label>Street Address</label><input name="address" value="${h(c.address)}"></div>
    <div><label>City</label><input name="city" value="${h(c.city)}"></div></div>
    <label>Notes</label><textarea name="notes">${h(c.notes)}</textarea>`;
}
const formData = (el) => Object.fromEntries($$('input[name],select[name],textarea[name]', el).map((i) => [i.name, i.type === 'checkbox' ? i.checked : i.value]));

function clientModal({ stage = 'potential', onSaved } = {}) {
  const m = modal(`<button class="x">×</button><h2>Add Client</h2>${clientForm()}
    <label>Stage</label><select name="stage">${S.boot.stages.map((s) => `<option value="${s.key}" ${s.key === stage ? 'selected' : ''}>${h(s.label)}</option>`).join('')}</select>
    <div class="row" style="margin-top:16px"><span class="spacer"></span><button class="btn" id="cancel">Cancel</button><button class="btn primary" id="save">Save Client</button></div>`);
  $('#cancel', m).onclick = closeModal;
  $('#save', m).onclick = async () => {
    const b = formData($('.box', m));
    if (!b.name.trim()) return toast('Name is required');
    try { const r = await api('/api/clients', { method: 'POST', body: b }); closeModal(); toast('Client added'); onSaved ? onSaved(r.client) : route(); } catch (e) { toast(e.message); }
  };
  $('input[name=name]', m).focus();
}

function todoModal(clientId = null, after) {
  const m = modal(`<button class="x">×</button><h2>Add To-Do</h2><label>What</label><input name="title"><label>Due Date</label><input name="due_date" type="date">
    <div class="row" style="margin-top:16px"><span class="spacer"></span><button class="btn primary" id="save">Save</button></div>`);
  $('#save', m).onclick = async () => { const b = formData($('.box', m)); if (!b.title.trim()) return; await api('/api/todos', { method: 'POST', body: { ...b, client_id: clientId } }); closeModal(); toast('To-do added'); after ? after() : route(); };
}

async function openClient(id) {
  const dr = $('#drawer');
  dr.classList.remove('hidden'); dr.innerHTML = '<div class="loading">Loading…</div>';
  const d = await api('/api/clients/' + id);
  try { d.invoice_list = (await api('/api/invoices?client_id=' + id)).invoices || []; } catch { d.invoice_list = []; }
  const c = d.client;
  dr.innerHTML = `<button class="x" id="dx">×</button>
    <h1>${h(c.name)}</h1><div class="row" style="margin-bottom:12px"><span class="pill ${c.stage}">${h(stageLabel(c.stage))}</span><span class="small muted">since ${fmtDate(c.stage_changed_at)}</span>${c.referred_by_name ? `<a href="#" class="pill ref" id="refBy">🤝 Referred by ${h(c.referred_by_name)}</a>` : ''}${d.past_summary.count ? `<span class="pill pjpill">★ ${h(pastSummary(d.past_summary.count, d.past_summary.lifetime_total))}</span>` : ''}</div>
    <div class="row" style="margin-bottom:10px">
      <a class="btn primary sm" href="#estimate/new?client=${c.id}" id="newEst">+ New Estimate</a>
      <a class="btn sm" href="#invoice/new?client=${c.id}" id="newInv">+ New Invoice</a>
      <button class="btn sm" id="wEmail">Write Email</button>
      ${c.phone ? `<button class="btn sm" id="wText">💬 Text</button><a class="btn sm" href="tel:${h(e164(c.phone))}">Call</a>` : ''}
      <button class="btn sm" id="logAct">+ Log Activity</button>
      <button class="btn sm" id="todo">+ To-Do</button>
      <select id="stg" style="width:auto;padding:5px 8px">${S.boot.stages.map((s) => `<option value="${s.key}" ${s.key === c.stage ? 'selected' : ''}>${h(s.label)}</option>`).join('')}</select>
    </div>
    <div class="card pn-card"><div class="row"><h3 style="margin:0">${NOTE_ICON} Personal Notes</h3><span class="pill draft">Private</span><span class="spacer"></span><span class="small muted" id="pnS"></span><button class="btn sm dark" id="pnSave">Save</button></div>
      <p class="small muted" style="margin:4px 0 6px">Relationship details: kids, pets, preferences, best way to reach them, favorite colors. Never shown on estimates. Saves automatically.</p>
      <textarea id="pn" placeholder="e.g. Two kids, Emma and Leo. Golden retriever named Biscuit. Prefers texts after 5pm. Loves sage green.">${h(c.personal_notes || '')}</textarea></div>
    ${c.stage === 'in_process' || c.agreed_amount != null || (d.supplies || []).length ? `<div class="card" style="margin-top:14px" id="agreeCard">
      <h3>Project agreement</h3>
      ${d.past_jobs && d.past_jobs[0] ? `<p class="small muted">Accepted estimate ${money((d.past_jobs[0].total))} is the project total. A discussed amount is optional and is not added to that total.</p>` : `<p class="small muted">For projects without an estimate, record the amount you agreed on. You can change this later.</p>`}
      <div class="grid g2" style="gap:0 12px"><div><label>Agreed amount</label><input id="agreedAmt" inputmode="decimal" placeholder="e.g. 2400" value="${c.agreed_amount != null ? h(c.agreed_amount) : ''}"></div>
      <div><label>Note</label><input id="agreedNote" maxlength="200" placeholder="e.g. agreed via text" value="${h(c.agreed_note || '')}"></div></div>
      <div class="row" style="margin-top:8px"><span class="spacer"></span><button class="btn sm dark" id="agreedSave">Save amount</button></div>
      <div class="row" style="margin-top:16px;align-items:center"><h3 style="margin:0">Supplies to pick up</h3><span class="spacer"></span>${Number(d.supplies_open) ? `<span class="pill">${d.supplies_open} open</span>` : ''}</div>
      <div id="supplyCheck">${(d.supplies || []).length ? (d.supplies || []).map((s) => `<div class="supply-row${Number(s.picked_up) ? ' done' : ''}" data-id="${s.id}">
        <label class="chk"><input type="checkbox" class="supply-chk" ${Number(s.picked_up) ? 'checked' : ''}><span><b>${h(s.item)}</b>${s.qty ? ` · ${h(s.qty)}` : ''}${s.note ? ` · ${h(s.note)}` : ''}</span></label>
        <button type="button" class="btn sm supply-ed">Edit</button>
        <button type="button" class="btn sm supply-rm">Remove</button>
      </div>`).join('') : '<p class="small muted">No supplies listed yet.</p>'}</div>
      <div class="supply-edit" style="margin-top:8px"><input id="nsItem" placeholder="Item"><input id="nsQty" placeholder="Qty" style="width:88px"><input id="nsNote" placeholder="Note (optional)"><button type="button" class="btn sm primary" id="nsAdd">Add</button></div>
    </div>` : ''}
    <div class="card" style="margin-top:14px"><h3>Past Jobs</h3>${d.past_jobs.length ? d.past_jobs.map((e) => `<div class="pjob">
        <div class="row"><b class="click-est" data-est="${e.id}">${h(e.title || 'Painting Project')}</b><span class="pill ${e.status}">${e.status === 'completed' ? 'Completed' : 'In Progress'}</span><span class="spacer"></span><b>${money(e.total)}</b></div>
        <div class="small muted">${h(e.number)} · ${fmtDate(e.completed_at || e.accepted_at)}${e.rooms_summary ? ' · ' + h(e.rooms_summary) : ''}${jobProvenance(e) ? ' · ' + h(jobProvenance(e)) : ''}</div>
        ${(e.paint_colors || []).length ? `<div>${e.paint_colors.map(chipHtml).join('')}</div>` : ''}${e.colors_used ? `<div class="small colors">🎨 ${h(e.colors_used)}</div>` : ''}${!(e.paint_colors || []).length && !e.colors_used ? '<div class="small muted">No colors recorded yet. Add them on the estimate for future touch-ups.</div>' : ''}
        <div class="row" style="margin-top:6px"><button class="btn sm" data-est="${e.id}">Open Estimate</button><button class="btn sm" data-dup="${e.id}">Duplicate As New Estimate</button></div></div>`).join('') : '<div class="empty small">No accepted or completed jobs yet.</div>'}</div>
    <div class="card" style="margin-top:14px" id="cPhotos"></div>
    <div class="card" style="margin-top:14px"><h3>Contact</h3><div id="cf">${clientForm(c)}</div><div class="row" style="margin-top:10px"><button class="btn danger sm" id="del">Delete Client</button><span class="spacer"></span><button class="btn dark sm" id="saveC">Save Changes</button></div></div>
    <div class="card" style="margin-top:14px"><h3>Estimates</h3>${d.estimates.length ? `<table><tbody>${d.estimates.map((e) => `<tr class="click" data-est="${e.id}"><td>${h(e.title || 'Estimate')}<div class="small muted">EST-${1000 + e.id} · ${fmtDate(e.created_at)}${jobProvenance(e) ? ' · ' + h(jobProvenance(e)) : ''}</div></td><td><span class="pill ${e.status}">${ESTATUS[e.status]}</span> ${payPill(e)}</td><td class="num">${money(e.total)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty small">No estimates yet.</div>'}</div>
    <div class="card" style="margin-top:14px"><h3>Invoices</h3>${(d.invoice_list || []).length ? `<table><tbody>${d.invoice_list.map((inv) => `<tr class="click" data-inv="${inv.id}"><td>${h(inv.number)}<div class="small muted">${fmtDate(inv.issue_date)}</div></td><td><span class="pill ${h(inv.status)}">${h(inv.status)}</span></td><td class="num">${h(formatCents(inv.balance_cents))}</td></tr>`).join('')}</tbody></table>` : '<div class="empty small">No invoices yet.</div>'}</div>
    ${d.todos.length ? `<div class="card" style="margin-top:14px"><h3>To-Dos</h3>${d.todos.map((t) => `<div class="small">${t.done_at ? '✔︎ ' : '○ '}${h(t.title)} ${t.due_date ? '<span class="muted">· ' + fmtDate(t.due_date) + '</span>' : ''}</div>`).join('')}</div>` : ''}
    <div class="card" style="margin-top:14px"><h3>Notes & History</h3><div class="row"><input id="note" placeholder="Add a note…"><button class="btn sm" id="addNote">Add</button></div>
      <ul class="timeline">${d.events.map((e) => `<li>${KIND_ICON[e.kind] || ''} ${h(e.body)}<div class="when">${h(KIND_LABEL[e.kind] || e.kind)} · ${fmtDT(e.created_at)}</div></li>`).join('')}</ul></div>`;
  $('#dx').onclick = closeDrawer;
  $('#newEst').onclick = closeDrawer;
  $('#newInv').onclick = closeDrawer;
  photoGallery($('#cPhotos'), { clientId: c.id, photos: d.photos || [], estimates: d.estimates });
  $('#wEmail').onclick = () => composer({ clientId: c.id, templateKey: c.stage === 'past' ? 'referral_ask' : 'general', onDone: () => openClient(c.id) });
  $('#todo').onclick = () => todoModal(c.id, () => openClient(c.id));
  if ($('#wText')) $('#wText').onclick = () => textComposer({ clientId: c.id, templateKey: c.stage === 'estimate_sent' ? 'text_followup' : '', onDone: () => openClient(c.id) });
  $('#logAct').onclick = () => logModal({ clientId: c.id, onDone: () => openClient(c.id) });
  if ($('#refBy')) $('#refBy').onclick = (e) => { e.preventDefault(); openPartner(c.referred_by_partner_id); };
  $('#stg').onchange = async (e) => {
    const ok = await moveClient(c.id, e.target.value, { client: c, onDone: () => { openClient(c.id); refreshIfBoard(); }, onCancel: () => { $('#stg').value = c.stage; } });
    if (!ok && e.target.value === 'in_process' && c.stage !== 'in_process') $('#stg').value = c.stage;
  };
  if ($('#agreedSave')) $('#agreedSave').onclick = async () => {
    try { await api(`/api/clients/${c.id}/agreement`, { method: 'PATCH', body: { agreed_amount: $('#agreedAmt').value, agreed_note: $('#agreedNote').value } }); toast('Agreement saved'); openClient(c.id); refreshIfBoard(); } catch (err) { toast(err.message); }
  };
  if ($('#nsAdd')) $('#nsAdd').onclick = async () => {
    const item = $('#nsItem').value.trim(); if (!item) return toast('Enter a supply item');
    try { await api(`/api/clients/${c.id}/supplies`, { method: 'POST', body: { item, qty: $('#nsQty').value, note: $('#nsNote').value } }); toast('Supply added'); openClient(c.id); refreshIfBoard(); } catch (err) { toast(err.message); }
  };
  $$('.supply-chk', dr).forEach((box) => { box.onchange = async () => { const id = box.closest('.supply-row').dataset.id; try { await api(`/api/clients/${c.id}/supplies/${id}`, { method: 'PATCH', body: { picked_up: box.checked } }); openClient(c.id); refreshIfBoard(); } catch (err) { toast(err.message); box.checked = !box.checked; } }; });
  $$('.supply-rm', dr).forEach((b) => { b.onclick = async () => { const id = b.closest('.supply-row').dataset.id; if (!confirm('Remove this supply item?')) return; try { await api(`/api/clients/${c.id}/supplies/${id}`, { method: 'DELETE' }); toast('Removed'); openClient(c.id); refreshIfBoard(); } catch (err) { toast(err.message); } }; });
  $$('.supply-ed', dr).forEach((b) => { b.onclick = async () => {
    const row = b.closest('.supply-row'); const id = row.dataset.id;
    const s = (d.supplies || []).find((x) => String(x.id) === String(id)); if (!s) return;
    const item = prompt('Item', s.item); if (item == null) return; if (!item.trim()) return toast('Enter a supply item');
    const qty = prompt('Qty (optional)', s.qty || ''); if (qty == null) return;
    const note = prompt('Note (optional)', s.note || ''); if (note == null) return;
    try { await api(`/api/clients/${c.id}/supplies/${id}`, { method: 'PATCH', body: { item, qty, note } }); toast('Supply updated'); openClient(c.id); } catch (err) { toast(err.message); }
  }; });

  $('#saveC').onclick = async () => { try { await api('/api/clients/' + c.id, { method: 'PATCH', body: formData($('#cf')) }); toast('Saved'); openClient(c.id); refreshIfBoard(); } catch (e) { toast(e.message); } };
  $('#del').onclick = async () => { if (!confirm(`Delete ${c.name} and all of their estimates and history? This cannot be undone.`)) return; await api('/api/clients/' + c.id, { method: 'DELETE' }); closeDrawer(); toast('Client deleted'); route(); };
  $('#addNote').onclick = async () => { const t = $('#note').value.trim(); if (!t) return; await api(`/api/clients/${c.id}/events`, { method: 'POST', body: { kind: 'note', body: t } }); openClient(c.id); };
  $$('[data-est]', dr).forEach((r) => (r.onclick = () => { closeDrawer(); location.hash = '#estimate/' + r.dataset.est; }));
  $$('[data-inv]', dr).forEach((r) => (r.onclick = () => { closeDrawer(); location.hash = '#invoice/' + r.dataset.inv; }));
  $$('[data-dup]', dr).forEach((b) => (b.onclick = async () => { b.disabled = true; try { const r = await api(`/api/estimates/${b.dataset.dup}/duplicate`, { method: 'POST' }); closeDrawer(); toast('New draft created at current prices'); location.hash = '#estimate/' + r.estimate.id; } catch (e) { toast(e.message); b.disabled = false; } }));
  // Personal notes: autosave 1.2s after typing stops, on blur, or with Save.
  let pnTimer = null, pnLast = c.personal_notes || '';
  const pnSave = async () => {
    clearTimeout(pnTimer); const v = $('#pn').value;
    if (v === pnLast) { $('#pnS').textContent = 'Saved'; return; }
    $('#pnS').textContent = 'Saving…';
    try { await api('/api/clients/' + c.id, { method: 'PATCH', body: { personal_notes: v } }); pnLast = v; $('#pnS').textContent = 'Saved ' + new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }) + ' CT'; } catch (e) { $('#pnS').textContent = e.message; }
  };
  $('#pn').oninput = () => { $('#pnS').textContent = 'Typing…'; clearTimeout(pnTimer); pnTimer = setTimeout(pnSave, 1200); };
  $('#pn').onblur = pnSave; $('#pnSave').onclick = pnSave;
}
function refreshIfBoard() { const t = (location.hash || '#today').slice(1).split('/')[0]; if (['pipeline', 'clients', 'today'].includes(t)) route(); }

// ---------------- Email composer (never sends; copy or open in your mail app) ----------------
function fillTemplate(text, ctx) {
  return String(text || '').replace(/\[([A-Za-z ]+)\]/g, (m, k) => (k in ctx && ctx[k] ? ctx[k] : m));
}
async function composer({ clientId, estimateId = null, templateKey = 'general', followKey = null, markSentOnUse = false, onDone }) {
  const cd = await api('/api/clients/' + clientId);
  const c = cd.client;
  let est = null;
  if (estimateId) est = (await api('/api/estimates/' + estimateId)).estimate;
  else if (cd.estimates[0]) est = (await api('/api/estimates/' + cd.estimates[0].id)).estimate;
  const st = S.boot.settings;
  const ctx = { 'First Name': (c.name || '').split(/\s+/)[0], 'Company Name': st.company_name, 'Phone': st.company_phone, 'Email': st.company_email, 'My Name': st.owner_name, 'Review Link': st.review_link,
    'Estimate Link': est ? estLink(est.share_token) : '', 'Estimate Total': est ? money(est.total) : '', 'Project Title': est ? est.title : 'your painting project' };
  const tpls = S.boot.templates.filter((t) => (t.channel || 'email') === 'email' && (t.audience || 'client') === 'client');
  const m = modal(`<button class="x">×</button><h2>Write Email to ${h(c.name)}</h2>
    ${c.email ? `<div class="small muted">To: ${h(c.email)}</div>` : '<div class="sample">No email on file. Add one on the client card, or copy the text.</div>'}
    <label>Template</label><select id="tpl"><option value="general">Blank (write with AI)</option>${tpls.map((t) => `<option value="${t.key}" ${t.key === templateKey ? 'selected' : ''}>${h(t.name)}</option>`).join('')}</select>
    <label>Subject</label><input id="subj">
    <label>Body</label><textarea id="bodyT" style="min-height:240px"></textarea>
    <details style="margin-top:10px"><summary><b>Draft With AI</b> <span class="badge-ai">AI</span></summary>
      <label>What do you want to say? (optional)</label><textarea id="notes" placeholder="e.g. thank them for the coffee, mention we can start the week of the 15th"></textarea>
      <button class="btn sm" id="ai" style="margin-top:8px">Draft With AI</button> <span class="small muted" id="aiS"></span></details>
    <div class="row" style="margin-top:16px"><span class="small muted">Nothing is sent automatically. Copy it or open it in your email app.</span><span class="spacer"></span>
      <button class="btn" id="copy">Copy Email</button><a class="btn primary" id="open" href="#">Open In Email App</a></div>`);
  const apply = () => { const t = tpls.find((x) => x.key === $('#tpl', m).value); $('#subj', m).value = t ? fillTemplate(t.subject, ctx) : ''; $('#bodyT', m).value = t ? fillTemplate(t.body, ctx) : `Hi ${ctx['First Name']},\n\n\n\nThank you,\n${st.owner_name || ''}\n${st.company_name || ''}`; };
  apply(); $('#tpl', m).onchange = apply;
  $('#ai', m).onclick = async () => {
    $('#aiS', m).textContent = 'Writing…'; $('#ai', m).disabled = true;
    try {
      const k = $('#tpl', m).value;
      const r = await api('/api/compose-email', { method: 'POST', body: { client_id: c.id, estimate_id: est && est.id, purpose: k, notes: $('#notes', m).value, template: $('#bodyT', m).value } });
      $('#subj', m).value = r.subject || $('#subj', m).value; $('#bodyT', m).value = r.body; $('#aiS', m).textContent = 'Done. Edit anything you like.';
    } catch (e) { $('#aiS', m).textContent = e.message; }
    $('#ai', m).disabled = false;
  };
  const used = async (how) => {
    const subj = $('#subj', m).value;
    const tk = $('#tpl', m).value;
    const key = followKey || (est && tk !== 'general' && tk !== 'estimate_sent' && tk !== 'referral_ask' ? `${tk}:${est.id}` : null);
    await api(`/api/clients/${c.id}/events`, { method: 'POST', body: { kind: 'email', key, body: `Email started (${how}): ${subj}` } }).catch(() => {});
    if (markSentOnUse && est && est.status === 'draft') { await api(`/api/estimates/${est.id}/status`, { method: 'POST', body: { action: 'sent' } }); toast('Estimate marked sent. Client moved to Estimates Sent.'); }
  };
  $('#copy', m).onclick = async () => {
    const text = `Subject: ${$('#subj', m).value}\n\n${$('#bodyT', m).value}`;
    try { await navigator.clipboard.writeText(text); } catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
    await used('copied'); toast(markSentOnUse ? 'Copied. Estimate marked sent.' : 'Email copied'); closeModal(); onDone && onDone();
  };
  $('#open', m).onclick = async (e) => {
    e.preventDefault();
    const href = `mailto:${encodeURIComponent(c.email || '')}?subject=${encodeURIComponent($('#subj', m).value)}&body=${encodeURIComponent($('#bodyT', m).value)}`;
    await used('opened in email app'); window.location.href = href; closeModal(); onDone && onDone();
  };
}

// ---------------- Estimates list ----------------
async function viewEstimates(v) {
  const d = await api('/api/estimates');
  let f = 'all';
  v.innerHTML = `<div class="head"><div><h1>Estimates</h1><p>Describe the job and let AI draft the line items from your price list.</p></div><a class="btn primary" href="#estimate/new">+ New Estimate</a></div>
    <div class="tabs2" id="ef">${['all', 'draft', 'sent', 'accepted', 'completed', 'declined'].map((s) => `<button data-f="${s}" class="${s === 'all' ? 'on' : ''}">${s === 'all' ? 'All' : ESTATUS[s]} (${s === 'all' ? d.estimates.length : d.estimates.filter((e) => e.status === s).length})</button>`).join('')}</div>
    <div class="card"><table><thead><tr><th>Estimate</th><th>Client</th><th>Status</th><th>Created</th><th>Sent</th><th class="num">Total</th></tr></thead><tbody id="etb"></tbody></table></div>`;
  const draw = () => {
    const rows = d.estimates.filter((e) => f === 'all' || e.status === f);
    $('#etb').innerHTML = rows.map((e) => `<tr class="click" data-id="${e.id}"><td><b>${h(e.title || 'Estimate')}</b><div class="small muted">EST-${1000 + e.id}</div></td><td>${h(e.client_name)}</td><td><span class="pill ${e.status}">${ESTATUS[e.status]}</span> ${estBadges(e)}</td><td class="small">${fmtDate(e.created_at)}</td><td class="small">${fmtDate(e.sent_at)}</td><td class="num"><b>${money(e.total)}</b></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No estimates here yet.</td></tr>';
    $$('#etb tr.click').forEach((r) => (r.onclick = () => (location.hash = '#estimate/' + r.dataset.id)));
  };
  $$('#ef button').forEach((b) => (b.onclick = () => { f = b.dataset.f; $$('#ef button').forEach((x) => x.classList.toggle('on', x === b)); draw(); }));
  draw();
}

// ---------------- Estimate editor ----------------
const SURFACES = ['Walls', 'Ceilings', 'Trim & Baseboards', 'Doors', 'Windows', 'Cabinets', 'Siding', 'Soffits & Fascia', 'Deck / Fence'];
async function viewEstimate(v, arg) {
  const params = new URLSearchParams((location.hash.split('?')[1]) || '');
  const isNew = !arg || arg.startsWith('new');
  let E;
  if (isNew) {
    const st = S.boot.settings;
    E = { id: null, status: 'draft', title: '', client_id: Number(params.get('client')) || null, job_type: 'interior', items: [], notes: '', ai_notes: '',
      markup_pct: Number(st.markup_pct) || 0, tax_pct: Number(st.tax_pct) || 0, deposit_pct: Number(st.deposit_pct) || 0, minimum_job: Number(st.minimum_job) || 0,
      job_input: { rooms: [{ name: '', floor_sqft: '', wall_sqft: '', surfaces: '' }], surfaces: ['Walls'], coats: '2', prep: 'Light', description: '' } };
  } else E = (await api('/api/estimates/' + arg.split('?')[0])).estimate;
  const J = E.job_input || { rooms: [], surfaces: [] };
  if (!Array.isArray(J.rooms) || !J.rooms.length) J.rooms = [{ name: '', floor_sqft: '', wall_sqft: '', surfaces: '' }];
  const clients = isNew ? (await api('/api/clients')).clients : [];
  const prices = S.boot.prices.filter((p) => p.active);
  const priceById = new Map(S.boot.prices.map((p) => [p.id, p]));
  let items = E.items.map((i) => ({ ...i }));
  let dirty = false;
  const locked = E.status !== 'draft';

  v.innerHTML = `
  <div class="head"><div><a href="#estimates" class="small">← Estimates</a><h1>${isNew ? 'New Estimate' : h(E.title || 'Estimate') + ` <span class="muted" style="font-size:16px">${h(E.number)}</span>`}</h1>
    ${isNew ? '' : `<p><span class="pill ${E.status}">${ESTATUS[E.status]}</span> · <a href="#" id="openClient">${h(E.client_name)}</a> · <span class="pill ${E.client_stage}">${h(stageLabel(E.client_stage))}</span>${E.sent_at ? ' · Sent ' + fmtDate(E.sent_at) : ''} ${estBadges(E)}${E.view_count ? ` <span class="small muted">first viewed ${h(fmtDT(E.viewed_first_at))}, last ${h(fmtDT(E.viewed_last_at))}</span>` : ''}</p>`}</div>
    <div class="row" id="actions"></div></div>
  ${locked ? `<div class="sample">This estimate has been ${({ accepted: 'accepted', declined: 'declined', completed: 'completed' })[E.status] || 'sent'}, so it is locked. Use “Reopen As Draft” to make changes.</div>` : ''}
  ${E.id ? '<div class="card" id="expenseCard" hidden style="margin-bottom:14px"></div>' : ''}
  <div class="grid g2" style="grid-template-columns:minmax(320px,420px) 1fr">
    <div class="card" id="jobCard">
      <h2>1. Client & Job</h2>
      ${isNew ? `<label>Client</label><select id="clientSel"><option value="">— Pick a client —</option><option value="__new">+ New client…</option>${clients.map((c) => `<option value="${c.id}" ${c.id === E.client_id ? 'selected' : ''}>${h(c.name)}${c.address ? ' · ' + h(c.address) : ''}</option>`).join('')}</select>
        <div id="newClient" class="hidden" style="border-left:3px solid var(--mustard);padding-left:10px;margin-top:6px">${clientForm()}</div>` : ''}
      <label>Project Title</label><input id="title" value="${h(E.title)}" placeholder="e.g. Main floor interior repaint">
      <label>Job Type</label><div>${Object.keys(JOB_TYPES).map((t) => `<label class="chk"><input type="radio" name="jt" value="${t}" ${(E.job_type || 'interior') === t ? 'checked' : ''}> ${JOB_TYPES[t]}</label>`).join('')}</div>
      <div class="job-source">
        <label for="jobSource">Where this job came from <span class="muted">(optional)</span></label>
        <select id="jobSource">${['', ...Object.keys(JOB_SOURCES)].map((key) => `<option value="${h(key)}" ${(E.lead_source || '') === key ? 'selected' : ''}>${key ? h(JOB_SOURCES[key]) : 'Not recorded'}</option>`).join('')}</select>
        <label for="jobSourceDetail">Source details <span class="muted">(optional)</span></label>
        <input id="jobSourceDetail" maxlength="120" value="${h(E.lead_source_detail || '')}" placeholder="Which group, ad, or other detail" autocomplete="off">
        <label for="jobReferrer">Who referred this job <span class="muted">(optional)</span></label>
        <input id="jobReferrer" maxlength="80" value="${h(E.referred_by_name || '')}" placeholder="A person who recommended you" autocomplete="off">
        <label for="jobPartner">Referral partner <span class="muted">(optional)</span></label>
        <select id="jobPartner"><option value="">None</option>${(S.boot.partners || []).map((p) => `<option value="${p.id}" ${Number(E.referred_by_partner_id) === Number(p.id) ? 'selected' : ''}>${h(p.name)}${p.company ? ' · ' + h(p.company) : ''}</option>`).join('')}</select>
        <p class="small muted" style="margin:6px 0 0">Private. The client is the person who wants the work. A referrer is someone who recommended you. This is not printed on the customer estimate.</p>
        ${E.id ? '<button type="button" class="btn sm" id="saveSource" style="margin-top:8px">Save source</button>' : ''}
      </div>
      <label>Rooms / Areas</label><div class="rooms" id="rooms"></div><button class="btn sm" id="addRoom">+ Room / Area</button>
      <div class="small muted" style="margin-top:4px">Floor sq ft is enough; add wall sq ft if you measured it.</div>
      <label>Total Sq Ft (optional)</label><input id="totalSqft" type="number" value="${h(J.total_sqft || '')}">
      <label>Surfaces</label><div>${SURFACES.map((s) => `<label class="chk"><input type="checkbox" class="surf" value="${s}" ${(J.surfaces || []).includes(s) ? 'checked' : ''}> ${s}</label>`).join('')}</div>
      <div class="grid g2" style="gap:0 10px"><div><label>Coats</label><select id="coats">${['1', '2', '3'].map((c) => `<option ${String(J.coats || '2') === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div><label>Prep Level</label><select id="prep">${['Light', 'Medium', 'Heavy'].map((p) => `<option ${(J.prep || 'Light') === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div></div>
      <label>Color Change?</label><select id="colorChange">${['Same or similar color', 'Light to dark', 'Dark to light'].map((p) => `<option ${(J.color_change || '') === p ? 'selected' : ''}>${p}</option>`).join('')}</select>
      <label>Describe the Job</label><textarea id="desc" style="min-height:110px" placeholder="e.g. Living room and hallway, walls and ceilings, some nail holes to patch, 3 interior doors, accent wall in the dining room, move furniture.">${h(J.description || '')}</textarea>
      <button class="btn primary" id="aiBtn" style="margin-top:12px;width:100%;justify-content:center" ${locked ? 'disabled' : ''}>✨ Draft Line Items With AI</button>
      <div class="small muted" id="aiStatus" style="margin-top:6px">AI picks items and quantities from your price list. Rates always come from Admin, and you can edit every line.</div>
    </div>
    <div>
      <div class="card"><h2>2. Line Items</h2>
        <div id="assume"></div>
        <table class="items"><thead><tr><th>Description</th><th class="num">Qty</th><th>Unit</th><th class="num">Rate</th><th class="num">Amount</th><th title="Optional upgrade the client can add on the estimate page">Optional</th><th></th></tr></thead><tbody id="itb"></tbody></table>
        <div class="row" style="margin-top:10px">
          <select id="addPrice" style="max-width:340px" ${locked ? 'disabled' : ''}><option value="">+ Add from price list…</option>${Object.keys(CAT).map((k) => `<optgroup label="${CAT[k]}">${prices.filter((p) => p.category === k).map((p) => `<option value="${p.id}">${h(p.name)} · ${money(p.rate)}/${h(p.unit)}</option>`).join('')}</optgroup>`).join('')}</select>
          <button class="btn sm" id="addCustom" ${locked ? 'disabled' : ''}>+ Custom Line</button>
        </div>
      </div>
      <div class="card" style="margin-top:14px"><h2>3. Totals</h2>
        <div class="grid g4" style="gap:0 10px">
          <div><label>Markup %</label><input id="markup" type="number" step="0.1" value="${E.markup_pct}"></div>
          <div><label>Tax %</label><input id="tax" type="number" step="0.01" value="${E.tax_pct}"></div>
          <div><label>Minimum Job $</label><input id="minjob" type="number" value="${E.minimum_job}"></div>
          <div><label>Deposit %</label><input id="deposit" type="number" value="${E.deposit_pct}"></div></div>
        <div class="totals" id="totals" style="margin-top:12px"></div>
        <label>Color / Product Notes <span class="pill draft">Private</span></label>
        <div class="row" style="align-items:flex-start"><textarea id="colors" style="min-height:56px;flex:1" placeholder="e.g. Walls: Sherwin-Williams Sea Salt SW 6204, Emerald matte. Trim: Extra White SW 7006, semi-gloss.">${h(E.colors_used || '')}</textarea>${E.id ? '<button class="btn sm" id="colorsSave">Save Colors</button>' : ''}</div>
        <div class="small muted">Internal only, for touch-ups and repeat jobs. Can be updated anytime, even after the estimate is sent.</div>
        <label>Notes For The Client (shown on the estimate)</label><textarea id="cnotes" placeholder="Colors, scope details, what is not included…">${h(E.notes || '')}</textarea>
        ${E.signed_at ? `<div class="sigblock"><div class="lbl2">Signed Online</div><img src="${h(E.signature_png)}" alt="Signature"><div><b>${h(E.signed_name)}</b> · ${h(fmtDT(E.signed_at))}</div><div class="small muted">IP ${h(E.signed_ip || '')} · ${h((E.signed_ua || '').slice(0, 80))}</div></div>` : ''}
        ${E.status === 'declined' ? `<div class="sample" style="margin-top:12px"><b>Declined${E.declined_at ? ' ' + h(fmtDT(E.declined_at)) : ''}.</b> ${E.decline_reason ? 'Reason: ' + h(E.decline_reason) : 'No reason given.'}</div>` : ''}
      </div>
      ${E.id ? '<div class="card" style="margin-top:14px" id="payCard"></div><div class="card" style="margin-top:14px" id="paintCard"></div><div class="card" style="margin-top:14px" id="photoCard"></div>' : ''}
    </div>
  </div>`;
  if (E.id) paymentsCard($('#payCard'), E);
  if (E.id) paintColorsEditor($('#paintCard'), E);
  if (E.id) photoGallery($('#photoCard'), { clientId: E.client_id, estimateId: E.id, photos: E.photos || [] });
  if (E.id) mountJobExpenses($('#expenseCard'), { api, toast, h, estimateId: E.id, status: E.status });

  const readJob = () => ({
    title: $('#title').value.trim(), job_type: ($('input[name=jt]:checked') || {}).value,
    rooms: $$('#rooms .room').map((r) => ({ name: $('.rn', r).value.trim(), floor_sqft: $('.rf', r).value, wall_sqft: $('.rw', r).value, surfaces: $('.rs', r).value.trim() })).filter((r) => r.name || r.floor_sqft || r.wall_sqft),
    total_sqft: $('#totalSqft').value, surfaces: $$('.surf:checked').map((c) => c.value), coats: $('#coats').value, prep: $('#prep').value, color_change: $('#colorChange').value, description: $('#desc').value.trim(),
  });
  const drawRooms = () => {
    $('#rooms').innerHTML = J.rooms.map((r, i) => `<div class="room"><input class="rn" placeholder="Room / area" value="${h(r.name)}"><input class="rf" type="number" placeholder="Floor sq ft" value="${h(r.floor_sqft)}"><input class="rw" type="number" placeholder="Wall sq ft" value="${h(r.wall_sqft)}"><input class="rs" placeholder="Surfaces (walls, ceiling, trim)" value="${h(r.surfaces)}"><button class="btn sm" data-rr="${i}">×</button></div>`).join('');
    $$('[data-rr]').forEach((b) => (b.onclick = () => { J.rooms = readJob().rooms; J.rooms.splice(Number(b.dataset.rr), 1); if (!J.rooms.length) J.rooms.push({ name: '', floor_sqft: '', wall_sqft: '', surfaces: '' }); drawRooms(); }));
  };
  drawRooms();
  $('#addRoom').onclick = () => { J.rooms = readJob().rooms; J.rooms.push({ name: '', floor_sqft: '', wall_sqft: '', surfaces: '' }); drawRooms(); };
  if (isNew) $('#clientSel').onchange = (e) => $('#newClient').classList.toggle('hidden', e.target.value !== '__new');
  if (!isNew) $('#openClient').onclick = (e) => { e.preventDefault(); openClient(E.client_id); };
  $$('#jobCard input, #jobCard select, #jobCard textarea').forEach((el) => { if (!el.closest('.job-source')) el.addEventListener('input', () => (dirty = true)); });
  const readSource = () => ({
    lead_source: $('#jobSource').value,
    lead_source_detail: $('#jobSourceDetail').value,
    referred_by_name: $('#jobReferrer').value,
    referred_by_partner_id: $('#jobPartner').value,
  });

  const cfg = () => ({ markup_pct: Number($('#markup').value) || 0, tax_pct: Number($('#tax').value) || 0, minimum_job: Number($('#minjob').value) || 0, deposit_pct: Number($('#deposit').value) || 0 });
  const drawTotals = () => {
    const t = computeTotals(items, cfg());
    $('#totals').innerHTML = `<div><span>Line Items</span><b>${money(t.subtotal)}</b></div>
      <div><span>Markup (${cfg().markup_pct}%) <span class="small muted">folded into line prices on the client copy</span></span><span>${money(t.markup_amt)}</span></div>
      ${t.min_adjust ? `<div><span>Minimum Job Adjustment</span><span>${money(t.min_adjust)}</span></div>` : ''}
      <div><span>Tax (${cfg().tax_pct}%)</span><span>${money(t.tax_amt)}</span></div>
      <div class="grand"><span>Total</span><span>${money(t.total)}</span></div>
      <div><span>Deposit (${cfg().deposit_pct}%)</span><span>${money(t.deposit_amt)}</span></div>
      ${t.options_total ? `<div class="small muted"><span>${locked ? 'Optional upgrades offered' : 'Optional upgrades (client chooses, not in total)'}</span><span>${money(t.options_total)} + markup/tax</span></div>` : ''}`;
  };
  const drawItems = () => {
    $('#itb').innerHTML = items.map((it, i) => `<tr>
      <td><input data-i="${i}" data-f="description" value="${h(it.description)}" ${locked ? 'disabled' : ''}><div class="small muted">${h(CAT[it.category] || 'Custom')}${it.price_id && priceById.get(it.price_id) ? ' · ' + h(priceById.get(it.price_id).name) : ''}</div></td>
      <td class="num"><input class="qty" type="number" step="any" data-i="${i}" data-f="quantity" value="${it.quantity}" ${locked ? 'disabled' : ''}></td>
      <td><input data-i="${i}" data-f="unit" value="${h(it.unit || '')}" style="width:80px" ${locked ? 'disabled' : ''}></td>
      <td class="num"><input class="rate" type="number" step="0.01" data-i="${i}" data-f="rate" value="${it.rate}" ${locked ? 'disabled' : ''}></td>
      <td class="num"><b class="${Number(it.optional) && !Number(it.selected) ? 'muted' : ''}">${money(round2((Number(it.quantity) || 0) * (Number(it.rate) || 0)))}</b></td>
      <td class="small">${locked ? (Number(it.optional) ? (Number(it.selected) ? '<span class="pill accepted">✔ Chosen</span>' : '<span class="pill lost">Not chosen</span>') : '') : `<label class="chk" style="margin:0"><input type="checkbox" data-opt="${i}" ${Number(it.optional) ? 'checked' : ''}> Optional</label>`}</td>
      <td>${locked ? '' : `<button class="btn sm" data-del="${i}">×</button>`}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">No line items yet. Use “Draft Line Items With AI” or add them from the price list.</td></tr>';
    $$('#itb input').forEach((inp) => (inp.onchange = () => { const it = items[inp.dataset.i]; const f = inp.dataset.f; it[f] = f === 'quantity' || f === 'rate' ? Number(inp.value) || 0 : inp.value; dirty = true; drawItems(); }));
    $$('[data-del]').forEach((b) => (b.onclick = () => { items.splice(Number(b.dataset.del), 1); dirty = true; drawItems(); }));
    $$('[data-opt]').forEach((c) => (c.onchange = () => { const it = items[c.dataset.opt]; it.optional = c.checked ? 1 : 0; it.selected = 0; dirty = true; drawItems(); }));
    drawTotals();
  };
  drawItems();
  ['#markup', '#tax', '#minjob', '#deposit'].forEach((s) => ($(s).oninput = () => { dirty = true; drawTotals(); }));
  $('#addPrice').onchange = (e) => { const p = priceById.get(Number(e.target.value)); if (p) { items.push({ price_id: p.id, category: p.category, description: p.name.replace(/\s*\(SAMPLE\)/i, ''), quantity: 1, unit: p.unit, rate: p.rate }); dirty = true; drawItems(); } e.target.value = ''; };
  $('#addCustom').onclick = () => { items.push({ price_id: null, category: null, description: 'Custom item', quantity: 1, unit: 'each', rate: 0 }); dirty = true; drawItems(); };
  const drawAssume = (list) => { $('#assume').innerHTML = list && list.length ? `<div class="assume" style="margin-bottom:10px"><b>AI assumptions to double-check:</b><ul>${list.map((a) => `<li>${h(a)}</li>`).join('')}</ul></div>` : ''; };
  drawAssume(E.ai_notes ? E.ai_notes.split('\n').filter(Boolean) : []);
  if (S.flash) { $('#aiStatus').textContent = S.flash; S.flash = null; }

  const save = async (quiet) => {
    const job = readJob();
    if (!E.id) {
      const sel = $('#clientSel').value;
      const body = { title: job.title || 'Painting Estimate', job_type: job.job_type, job_input: job, ...readSource() };
      if (sel === '__new') { const nc = formData($('#newClient')); if (!nc.name.trim()) throw new Error('Enter the new client’s name'); body.new_client = nc; }
      else if (sel) body.client_id = Number(sel);
      else throw new Error('Pick a client first');
      E = (await api('/api/estimates', { method: 'POST', body })).estimate;
    }
    const r = await api('/api/estimates/' + E.id, { method: 'PUT', body: { title: job.title || 'Painting Estimate', job_type: job.job_type, job_input: job, items, notes: $('#cnotes').value, colors_used: $('#colors').value, ai_notes: $('#assume li') ? $$('#assume li').map((l) => l.textContent).join('\n') : E.ai_notes, ...cfg(), ...readSource() } });
    E = r.estimate; dirty = false;
    if (!quiet) toast('Draft saved');
    return E;
  };

  $('#aiBtn').onclick = async () => {
    const job = readJob();
    if (!job.description && !job.rooms.length && !job.total_sqft) return toast('Describe the job or add a room first');
    $('#aiBtn').disabled = true; $('#aiStatus').textContent = 'AI is drafting line items… (about 10 to 30 seconds)';
    try {
      await save(true);
      if (isNew && location.hash !== '#estimate/' + E.id) history.replaceState(null, '', '#estimate/' + E.id);
      const r = await api(`/api/estimates/${E.id}/ai-draft`, { method: 'POST', body: { job_input: job } });
      if (items.length && !confirm('Replace the current line items with the AI draft? (Cancel adds the AI lines below them.)')) items = items.concat(r.items); else items = r.items;
      drawItems(); drawAssume(r.assumptions);
      await save(true);
      const msg = `Drafted ${r.items.length} lines${r.dropped ? ` (${r.dropped} unusable suggestions skipped)` : ''}. Review quantities, then save.`;
      $('#aiStatus').textContent = msg;
      if (isNew) { S.flash = msg; route(); return; }
      drawActions();
    } catch (e) { $('#aiStatus').textContent = e.message; }
    $('#aiBtn').disabled = false;
  };

  const setStatus = async (action, msg) => { await api(`/api/estimates/${E.id}/status`, { method: 'POST', body: { action } }); toast(msg); route(); };
  const drawActions = () => {
    const a = $('#actions');
    const st = E.status;
    a.innerHTML = [
      st === 'draft' && E.id ? '<button class="btn dark" id="aSave">Save Draft</button>' : '',
      E.id ? '<a class="btn" id="aView" target="_blank">Preview / Print</a>' : '',
      E.id ? '<button class="btn" id="aLink">Copy Link</button>' : '',
      st === 'draft' && E.id ? '<button class="btn primary" id="aSend">Send Estimate…</button><button class="btn" id="aMark">Mark Sent</button>' : '',
      st === 'sent' ? '<button class="btn" id="aResend">Email Again</button><button class="btn green" id="aAcc">Mark Accepted</button><button class="btn" id="aDec">Mark Declined</button>' : '',
      st === 'accepted' ? '<button class="btn" id="aSched">📅 Schedule Job</button><button class="btn green" id="aDone">Mark Complete</button>' : '',
      st !== 'draft' && E.id ? '<button class="btn sm" id="aReopen">Reopen As Draft</button>' : '',
      E.id ? '<button class="btn sm danger" id="aDel">Delete</button>' : '',
      !E.id ? '<button class="btn dark" id="aSave">Save Draft</button>' : '',
    ].join('');
    const on = (id, fn) => { const el = $('#' + id); if (el) el.onclick = fn; };
    if (E.id) $('#aView').href = estLink(E.share_token) + '?preview=1';
    on('aSave', async () => { try { const wasNew = !location.hash.match(/#estimate\/\d+/); await save(); if (wasNew) location.hash = '#estimate/' + E.id; else drawActions(); } catch (e) { toast(e.message); } });
    on('aLink', async () => { if (dirty) await save(true); await navigator.clipboard.writeText(estLink(E.share_token)).catch(() => {}); toast('Link copied: ' + estLink(E.share_token)); });
    on('aSend', async () => { try { await save(true); if (!items.length) return toast('Add line items first'); composer({ clientId: E.client_id, estimateId: E.id, templateKey: 'estimate_sent', markSentOnUse: true, onDone: route }); } catch (e) { toast(e.message); } });
    on('aMark', async () => { try { await save(true); if (!items.length) return toast('Add line items first'); await setStatus('sent', 'Marked sent. Client moved to Estimates Sent.'); } catch (e) { toast(e.message); } });
    on('aResend', () => composer({ clientId: E.client_id, estimateId: E.id, templateKey: 'estimate_sent', onDone: route }));
    on('aAcc', async () => { await api(`/api/estimates/${E.id}/status`, { method: 'POST', body: { action: 'accepted' } }); toast('Accepted! Client moved to Projects In Process.'); schedulePrompt(E); });
    on('aDec', () => { if (confirm('Mark declined? The client moves to Lost / Archived.')) setStatus('declined', 'Marked declined.'); });
    on('aSched', () => eventModal({ defaults: { type: 'job', client_id: E.client_id, estimate_id: E.id, title: E.title || 'Painting job' }, onSaved: () => toast('Job scheduled') }));
    on('aDone', () => setStatus('completed', 'Project complete! Client moved to Past Clients.'));
    on('aReopen', () => setStatus('draft', 'Reopened as a draft.'));
    on('aDel', async () => { if (!confirm('Delete this estimate? The client stays.')) return; await api('/api/estimates/' + E.id, { method: 'DELETE' }); toast('Estimate deleted'); location.hash = '#estimates'; });
  };
  drawActions();
  const cs = $('#colorsSave'); if (cs) cs.onclick = async () => { await api(`/api/estimates/${E.id}/colors`, { method: 'PATCH', body: { colors_used: $('#colors').value } }); toast('Colors saved'); };
  const ss = $('#saveSource'); if (ss) ss.onclick = async () => { try { const r = await api('/api/estimates/' + E.id + '/source', { method: 'PATCH', body: readSource() }); E.lead_source = r.estimate.lead_source; E.lead_source_detail = r.estimate.lead_source_detail; E.referred_by_name = r.estimate.referred_by_name; E.referred_by_partner_id = r.estimate.referred_by_partner_id; E.source_partner_name = r.estimate.source_partner_name; toast('Source saved'); } catch (e) { toast(e.message); } };
}

// ---------------- Photos (resized in the browser, stored in R2 or D1) ----------------
async function resizeImage(file, max = 1600, q = 0.82) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read that image')); i.src = URL.createObjectURL(file); }); }
  const w0 = src.width, h0 = src.height, k = Math.min(1, max / Math.max(w0, h0));
  const w = Math.round(w0 * k), hh = Math.round(h0 * k);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
  const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, hh); cx.drawImage(src, 0, 0, w, hh);
  const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', q));
  return { blob, w, h: hh };
}
function photoLightbox(p) {
  const m = modal(`<button class="x">×</button><img src="${h(p.url)}" alt="${h(p.caption || 'Photo')}" style="width:100%;border-radius:12px;display:block">${p.caption ? `<p style="margin:10px 0 0">${h(p.caption)}</p>` : ''}`);
  $('.box', m).classList.add('wide');
}
/** Photo grid with upload, caption, show/hide to client, attach to estimate, delete. */
function photoGallery(el, { clientId, estimateId = null, photos = [], estimates = [], onChange }) {
  const draw = () => {
    el.innerHTML = `<div class="row"><h2 style="margin:0">📷 Photos</h2><span class="small muted">${photos.length ? photos.length + ' photo' + (photos.length === 1 ? '' : 's') : ''}</span><span class="spacer"></span>
      <label class="btn sm primary" style="cursor:pointer;text-transform:none;letter-spacing:0;margin:0">+ Add Photos<input type="file" accept="image/*" multiple class="hidden" id="phIn"></label></div>
      <p class="small muted" style="margin:4px 0 8px">Resized on your device before upload. ${estimateId ? 'Photos marked “Show client” appear on the estimate page.' : 'Attach a photo to an estimate to show it on that estimate page.'}</p>
      <div class="small" id="phS"></div>
      <div class="pgrid">${photos.map((p) => `<div class="ptile" data-ph="${p.id}">
        <img src="${h(p.url)}" alt="${h(p.caption || 'Job photo')}" loading="lazy" data-zoom="${p.id}">
        <input class="pcap" placeholder="Caption (e.g. Peeling trim, south side)" value="${h(p.caption || '')}">
        <div class="row" style="gap:6px">${estimateId || p.estimate_id ? `<label class="chk small"><input type="checkbox" class="pshow" ${p.show_client ? 'checked' : ''}> Show client</label>` : ''}
          ${!estimateId && estimates.length ? `<select class="pest" style="width:100%;min-width:0;padding:3px 6px;font-size:12px"><option value="">No estimate</option>${estimates.map((e) => `<option value="${e.id}" ${e.id === p.estimate_id ? 'selected' : ''}>${h(e.number || 'EST')} ${h((e.title || '').slice(0, 24))}</option>`).join('')}</select>` : ''}
          <span class="spacer"></span><button class="btn sm danger" data-pdel="${p.id}" title="Delete photo">×</button></div></div>`).join('') || '<div class="empty small" style="grid-column:1/-1">No photos yet. Add before/after shots, problem areas, or color samples.</div>'}</div>`;
    $('#phIn', el).onchange = async (ev) => {
      const files = [...ev.target.files]; if (!files.length) return;
      const st = $('#phS', el);
      for (let i = 0; i < files.length; i++) {
        st.textContent = `Resizing and uploading ${i + 1} of ${files.length}…`;
        try {
          const { blob, w, h: hh } = await resizeImage(files[i]);
          const qs = new URLSearchParams({ client_id: clientId || '', estimate_id: estimateId || '', w, h: hh, show_client: '1' });
          const res = await fetch('/api/photos?' + qs, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob });
          const d = await res.json(); if (!res.ok) throw new Error(d.error || 'Upload failed');
          if (estimateId) photos.push(d.photo); else photos.unshift(d.photo);
        } catch (e) { toast(e.message); }
      }
      st.textContent = ''; draw(); onChange && onChange(photos);
    };
    const patch = async (id, b) => { try { const d = await api('/api/photos/' + id, { method: 'PATCH', body: b }); const i = photos.findIndex((x) => x.id === id); photos[i] = d.photo; return d.photo; } catch (e) { toast(e.message); } };
    $$('.ptile', el).forEach((t) => {
      const id = Number(t.dataset.ph);
      $('.pcap', t).onchange = async (e) => { await patch(id, { caption: e.target.value }); toast('Caption saved'); };
      if ($('.pshow', t)) $('.pshow', t).onchange = async (e) => { await patch(id, { show_client: e.target.checked }); toast(e.target.checked ? 'Shown on the estimate page' : 'Hidden from the client'); };
      if ($('.pest', t)) $('.pest', t).onchange = async (e) => { await patch(id, { estimate_id: e.target.value || null }); draw(); };
    });
    $$('[data-zoom]', el).forEach((img) => (img.onclick = () => photoLightbox(photos.find((x) => x.id === Number(img.dataset.zoom)))));
    $$('[data-pdel]', el).forEach((b) => (b.onclick = async () => { if (!confirm('Delete this photo?')) return; await api('/api/photos/' + b.dataset.pdel, { method: 'DELETE' }); photos = photos.filter((x) => x.id !== Number(b.dataset.pdel)); draw(); onChange && onChange(photos); }));
  };
  draw();
}

// ---------------- Texting, activity logs, referral partners ----------------
const KIND_ICON = { call: '📞', text: '💬', email: '✉️', meeting: '🤝', other: '•', note: '📝', stage: '➜', estimate: '📄', system: '' };
const KIND_LABEL = { call: 'Call', text: 'Text', email: 'Email', meeting: 'Meeting', other: 'Other', note: 'Note', stage: 'Stage', estimate: 'Estimate', system: 'System' };
const ptype = (t) => (S.boot.partner_types || {})[t] || 'Other';
function e164(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d[0] === '1') return '+' + d;
  return d ? '+' + d : '';
}
// iMessage / SMS deep link. iPhone and Mac use the "&body=" form; it opens Messages with the text filled in. Nothing is sent automatically.
const smsHref = (phone, text) => `sms:${e164(phone)}&body=${encodeURIComponent(text || '')}`;
function staleLabel(p) {
  if (!p.last_connected_at) return 'Never connected';
  const d = p.days_since;
  return d === 0 ? 'Connected today' : d === 1 ? 'Connected yesterday' : `Last connected ${d} days ago`;
}
const nowLocalInput = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

async function msgContext({ clientId, partnerId, estimateId }) {
  const st = S.boot.settings;
  if (partnerId) {
    const d = await api('/api/partners/' + partnerId);
    const p = d.partner;
    return { who: p, kind: 'partner', ctx: { 'First Name': (p.name || '').split(/\s+/)[0], 'Company Name': st.company_name, 'Phone': st.company_phone, 'Email': st.company_email, 'My Name': st.owner_name, 'Review Link': st.review_link, 'Client Name': d.clients[0] ? d.clients[0].name : 'your client', 'Partner Company': p.company || '' } };
  }
  const cd = await api('/api/clients/' + clientId);
  const c = cd.client;
  let est = null;
  if (estimateId) est = (await api('/api/estimates/' + estimateId)).estimate;
  else if (cd.estimates[0]) est = (await api('/api/estimates/' + cd.estimates[0].id)).estimate;
  return { who: c, kind: 'client', est, ctx: { 'First Name': (c.name || '').split(/\s+/)[0], 'Company Name': st.company_name, 'Phone': st.company_phone, 'Email': st.company_email, 'My Name': st.owner_name, 'Review Link': st.review_link,
    'Estimate Link': est ? estLink(est.share_token) : '', 'Estimate Total': est ? money(est.total) : '', 'Project Title': est ? est.title : 'your painting project' } };
}
async function logActivity({ clientId, partnerId }, kind, text, extra = {}) {
  if (partnerId) return api(`/api/partners/${partnerId}/events`, { method: 'POST', body: { kind, body: text, ...extra } });
  return api(`/api/clients/${clientId}/events`, { method: 'POST', body: { kind, body: text, ...extra } });
}

/** Text composer for clients and partners: templates + AI, then Open In Messages (sms: link). Opening Messages logs a Text entry. */
async function textComposer({ clientId = null, partnerId = null, estimateId = null, templateKey = '', onDone }) {
  const M = await msgContext({ clientId, partnerId, estimateId });
  const who = M.who;
  const tpls = S.boot.templates.filter((t) => t.channel === 'text' && t.audience === M.kind);
  const m = modal(`<button class="x">×</button><h2>💬 Text ${h(who.name)}</h2>
    ${who.phone ? `<div class="small muted">To: ${h(who.phone)} <span class="muted">(${h(e164(who.phone))})</span></div>` : '<div class="sample">No phone number on file. Add one first, or copy the text.</div>'}
    <label>Template</label><select id="tpl"><option value="">Blank (write with AI)</option>${tpls.map((t) => `<option value="${t.key}" ${t.key === templateKey ? 'selected' : ''}>${h(t.name.replace(/^(Partner )?Text: /, ''))}</option>`).join('')}</select>
    <label>Message</label><textarea id="msg" style="min-height:120px"></textarea><div class="small muted" id="cnt"></div>
    <details style="margin-top:8px" ${templateKey ? '' : 'open'}><summary><b>✨ Write Text With AI</b> <span class="badge-ai">AI</span></summary>
      <label>What do you want to say? (optional)</label><input id="notes" placeholder="e.g. running 15 minutes late, can we start Thursday instead">
      <button class="btn sm" id="ai" style="margin-top:8px">✨ Write Text</button> <span class="small muted" id="aiS"></span></details>
    <div class="row" style="margin-top:16px"><span class="small muted">Opens your Messages app (iMessage on iPhone/Mac) with this text filled in. You press send.</span><span class="spacer"></span>
      <button class="btn" id="copy">Copy Text</button><a class="btn primary" id="open" href="#">Open In Messages</a></div>`);
  const cnt = () => { const n = $('#msg', m).value.length; $('#cnt', m).textContent = `${n} characters${n > 160 ? ' · long texts may split into several messages on Android' : ''}`; };
  const apply = () => { const t = tpls.find((x) => x.key === $('#tpl', m).value); $('#msg', m).value = t ? fillTemplate(t.body, M.ctx) : `Hi ${M.ctx['First Name']}, `; cnt(); };
  apply(); $('#tpl', m).onchange = apply; $('#msg', m).oninput = cnt;
  $('#ai', m).onclick = async () => {
    $('#aiS', m).textContent = 'Writing…'; $('#ai', m).disabled = true;
    try {
      const r = await api('/api/compose-text', { method: 'POST', body: { client_id: clientId, partner_id: partnerId, estimate_id: M.est && M.est.id, purpose: $('#tpl', m).value || 'general', notes: $('#notes', m).value, template: $('#msg', m).value } });
      $('#msg', m).value = r.text; cnt(); $('#aiS', m).textContent = 'Done. Edit anything you like.';
    } catch (e) { $('#aiS', m).textContent = e.message; }
    $('#ai', m).disabled = false;
  };
  const label = () => { const t = tpls.find((x) => x.key === $('#tpl', m).value); return t ? t.name.replace(/^(Partner )?Text: /, '') : 'Text'; };
  $('#copy', m).onclick = async () => {
    const text = $('#msg', m).value;
    try { await navigator.clipboard.writeText(text); } catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
    toast('Text copied'); 
  };
  $('#open', m).onclick = async (e) => {
    e.preventDefault();
    if (!who.phone) return toast('Add a phone number first');
    const text = $('#msg', m).value.trim();
    const href = smsHref(who.phone, text);
    await logActivity({ clientId, partnerId }, 'text', `Text opened in Messages (${label()}): ${text.slice(0, 300)}`, partnerId ? { auto: true } : {}).catch(() => {});
    window.__lastNav = href;
    window.location.href = href;
    closeModal(); toast('Opened in Messages · logged as a Text'); onDone && onDone();
  };
}

/** Manual activity log for clients and partners (Call/Text/Email/Meeting/Other + note + date). */
function logModal({ clientId = null, partnerId = null, kind = 'call', onDone }) {
  const kinds = ['call', 'text', 'email', 'meeting', 'other'];
  const m = modal(`<button class="x">×</button><h2>Log Activity</h2>
    <div class="kinds" id="kinds">${kinds.map((k) => `<button type="button" data-k="${k}" class="${k === kind ? 'on' : ''}">${KIND_ICON[k]} ${KIND_LABEL[k]}</button>`).join('')}</div>
    <label>When</label><input id="at" type="datetime-local" value="${nowLocalInput()}" max="${nowLocalInput()}">
    <label>Note</label><textarea id="nt" placeholder="e.g. Talked about the Oak St listing, she has two more coming in March"></textarea>
    <div class="row" style="margin-top:14px"><span class="spacer"></span><button class="btn" id="cancel">Cancel</button><button class="btn primary" id="sv">Save Entry</button></div>`);
  let k = kind; const at0 = $('#at', m).value;
  $$('#kinds button', m).forEach((b) => (b.onclick = () => { k = b.dataset.k; $$('#kinds button', m).forEach((x) => x.classList.toggle('on', x === b)); }));
  $('#cancel', m).onclick = closeModal;
  $('#sv', m).onclick = async () => {
    const v = $('#at', m).value; const at = v && v !== at0 ? new Date(v).toISOString() : null; // untouched default = now (server time, to the second)
    try { await logActivity({ clientId, partnerId }, k, $('#nt', m).value.trim(), at ? { at } : {}); closeModal(); toast(`${KIND_LABEL[k]} logged`); onDone && onDone(); } catch (e) { toast(e.message); }
  };
}

/** Partner email composer: copy or open in mail app; either one auto-logs an Email entry (Last Connected updates). */
async function partnerEmail({ partnerId, templateKey = 'partner_checkin', onDone }) {
  const M = await msgContext({ partnerId });
  const p = M.who, st = S.boot.settings;
  const tpls = S.boot.templates.filter((t) => (t.channel || 'email') === 'email' && t.audience === 'partner');
  const m = modal(`<button class="x">×</button><h2>Write Email to ${h(p.name)}</h2>
    ${p.email ? `<div class="small muted">To: ${h(p.email)}</div>` : '<div class="sample">No email on file. Add one on the partner card, or copy the text.</div>'}
    <label>Template</label><select id="tpl"><option value="partner_general">Blank (write with AI)</option>${tpls.map((t) => `<option value="${t.key}" ${t.key === templateKey ? 'selected' : ''}>${h(t.name.replace(/^Partner: /, ''))}</option>`).join('')}</select>
    <label>Subject</label><input id="subj"><label>Body</label><textarea id="bodyT" style="min-height:220px"></textarea>
    <details style="margin-top:10px"><summary><b>Draft With AI</b> <span class="badge-ai">AI</span></summary>
      <label>What do you want to say? (optional)</label><textarea id="notes" placeholder="e.g. congrats on closing the Elm St house, offer a pre-listing touch-up discount"></textarea>
      <button class="btn sm" id="ai" style="margin-top:8px">Draft With AI</button> <span class="small muted" id="aiS"></span></details>
    <div class="row" style="margin-top:16px"><span class="small muted">Nothing is sent automatically. Copy it or open it in your email app.</span><span class="spacer"></span>
      <button class="btn" id="copy">Copy Email</button><a class="btn primary" id="open" href="#">Open In Email App</a></div>`);
  const apply = () => { const t = tpls.find((x) => x.key === $('#tpl', m).value); $('#subj', m).value = t ? fillTemplate(t.subject, M.ctx) : ''; $('#bodyT', m).value = t ? fillTemplate(t.body, M.ctx) : `Hi ${M.ctx['First Name']},\n\n\n\nThank you,\n${st.owner_name || ''}\n${st.company_name || ''}`; };
  apply(); $('#tpl', m).onchange = apply;
  $('#ai', m).onclick = async () => {
    $('#aiS', m).textContent = 'Writing…'; $('#ai', m).disabled = true;
    try { const r = await api('/api/compose-email', { method: 'POST', body: { partner_id: p.id, purpose: $('#tpl', m).value, notes: $('#notes', m).value, template: $('#bodyT', m).value } }); $('#subj', m).value = r.subject || $('#subj', m).value; $('#bodyT', m).value = r.body; $('#aiS', m).textContent = 'Done. Edit anything you like.'; } catch (e) { $('#aiS', m).textContent = e.message; }
    $('#ai', m).disabled = false;
  };
  const used = (how) => logActivity({ partnerId: p.id }, 'email', `Email ${how}: ${$('#subj', m).value}`, { auto: true }).catch(() => {});
  $('#copy', m).onclick = async () => {
    const text = `Subject: ${$('#subj', m).value}\n\n${$('#bodyT', m).value}`;
    try { await navigator.clipboard.writeText(text); } catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
    await used('copied'); toast('Email copied · logged'); closeModal(); onDone && onDone();
  };
  $('#open', m).onclick = async (e) => {
    e.preventDefault();
    const href = `mailto:${encodeURIComponent(p.email || '')}?subject=${encodeURIComponent($('#subj', m).value)}&body=${encodeURIComponent($('#bodyT', m).value)}`;
    await used('opened in email app'); window.__lastNav = href; window.location.href = href; closeModal(); toast('Opened in email app · logged'); onDone && onDone();
  };
}

function partnerForm(p = {}) {
  const types = S.boot.partner_types || {};
  return `<div class="grid g2" style="gap:0 14px">
    <div><label>Name *</label><input name="name" value="${h(p.name)}" required></div>
    <div><label>Company</label><input name="company" value="${h(p.company)}" placeholder="Brokerage, management company…"></div>
    <div><label>Type</label><select name="type">${Object.entries(types).map(([k, l]) => `<option value="${k}" ${k === (p.type || 'realtor') ? 'selected' : ''}>${h(l)}</option>`).join('')}</select></div>
    <div><label>Phone</label><input name="phone" value="${h(p.phone)}"></div>
    <div><label>Email</label><input name="email" type="email" value="${h(p.email)}"></div><div></div></div>
    <label>Notes</label><textarea name="notes" placeholder="How you met, what kind of work they send, service areas">${h(p.notes)}</textarea>`;
}
function partnerModal(onSaved) {
  const m = modal(`<button class="x">×</button><h2>Add Referral Partner</h2>${partnerForm()}
    <div class="row" style="margin-top:16px"><span class="spacer"></span><button class="btn" id="cancel">Cancel</button><button class="btn primary" id="save">Save Partner</button></div>`);
  $('#cancel', m).onclick = closeModal;
  $('#save', m).onclick = async () => {
    const b = formData($('.box', m)); if (!b.name.trim()) return toast('Name is required');
    try { const r = await api('/api/partners', { method: 'POST', body: b }); closeModal(); await reloadBoot(); toast('Partner added'); onSaved ? onSaved(r.partner) : route(); } catch (e) { toast(e.message); }
  };
  $('input[name=name]', m).focus();
}

async function viewPartners(v) {
  const d = await api('/api/partners');
  const t = d.thresholds;
  let sort = viewPartners.sort || 'overdue';
  v.innerHTML = `<div class="head"><div><h1>Referral Partners</h1><p>Realtors, property managers, builders, designers and HOAs who send you work. <span class="dot green"></span> under ${t.green} days · <span class="dot yellow"></span> ${t.green}–${t.red} · <span class="dot red"></span> over ${t.red} (change in Admin)</p></div>
    <div class="row"><input id="ppq" placeholder="Search partners…" style="width:200px"><select id="ppt" style="width:auto"><option value="">All Types</option>${Object.entries(d.types).map(([k, l]) => `<option value="${k}">${h(l)}</option>`).join('')}</select>
    <select id="pps" style="width:auto"><option value="overdue">Most Overdue</option><option value="revenue">Most Revenue</option><option value="referrals">Most Referrals</option><option value="name">Name</option></select><button class="btn primary" id="addP">+ Add Partner</button></div></div>
    <div class="card"><table><thead><tr><th>Partner</th><th>Type</th><th>Last Connected</th><th class="num">Referrals</th><th class="num">Revenue</th><th></th></tr></thead><tbody id="ptb"></tbody></table></div>`;
  const draw = () => {
    const q = $('#ppq').value.toLowerCase(), ty = $('#ppt').value;
    let rows = d.partners.filter((p) => (!ty || p.type === ty) && (!q || [p.name, p.company, p.email, p.phone, p.notes, p.personal_notes].join(' ').toLowerCase().includes(q)));
    if (sort === 'revenue') rows = [...rows].sort((a, b) => b.referral_revenue - a.referral_revenue);
    else if (sort === 'referrals') rows = [...rows].sort((a, b) => b.referrals - a.referrals);
    else if (sort === 'name') rows = [...rows].sort((a, b) => a.name.localeCompare(b.name));
    $('#ptb').innerHTML = rows.map((p) => `<tr class="click" data-id="${p.id}"><td><b>${h(p.name)}</b>${p.company ? `<div class="small muted">${h(p.company)}</div>` : ''}${p.personal_notes ? `<div class="pnote" title="${h(p.personal_notes)}">${NOTE_ICON} ${h(firstLine(p.personal_notes, 50))}</div>` : ''}</td>
      <td><span class="pill ptype">${h(ptype(p.type))}</span></td>
      <td><span class="stale ${p.status}"><span class="dot ${p.status}"></span>${h(p.last_connected_at ? (p.days_since === 0 ? 'Today' : p.days_since + 'd ago') : 'Never')}</span>${p.last_connected_at ? `<div class="small muted">${fmtDate(p.last_connected_at)}</div>` : ''}</td>
      <td class="num"><b>${p.referrals}</b>${p.referrals_won ? `<div class="small muted">${p.referrals_won} won</div>` : ''}</td><td class="num"><b>${money(p.referral_revenue)}</b></td>
      <td class="num nowrap">${p.phone ? `<button class="btn sm" data-tx="${p.id}">💬 Text</button> ` : ''}<button class="btn sm" data-em="${p.id}">Email</button> <button class="btn sm" data-lg="${p.id}">Log</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No partners yet. Add the realtors, property managers and builders who send you work.</td></tr>';
    $$('#ptb tr.click').forEach((r) => (r.onclick = (e) => { if (!e.target.closest('button')) openPartner(r.dataset.id); }));
    $$('[data-tx]', v).forEach((b) => (b.onclick = () => textComposer({ partnerId: b.dataset.tx, onDone: route })));
    $$('[data-em]', v).forEach((b) => (b.onclick = () => partnerEmail({ partnerId: b.dataset.em, onDone: route })));
    $$('[data-lg]', v).forEach((b) => (b.onclick = () => logModal({ partnerId: b.dataset.lg, onDone: route })));
  };
  $('#pps').value = sort;
  $('#pps').onchange = (e) => { sort = viewPartners.sort = e.target.value; draw(); };
  $('#ppq').oninput = draw; $('#ppt').onchange = draw; draw();
  $('#addP').onclick = () => partnerModal(() => route());
}

async function openPartner(id) {
  const dr = $('#drawer');
  dr.classList.remove('hidden'); dr.innerHTML = '<div class="loading">Loading…</div>';
  const d = await api('/api/partners/' + id);
  const p = d.partner;
  const refresh = () => { openPartner(p.id); if ((location.hash || '').match(/#(partners|today)/)) route(); };
  dr.innerHTML = `<button class="x" id="dx">×</button>
    <h1>${h(p.name)}</h1><div class="row" style="margin-bottom:12px"><span class="pill ptype">${h(ptype(p.type))}</span>${p.company ? `<span class="small muted">${h(p.company)}</span>` : ''}<span class="stale ${p.status}"><span class="dot ${p.status}"></span>${h(staleLabel(p))}</span></div>
    <div class="row" style="margin-bottom:10px">
      <button class="btn primary sm" id="pLog">+ Log Activity</button>
      ${p.phone ? `<button class="btn sm" id="pText">💬 Text</button><a class="btn sm" href="tel:${h(e164(p.phone))}" id="pCall">Call</a>` : ''}
      <button class="btn sm" id="pEmail">Write Email</button>
    </div>
    <div class="grid g3 pstats"><div class="card stat s-potential"><div class="n">${p.referrals}</div><div class="l">Referrals</div></div><div class="card stat s-in_process"><div class="n">${p.referrals_won}</div><div class="l">Became Jobs</div></div><div class="card stat s-estimate_sent"><div class="n">${money(p.referral_revenue)}</div><div class="l">Referral Revenue</div></div></div>
    <div class="card pn-card" style="margin-top:14px"><div class="row"><h3 style="margin:0">${NOTE_ICON} Personal Notes</h3><span class="pill draft">Private</span><span class="spacer"></span><span class="small muted" id="pnS"></span><button class="btn sm dark" id="pnSave">Save</button></div>
      <p class="small muted" style="margin:4px 0 6px">Birthday, family, coffee order, favorite team. Saves automatically.</p>
      <textarea id="pn" placeholder="e.g. Oat latte. Daughter starts college in the fall. Big Packers fan.">${h(p.personal_notes || '')}</textarea></div>
    <div class="card" style="margin-top:14px"><h3>Activity</h3>
      <ul class="timeline">${d.events.map((e) => `<li>${KIND_ICON[e.kind] || ''} <b>${h(KIND_LABEL[e.kind] || e.kind)}</b>${e.body ? ' · ' + h(e.body) : ''}${e.source === 'auto' ? ' <span class="pill auto">auto</span>' : e.source === 'inbox' ? ' <span class="pill auto">inbox</span>' : ''}<div class="when">${fmtDT(e.occurred_at)}${e.kind !== 'system' ? ` · <a href="#" data-del="${e.id}" class="muted">remove</a>` : ''}</div></li>`).join('') || '<li class="muted">No activity yet.</li>'}</ul></div>
    <div class="card" style="margin-top:14px"><h3>Referred Clients</h3>${d.clients.length ? `<table><tbody>${d.clients.map((c) => `<tr class="click" data-cl="${c.id}"><td><b>${h(c.name)}</b><div class="small muted">Added ${fmtDate(c.created_at)}</div></td><td><span class="pill ${c.stage}">${h(stageLabel(c.stage))}</span></td><td class="num">${c.revenue ? money(c.revenue) : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table>` : '<div class="empty small">No referrals yet. Set “Referred By” on a client to credit this partner.</div>'}</div>
    <div class="card" style="margin-top:14px"><h3>Contact</h3><div id="pf">${partnerForm(p)}</div><div class="row" style="margin-top:10px"><button class="btn danger sm" id="pdel">Delete Partner</button><span class="spacer"></span><button class="btn dark sm" id="psave">Save Changes</button></div></div>`;
  $('#dx').onclick = closeDrawer;
  $('#pLog').onclick = () => logModal({ partnerId: p.id, onDone: refresh });
  if ($('#pText')) $('#pText').onclick = () => textComposer({ partnerId: p.id, onDone: refresh });
  if ($('#pCall')) $('#pCall').onclick = () => setTimeout(() => logModal({ partnerId: p.id, kind: 'call', onDone: refresh }), 300);
  $('#pEmail').onclick = () => partnerEmail({ partnerId: p.id, templateKey: p.referrals && !p.last_connected_at ? 'partner_thanks' : 'partner_checkin', onDone: refresh });
  $$('[data-del]', dr).forEach((a) => (a.onclick = async (e) => { e.preventDefault(); if (!confirm('Remove this activity entry?')) return; await api(`/api/partners/${p.id}/events/${a.dataset.del}`, { method: 'DELETE' }); refresh(); }));
  $$('[data-cl]', dr).forEach((r) => (r.onclick = () => openClient(r.dataset.cl)));
  $('#psave').onclick = async () => { try { await api('/api/partners/' + p.id, { method: 'PATCH', body: formData($('#pf')) }); await reloadBoot(); toast('Saved'); refresh(); } catch (e) { toast(e.message); } };
  $('#pdel').onclick = async () => { if (!confirm(`Delete ${p.name}? Their activity log is removed and referred clients are kept (just un-linked).`)) return; await api('/api/partners/' + p.id, { method: 'DELETE' }); await reloadBoot(); closeDrawer(); toast('Partner deleted'); route(); };
  let pnTimer = null, pnLast = p.personal_notes || '';
  const pnSave = async () => {
    clearTimeout(pnTimer); const val = $('#pn').value;
    if (val === pnLast) { $('#pnS').textContent = 'Saved'; return; }
    $('#pnS').textContent = 'Saving…';
    try { await api('/api/partners/' + p.id, { method: 'PATCH', body: { personal_notes: val } }); pnLast = val; $('#pnS').textContent = 'Saved ' + new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }) + ' CT'; } catch (e) { $('#pnS').textContent = e.message; }
  };
  $('#pn').oninput = () => { $('#pnS').textContent = 'Typing…'; clearTimeout(pnTimer); pnTimer = setTimeout(pnSave, 1200); };
  $('#pn').onblur = pnSave; $('#pnSave').onclick = pnSave;
}

// ---------------- Reports ----------------
const pct = (x) => (x == null ? '—' : Math.round(x * 100) + '%');
function ctToday() { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }); }
function rangeFor(k) {
  const t = ctToday(), [y, mo] = t.split('-').map(Number);
  const iso = (d) => d.toISOString().slice(0, 10);
  if (k === 'month') return { from: `${t.slice(0, 7)}-01`, to: t };
  if (k === '30d') { const d = new Date(t + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 29); return { from: iso(d), to: t }; }
  if (k === 'quarter') { const q = Math.floor((mo - 1) / 3) * 3 + 1; return { from: `${y}-${String(q).padStart(2, '0')}-01`, to: t }; }
  if (k === 'ytd') return { from: `${y}-01-01`, to: t };
  if (k === '12m') { const d = new Date(t + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 11); d.setUTCDate(1); return { from: iso(d), to: t }; }
  if (k === 'lastyear') return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
  return { from: '', to: t };
}
function trendChart(rows) {
  const W = 760, H = 240, pad = { l: 56, r: 10, t: 14, b: 34 };
  const max = Math.max(1, ...rows.map((r) => Math.max(r.sent_value, r.won_value)));
  const nice = (() => { const p = Math.pow(10, Math.floor(Math.log10(max))); const f = max / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; })();
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b, bw = iw / rows.length;
  const y = (v) => pad.t + ih - (v / nice) * ih;
  const ml = (m) => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }) + (m.endsWith('-01') || rows.length <= 12 ? '' : '');
  const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(nice * f)}" y2="${y(nice * f)}" stroke="#EADFD6"/><text x="${pad.l - 6}" y="${y(nice * f) + 4}" text-anchor="end" font-size="11" fill="#5A6B69">${nice * f >= 1000 ? '$' + Math.round(nice * f / 100) / 10 + 'k' : '$' + Math.round(nice * f)}</text>`).join('');
  const bars = rows.map((r, i) => { const x = pad.l + i * bw, w = Math.max(3, bw * 0.34);
    return `<g><title>${ml(r.month)} ${r.month.slice(0, 4)}: sent ${r.sent} (${money(r.sent_value)}), won ${r.won} (${money(r.won_value)})</title>
      <rect x="${x + bw * 0.14}" y="${y(r.sent_value)}" width="${w}" height="${pad.t + ih - y(r.sent_value)}" rx="3" fill="#E99B7A"/>
      <rect x="${x + bw * 0.14 + w + 2}" y="${y(r.won_value)}" width="${w}" height="${pad.t + ih - y(r.won_value)}" rx="3" fill="#0F5E57"/>
      <text x="${x + bw / 2}" y="${H - pad.b + 16}" text-anchor="middle" font-size="11" fill="#2F4A47">${ml(r.month)}</text>
      ${r.month.endsWith('-01') || i === 0 ? `<text x="${x + bw / 2}" y="${H - pad.b + 29}" text-anchor="middle" font-size="10" fill="#5A6B69">${r.month.slice(0, 4)}</text>` : ''}</g>`; }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Monthly estimates sent and won">${grid}${bars}</svg>
    <div class="legend"><span><i style="background:#E99B7A"></i> Sent ($)</span><span><i style="background:#0F5E57"></i> Won ($)</span></div>`;
}
async function viewReports(v) {
  const st = viewReports.st || (viewReports.st = { preset: 'ytd', ...rangeFor('ytd') });
  const qs = new URLSearchParams({ from: st.from || '', to: st.to || '' });
  const d = await api('/api/reports?' + qs);
  const T = d.totals;
  const presets = [['month', 'This Month'], ['30d', 'Last 30 Days'], ['quarter', 'This Quarter'], ['ytd', 'Year To Date'], ['12m', 'Last 12 Months'], ['lastyear', 'Last Year'], ['all', 'All Time']];
  const maxStage = Math.max(1, ...d.stages.map((s) => s.value));
  const maxSrc = Math.max(1, ...d.sources.map((s) => s.leads));
  v.innerHTML = `<div class="head"><div><h1>Reports</h1><p>${d.range.from ? `${fmtDate(d.range.from)} – ${fmtDate(d.range.to)}` : `All time through ${fmtDate(d.range.to)}`} · Central Time</p></div>
    <div class="row"><select id="rp" style="width:auto">${presets.map(([k, l]) => `<option value="${k}" ${st.preset === k ? 'selected' : ''}>${l}</option>`).join('')}<option value="custom" ${st.preset === 'custom' ? 'selected' : ''}>Custom…</option></select>
      <input type="date" id="rf" value="${h(st.from || '')}" style="width:auto"><span class="muted">to</span><input type="date" id="rt" value="${h(st.to || '')}" style="width:auto"><button class="btn" id="rgo">Apply</button></div></div>
  <div class="grid g4 rstats">
    <div class="card stat s-estimate_sent"><div class="n">${T.sent.count}</div><div class="l">Estimates Sent · ${money(T.sent.value)}</div></div>
    <div class="card stat s-in_process"><div class="n">${T.accepted.count}</div><div class="l">Accepted · ${money(T.accepted.value)}</div></div>
    <div class="card stat s-lost"><div class="n">${T.declined.count}</div><div class="l">Declined · ${money(T.declined.value)}</div></div>
    <div class="card stat s-past"><div class="n">${pct(T.close_rate_count)}</div><div class="l">Close Rate (count) · ${pct(T.close_rate_value)} by $</div></div>
  </div>
  <div class="grid g3 rstats" style="margin-top:12px">
    <div class="card stat s-potential"><div class="n">${T.avg_estimate == null ? '—' : money(T.avg_estimate)}</div><div class="l">Average Estimate Size</div></div>
    <div class="card stat s-potential"><div class="n">${T.avg_days_to_close == null ? '—' : T.avg_days_to_close + ' days'}</div><div class="l">Average Time To Close (sent → accepted)</div></div>
    <div class="card stat s-potential"><div class="n">${T.open_from_range}</div><div class="l">Still Open (sent in range, no decision yet)</div></div>
  </div>
  <p class="small muted" style="margin:6px 2px 0">Close rate = estimates sent in this range that were accepted, divided by all estimates sent in this range (by count, and by dollar value). Accepted and Declined count decisions made in the range.</p>
  <div class="card" style="margin-top:14px"><h2>Monthly Trend</h2>${trendChart(d.trend)}</div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h2>Pipeline Value By Stage</h2><p class="small muted" style="margin-top:-4px">Right now: each client's latest estimate, grouped by their stage.</p>
      ${d.stages.map((s) => `<div class="hbar"><div class="hl"><span class="pill ${s.key}">${h(s.label)}</span> <span class="small muted">${s.clients} client${s.clients === 1 ? '' : 's'}</span></div><div class="ht"><div class="hf s-${s.key}" style="width:${Math.max(1, (s.value / maxStage) * 100)}%"></div></div><b class="hv">${money(s.value)}</b></div>`).join('')}</div>
    <div class="card"><h2>Lead Sources</h2><p class="small muted" style="margin-top:-4px">New clients added in this range. Partner referrals are credited to the partner.</p>
      ${d.sources.length ? `<table><thead><tr><th>Source</th><th class="num">Leads</th><th class="num">Won</th><th class="num">Revenue</th></tr></thead><tbody>${d.sources.map((s) => `<tr><td>${s.partner ? '🤝 ' : ''}${h(s.source)}<div class="ht sm"><div class="hf src" style="width:${(s.leads / maxSrc) * 100}%"></div></div></td><td class="num">${s.leads}</td><td class="num">${s.won} <span class="small muted">${s.leads ? Math.round((s.won / s.leads) * 100) + '%' : ''}</span></td><td class="num"><b>${money(s.revenue)}</b></td></tr>`).join('')}</tbody></table>` : '<div class="empty small">No new clients in this range.</div>'}</div>
  </div>`;
  $('#rp').onchange = (e) => { const k = e.target.value; if (k === 'custom') { st.preset = 'custom'; return; } Object.assign(st, { preset: k }, rangeFor(k)); viewReports(v); };
  $('#rgo').onclick = () => { Object.assign(st, { preset: 'custom', from: $('#rf').value, to: $('#rt').value || ctToday() }); viewReports(v); };
}

// ---------------- Navigation (sidebar + mobile tab bar) ----------------
const ICONS = {
  today: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  pipeline: '<rect x="3.5" y="4" width="4.5" height="16" rx="1.2"/><rect x="9.8" y="4" width="4.5" height="10" rx="1.2"/><rect x="16" y="4" width="4.5" height="6.5" rx="1.2"/>',
  schedule: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  clients: '<circle cx="9" cy="8.5" r="3.3"/><path d="M3 19.5c.6-3.3 3-5 6-5s5.4 1.7 6 5"/><circle cx="17" cy="9.5" r="2.5"/><path d="M16.5 14.6c2.3.2 3.9 1.7 4.4 4.4"/>',
  estimates: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8h7M8.5 11.5h7M8.5 15h4.5"/>',
  invoices: '<path d="M7 3.5h8l4 4V20.5H7z"/><path d="M15 3.5V8h4.5"/><path d="M9.5 12h5M9.5 15.5h3"/><path d="M15.2 15.2v3.2M13.6 16.8h3.2"/>',
  nextdoor: '<path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z"/>',
  gmail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m4 7 8 6 8-6"/>',
  builders: '<path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/><path d="M4 12h16"/>',
  timeclock: '<circle cx="12" cy="13" r="7"/><path d="M12 10v4l2 2M9 3h6"/>',
  partners: '<path d="M7.5 12.5 4 9l4-4 3 2.5L14 5l6 6-3.5 3.5"/><path d="m9 14 2 2m1-3.5 2.5 2.5m-6.5.5 1.5 1.5c.8.8 2 .8 2.8 0l3.7-3.7"/>',
  reports: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
  traffic: '<path d="M3 17l5-5 4 4 8-8"/><path d="M15 8h5v5"/>',
  colors: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.6-1-2.6 0-.9.7-1.6 1.6-1.6h2.1a3.9 3.9 0 0 0 3.9-3.9C20.4 6.8 16.6 3.5 12 3.5z"/><circle cx="7.8" cy="11" r="1.2"/><circle cx="10.5" cy="7.5" r="1.2"/><circle cx="15" cy="7.8" r="1.2"/>',
  admin: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  more: '<circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/>',
};
const icon = (k, w = 20) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k] || ''}</svg>`;
const NAV = [['today', 'Today'], ['pipeline', 'Pipeline'], ['schedule', 'Schedule'], ['clients', 'Clients'], ['estimates', 'Estimates'], ['invoices', 'Invoices'], ['nextdoor', 'Leads'], ['builders', 'Builders'], ['timeclock', 'Time clock'], ['gmail', 'Gmail'], ['sep'], ['partners', 'Partners'], ['reports', 'Reports'], ['traffic', 'Website Traffic'], ['colors', 'Colors'], ['admin', 'Admin']];
const TABS = ['today', 'pipeline', 'schedule', 'clients', 'estimates', 'invoices'];
function drawNav(active) {
  $('#nav').innerHTML = NAV.map(([k, l]) => (k === 'sep' ? '<div class="sep"></div>' : `<a href="#${k}" data-tab="${k}" class="${k === active ? 'active' : ''}">${icon(k)}<span>${l}</span></a>`)).join('');
  const more = !TABS.includes(active);
  $('#tabbar').innerHTML = TABS.map((k) => `<a href="#${k}" class="${k === active ? 'active' : ''}">${icon(k, 21)}<span>${NAV.find((n) => n[0] === k)[1]}</span></a>`).join('') + `<a href="#" id="moreTab" class="${more ? 'active' : ''}">${icon('more', 21)}<span>More</span></a>`;
  $('#moreTab').onclick = (e) => { e.preventDefault(); const m = modal(`<button class="x">×</button><h2>More</h2><div class="mini-list">${NAV.filter(([k]) => k !== 'sep' && !TABS.includes(k)).map(([k, l]) => `<a class="it" href="#${k}" style="text-decoration:none;color:var(--ink);font-weight:600">${icon(k)} ${l}</a>`).join('')}<a class="it" href="#estimate/new" style="text-decoration:none;color:var(--gold-dd);font-weight:600">＋ New estimate</a><a class="it" href="#invoice/new" style="text-decoration:none;color:var(--gold-dd);font-weight:600">＋ New invoice</a></div>`); $$('a', m).forEach((a) => a.addEventListener('click', closeModal)); };
}
const emptyState = (ic, title, text, btn = '') => `<div class="empty-state"><div class="ei">${icon(ic, 22)}</div><b>${title}</b><p>${text}</p>${btn}</div>`;
const SEARCH_ICON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4" stroke-linecap="round"/></svg>';

// ---------------- Paint colors: catalog, chips, picker ----------------
let COLORS = null;
async function loadColors() {
  if (COLORS) return COLORS;
  const d = await api('/api/colors');
  COLORS = d.colors.map((a) => Object.fromEntries(d.fields.map((f, i) => [f, a[i]])));
  COLORS.byNum = new Map(COLORS.map((c) => [c.number, c]));
  return COLORS;
}
const FAMILY_HEX = { White: '#F1EFE8', Neutral: '#C9BBA6', Red: '#B4534A', Orange: '#D98A4E', Yellow: '#E2C35A', Green: '#7FA07A', Blue: '#5E86A8', Purple: '#8A73A0', Archived: '#9AA3A6' };
const hexOf = (c) => '#' + String(c.hex || 'DDDDDD').replace('#', '');
const chipHtml = (c) => `<span class="chip" title="${h([c.code, c.name, c.sheen].filter(Boolean).join(' · '))}"><span class="sw" style="background:${h(hexOf(c))}"></span>${c.code ? `<span class="cd">${h(c.code)}</span>` : ''}<b>${h(c.name || 'Custom color')}</b>${c.sheen ? `<span class="sh">${h(c.sheen)}</span>` : ''}${c.gallons ? `<span class="sh">· ${h(c.gallons)} gal</span>` : ''}</span>`;
/** Searchable picker (SW number or name, filter by family). Resolves to a catalog color or null. */
async function colorPicker({ title = 'Pick a Sherwin-Williams color', browse = false } = {}) {
  const all = await loadColors();
  return new Promise((resolve) => {
    let fam = '', q = '', showArch = false, done = false;
    const m = modal(`<button class="x">×</button><h2>${h(title)}</h2>
      <div class="row"><div class="search" style="flex:1">${SEARCH_ICON}<input id="cpq" placeholder="Search by SW number or name, e.g. 6204 or Sea Salt" autocomplete="off"></div><label class="chk" style="margin:0"><input type="checkbox" id="cpa"> Include archived</label></div>
      <div class="fam" id="cpf"><button data-f="" class="on">All</button>${Object.keys(FAMILY_HEX).filter((f) => f !== 'Archived').map((f) => `<button data-f="${f}"><i style="background:${FAMILY_HEX[f]}"></i>${f}</button>`).join('')}</div>
      <div class="small muted" id="cpn"></div><div class="cp-grid" id="cpg"></div>
      <p class="small muted" style="margin:10px 0 0">${all.length.toLocaleString()} Sherwin-Williams colors. Swatches are screen approximations; confirm with a physical chip.</p>`);
    $('.box', m).classList.add('wide');
    const finish = (v) => { if (done) return; done = true; closeModal(); resolve(v); };
    $('.x', m).onclick = () => finish(null); m.onclick = (e) => { if (e.target === m) finish(null); };
    const draw = () => {
      const qq = q.trim().toLowerCase().replace(/^sw\s*/, ''), qn = qq.replace(/\s+/g, '');
      let list = all.filter((c) => (showArch || !c.archived) && (!fam || c.family === fam));
      if (qq) list = list.filter((c) => c.number.toLowerCase().slice(2).startsWith(qn) || c.name.toLowerCase().includes(qq));
      if (qq && /^\d+$/.test(qn)) list.sort((a, b) => (a.number.slice(2) === qn ? -1 : b.number.slice(2) === qn ? 1 : 0));
      $('#cpn', m).textContent = `${list.length.toLocaleString()} match${list.length === 1 ? '' : 'es'}${list.length > 240 ? ' · showing the first 240, keep typing to narrow' : ''}`;
      $('#cpg', m).innerHTML = list.slice(0, 240).map((c) => `<button class="cp" data-n="${c.number}" title="${h(c.code + ' ' + c.name)}${c.lrv != null ? ' · LRV ' + Math.round(c.lrv) : ''}"><div class="cs" style="background:${hexOf(c)}"></div><div class="ct"><b>${h(c.name)}</b><span>${h(c.code)}${c.lrv != null ? ' · LRV ' + Math.round(c.lrv) : ''}${c.archived ? ' · archived' : ''}</span></div></button>`).join('') || '<div class="empty" style="grid-column:1/-1">No colors match.</div>';
      $$('.cp', m).forEach((b) => (b.onclick = () => { const c = all.byNum.get(b.dataset.n); if (browse) colorDetail(c); else finish(c); }));
    };
    $('#cpq', m).oninput = (e) => { q = e.target.value; draw(); };
    $('#cpa', m).onchange = (e) => { showArch = e.target.checked; draw(); };
    $$('#cpf button', m).forEach((b) => (b.onclick = () => { fam = b.dataset.f; $$('#cpf button', m).forEach((x) => x.classList.toggle('on', x === b)); draw(); }));
    draw(); $('#cpq', m).focus();
  });
}
function colorDetail(c) {
  toast(`${c.code} ${c.name} · #${c.hex}${c.lrv != null ? ' · LRV ' + Math.round(c.lrv) : ''}`);
}
async function viewColors(v) {
  const all = await loadColors();
  v.innerHTML = `<div class="head"><div><p class="eyebrow">Sherwin-Williams</p><h1>Colors</h1><p>${all.filter((c) => !c.archived).length.toLocaleString()} current colors plus ${all.filter((c) => c.archived).length} archived. Search by number or name.</p></div></div><div class="card" id="cbx"></div>`;
  // Reuse the picker UI inline
  let fam = '', q = '';
  const box = $('#cbx');
  box.innerHTML = `<div class="row"><div class="search" style="flex:1">${SEARCH_ICON}<input id="cbq" placeholder="Search by SW number or name"></div></div><div class="fam" id="cbf"><button data-f="" class="on">All</button>${Object.keys(FAMILY_HEX).map((f) => `<button data-f="${f}"><i style="background:${FAMILY_HEX[f]}"></i>${f}</button>`).join('')}</div><div class="small muted" id="cbn"></div><div class="cp-grid" id="cbg" style="max-height:none"></div>`;
  const draw = () => {
    const qq = q.trim().toLowerCase().replace(/^sw\s*/, ''), qn = qq.replace(/\s+/g, '');
    let list = all.filter((c) => (fam === 'Archived' ? c.archived : !c.archived && (!fam || c.family === fam)));
    if (qq) list = list.filter((c) => c.number.toLowerCase().slice(2).startsWith(qn) || c.name.toLowerCase().includes(qq));
    $('#cbn').textContent = `${list.length.toLocaleString()} colors${list.length > 300 ? ' · showing 300' : ''}`;
    $('#cbg').innerHTML = list.slice(0, 300).map((c) => `<div class="cp" title="#${c.hex}"><div class="cs" style="background:${hexOf(c)}"></div><div class="ct"><b>${h(c.name)}</b><span>${h(c.code)} · #${h(c.hex)}${c.lrv != null ? ' · LRV ' + Math.round(c.lrv) : ''}</span></div></div>`).join('');
  };
  $('#cbq').oninput = (e) => { q = e.target.value; draw(); };
  $$('#cbf button').forEach((b) => (b.onclick = () => { fam = b.dataset.f; $$('#cbf button').forEach((x) => x.classList.toggle('on', x === b)); draw(); }));
  draw();
}
/** Structured paint colors editor (brand, code, name, sheen, gallons, area). Saves immediately; works on sent estimates too. */
function paintColorsEditor(el, E, onSaved) {
  let list = (E.paint_colors || []).map((c) => ({ ...c }));
  const sheens = S.boot.sheens || ['Flat', 'Matte', 'Eggshell', 'Satin', 'Semi-Gloss', 'Gloss'];
  const save = async () => { try { const r = await api(`/api/estimates/${E.id}/paint-colors`, { method: 'PUT', body: { colors: list.map((c) => ({ brand: c.brand || 'Sherwin-Williams', number: c.color_number || c.number, name: c.name, hex: c.hex, sheen: c.sheen, gallons: c.gallons, area: c.area, product: c.product })) } }); list = r.colors.map((c) => ({ ...c })); E.paint_colors = r.colors; $('#pcS', el).textContent = 'Saved'; onSaved && onSaved(r.colors); } catch (e) { toast(e.message); } };
  const draw = () => {
    el.innerHTML = `<div class="card-h"><h2>🎨 Paint Colors</h2><span class="small muted" id="pcS"></span></div>
      <p class="small muted" style="margin:0 0 6px">Used for the Today “Paint to pick up” list, crew sheets and repeat jobs. Internal only.</p>
      ${list.map((c, i) => `<div class="pc-row" data-i="${i}">${chipHtml({ ...c, gallons: null })}
        <select class="pcs"><option value="">Sheen…</option>${sheens.map((s) => `<option ${c.sheen === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <input class="pcg" type="number" step="0.25" min="0" placeholder="Gal" value="${h(c.gallons ?? '')}">
        <input class="pca" placeholder="Where (walls, trim…)" value="${h(c.area || '')}">
        <button class="btn sm danger pcx" title="Remove">×</button></div>`).join('') || '<div class="empty small">No colors yet.</div>'}
      <div class="row" style="margin-top:10px"><button class="btn sm dark" id="pcAdd">＋ Add Sherwin-Williams color</button><button class="btn sm" id="pcCustom">＋ Custom / other brand</button></div>`;
    $('#pcAdd', el).onclick = async () => { const c = await colorPicker(); if (!c) return; list.push({ brand: 'Sherwin-Williams', color_number: c.number, code: c.code, name: c.name, hex: c.hex, sheen: /trim|door/i.test('') ? 'Semi-Gloss' : 'Eggshell' }); draw(); save(); };
    $('#pcCustom', el).onclick = () => {
      const m = modal(`<button class="x">×</button><h2>Custom Color</h2><div class="grid g2" style="gap:0 12px"><div><label>Brand</label><input name="brand" placeholder="Benjamin Moore, Behr…"></div><div><label>Code</label><input name="number" placeholder="e.g. HC-172"></div><div><label>Name</label><input name="name"></div><div><label>Hex (optional)</label><input name="hex" placeholder="#C3D6E6"></div></div><div class="row" style="margin-top:14px"><span class="spacer"></span><button class="btn primary" id="ok">Add Color</button></div>`);
      $('#ok', m).onclick = () => { const b = formData($('.box', m)); if (!b.name.trim()) return toast('Name is required'); list.push({ brand: b.brand || 'Other', color_number: b.number || null, code: b.number || null, name: b.name, hex: (b.hex || '').replace('#', '') || null }); closeModal(); draw(); save(); };
    };
    $$('.pc-row', el).forEach((r) => {
      const i = Number(r.dataset.i);
      $('.pcs', r).onchange = (e) => { list[i].sheen = e.target.value; save(); };
      $('.pcg', r).onchange = (e) => { list[i].gallons = e.target.value; save(); };
      $('.pca', r).onchange = (e) => { list[i].area = e.target.value; save(); };
      $('.pcx', r).onclick = () => { list.splice(i, 1); draw(); save(); };
      $('.chip', r).onclick = async () => { const c = await colorPicker({ title: 'Change color' }); if (!c) return; Object.assign(list[i], { brand: 'Sherwin-Williams', color_number: c.number, code: c.code, name: c.name, hex: c.hex }); draw(); save(); };
    });
  };
  draw();
}

// ---------------- Today dashboard ----------------
const ageClass = (d) => (d >= 7 ? 'age2' : d >= 4 ? 'age1' : 'age0');
const ageLabel = (d) => (d === 0 ? 'Today' : d === 1 ? '1 day ago' : `${d} days ago`);
async function viewToday(v) {
  const [D, d] = await Promise.all([api('/api/today/dashboard'), api('/api/today')]);
  const K = D.kpis;
  const dateLbl = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Chicago' });
  const segs = (j) => Array.from({ length: Math.min(j.total, 14) }, (_, i) => `<i class="${i + 1 < j.day ? 'done' : i + 1 === j.day ? 'now' : ''}"></i>`).join('');
  const stPill = (s) => `<span class="pill ${s === 'Wraps today' ? 'warn' : s === 'Started' ? 'potential' : 'ok'}">${h(s)}</span>`;
  const pmax = Math.max(1, ...D.pipeline.map((p) => p.value));
  const W = D.weather; const wmax = Math.max(W.threshold + 10, ...W.days.map((x) => x.high)), wmin = Math.min(W.threshold - 20, ...W.days.map((x) => x.high)) - 5;
  const wy = (t) => Math.max(6, ((t - wmin) / (wmax - wmin)) * 100);
  const pickDone = JSON.parse(localStorage.getItem('pb_pick') || '{}');
  const others = d.followups.filter((f) => !String(f.key).startsWith('followup_') && !String(f.key).startsWith('viewed:'));
  v.innerHTML = `
  <div class="head"><div><p class="eyebrow">${h(dateLbl)}</p><h1>Today</h1><p>${brandify(D.summary)}</p></div>
    <div class="row"><div class="search">${SEARCH_ICON}<input id="tq" placeholder="Search clients or addresses"></div><button class="btn dark" id="logLead">＋ Log a lead</button></div></div>
  <div class="card kpis">
    <div class="kpi"><div class="k">Open Pipeline</div><div class="v">${money0(K.open_pipeline.value)}</div><div class="s">${K.open_pipeline.jobs} job${K.open_pipeline.jobs === 1 ? '' : 's'}${K.open_pipeline.stages ? ` across ${K.open_pipeline.stages} stage${K.open_pipeline.stages === 1 ? '' : 's'}` : ''}</div></div>
    <div class="kpi"><div class="k">Booked In ${h(K.booked_month.month_label)}</div><div class="v">${money0(K.booked_month.value)}</div>${K.booked_month.goal ? `<div class="bar"><i style="width:${Math.round(K.booked_month.pct * 100)}%"></i></div><div class="s">${Math.round(K.booked_month.pct * 100)}% of the ${money0(K.booked_month.goal)} goal</div>` : `<div class="s">${K.booked_month.count} job${K.booked_month.count === 1 ? '' : 's'} · <a href="#admin" id="setGoal">set a monthly goal</a></div>`}</div>
    <div class="kpi"><div class="k">Estimates Out</div><div class="v">${K.estimates_out.count}</div><div class="s">${K.estimates_out.count ? `${money0(K.estimates_out.value)} total, oldest sent ${ageLabel(K.estimates_out.oldest_days).toLowerCase()}` : 'Nothing waiting on a reply'}</div></div>
    <a class="kpi" href="#invoices"><div class="k">Invoices Out</div><div class="v">${(K.invoices_out || { count: 0 }).count}</div><div class="s">${(K.invoices_out && K.invoices_out.count) ? `${formatCents(K.invoices_out.balance_cents)} balance due` : 'No issued balance outstanding'}</div></a>
  </div>
  ${outreachCardHtml(D.outreach, h)}
  <div class="today-grid"><div class="stack">
    <div class="card"><div class="card-h"><h2>On site today</h2><div class="legend2"><span><i style="background:var(--teal)"></i>Done</span><span><i style="background:var(--gold)"></i>Today</span><span><i style="background:var(--line)"></i>Ahead</span></div></div>
      ${D.on_site.length ? D.on_site.map((j) => `<div class="site">
        <div class="crew"><b>${h(j.crew ? j.crew.name : 'No crew')}</b><span>${h(j.crew ? j.crew.lead || '' : 'Assign in Schedule')}</span></div>
        <div class="job"><a href="#" data-sev="${j.id}" style="color:inherit;text-decoration:none"><b>${h(j.client_name || j.title)}</b></a><span class="town">${h(j.town)}</span><p>${h(j.description || j.title)}</p><div>${j.colors.map(chipHtml).join('')}</div></div>
        <div class="prog"><div class="row"><b>Day ${j.day} of ${j.total}</b>${stPill(j.status)}</div><div class="segs">${segs(j)}</div>${j.note ? `<div class="note">${h(j.note)}</div>` : ''}</div></div>`).join('')
        : emptyState('schedule', 'No jobs on site today', 'Scheduled jobs show up here with their crew, colors and progress.', '<a class="btn sm" href="#schedule">Open schedule</a>')}
      ${D.other_today.length ? `<div style="border-top:1px solid var(--line2);padding-top:10px;margin-top:4px">${D.other_today.map((e) => `<div class="row small" style="padding:3px 0"><span class="ev ${e.type}" data-sev="${e.id}" style="display:inline-block;margin:0">${h(e.start_time ? fmtTime(e.start_time) + ' · ' : '')}${h(e.type_label)}</span><b>${h(e.client_name || e.title)}</b><span class="muted">${h(e.location || '')}</span></div>`).join('')}</div>` : ''}
    </div>
    <div class="card"><div class="card-h"><h2>Waiting on a reply</h2>${D.waiting.length ? `<a class="lnk" href="#estimates">All ${D.waiting.length} estimate${D.waiting.length === 1 ? '' : 's'}</a>` : ''}</div>
      ${D.waiting.length ? `<table class="wtab"><thead><tr><th>Client and job</th><th class="num">Amount</th><th>Sent</th><th></th></tr></thead><tbody>${D.waiting.slice(0, 8).map((w, i) => `<tr><td><a href="#estimate/${w.id}" style="color:inherit;text-decoration:none"><b>${h(w.client_name)}</b></a><div class="small muted">${h(w.summary || w.title || '')}${w.view_count ? ' · 👀 viewed' : ''}</div></td><td class="num"><b>${money0(w.total)}</b></td><td><span class="pill ${ageClass(w.days)}">${h(ageLabel(w.days))}</span></td><td class="num"><button class="btn sm soft" data-fu="${i}">Follow up</button></td></tr>`).join('')}</tbody></table>`
        : emptyState('estimates', 'No estimates waiting', 'Sent estimates appear here until the client accepts or declines.', '<a class="btn sm" href="#estimate/new">New estimate</a>')}
    </div>
    ${others.length || d.todos.length || (d.partners_due || []).length ? `<div class="grid g2">
      <div class="card"><div class="card-h"><h2>Reminders</h2><button class="btn sm" id="addTodo">＋ To-do</button></div><div class="mini-list">
        ${others.map((f, i) => `<div class="it"><div style="flex:1"><b>${h(f.label)}</b><div class="small muted">${h(f.client_name)} · ${h(f.detail || '')}</div></div>${f.template === 'project_scheduled' && !f.job_scheduled ? `<button class="btn sm" data-sched="${i}">Schedule</button>` : ''}<button class="btn sm primary" data-ofu="${i}">Email</button><button class="btn sm" data-odis="${i}">Done</button></div>`).join('')}
        ${d.todos.map((t) => `<div class="it"><label class="chk" style="flex:1;margin:0"><input type="checkbox" data-done="${t.id}"> ${h(t.title)}</label><span class="small muted">${t.due_date ? fmtDate(t.due_date) : ''}</span></div>`).join('')}
        ${!others.length && !d.todos.length ? '<div class="empty small">All caught up.</div>' : ''}</div></div>
      <div class="card"><div class="card-h"><h2>Partners to reach out to</h2><a class="lnk" href="#partners">All partners</a></div><div class="mini-list">
        ${(d.partners_due || []).map((p) => `<div class="it"><span class="dot ${p.status}"></span><div style="flex:1"><a href="#" data-partner="${p.id}" style="color:inherit;text-decoration:none"><b>${h(p.name)}</b></a><div class="small muted">${h([ptype(p.type), p.company].filter(Boolean).join(' · '))} · ${h(staleLabel(p))}</div></div>${p.phone ? `<button class="btn sm" data-ptext="${p.id}">Text</button>` : ''}<button class="btn sm" data-plog="${p.id}">Log</button></div>`).join('') || '<div class="empty small">Everyone is up to date.</div>'}</div></div>
    </div>` : `<div class="card"><div class="card-h"><h2>Reminders</h2><button class="btn sm" id="addTodo">＋ To-do</button></div><div class="empty small">All caught up. Follow-ups, to-dos and partner check-ins appear here.</div></div>`}
  </div>
  <div class="stack">
    <div class="card"><div class="card-h"><h2>Pipeline</h2><a class="lnk" href="#pipeline">Open board →</a></div>
      ${D.pipeline.map((p) => `<div class="pipe-row"><div class="row"><span>${h(p.label)} <em>· ${p.count} ${p.count === 1 ? 'client' : 'clients'}</em></span><b>${money0(p.value)}</b></div><div class="ht"><div class="hf s-${p.key}" style="width:${p.value ? Math.max(3, (p.value / pmax) * 100) : 0}%"></div></div></div>`).join('')}</div>
    <div class="card"><h2>Exterior window</h2>
      ${W.days.length ? `<p class="small" style="margin:0;color:var(--ink2)">Exterior work needs ${W.threshold}°F and up. ${h(W.summary)}</p>
        <div class="wx"><div class="th" style="bottom:calc(${wy(W.threshold)}% * .82 + 22px)"><span>${W.threshold}°F</span></div>${W.days.map((x) => `<div class="d ${x.good ? 'good' : ''}" title="${h(x.long)}: high ${x.high}°F, low ${x.low}°F${x.rain != null ? ', ' + x.rain + '% rain' : ''}"><i style="height:${wy(x.high) * 0.82}%"></i></div>`).join('')}</div>
        <div class="wxl">${W.days.map((x) => `<div><b>${h(x.dow)}</b><span>${x.high}°${x.rain != null && x.rain >= 50 ? ' · ☂' : ''}</span></div>`).join('')}</div>
        <p class="small muted" style="margin:8px 0 0">${h(W.place || '')} · Open-Meteo forecast${W.error ? ' · ' + h(W.error) : ''}</p>` : `<div class="empty small">${h(W.error || 'Forecast unavailable.')}</div>`}</div>
    <div class="card"><div class="card-h"><h2>Paint to pick up</h2><span class="small muted">For tomorrow</span></div>
      ${D.paint_pickup.length ? D.paint_pickup.map((p) => `<label class="pick ${pickDone[p.key] ? 'done' : ''}" style="margin:0;font-weight:400"><input type="checkbox" data-pick="${h(p.key)}" ${pickDone[p.key] ? 'checked' : ''}><span class="sw" style="background:${h(hexOf(p))}"></span><span><b>${p.gallons ? h(p.gallons) + ' gal ' : ''}${h(p.name || 'Custom color')}</b><div class="cd">${h([p.code, p.sheen, p.job].filter(Boolean).join(' · '))}</div></span></label>`).join('')
        : emptyState('colors', 'Nothing to pick up', 'Colors and gallons from tomorrow’s scheduled jobs land here as a checklist.')}</div>
  </div></div>`;
  $('#tq').onkeydown = (e) => { if (e.key === 'Enter') { S.clientQuery = e.target.value; location.hash = '#clients'; } };
  $('#logLead').onclick = () => clientModal({ stage: 'potential', onSaved: route });
  if ($('#setGoal')) $('#setGoal').onclick = () => { viewAdmin.tab = 'settings'; };
  if ($('#addTodo')) $('#addTodo').onclick = () => todoModal();
  $$('[data-fu]', v).forEach((b) => (b.onclick = () => { const w = D.waiting[b.dataset.fu]; followUpChooser(w); }));
  $$('[data-ofu]', v).forEach((b) => (b.onclick = () => { const f = others[b.dataset.ofu]; composer({ clientId: f.client_id, estimateId: f.estimate_id, templateKey: f.template, followKey: f.key, onDone: route }); }));
  $$('[data-odis]', v).forEach((b) => (b.onclick = async () => { const f = others[b.dataset.odis]; await api(`/api/clients/${f.client_id}/events`, { method: 'POST', body: { kind: 'system', key: f.key, body: `${f.label} marked done` } }); toast('Marked done'); route(); }));
  $$('[data-sched]', v).forEach((b) => (b.onclick = () => { const f = others[b.dataset.sched]; eventModal({ defaults: { type: 'job', client_id: f.client_id, estimate_id: f.estimate_id, title: f.title || 'Painting job' }, onSaved: route }); }));
  $$('[data-done]', v).forEach((c) => (c.onchange = async () => { await api('/api/todos/' + c.dataset.done, { method: 'PATCH', body: { done: true } }); toast('To-do done'); route(); }));
  $$('[data-partner]', v).forEach((a) => (a.onclick = (e) => { e.preventDefault(); openPartner(a.dataset.partner); }));
  $$('[data-ptext]', v).forEach((b) => (b.onclick = () => textComposer({ partnerId: b.dataset.ptext, onDone: route })));
  $$('[data-plog]', v).forEach((b) => (b.onclick = () => logModal({ partnerId: b.dataset.plog, onDone: route })));
  $$('[data-sev]', v).forEach((a) => (a.onclick = async (e) => { e.preventDefault(); const r = await api('/api/schedule?from=' + D.today + '&to=' + D.today); const ev = r.events.find((x) => x.id === Number(a.dataset.sev)); if (ev) eventModal({ event: ev, onSaved: route }); }));
  $$('[data-pick]', v).forEach((c) => (c.onchange = () => { const s = JSON.parse(localStorage.getItem('pb_pick') || '{}'); if (c.checked) s[c.dataset.pick] = 1; else delete s[c.dataset.pick]; localStorage.setItem('pb_pick', JSON.stringify(s)); c.closest('.pick').classList.toggle('done', c.checked); }));
}
const money0 = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
const fmtTime = (t) => { if (!t) return ''; const [hh, mm] = t.split(':').map(Number); return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`; };
function followUpChooser(w) {
  const m = modal(`<button class="x">×</button><h2>Follow up with ${h(w.client_name)}</h2><p class="muted" style="margin-top:-4px">${h(w.title || '')} · ${money(w.total)} · sent ${h(ageLabel(w.days).toLowerCase())}</p>
    <div class="row" style="margin-top:12px"><button class="btn primary" id="fuE">✉️ Follow-up email</button><button class="btn" id="fuT">💬 Follow-up text</button><a class="btn" href="#estimate/${w.id}" id="fuO">Open estimate</a></div>`);
  $('#fuE', m).onclick = () => { closeModal(); composer({ clientId: w.client_id, estimateId: w.id, templateKey: w.days >= 7 ? 'followup_7' : 'followup_3', followKey: `${w.days >= 7 ? 'followup_7' : 'followup_3'}:${w.id}`, onDone: route }); };
  $('#fuT', m).onclick = () => { closeModal(); textComposer({ clientId: w.client_id, estimateId: w.id, templateKey: 'text_followup', onDone: route }); };
  $('#fuO', m).onclick = closeModal;
}

// ---------------- Schedule ----------------
const ETYPES = { estimate_appt: 'Estimate Appointment', job: 'Job', followup: 'Follow-Up', other: 'Other' };
const isoDay = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const x = new Date(s + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return isoDay(x); };
async function viewSchedule(v) {
  const st = viewSchedule.st || (viewSchedule.st = { mode: innerWidth < 820 ? 'week' : 'month', anchor: ctToday() });
  const a = new Date(st.anchor + 'T12:00:00Z');
  let from, to, title;
  if (st.mode === 'month') {
    const first = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1, 12));
    from = addDays(isoDay(first), -first.getUTCDay());
    const last = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 0, 12));
    to = addDays(isoDay(last), 6 - last.getUTCDay());
    title = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  } else {
    from = addDays(st.anchor, -a.getUTCDay()); to = addDays(from, 6);
    title = `Week of ${new Date(from + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}`;
  }
  const d = await api(`/api/schedule?from=${from}&to=${to}`);
  const today = ctToday(), curMonth = st.anchor.slice(0, 7);
  const days = []; for (let x = from; x <= to; x = addDays(x, 1)) days.push(x);
  const on = (day) => d.events.filter((e) => e.start_date <= day && e.end_date >= day);
  const evHtml = (e, day) => { const multi = e.start_date !== e.end_date; const n = multi ? Math.round((new Date(day + 'T12:00:00Z') - new Date(e.start_date + 'T12:00:00Z')) / 86400000) + 1 : 0; const tot = multi ? Math.round((new Date(e.end_date + 'T12:00:00Z') - new Date(e.start_date + 'T12:00:00Z')) / 86400000) + 1 : 0;
    return `<a class="ev ${e.type} ${e.done ? 'done' : ''}" data-ev="${e.id}" title="${h(e.type_label)}: ${h(e.title)}${e.client_name ? ' · ' + h(e.client_name) : ''}">${e.start_time && day === e.start_date ? fmtTime(e.start_time) + ' ' : ''}${h(e.client_name || e.title)}${multi ? ` <span class="muted">${n}/${tot}</span>` : ''}${e.crew_name ? ` · ${h(e.crew_name)}` : ''}</a>`; };
  v.innerHTML = `<div class="head"><div><p class="eyebrow">Schedule</p><h1>${h(title)}</h1><p>Estimate appointments, jobs and follow-ups. <span class="ev estimate_appt" style="display:inline;margin:0 4px">Appointment</span><span class="ev job" style="display:inline;margin:0 4px">Job</span><span class="ev followup" style="display:inline;margin:0 4px">Follow-up</span></p></div>
    <div class="row"><div class="tabs2" style="margin:0"><button data-m="month" class="${st.mode === 'month' ? 'on' : ''}">Month</button><button data-m="week" class="${st.mode === 'week' ? 'on' : ''}">Week</button></div>
    <button class="btn" id="sPrev" aria-label="Previous">‹</button><button class="btn" id="sToday">Today</button><button class="btn" id="sNext" aria-label="Next">›</button><button class="btn primary" id="sAdd">＋ Add event</button></div></div>
  ${st.mode === 'month' ? `<div class="cal">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => `<div class="dh">${x}</div>`).join('')}${days.map((day) => `<div class="day ${day.slice(0, 7) !== curMonth ? 'out' : ''} ${day === today ? 'today' : ''}" data-day="${day}"><span class="dn">${Number(day.slice(8))}</span>${on(day).slice(0, 4).map((e) => evHtml(e, day)).join('')}${on(day).length > 4 ? `<div class="small muted">+${on(day).length - 4} more</div>` : ''}</div>`).join('')}</div>`
    : `<div class="week">${days.map((day) => `<div class="wd ${day === today ? 'today' : ''}" data-day="${day}"><h3>${new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}</h3>${on(day).map((e) => evHtml(e, day)).join('') || '<div class="small muted">Open</div>'}</div>`).join('')}</div>`}
  <div class="card" style="margin-top:18px"><h2>Subscribe in your calendar</h2><p class="small muted" style="margin-top:-6px">Add this link to Apple Calendar, Google Calendar or Outlook as a subscribed (read-only) calendar. It updates about every hour. Anyone with the link can see the schedule, so keep it private.</p>
    ${d.feed_path ? `<div class="feed"><input id="feedU" readonly value="${h(location.origin + d.feed_path)}"><button class="btn sm" id="feedC">Copy</button><a class="btn sm" href="${h('webcal://' + location.host + d.feed_path)}">Open in Calendar</a><button class="btn sm danger" id="feedR">New link</button></div>` : ''}</div>`;
  $$('.tabs2 button', v).forEach((b) => (b.onclick = () => { st.mode = b.dataset.m; viewSchedule(v); }));
  const step = (n) => { const x = new Date(st.anchor + 'T12:00:00Z'); if (st.mode === 'month') { x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n); } else x.setUTCDate(x.getUTCDate() + 7 * n); st.anchor = isoDay(x); viewSchedule(v); };
  $('#sPrev').onclick = () => step(-1); $('#sNext').onclick = () => step(1); $('#sToday').onclick = () => { st.anchor = ctToday(); viewSchedule(v); };
  $('#sAdd').onclick = () => eventModal({ defaults: { start_date: today }, onSaved: () => viewSchedule(v) });
  $$('[data-day]', v).forEach((c) => (c.onclick = (e) => { if (e.target.closest('[data-ev]')) return; eventModal({ defaults: { start_date: c.dataset.day }, onSaved: () => viewSchedule(v) }); }));
  $$('[data-ev]', v).forEach((a) => (a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); eventModal({ event: d.events.find((x) => x.id === Number(a.dataset.ev)), onSaved: () => viewSchedule(v) }); }));
  if ($('#feedC')) $('#feedC').onclick = async () => { await navigator.clipboard.writeText($('#feedU').value).catch(() => {}); toast('Calendar link copied'); };
  if ($('#feedR')) $('#feedR').onclick = async () => { if (!confirm('Make a new private link? Calendars subscribed to the old link stop updating.')) return; await api('/api/schedule/feed/rotate', { method: 'POST' }); toast('New calendar link created'); viewSchedule(v); };
}
async function eventModal({ event = null, defaults = {}, onSaved }) {
  const E = event ? { ...event } : { type: 'estimate_appt', title: '', start_date: ctToday(), end_date: '', start_time: '', end_time: '', ...defaults };
  if (!E.end_date) E.end_date = E.start_date;
  const clients = (await api('/api/clients')).clients;
  const crews = (S.boot.crews || []).filter((c) => c.active || c.id === E.crew_id);
  const m = modal(`<button class="x">×</button><h2>${event ? 'Edit event' : 'Add to schedule'}</h2>
    <div class="grid g2" style="gap:0 14px">
      <div><label>Type</label><select name="type">${Object.entries(ETYPES).map(([k, l]) => `<option value="${k}" ${E.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div><label>Title</label><input name="title" value="${h(E.title || '')}" placeholder="e.g. Exterior repaint"></div>
      <div><label>Client</label><select name="client_id"><option value="">None</option>${clients.map((c) => `<option value="${c.id}" ${c.id === E.client_id ? 'selected' : ''}>${h(c.name)}</option>`).join('')}</select></div>
      <div><label>Estimate</label><select name="estimate_id"><option value="">None</option></select></div>
      <div><label>Start date</label><input name="start_date" type="date" value="${h(E.start_date)}"></div>
      <div><label>End date <span class="muted">(multi-day jobs)</span></label><input name="end_date" type="date" value="${h(E.end_date)}"></div>
      <div><label>Start time <span class="muted">(blank = all day)</span></label><input name="start_time" type="time" value="${h(E.start_time || '')}"></div>
      <div><label>End time</label><input name="end_time" type="time" value="${h(E.end_time || '')}"></div>
      <div><label>Crew</label><select name="crew_id"><option value="">None</option>${crews.map((c) => `<option value="${c.id}" ${c.id === E.crew_id ? 'selected' : ''}>${h(c.name)}${c.lead ? ' · ' + h(c.lead) : ''}</option>`).join('')}</select>${crews.length ? '' : '<div class="small muted">Add crews in Admin.</div>'}</div>
      <div><label>Location</label><input name="location" value="${h(E.location || '')}" placeholder="Defaults to the client address"></div>
    </div>
    <label>Status note <span class="muted">(shown on Today, e.g. “Second coat in bedrooms”)</span></label><input name="status_note" value="${h(E.status_note || '')}">
    <label>Notes</label><textarea name="notes">${h(E.notes || '')}</textarea>
    ${event ? `<label class="chk"><input type="checkbox" name="done" ${E.done ? 'checked' : ''}> Done</label>` : ''}
    <div class="row" style="margin-top:14px">${event ? `<button class="btn danger" id="eDel">Delete</button><a class="btn" href="/api/schedule/${E.id}.ics" download>⬇ .ics</a>` : ''}<span class="spacer"></span><button class="btn" id="eCancel">Cancel</button><button class="btn primary" id="eSave">${event ? 'Save' : 'Add event'}</button></div>`);
  const cSel = $('select[name=client_id]', m), eSel = $('select[name=estimate_id]', m);
  const loadEst = async () => { const cid = Number(cSel.value); eSel.innerHTML = '<option value="">None</option>'; if (!cid) return; const cd = await api('/api/clients/' + cid); eSel.innerHTML += cd.estimates.map((e) => `<option value="${e.id}" ${e.id === E.estimate_id ? 'selected' : ''}>${h(e.number)} ${h(e.title || '')} (${ESTATUS[e.status]})</option>`).join(''); if (!E.title && cd.estimates[0] && !$('input[name=title]', m).value) $('input[name=title]', m).value = cd.estimates[0].title || ''; };
  cSel.onchange = () => { E.estimate_id = null; loadEst(); }; loadEst();
  $('#eCancel', m).onclick = closeModal;
  $('#eSave', m).onclick = async () => {
    const b = formData($('.box', m)); b.done = !!b.done;
    try { if (event) await api('/api/schedule/' + E.id, { method: 'PATCH', body: b }); else await api('/api/schedule', { method: 'POST', body: b }); closeModal(); toast(event ? 'Saved' : 'Added to the schedule'); onSaved && onSaved(); } catch (e) { toast(e.message); }
  };
  if (event) $('#eDel', m).onclick = async () => { if (!confirm('Delete this event?')) return; await api('/api/schedule/' + E.id, { method: 'DELETE' }); closeModal(); toast('Deleted'); onSaved && onSaved(); };
}
function schedulePrompt(E) {
  const m = modal(`<button class="x">×</button><h2>🎉 Accepted. Schedule the job?</h2><p class="muted" style="margin-top:-4px">${h(E.client_name)} · ${h(E.title || '')} · ${money(E.total)}</p>
    <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn" id="later">Later</button><button class="btn primary" id="now">Schedule job</button></div>`);
  $('#later', m).onclick = () => { closeModal(); route(); };
  $('#now', m).onclick = () => { closeModal(); let start = addDays(ctToday(), 1); const wd = new Date(start + 'T12:00:00Z').getUTCDay(); if (wd === 0) start = addDays(start, 1); if (wd === 6) start = addDays(start, 2); eventModal({ defaults: { type: 'job', client_id: E.client_id, estimate_id: E.id, title: E.title || 'Painting job', start_date: start }, onSaved: route }); };
}

// ---------------- Payments (Stripe test mode, dormant until keys are set) ----------------
function stripeNotice(st) {
  if (st && st.enabled) return `<div class="note-ok small">Stripe is connected in <b>test mode</b>${st.webhook_set ? '' : '. The webhook secret isn’t set yet, so payments won’t be marked paid automatically'}.</div>`;
  if (st && st.live_key_rejected) return '<div class="sample small">A live Stripe key is set. This app only uses <b>test</b> keys for now, so payment links stay off.</div>';
  return '';
}
async function paymentsCard(el, E) {
  const st = S.boot.stripe || {};
  const d = E.amounts_due || { total: E.total, paid: 0, deposit_due: 0, balance_due: E.total };
  const accepted = ['accepted', 'completed'].includes(E.status);
  const pays = E.payments || [];
  const stLabel = { pending: 'Link open', paid: 'Paid', expired: 'Expired' };
  el.innerHTML = `<div class="card-h"><h2>💳 Payments</h2>${payPill(E) || (accepted ? '<span class="pill">Unpaid</span>' : '')}</div>
    ${!st.enabled ? `<div class="empty-state" style="padding:14px 8px"><b>Card payments are off</b><p class="small muted" style="margin:4px 0 8px">Connect Stripe (test mode) in Admin → Payments to send deposit and balance payment links.</p><a class="btn sm" href="#admin" data-admtab="payments">Connect Stripe</a></div>`
      : !accepted ? '<p class="small muted">Payment links unlock once the estimate is accepted.</p>'
      : `<div class="grid g3" style="gap:10px;margin-bottom:10px"><div class="stat"><div class="small muted">Total</div><b>${money(d.total)}</b></div><div class="stat"><div class="small muted">Paid</div><b>${money(d.paid)}</b></div><div class="stat"><div class="small muted">Balance</div><b>${money(d.balance_due)}</b></div></div>
        <div class="row" style="gap:8px;flex-wrap:wrap">${d.deposit_due >= 0.5 ? `<button class="btn primary" data-pay="deposit">Deposit link · ${money(d.deposit_due)}</button>` : ''}${d.balance_due >= 0.5 ? `<button class="btn ${d.deposit_due >= 0.5 ? '' : 'primary'}" data-pay="balance">${d.deposit_due >= 0.5 ? 'Full amount' : 'Balance'} link · ${money(d.balance_due)}</button>` : ''}</div>
        <p class="small muted" style="margin:8px 0 0">Creates a Stripe Checkout link (test mode) and copies it so you can paste it into an email or text. Nothing is sent automatically. The client can also pay from the estimate page.</p>`}
    ${pays.length ? `<table style="margin-top:10px"><thead><tr><th>Type</th><th class="num">Amount</th><th>Status</th><th>Created</th><th></th></tr></thead><tbody>${pays.map((p) => `<tr><td>${p.kind === 'deposit' ? 'Deposit' : 'Balance'}</td><td class="num">${money(p.amount)}</td><td><span class="pill ${p.status === 'paid' ? 'ok' : p.status === 'expired' ? 'bad' : 'warn'}">${stLabel[p.status] || p.status}</span>${p.paid_at ? ' <span class="small muted">' + fmtDT(p.paid_at) + '</span>' : ''}</td><td class="small">${fmtDT(p.created_at)}</td><td class="num">${p.status === 'pending' && p.url ? `<button class="btn sm" data-copy="${h(p.url)}">Copy link</button>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}`;
  $$('[data-admtab]', el).forEach((a) => (a.onclick = () => { viewAdmin.tab = 'payments'; }));
  $$('[data-copy]', el).forEach((b) => (b.onclick = async () => { await navigator.clipboard.writeText(b.dataset.copy).catch(() => {}); toast('Payment link copied'); }));
  $$('[data-pay]', el).forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try {
      const r = await api(`/api/estimates/${E.id}/checkout`, { method: 'POST', body: { kind: b.dataset.pay } });
      await navigator.clipboard.writeText(r.payment.url).catch(() => {});
      toast('Payment link copied. Paste it into your email or text.');
      const fresh = (await api('/api/estimates/' + E.id)).estimate; Object.assign(E, { payments: fresh.payments, amounts_due: fresh.amounts_due });
      paymentsCard(el, E);
    } catch (e) { toast(e.message); b.disabled = false; }
  }));
}

// ---------------- Admin ----------------
async function viewAdmin(v) {
  await reloadBoot();
  const st = S.boot.settings;
  let tab = viewAdmin.tab || 'prices';
  v.innerHTML = `<div class="head"><div><h1>Admin</h1><p>Prices and settings the estimator uses.</p></div></div>
    <div class="tabs2" id="at"><button data-t="prices">Price List</button><button data-t="settings">Company & Estimate Settings</button><button data-t="templates">Email & Text Templates</button><button data-t="crews">Crews</button><button data-t="payments">Payments</button></div><div id="ab"></div>`;
  $$('#at button').forEach((b) => { b.classList.toggle('on', b.dataset.t === tab); b.onclick = () => { viewAdmin.tab = b.dataset.t; viewAdmin(v); }; });
  const ab = $('#ab');
  if (tab === 'prices') {
    const hasSample = S.boot.prices.some((p) => /\(SAMPLE\)/i.test(p.name));
    ab.innerHTML = `${hasSample ? '<div class="sample"><b>Sample prices.</b> Every price marked (SAMPLE) is a placeholder. Edit the rate and rename it (remove “SAMPLE”) once it matches your real pricing.</div>' : ''}
      ${Object.keys(CAT).map((k) => `<div class="card" style="margin-bottom:14px"><div class="row"><h2 style="margin:0">${CAT[k]}</h2><span class="spacer"></span><button class="btn sm" data-new="${k}">+ Add</button></div>
        <table><thead><tr><th>Name</th><th>Unit</th><th class="num">Rate</th><th>Notes</th><th>Active</th><th></th></tr></thead><tbody>
        ${S.boot.prices.filter((p) => p.category === k).map((p) => `<tr class="${p.active ? '' : 'inactive'}" data-pid="${p.id}"><td><input class="pn" value="${h(p.name)}"></td><td><input class="pu" value="${h(p.unit)}" style="width:90px"></td><td class="num"><input class="pr" type="number" step="0.01" value="${p.rate}" style="width:100px"></td><td><input class="pd" value="${h(p.description || '')}"></td><td><input type="checkbox" class="pa" ${p.active ? 'checked' : ''}></td><td class="num"><button class="btn sm dark" data-sv="${p.id}">Save</button> <button class="btn sm danger" data-rm="${p.id}">×</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">None yet</td></tr>'}
        </tbody></table></div>`).join('')}
      <p class="small muted">Tip: area rates (per sq ft) are labor only; the AI adds paint gallons from Materials. Inactive prices are hidden from the estimator.</p>`;
    $$('[data-sv]', ab).forEach((b) => (b.onclick = async () => { const tr = b.closest('tr'); const p = S.boot.prices.find((x) => x.id === Number(b.dataset.sv)); try { await api('/api/prices/' + p.id, { method: 'PUT', body: { category: p.category, name: $('.pn', tr).value, unit: $('.pu', tr).value, rate: $('.pr', tr).value, description: $('.pd', tr).value, active: $('.pa', tr).checked, sort: p.sort } }); toast('Price saved'); viewAdmin(v); } catch (e) { toast(e.message); } }));
    $$('.pa', ab).forEach((c) => (c.onchange = () => $('[data-sv]', c.closest('tr')).click()));
    $$('[data-rm]', ab).forEach((b) => (b.onclick = async () => { if (!confirm('Delete this price? (Tip: uncheck Active to hide it instead.)')) return; await api('/api/prices/' + b.dataset.rm, { method: 'DELETE' }); toast('Deleted'); viewAdmin(v); }));
    $$('[data-new]', ab).forEach((b) => (b.onclick = () => {
      const m = modal(`<button class="x">×</button><h2>Add ${CAT[b.dataset.new]}</h2><label>Name</label><input name="name"><label>Unit</label><input name="unit" placeholder="hour, sq ft, linear ft, gallon, each, room, job"><label>Rate ($)</label><input name="rate" type="number" step="0.01"><label>Notes</label><input name="description"><div class="row" style="margin-top:14px"><span class="spacer"></span><button class="btn primary" id="sv">Add Price</button></div>`);
      $('#sv', m).onclick = async () => { try { await api('/api/prices', { method: 'POST', body: { ...formData($('.box', m)), category: b.dataset.new, sort: 100 } }); closeModal(); toast('Price added'); viewAdmin(v); } catch (e) { toast(e.message); } };
    }));
  } else if (tab === 'settings') {
    const f = (k, l, type = 'text') => `<div><label>${l}</label><input name="${k}" type="${type}" step="any" value="${h(st[k] || '')}"></div>`;
    ab.innerHTML = `<div class="card">
      <h2>Company</h2><div class="grid g2" style="gap:0 14px">${f('company_name', 'Company Name')}${f('company_tagline', 'Tagline (shown on estimates)')}${f('owner_name', 'Your Name (email sign-off)')}${f('company_phone', 'Phone')}${f('company_email', 'Email')}${f('company_address', 'Address / Service Area')}${f('review_link', 'Review Link (Google, Facebook…)')}</div>
      <h2 style="margin-top:18px">Estimate Defaults</h2><div class="grid g4" style="gap:0 14px">${f('markup_pct', 'Markup %', 'number')}${f('tax_pct', 'Tax %', 'number')}${f('minimum_job', 'Minimum Job $', 'number')}${f('deposit_pct', 'Deposit %', 'number')}${f('estimate_valid_days', 'Valid For (days)', 'number')}</div>
      <h2 style="margin-top:18px">Today Dashboard</h2><div class="grid g4" style="gap:0 14px">${f('monthly_goal', 'Monthly Booking Goal $', 'number')}${f('weather_threshold_f', 'Exterior Min Temp °F', 'number')}${f('weather_place', 'Weather Place Name')}${f('weather_zip', 'ZIP')}${f('weather_lat', 'Latitude', 'number')}${f('weather_lon', 'Longitude', 'number')}</div>
      <p class="small muted" style="margin-top:2px">The Exterior window card uses the free Open-Meteo forecast for this latitude/longitude (cached about 2 hours). Default: Springfield, IL 62701.</p>
      <h2 style="margin-top:18px">Referral Partners</h2><div class="grid g4" style="gap:0 14px">${f('partner_green_days', '🟢 Green until (days)', 'number')}${f('partner_red_days', '🔴 Red after (days)', 'number')}</div>
      <p class="small muted" style="margin-top:2px">Last Connected is green under the first number, yellow in between, red after the second.</p>
      <label>Terms (printed on every estimate)</label><textarea name="terms" style="min-height:120px">${h(st.terms || '')}</textarea>
      <div class="row" style="margin-top:14px"><span class="spacer"></span><button class="btn primary" id="ss">Save Settings</button></div></div>`;
    $('#ss').onclick = async () => { await api('/api/settings', { method: 'PUT', body: formData(ab) }); await reloadBoot(); toast('Settings saved'); };
  } else if (tab === 'payments') {
    const ps = await api('/api/stripe/status');
    const hook = location.origin + '/api/stripe/webhook';
    ab.innerHTML = `<div class="card"><div class="card-h"><h2>Connect Stripe</h2><span class="pill ${ps.enabled ? 'ok' : ps.live_key_rejected ? 'bad' : ''}">${ps.enabled ? 'Connected · test mode' : ps.live_key_rejected ? 'Live key blocked' : 'Not connected'}</span></div>
      ${stripeNotice(ps)}
      <p>Card payments use <b>Stripe Checkout in test mode</b>. They stay off until Stripe keys are added as Cloudflare secrets. No Stripe account is created for you.</p>
      <ol class="small" style="line-height:1.7">
        <li>Create or sign in to a Stripe account at <a href="https://dashboard.stripe.com/register" target="_blank" rel="noopener">dashboard.stripe.com</a> and turn on <b>Test mode</b>.</li>
        <li>Copy the <b>test secret key</b> (starts with <code>sk_test_</code>) from Developers → API keys. In the project folder, run <code>npx wrangler secret put STRIPE_SECRET_KEY</code> and paste it.</li>
        <li>In Developers → Webhooks, add the endpoint <code>${h(hook)}</code> with the events <code>checkout.session.completed</code>, <code>checkout.session.async_payment_succeeded</code> and <code>checkout.session.expired</code>.</li>
        <li>Copy that webhook's signing secret (<code>whsec_…</code>) and run <code>npx wrangler secret put STRIPE_WEBHOOK_SECRET</code>.</li>
      </ol>
      <div class="grid g3" style="gap:10px;margin-top:8px"><div class="stat"><div class="small muted">Secret key</div><b>${ps.key_set ? (ps.enabled ? 'Test key set' : 'Live key (blocked)') : 'Not set'}</b></div><div class="stat"><div class="small muted">Webhook secret</div><b>${ps.webhook_set ? 'Set' : 'Not set'}</b></div><div class="stat"><div class="small muted">Deposit</div><b>${h(st.deposit_pct || 0)}% of total</b></div></div>
      <p class="small muted" style="margin-top:10px">Once connected, accepted estimates get “Deposit link” and “Balance link” buttons, and the client estimate page shows a Pay button. Paid amounts appear on the estimate, the client and the estimates list.</p></div>`;
  } else if (tab === 'crews') {
    const cr = (await api('/api/crews')).crews;
    ab.innerHTML = `<div class="card"><div class="card-h"><h2>Crews</h2><button class="btn sm primary" id="crAdd">＋ Add crew</button></div><p class="small muted" style="margin-top:0">Assign a crew to scheduled jobs. Crews show on Today’s “On site today”.</p>
      <table><thead><tr><th>Crew</th><th>Lead</th><th>Phone</th><th>Active</th><th></th></tr></thead><tbody>${cr.map((c) => `<tr data-cr="${c.id}"><td><input class="cn" value="${h(c.name)}"></td><td><input class="cl" value="${h(c.lead || '')}"></td><td><input class="cp2" value="${h(c.phone || '')}"></td><td><input type="checkbox" class="ca" ${c.active ? 'checked' : ''}></td><td class="num"><button class="btn sm dark" data-crs="${c.id}">Save</button> <button class="btn sm danger" data-crd="${c.id}">×</button></td></tr>`).join('') || '<tr><td colspan="5">' + emptyState('clients', 'No crews yet', 'Add a crew like “Crew A · Marcus” to assign jobs.') + '</td></tr>'}</tbody></table></div>`;
    $('#crAdd').onclick = () => { const m = modal(`<button class="x">×</button><h2>Add Crew</h2><label>Crew name</label><input name="name" placeholder="Crew A"><label>Lead painter</label><input name="lead"><label>Phone</label><input name="phone"><div class="row" style="margin-top:14px"><span class="spacer"></span><button class="btn primary" id="ok">Add crew</button></div>`); $('#ok', m).onclick = async () => { try { await api('/api/crews', { method: 'POST', body: formData($('.box', m)) }); closeModal(); await reloadBoot(); toast('Crew added'); viewAdmin(v); } catch (e) { toast(e.message); } }; };
    $$('[data-crs]', ab).forEach((b) => (b.onclick = async () => { const tr = b.closest('tr'); try { await api('/api/crews/' + b.dataset.crs, { method: 'PATCH', body: { name: $('.cn', tr).value, lead: $('.cl', tr).value, phone: $('.cp2', tr).value, active: $('.ca', tr).checked } }); await reloadBoot(); toast('Crew saved'); } catch (e) { toast(e.message); } }));
    $$('[data-crd]', ab).forEach((b) => (b.onclick = async () => { if (!confirm('Delete this crew? Scheduled jobs keep their dates but lose the crew.')) return; await api('/api/crews/' + b.dataset.crd, { method: 'DELETE' }); await reloadBoot(); viewAdmin(v); }));
  } else {
    ab.innerHTML = `<div class="card"><p class="small muted">Placeholders: [First Name] [Company Name] [My Name] [Phone] [Email] [Estimate Link] [Estimate Total] [Project Title] [Review Link] · Partner templates also: [Client Name] (their most recent referral) [Partner Company]</p>
      ${[['email', 'client', 'Client Emails'], ['email', 'partner', 'Partner Emails'], ['text', 'client', 'Client Texts'], ['text', 'partner', 'Partner Texts']].map(([ch, au, lbl]) => `<h2 style="margin-top:16px">${lbl}</h2>` + S.boot.templates.filter((t) => (t.channel || 'email') === ch && (t.audience || 'client') === au).map((t) => `<details class="card" style="margin-top:10px" data-k="${t.key}"><summary><b>${h(t.name)}</b> <span class="muted small">${h(ch === 'text' ? firstLine(t.body, 70) : t.subject)}</span></summary>
        ${ch === 'text' ? '<input class="ts" type="hidden" value="">' : `<label>Subject</label><input class="ts" value="${h(t.subject)}">`}<label>${ch === 'text' ? 'Message' : 'Body'}</label><textarea class="tb" style="min-height:${ch === 'text' ? 90 : 220}px">${h(t.body)}</textarea>
        <div class="row" style="margin-top:8px"><span class="spacer"></span><button class="btn sm dark" data-tsv="${t.key}">Save Template</button></div></details>`).join('')).join('')}</div>`;
    $$('[data-tsv]', ab).forEach((b) => (b.onclick = async () => { const d = b.closest('details'); try { await api('/api/templates/' + b.dataset.tsv, { method: 'PUT', body: { subject: $('.ts', d).value, body: $('.tb', d).value } }); await reloadBoot(); toast('Template saved'); } catch (e) { toast(e.message); } }));
  }
}

// ---------------- Boot ----------------
(async () => {
  try { await reloadBoot(); } catch (e) { $('#view').innerHTML = `<div class="card">Could not load the app: ${h(e.message)}</div>`; return; }
  window.addEventListener('hashchange', () => { closeDrawer(); route(); });
  route();
})();
