import { businessFromSettings, centsToInput, escapeHtml, formatCents, previewLine, priceInvoice, todayISO, validateInvoiceInput } from './invoice-money.js?v=h11';
import { detectGmailPlatform, gmailComposeLinks } from './gmail-compose.js?v=h11';
import { invoicePdfUrl, loadInvoicePdf, pdfCacheKey, sharePdfFile } from './invoice-share.js?v=h11';

const STATUS_LABEL = { draft: 'Draft', issued: 'Issued', paid: 'Paid', void: 'Void' };
const h = escapeHtml;

function blankLine() { return { description: '', quantity: '', rate: '' }; }

function blankInvoice(settings) {
  const biz = businessFromSettings(settings || {});
  return {
    id: null,
    number: '',
    client_id: null,
    status: 'draft',
    issue_date: todayISO(),
    due_date: '',
    customer_name: '',
    customer_email: '',
    customer_phone: '',
    job_address: '',
    job_city: '',
    tax: '0.00',
    discount: '0.00',
    paid: '0.00',
    notes: '',
    terms: '',
    items: [blankLine()],
    ...biz,
  };
}

function fromRecord(inv) {
  return {
    id: inv.id,
    number: inv.number,
    client_id: inv.client_id,
    status: inv.status,
    issue_date: inv.issue_date || '',
    due_date: inv.due_date || '',
    customer_name: inv.customer_name || '',
    customer_email: inv.customer_email || '',
    customer_phone: inv.customer_phone || '',
    job_address: inv.job_address || '',
    job_city: inv.job_city || '',
    tax: centsToInput(inv.tax_cents),
    discount: centsToInput(inv.discount_cents),
    paid: centsToInput(inv.paid_cents),
    notes: inv.notes || '',
    terms: inv.terms || '',
    items: (inv.items || []).map((it) => ({ description: it.description, quantity: it.quantity, rate: it.rate })),
    biz_name: inv.biz_name || '',
    biz_owner: inv.biz_owner || '',
    biz_email: inv.biz_email || '',
    biz_phone: inv.biz_phone || '',
    biz_place: inv.biz_place || '',
    updated_at: inv.updated_at || '',
    dirty: false,
  };
}

export async function viewInvoices(v, ctx) {
  const { api, $, $$, fmtDate, emptyState } = ctx;
  const d = await api('/api/invoices');
  const rows = d.invoices || [];
  let f = 'all';
  let q = '';
  v.innerHTML = `<div class="head"><div><h1>Invoices</h1><p>Write the customer, the work, and the prices, then download a PDF. Downloading does not mark an invoice issued or sent.</p></div><a class="btn primary" href="#invoice/new">+ New Invoice</a></div>
    <div class="tabs2" id="inf">${['all', 'draft', 'issued', 'paid', 'void'].map((s) => `<button type="button" data-f="${s}" class="${s === 'all' ? 'on' : ''}">${s === 'all' ? 'All' : STATUS_LABEL[s]} (${s === 'all' ? rows.length : rows.filter((e) => e.status === s).length})</button>`).join('')}</div>
    <div class="row" style="margin-bottom:12px"><input id="iq" placeholder="Filter by name, invoice number, or job address" aria-label="Filter invoices"></div>
    <div class="card" style="overflow:auto"><table class="inv-list"><thead><tr><th>Invoice</th><th>Customer</th><th>Status</th><th>Issued</th><th class="num">Balance</th></tr></thead><tbody id="itb"></tbody></table></div>`;
  const draw = () => {
    const query = q.toLowerCase();
    const list = rows.filter((inv) => (f === 'all' || inv.status === f) && (!query || [inv.number, inv.customer_name, inv.job_address, inv.job_city, inv.customer_email].join(' ').toLowerCase().includes(query)));
    $('#itb').innerHTML = list.map((inv) => `<tr class="click" data-id="${inv.id}"><td><b>${h(inv.number)}</b><div class="small muted">${h([inv.job_address, inv.job_city].filter(Boolean).join(', '))}</div></td><td>${h(inv.customer_name)}</td><td><span class="pill ${h(inv.status)}">${STATUS_LABEL[inv.status] || h(inv.status)}</span></td><td class="small">${h(fmtDate(inv.issue_date))}</td><td class="num"><b>${h(formatCents(inv.balance_cents))}</b></td></tr>`).join('')
      || `<tr><td colspan="5">${emptyState('invoices', 'No invoices here', 'Create one when a job is ready to bill.', '<a class="btn primary" href="#invoice/new">+ New Invoice</a>')}</td></tr>`;
    $$('#itb tr.click').forEach((r) => (r.onclick = () => { location.hash = '#invoice/' + r.dataset.id; }));
  };
  $$('#inf button').forEach((b) => (b.onclick = () => { f = b.dataset.f; $$('#inf button').forEach((x) => x.classList.toggle('on', x === b)); draw(); }));
  $('#iq').oninput = (e) => { q = e.target.value; draw(); };
  draw();
}

