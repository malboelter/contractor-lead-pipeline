import { PARTNER_TYPE_LABELS } from './gmail-review.js?v=h14';

const STATUS = { new: 'New', accepted: 'Accepted', passed: 'Passed' };

export async function viewGmail(v, ctx) {
  const { api, $, $$, toast, h, fmtDT, emptyState, openClient, openPartner } = ctx;
  const d = await api('/api/gmail-review');
  const suggestions = d.suggestions || [];
  const messages = d.messages || [];
  const counts = d.counts || { new: 0, accepted: 0, passed: 0 };
  let f = 'new';
  v.innerHTML = `<div class="head"><div><h1>Gmail review</h1><p>Mailbox notes for people already in the book, and new people to accept or pass. Nothing is emailed from here.</p></div></div>
    <div class="tabs2" id="gf">
      <button type="button" data-f="new" class="on">To review (${counts.new})</button>
      <button type="button" data-f="accepted">Accepted (${counts.accepted})</button>
      <button type="button" data-f="passed">Passed (${counts.passed})</button>
      <button type="button" data-f="mail">Mailbox (${messages.length})</button>
    </div>
    <div id="glist"></div>`;
  const draw = () => {
    const box = $('#glist');
    if (f === 'mail') {
      box.innerHTML = messages.length ? messages.map((m) => `<article class="card lead-card"><div class="row"><span class="pill ${m.direction === 'in' ? 'new' : 'reached_out'}">${m.direction === 'in' ? 'Received' : 'Outgoing'}</span><span class="pill">${h(m.contact_kind === 'client' ? 'Client' : 'Partner')}</span><span class="spacer"></span><a class="btn sm" href="${h(m.thread_url)}" target="_blank" rel="noopener noreferrer">Open in Gmail</a></div><p style="margin:10px 0 4px"><b>${h(m.contact_name || 'Contact')}</b> · ${h(m.email)}</p><p style="margin:0">${h(m.subject || m.summary || '')}</p>${m.summary && m.subject ? `<p class="small muted" style="margin:6px 0 0">${h(m.summary)}</p>` : ''}<p class="small muted" style="margin:6px 0 0">${h(fmtDT(m.occurred_at) || '')}</p><div class="row" style="margin-top:8px"><button type="button" class="btn sm" data-open="${h(m.contact_kind)}" data-id="${m.contact_id}">Open ${m.contact_kind === 'client' ? 'client' : 'partner'}</button></div></article>`).join('')
        : emptyState('gmail', 'No mailbox notes yet', 'A daily import logs conversations with clients and partners already on file. New addresses stay in To review until you accept them.', '');
    } else {
      const rows = suggestions.filter((s) => s.status === f);
      box.innerHTML = rows.length ? rows.map((s) => card(s, h, fmtDT)).join('') : emptyState('gmail', 'Nothing in this view', 'Suggestions appear here after a Gmail import. Accept adds them to clients or partners. Pass leaves them out.', '');
    }
    $$('[data-st]', v).forEach((b) => (b.onclick = () => setStatus(b.dataset.id, b.dataset.st)));
    $$('[data-note]', v).forEach((b) => (b.onclick = () => saveNote(b.dataset.note, $('#gnote-' + b.dataset.note).value)));
    $$('[data-open]', v).forEach((b) => (b.onclick = () => (b.dataset.open === 'partner' ? openPartner(b.dataset.id) : openClient(b.dataset.id))));
  };
  $$('#gf button').forEach((b) => (b.onclick = () => { f = b.dataset.f; $$('#gf button').forEach((x) => x.classList.toggle('on', x === b)); draw(); }));
  async function setStatus(id, status) {
    try {
      await api('/api/gmail-suggestions/' + id + '/status', { method: 'POST', body: { status } });
      toast(status === 'accepted' ? 'Added to the book. No email was sent.' : status === 'passed' ? 'Passed' : 'Moved back to review');
      viewGmail(v, ctx);
    } catch (e) { toast(e.message); }
  }
  async function saveNote(id, note) {
    try { await api('/api/gmail-suggestions/' + id + '/note', { method: 'PUT', body: { note } }); toast('Note saved'); } catch (e) { toast(e.message); }
  }
  draw();
}

function card(s, h, fmtDT) {
  const role = s.role === 'partner' ? (PARTNER_TYPE_LABELS[s.partner_type] || 'Partner') : 'Potential client';
  const accept = s.role === 'partner' ? 'Add as partner' : 'Add as client';
  const actions = s.status === 'accepted'
    ? `<button type="button" class="btn sm" data-open="${h(s.role)}" data-id="${s.accepted_id || ''}">Open ${s.role === 'partner' ? 'partner' : 'client'}</button>`
    : `${s.status !== 'new' ? '' : `<button type="button" class="btn sm primary" data-id="${s.id}" data-st="accepted">${accept}</button>`}<button type="button" class="btn sm" data-id="${s.id}" data-st="${s.status === 'new' ? 'passed' : 'new'}">${s.status === 'new' ? 'Pass' : 'Back to review'}</button>`;
  return `<article class="card lead-card"><div class="row"><span class="pill ${h(s.status)}">${STATUS[s.status] || ''}</span><span class="pill">${h(role)}</span><span class="spacer"></span><a class="btn sm" href="${h(s.thread_url)}" target="_blank" rel="noopener noreferrer">Open in Gmail</a></div>
    <p style="margin:10px 0 4px"><b>${h(s.display_name)}</b> · ${h(s.email)}</p>
    <p style="margin:0">${h(s.evidence)}</p>
    <p class="small muted" style="margin:6px 0 0">${h(fmtDT(s.occurred_at) || '')}${s.first_seen_at ? ' · first seen ' + h(fmtDT(s.first_seen_at) || '') : ''}</p>
    <label for="gnote-${s.id}">Note</label><textarea id="gnote-${s.id}" maxlength="500">${h(s.note || '')}</textarea>
    <div class="row" style="margin-top:8px">${actions}<button type="button" class="btn sm" data-note="${s.id}">Save note</button></div></article>`;
}
