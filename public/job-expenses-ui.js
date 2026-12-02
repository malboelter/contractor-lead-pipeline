import { formatCents } from './invoice-money.js?v=h11';

const OPEN = { 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP', 'application/pdf': 'PDF' };

function sizeLabel(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1000000 && n % 1000000 === 0) return (n / 1000000) + ' MB';
  if (n >= 1000000) return (n / 1000000).toFixed(1) + ' MB';
  return Math.max(1, Math.round(n / 1000)) + ' KB';
}

export async function mountJobExpenses(el, { api, toast, h, estimateId, status }) {
  const active = status === 'accepted' || status === 'completed';
  let data;
  try { data = await api('/api/estimates/' + estimateId + '/expenses'); }
  catch (e) {
    if (!active) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = `<h2>Job expenses</h2><p class="form-error" role="alert">${h(e.message)}</p>`;
    return;
  }
  const hasRows = (data.expenses || []).length || (data.receipts || []).length;
  if (!active && !hasRows) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  draw(data);

  function draw(pack) {
    data = pack;
    const editable = !!pack.editable;
    const lines = pack.expenses || [];
    const files = pack.receipts || [];
    el.innerHTML = `<div class="job-expenses">
      <div class="row"><h2 style="margin:0">Job expenses</h2><span class="spacer"></span><span class="expense-total">${h(formatCents(pack.total_cents))}</span></div>
      <p class="small muted" style="margin:6px 0 10px">Actual costs for this job only. Private. Saving here does not change the estimate price, the invoice, or the job status.</p>
      ${pack.labor && pack.labor.entries ? `<p class="small">Logged labor: ${h(String(Math.round(pack.labor.hours * 100) / 100))} h${pack.labor.cost_cents ? ' · ' + h(formatCents(pack.labor.cost_cents)) : ''}. Not included in the cost total above.</p>` : ''}
      ${editable ? '' : '<p class="small">These stay with this job. Add or remove costs while it is in progress or completed.</p>'}
      <div id="expList">${lines.map((row) => `<div class="expense-row">
        <div><b>${h(row.description)}</b><div class="small muted">${h(formatCents(row.amount_cents))}${row.vendor ? ' · ' + h(row.vendor) : ''}${row.spent_on ? ' · ' + h(row.spent_on) : ''}</div></div>
        ${editable ? `<div class="expense-actions"><button type="button" class="btn sm" data-edit="${row.id}">Edit</button><button type="button" class="btn sm danger" data-del="${row.id}">Remove</button></div>` : ''}
      </div>`).join('') || '<p class="small muted">No costs yet.</p>'}</div>
      ${editable ? `<form id="expForm">
        <div class="grid g2" style="gap:0 12px">
          <div><label for="expDesc">Description</label><input id="expDesc" maxlength="200" required placeholder="Primer, dump fee, rental"></div>
          <div><label for="expAmt">Cost</label><input id="expAmt" inputmode="decimal" required placeholder="0.00" autocomplete="off"></div>
          <div><label for="expVendor">Vendor <span class="muted">(optional)</span></label><input id="expVendor" maxlength="80" autocomplete="off"></div>
          <div><label for="expDate">Date <span class="muted">(optional)</span></label><input id="expDate" type="date"></div>
        </div>
        <p id="expErr" class="form-error" role="alert" hidden></p>
        <div class="row add-post-actions"><button type="button" class="btn" id="expCancel" hidden>Cancel</button><span class="spacer"></span><button type="submit" class="btn primary" id="expSave">Add cost</button></div>
      </form>` : ''}
      <h3 style="margin-top:18px">Receipts</h3>
      <p class="small muted">JPEG, PNG, WebP, or PDF. Up to ${h(sizeLabel(pack.max_bytes))} each. A receipt can sit on the job or on one cost above.</p>
      <div id="recList">${files.map((file) => `<div class="expense-row">
        <div><a href="${h(file.url)}" target="_blank" rel="noopener noreferrer">${h(file.filename || 'Receipt')}</a>
          <div class="small muted">${h(OPEN[file.mime] || 'File')} · ${h(sizeLabel(file.bytes))}${lineName(file, lines, h)}</div></div>
        <div class="expense-actions"><a class="btn sm" href="${h(file.download_url)}">Download</a>${editable ? `<button type="button" class="btn sm danger" data-rdel="${file.id}">Remove</button>` : ''}</div>
      </div>`).join('') || '<p class="small muted">No receipts yet.</p>'}</div>
      ${editable ? `<div class="grid g2" style="gap:0 12px;margin-top:8px">
        <div><label for="recFile">Receipt file</label><input id="recFile" type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.pdf"></div>
        <div><label for="recLine">Attach to a cost <span class="muted">(optional)</span></label><select id="recLine"><option value="">This job</option>${lines.map((row) => `<option value="${row.id}">${h(row.description)}</option>`).join('')}</select></div>
      </div>
      <p id="recErr" class="form-error" role="alert" hidden></p>
      <div class="row add-post-actions"><span class="spacer"></span><button type="button" class="btn primary" id="recSave">Upload receipt</button></div>` : ''}
    </div>`;
    if (!editable) return;
    let editing = null;
    const err = $('#expErr', el);
    const showErr = (node, msg) => { node.hidden = !msg; node.textContent = msg || ''; };
    const form = $('#expForm', el);
    $('#expCancel', el).onclick = () => { editing = null; form.reset(); $('#expSave', el).textContent = 'Add cost'; $('#expCancel', el).hidden = true; showErr(err, ''); };
    $$('[data-edit]', el).forEach((btn) => (btn.onclick = () => {
      const row = lines.find((item) => item.id === Number(btn.dataset.edit));
      if (!row) return;
      editing = row.id;
      $('#expDesc', el).value = row.description;
      $('#expAmt', el).value = (row.amount_cents / 100).toFixed(2);
      $('#expVendor', el).value = row.vendor || '';
      $('#expDate', el).value = row.spent_on || '';
      $('#expSave', el).textContent = 'Save cost';
      $('#expCancel', el).hidden = false;
      $('#expDesc', el).focus();
    }));
    $$('[data-del]', el).forEach((btn) => (btn.onclick = async () => {
      if (!confirm('Remove this cost from this job? A receipt attached only to this cost is removed too. The estimate price stays the same.')) return;
      btn.disabled = true;
      try { draw(await api('/api/job-expenses/' + btn.dataset.del, { method: 'DELETE' })); toast('Cost removed'); }
      catch (e) { btn.disabled = false; toast(e.message); }
    }));
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      showErr(err, '');
      const body = { description: $('#expDesc', el).value, amount: $('#expAmt', el).value, vendor: $('#expVendor', el).value, spent_on: $('#expDate', el).value };
      const save = $('#expSave', el);
      save.disabled = true;
      try {
        const path = editing ? '/api/job-expenses/' + editing : '/api/estimates/' + estimateId + '/expenses';
        const pack = await api(path, { method: editing ? 'PUT' : 'POST', body });
        toast(editing ? 'Cost saved' : 'Cost added');
        draw(pack);
      } catch (e) { save.disabled = false; showErr(err, e.message); }
    };
    const recErr = $('#recErr', el);
    $('#recSave', el).onclick = async () => {
      showErr(recErr, '');
      const input = $('#recFile', el);
      const file = input.files && input.files[0];
      if (!file) { showErr(recErr, 'Choose a JPEG, PNG, WebP, or PDF.'); return; }
      if (file.size > pack.max_bytes) { showErr(recErr, 'That file is too large. The limit is ' + sizeLabel(pack.max_bytes) + '.'); return; }
      const btn = $('#recSave', el);
      btn.disabled = true;
      btn.textContent = 'Uploading…';
      try {
        const qs = new URLSearchParams({ filename: file.name || 'receipt' });
        const line = $('#recLine', el).value;
        if (line) qs.set('expense_id', line);
        const res = await fetch('/api/estimates/' + estimateId + '/receipts?' + qs, { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(payload.error || 'Upload failed');
        toast('Receipt saved');
        draw(payload);
      } catch (e) { btn.disabled = false; btn.textContent = 'Upload receipt'; showErr(recErr, e.message); }
    };
    $$('[data-rdel]', el).forEach((btn) => (btn.onclick = async () => {
      if (!confirm('Remove this receipt from this job?')) return;
      btn.disabled = true;
      try { draw(await api('/api/job-receipts/' + btn.dataset.rdel, { method: 'DELETE' })); toast('Receipt removed'); }
      catch (e) { btn.disabled = false; toast(e.message); }
    }));
  }
}

function lineName(file, lines, h) {
  if (!file.expense_id) return '';
  const row = lines.find((item) => item.id === file.expense_id);
  return row ? ' · ' + h(row.description) : '';
}

function $(sel, root) { return (root || document).querySelector(sel); }
function $$(sel, root) { return [...(root || document).querySelectorAll(sel)]; }