export async function viewInvoice(v, arg, ctx) {
  const { api, $, $$, toast, modal, S } = ctx;
  const raw = String(arg || 'new');
  const isNew = raw === 'new' || raw.startsWith('new');
  const params = new URLSearchParams((location.hash.split('?')[1]) || '');
  let model = blankInvoice(S.boot && S.boot.settings);
  let clients = [];
  try { clients = (await api('/api/clients')).clients || []; } catch { clients = []; }
  if (!isNew) {
    const id = Number(raw);
    if (!id) { v.innerHTML = '<div class="card">Invoice not found.</div>'; return; }
    const d = await api('/api/invoices/' + id);
    model = fromRecord(d.invoice);
    if (!model.items.length) model.items = [blankLine()];
  } else if (params.get('client')) {
    const c = clients.find((x) => String(x.id) === params.get('client'));
    if (c) applyClient(model, c);
  }
  let mode = model.client_id ? 'existing' : 'manual';
  let errors = [];
  let sharedPdf = null;
  let pdfGen = 0;

  const paint = () => {
    const locked = model.status === 'paid' || model.status === 'void';
    v.innerHTML = `<div class="head"><div><p class="eyebrow"><a href="#invoices">Invoices</a></p><h1>${model.number ? h(model.number) : 'New invoice'}</h1><p>${model.number ? 'Saved on this invoice. Company settings changes will not rewrite it.' : 'The invoice number is assigned when you save. Tax, discount, and amount paid start at zero.'}</p></div>
      <div class="row">${model.id ? `<span class="pill ${h(model.status)}">${STATUS_LABEL[model.status]}</span>` : '<span class="pill draft">Draft</span>'}
        ${model.id ? `<a class="btn primary" href="${invoicePdfUrl(model.id)}">Download PDF</a><button type="button" class="btn" id="prep">Prepare email</button><button type="button" class="btn" id="sharePdf">Text or share PDF</button>` : ''}
      </div></div>
      ${model.id ? `<p class="inv-help" id="shareNote">Download saves a file only. It does not mark this invoice issued, paid, or sent. Text or share PDF hands that same file to the phone share sheet. On iPhone or iPad, choose Messages to send it by iMessage. You pick who receives it and press Send. This page cannot open Messages for you, choose iMessage, or confirm delivery.</p>` : ''}
      <div id="errs"></div>
      <div class="grid inv-meta">
        <div class="card">
          <h2>Customer</h2>
          <div class="row" style="margin-bottom:8px">
            <button type="button" class="btn sm ${mode === 'existing' ? 'dark' : ''}" id="modeEx">Existing customer</button>
            <button type="button" class="btn sm ${mode === 'manual' ? 'dark' : ''}" id="modeMan">Enter manually</button>
          </div>
          <div id="picker" class="${mode === 'existing' ? '' : 'hidden'}">
            <label for="csearch">Find customer</label>
            <input id="csearch" placeholder="Name, email, or address" autocomplete="off">
            <label for="cid">Saved customers</label>
            <select id="cid" size="5"></select>
            <p class="inv-help" id="linked">${model.client_id ? 'Linked to this customer. Edits here stay on the invoice and do not change the customer record.' : 'Choose a customer to fill the fields. You can still edit them.'}</p>
          </div>
          <div class="grid g2" style="gap:0 14px">
            <div><label for="cname">Name *</label><input id="cname" value="${h(model.customer_name)}" autocomplete="off" ${locked ? 'disabled' : ''}></div>
            <div><label for="cemail">Email</label><input id="cemail" type="email" value="${h(model.customer_email)}" autocomplete="off" ${locked ? 'disabled' : ''}></div>
            <div><label for="cphone">Phone</label><input id="cphone" value="${h(model.customer_phone)}" autocomplete="off" ${locked ? 'disabled' : ''}></div>
            <div><label for="ccity">City</label><input id="ccity" value="${h(model.job_city)}" autocomplete="off" ${locked ? 'disabled' : ''}></div>
          </div>
          <label for="caddr">Job address</label><input id="caddr" value="${h(model.job_address)}" autocomplete="off" ${locked ? 'disabled' : ''}>
        </div>
        <div class="card">
          <h2>Invoice</h2>
          <div class="grid g2" style="gap:0 14px">
            <div><label>Invoice number</label><input value="${h(model.number || 'On save')}" title="The invoice number is assigned when you save" disabled></div>
            <div><label for="statusNote">Status</label><input id="statusNote" value="${h(STATUS_LABEL[model.status] || 'Draft')}" disabled></div>
            <div><label for="issue">Issue date</label><input id="issue" type="date" value="${h(model.issue_date)}" ${locked ? 'disabled' : ''}></div>
            <div><label for="due">Due date</label><input id="due" type="date" value="${h(model.due_date)}" ${locked ? 'disabled' : ''}></div>
          </div>
          <h2 style="margin-top:16px">Business on this invoice</h2>
          <p class="inv-help">Filled from your company settings, or the built-in defaults when those settings are still placeholders. Saved with the invoice.</p>
          <label for="biz_name">Company</label><input id="biz_name" value="${h(model.biz_name)}" ${locked ? 'disabled' : ''}>
          <div class="grid g2" style="gap:0 14px">
            <div><label for="biz_owner">Name</label><input id="biz_owner" value="${h(model.biz_owner)}" ${locked ? 'disabled' : ''}></div>
            <div><label for="biz_phone">Phone</label><input id="biz_phone" value="${h(model.biz_phone)}" ${locked ? 'disabled' : ''}></div>
          </div>
          <label for="biz_email">Email</label><input id="biz_email" type="email" value="${h(model.biz_email)}" ${locked ? 'disabled' : ''}>
          <label for="biz_place">City / service area</label><input id="biz_place" value="${h(model.biz_place)}" ${locked ? 'disabled' : ''}>
        </div>
      </div>
      <div class="card" style="margin-top:14px;overflow:auto">
        <div class="row"><h2 style="margin:0">Work</h2><span class="spacer"></span>${locked ? '' : '<button type="button" class="btn sm" id="addLine">+ Line</button>'}</div>
        <table class="items inv-lines"><thead><tr><th>Description</th><th>Qty</th><th>Rate</th><th class="num">Amount</th><th></th></tr></thead><tbody id="lines"></tbody></table>
        <div class="totals" id="tot"></div>
        <div class="grid g3" style="gap:0 14px">
          <div><label for="discount">Discount ($)</label><input id="discount" inputmode="decimal" value="${h(model.discount)}" ${locked ? 'disabled' : ''}></div>
          <div><label for="tax">Tax ($)</label><input id="tax" inputmode="decimal" value="${h(model.tax)}" ${locked ? 'disabled' : ''}></div>
          <div><label for="paid">Deposit / paid ($)</label><input id="paid" inputmode="decimal" value="${h(model.paid)}" ${locked ? 'disabled' : ''}></div>
        </div>
        <p class="inv-help">Leave tax and discount at 0.00 when there is none. This does not look up a tax rate or add payment terms for you.</p>
        <label for="notes">Notes</label><textarea id="notes" ${locked ? 'disabled' : ''}>${h(model.notes)}</textarea>
        <label for="terms">Terms</label><textarea id="terms" placeholder="Optional. Nothing is inserted for you." ${locked ? 'disabled' : ''}>${h(model.terms)}</textarea>
        <div class="row" style="margin-top:14px">
          ${model.id && model.status === 'draft' ? '<button type="button" class="btn danger sm" id="del">Delete draft</button>' : ''}
          <span class="spacer"></span>
          ${model.id ? statusButtons(model.status) : ''}
          ${locked ? '' : '<button type="button" class="btn primary" id="save">Save invoice</button>'}
        </div>
      </div>`;
    paintLines();
    bind();
    showErrors();
    refreshTotals();
  };

  function statusButtons(status) {
    const btn = (st, label) => `<button type="button" class="btn sm" data-st="${st}">${label}</button>`;
    if (status === 'draft') return btn('issued', 'Mark issued') + btn('paid', 'Mark paid') + btn('void', 'Void');
    if (status === 'issued') return btn('paid', 'Mark paid') + btn('draft', 'Back to draft') + btn('void', 'Void');
    if (status === 'paid') return btn('issued', 'Mark issued') + btn('void', 'Void');
    return btn('draft', 'Reopen as draft');
  }

  function paintLines() {
    const locked = model.status === 'paid' || model.status === 'void';
    $('#lines').innerHTML = model.items.map((it, i) => `<tr data-i="${i}">
      <td class="desc"><input class="d" aria-label="Description" value="${h(it.description)}" ${locked ? 'disabled' : ''}></td>
      <td><input class="q qty" aria-label="Quantity" inputmode="decimal" value="${h(it.quantity)}" ${locked ? 'disabled' : ''}></td>
      <td><input class="r rate" aria-label="Rate" inputmode="decimal" value="${h(it.rate)}" ${locked ? 'disabled' : ''}></td>
      <td class="num amt"></td>
      <td>${locked ? '' : '<button type="button" class="btn sm danger rm" aria-label="Remove line">×</button>'}</td>
    </tr>`).join('');
    $$('#lines .d, #lines .q, #lines .r').forEach((el) => (el.oninput = () => { if (model.id) model.dirty = true; refreshTotals(); }));
    $$('#lines .rm').forEach((b) => (b.onclick = () => {
      readIntoModel();
      const i = Number(b.closest('tr').dataset.i);
      model.items.splice(i, 1);
      if (!model.items.length) model.items.push(blankLine());
      paintLines();
      refreshTotals();
    }));
  }

  function fillPicker(filter = '') {
    const sel = $('#cid');
    if (!sel) return;
    const q = filter.toLowerCase();
    const list = clients.filter((c) => !q || [c.name, c.email, c.phone, c.address, c.city].join(' ').toLowerCase().includes(q));
    sel.innerHTML = list.map((c) => `<option value="${c.id}" ${Number(model.client_id) === c.id ? 'selected' : ''}>${h(c.name)}${c.city ? ' · ' + h(c.city) : ''}</option>`).join('')
      || '<option value="">No matching customers</option>';
  }

  function readIntoModel() {
    model.customer_name = $('#cname').value;
    model.customer_email = $('#cemail').value;
    model.customer_phone = $('#cphone').value;
    model.job_address = $('#caddr').value;
    model.job_city = $('#ccity').value;
    model.issue_date = $('#issue').value;
    model.due_date = $('#due').value;
    model.biz_name = $('#biz_name').value;
    model.biz_owner = $('#biz_owner').value;
    model.biz_email = $('#biz_email').value;
    model.biz_phone = $('#biz_phone').value;
    model.biz_place = $('#biz_place').value;
    model.discount = $('#discount').value;
    model.tax = $('#tax').value;
    model.paid = $('#paid').value;
    model.notes = $('#notes').value;
    model.terms = $('#terms').value;
    model.items = $$('#lines tr').map((tr) => ({ description: $('.d', tr).value, quantity: $('.q', tr).value, rate: $('.r', tr).value }));
    if (mode === 'manual') model.client_id = null;
  }

  function payload() {
    readIntoModel();
    return {
      client_id: mode === 'existing' ? model.client_id : null,
      customer_name: model.customer_name,
      customer_email: model.customer_email,
      customer_phone: model.customer_phone,
      job_address: model.job_address,
      job_city: model.job_city,
      issue_date: model.issue_date,
      due_date: model.due_date,
      items: model.items,
      tax: model.tax,
      discount: model.discount,
      paid: model.paid,
      notes: model.notes,
      terms: model.terms,
      biz_name: model.biz_name,
      biz_owner: model.biz_owner,
      biz_email: model.biz_email,
      biz_phone: model.biz_phone,
      biz_place: model.biz_place,
    };
  }

  function showErrors() {
    const el = $('#errs');
    if (!el) return;
    el.innerHTML = errors.length ? `<div class="sample">${errors.map((e) => `<div>${h(e)}</div>`).join('')}</div>` : '';
  }

  function refreshTotals() {
    const body = {
      items: $$('#lines tr').map((tr) => ({ description: $('.d', tr).value, quantity: $('.q', tr).value, rate: $('.r', tr).value })),
      tax: $('#tax').value,
      discount: $('#discount').value,
      paid: $('#paid').value,
    };
    const priced = priceInvoice(body);
    $$('#lines tr').forEach((tr) => {
      const line = previewLine({ description: $('.d', tr).value, quantity: $('.q', tr).value, rate: $('.r', tr).value });
      $('.amt', tr).textContent = line && line.amount_cents != null ? formatCents(line.amount_cents) : '';
    });
    if (!priced.ok) {
      const hard = priced.errors.filter((e) => !/at least one line/i.test(e));
      $('#tot').innerHTML = hard.length ? hard.map((e) => `<div class="money-err">${h(e)}</div>`).join('') : '<div class="grand"><span>Balance due</span><span>$0.00</span></div>';
      return;
    }
    const t = priced.value;
    $('#tot').innerHTML = `<div><span>Subtotal</span><span>${h(formatCents(t.subtotal_cents))}</span></div>
      <div><span>Discount</span><span>${h(formatCents(t.discount_cents))}</span></div>
      <div><span>Tax</span><span>${h(formatCents(t.tax_cents))}</span></div>
      <div><span>Total</span><span>${h(formatCents(t.total_cents))}</span></div>
      <div><span>Deposit / paid</span><span>${h(formatCents(t.paid_cents))}</span></div>
      <div class="grand"><span>Balance due</span><span>${h(formatCents(t.balance_cents))}</span></div>`;
  }

  function bind() {
    fillPicker();
    $('#modeEx').onclick = () => { readIntoModel(); mode = 'existing'; paint(); };
    $('#modeMan').onclick = () => { readIntoModel(); mode = 'manual'; model.client_id = null; paint(); };
    const search = $('#csearch');
    if (search) search.oninput = () => fillPicker(search.value);
    const sel = $('#cid');
    if (sel) sel.onchange = () => {
      const c = clients.find((x) => String(x.id) === sel.value);
      if (!c) return;
      applyClient(model, c);
      if (model.id) model.dirty = true;
      $('#cname').value = model.customer_name;
      $('#cemail').value = model.customer_email;
      $('#cphone').value = model.customer_phone;
      $('#caddr').value = model.job_address;
      $('#ccity').value = model.job_city;
      $('#linked').textContent = 'Linked to this customer. Edits here stay on the invoice and do not change the customer record.';
    };
    ['#discount', '#tax', '#paid'].forEach((s) => { const el = $(s); if (el) el.oninput = refreshTotals; });
    const add = $('#addLine');
    if (add) add.onclick = () => { readIntoModel(); if (model.id) model.dirty = true; model.items.push(blankLine()); paintLines(); refreshTotals(); };
    const save = $('#save');
    if (save) save.onclick = onSave;
    const del = $('#del');
    if (del) del.onclick = onDelete;
    $$('[data-st]').forEach((b) => (b.onclick = () => onStatus(b.dataset.st)));
    const prep = $('#prep');
    if (prep) prep.onclick = onEmail;
    const shareBtn = $('#sharePdf');
    if (shareBtn) shareBtn.onclick = onShare;
    v.querySelectorAll('input, textarea').forEach((el) => {
      if (el.id === 'csearch' || el.disabled) return;
      el.addEventListener('input', () => { if (model.id) model.dirty = true; });
    });
    const cname = $('#cname');
    if (cname && isNew && !model.customer_name) cname.focus();
    prefetchPdf();
  }

  async function prefetchPdf() {
    if (!model.id) return;
    const key = pdfCacheKey(model);
    if (!key || (sharedPdf && sharedPdf.key === key)) return;
    const gen = ++pdfGen;
    const url = invoicePdfUrl(model.id);
    try {
      const file = await loadInvoicePdf((path, opts) => fetch(path, opts), url);
      if (gen !== pdfGen || pdfCacheKey(model) !== key) return;
      sharedPdf = { key, file };
    } catch {
      if (gen === pdfGen) sharedPdf = null;
    }
  }

  function onShare() {
    if (!model.id) return;
    if (model.dirty) {
      toast('Save the invoice first. Share uses the saved PDF, not unsaved edits.');
      return;
    }
    const key = pdfCacheKey(model);
    const file = sharedPdf && sharedPdf.key === key ? sharedPdf.file : null;
    if (!file) {
      toast('The PDF is not ready yet. Use Download PDF, or try Text or share PDF again in a moment.');
      prefetchPdf();
      return;
    }
    const nav = navigator;
    sharePdfFile(file, {
      share: typeof nav.share === 'function' ? nav.share.bind(nav) : null,
      canShare: typeof nav.canShare === 'function' ? nav.canShare.bind(nav) : null,
    }).then((result) => {
      if (result.ok || result.reason === 'cancelled') return;
      toast('This browser cannot attach the PDF in a share sheet. Download the PDF and attach it in Messages yourself.');
    });
  }

  async function onSave() {
    const body = payload();
    const check = validateInvoiceInput(body, { today: todayISO() });
    if (!check.ok) { errors = check.errors; showErrors(); toast(check.errors[0]); return; }
    errors = [];
    showErrors();
    try {
      const res = model.id
        ? await api('/api/invoices/' + model.id, { method: 'PUT', body })
        : await api('/api/invoices', { method: 'POST', body });
      toast('Invoice saved');
      if (!model.id) location.hash = '#invoice/' + res.invoice.id;
      else { model = fromRecord(res.invoice); paint(); }
    } catch (e) { toast(e.message); }
  }

  async function onDelete() {
    if (!confirm('Delete this draft invoice?')) return;
    try {
      await api('/api/invoices/' + model.id, { method: 'DELETE' });
      toast('Draft deleted');
      location.hash = '#invoices';
    } catch (e) { toast(e.message); }
  }

  async function onStatus(status) {
    try {
      const res = await api('/api/invoices/' + model.id + '/status', { method: 'POST', body: { status } });
      model = fromRecord(res.invoice);
      toast('Marked ' + (STATUS_LABEL[status] || status));
      paint();
    } catch (e) { toast(e.message); }
  }

  async function onEmail() {
    try {
      const res = await api('/api/invoices/' + model.id + '/prepare-email', { method: 'POST', body: {} });
      const email = res.email;
      const platform = detectGmailPlatform(navigator.userAgent, { maxTouchPoints: navigator.maxTouchPoints || 0 });
      const mobile = platform === 'ios' || platform === 'android';
      const pdfHref = invoicePdfUrl(model.id);
      const m = modal(`<button class="x" type="button">×</button><h2>Prepare email</h2>
        <div class="sample"><b>Nothing is sent.</b> Gmail opens a compose window with the recipient, subject, and message. The PDF is not attached. Download it, attach that file in Gmail, then press Send yourself.</div>
        <p class="inv-help" id="gmailNote">${email.to ? '' : 'No customer email is saved on this invoice, so the To line will be empty. '}${mobile ? 'If the Gmail app does not open, it may not be installed. Use Gmail in the browser. This page cannot tell whether the app is installed. ' : ''}${platform === 'android' ? 'On Android, Chrome opens Gmail in the browser when the app is not installed. ' : ''}${h(email.instructions || '')}</p>
        <label>To</label><input id="eto" value="${h(email.to || '')}" readonly>
        <label>Subject</label><input id="esub" value="${h(email.subject || '')}">
        <label>Message</label><textarea id="ebody" style="min-height:200px"></textarea>
        <div class="row" style="margin-top:14px">
          <a class="btn" id="epdf" href="${pdfHref}">Download PDF</a>
          <button type="button" class="btn" id="ecopy">Copy message</button>
          <span class="spacer"></span>
          ${mobile ? '<a class="btn primary" id="egmail-app">Open Gmail app</a>' : ''}
          <a class="btn ${mobile ? '' : 'primary'}" id="egmail-web" target="_blank" rel="noopener noreferrer">${mobile ? 'Open Gmail in the browser' : 'Open Gmail compose'}</a>
        </div>`);
      $('#ebody', m).value = email.body || '';
      const applyLinks = () => {
        const links = gmailComposeLinks({ to: $('#eto', m).value, subject: $('#esub', m).value, body: $('#ebody', m).value }, platform);
        $('#egmail-web', m).setAttribute('href', links.web_url);
        const app = $('#egmail-app', m);
        if (app && links.app_url) app.setAttribute('href', links.app_url);
      };
      applyLinks();
      $('#esub', m).oninput = applyLinks;
      $('#ebody', m).oninput = applyLinks;
      $('#ecopy', m).onclick = async () => {
        const text = `To: ${$('#eto', m).value}\nSubject: ${$('#esub', m).value}\n\n${$('#ebody', m).value}\n\nAttach the downloaded PDF before you send. Nothing was sent from the dashboard.`;
        try { await navigator.clipboard.writeText(text); } catch { /* clipboard may be blocked */ }
        toast('Copied. Attach the PDF in your email app, then press Send.');
      };
    } catch (e) { toast(e.message); }
  }

  paint();
}

function applyClient(model, c) {
  model.client_id = c.id;
  model.customer_name = c.name || '';
  model.customer_email = c.email || '';
  model.customer_phone = c.phone || '';
  model.job_address = c.address || '';
  model.job_city = c.city || '';
}
