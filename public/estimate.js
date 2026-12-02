import { money } from './calc.js';
const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (s) => { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T') + 'Z'); return isNaN(d) ? s : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' }); };
const fmtT = (s) => { const d = new Date(String(s).replace(' ', 'T') + 'Z'); return isNaN(d) ? s : d.toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }) + ' CT'; };
const wordmark = (name) => h(name || '');
const r2 = (n) => Math.round(n * 100) / 100;
const tok = location.pathname.split('/').pop();
const preview = new URLSearchParams(location.search).get('preview') === '1';
const p = document.getElementById('p');
let D = null;

async function load(noCount) {
  const r = await fetch('/api/public/estimates/' + encodeURIComponent(tok) + (preview || noCount ? '?preview=1' : ''));
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { p.innerHTML = `<div class="in"><h1>Estimate not found</h1><p class="muted">${h(d.error || '')}</p></div>`; return; }
  D = d; render();
}

function totals(e, chosen) {
  const inc = e.items.filter((l) => !l.optional || chosen.has(l.id));
  let pre = r2(inc.reduce((a, l) => a + l.amount, 0));
  let min = 0;
  if (inc.length && e.minimum_job > 0 && pre < e.minimum_job) { min = r2(e.minimum_job - pre); pre = r2(e.minimum_job); }
  const tax = r2(pre * (e.tax_pct || 0) / 100), total = r2(pre + tax);
  return { sub: r2(pre - min), min, tax, total, deposit: r2(total * (e.deposit_pct || 0) / 100) };
}

function render() {
  const e = D.estimate, c = D.company;
  document.title = `${e.number} · ${c.name || 'Estimate'}`;
  const qty = (n) => (Number(n) % 1 ? Number(n).toFixed(2) : String(n));
  const chosen = new Set(e.items.filter((l) => l.optional && l.selected).map((l) => l.id));
  const req = e.items.filter((l) => !l.optional), opts = e.items.filter((l) => l.optional);
  const live = e.can_sign; // options can be changed until signed
  const row = (l) => `<tr class="${l.optional ? 'opt' : ''}"><td>${l.optional ? `<label class="optl"><input type="checkbox" data-o="${l.id}" ${chosen.has(l.id) ? 'checked' : ''} ${live ? '' : 'disabled'}> ${h(l.description)}</label>` : h(l.description)}</td><td class="num">${qty(l.quantity)} ${h(l.unit || '')}</td><td class="num">${money(l.rate)}</td><td class="num">${l.optional && !chosen.has(l.id) && !live ? '<span class="muted">Not selected</span>' : money(l.amount)}</td></tr>`;
  p.innerHTML = `<header class="hero"><picture><source srcset="/brand/logo-full-600.webp" type="image/webp"><img class="hlogo" src="/brand/logo-full-600.png" alt="${h(c.name || 'Acme Painting')}" width="300" height="200" decoding="async"></picture>
    <div class="hc">${c.address ? `<div>${h(c.address)}</div>` : ''}${c.phone ? `<div>${h(c.phone)}</div>` : ''}${c.email ? `<div>${h(c.email)}</div>` : ''}</div></header>
  ${e.status === 'draft' ? '<div class="draft">DRAFT · not sent yet</div>' : ''}
  ${e.status === 'accepted' || e.status === 'completed' ? '<div class="okbar">✔ Accepted' + (e.signed ? ' & signed ' + h(fmt(e.signed.at)) : '') + '</div>' : ''}
  ${e.status === 'declined' ? '<div class="draft">This estimate was declined.</div>' : ''}
  <div class="in">
    <div class="top"><div><h1 class="cname">${wordmark(c.name)}</h1><div class="muted">${h(c.tagline || 'Interior and exterior painting')}</div></div>
      <div class="right"><h2>Estimate</h2><div class="muted">${h(e.number)}</div><div class="muted">${fmt(e.sent_at || e.created_at)}</div>${c.valid_days ? `<div class="muted">Valid for ${h(c.valid_days)} days</div>` : ''}</div></div>
    <div class="meta"><div><div class="lbl">Prepared For</div><b>${h(e.client.name)}</b><div>${h([e.client.address, e.client.city].filter(Boolean).join(', '))}</div></div>
      <div class="right"><div class="lbl">Project</div><b>${h(e.title || 'Painting Project')}</b></div></div>
    <table><thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead>
    <tbody>${req.map(row).join('')}</tbody>
    ${opts.length ? `<tbody class="optgroup"><tr><td colspan="4" class="opth">✨ Optional Upgrades ${live ? '<span class="muted">· tick any you would like added</span>' : ''}</td></tr>${opts.map(row).join('')}</tbody>` : ''}</table>
    <div class="totals" id="tot"></div>
    ${e.notes ? `<div class="box"><div class="lbl">Notes</div>${h(e.notes)}</div>` : ''}
    ${(e.photos || []).length ? `<div class="photos"><div class="lbl">Project Photos</div><div class="pg">${e.photos.map((ph) => `<figure><a href="${h(ph.url)}" target="_blank" rel="noopener"><img src="${h(ph.url)}" alt="${h(ph.caption || 'Project photo')}" loading="lazy"></a>${ph.caption ? `<figcaption>${h(ph.caption)}</figcaption>` : ''}</figure>`).join('')}</div></div>` : ''}
    ${c.terms ? `<div class="box"><div class="lbl">Terms</div>${h(c.terms)}</div>` : ''}
    <div id="sign"></div><div id="pay"></div>
    <p class="muted" style="margin-top:26px;text-align:center">Thank you for the opportunity! Questions? ${h(c.phone || '')} ${h(c.email || '')}</p>
  </div>`;
  const drawTot = () => {
    const t = live ? totals(e, chosen) : { sub: e.subtotal, min: e.min_adjust, tax: e.tax_amt, total: e.total, deposit: e.deposit_amt };
    document.getElementById('tot').innerHTML = `<div><span>Subtotal</span><span>${money(t.sub)}</span></div>
      ${t.min ? `<div><span>Minimum Job Adjustment</span><span>${money(t.min)}</span></div>` : ''}
      ${t.tax ? `<div><span>Tax (${e.tax_pct}%)</span><span>${money(t.tax)}</span></div>` : ''}
      <div class="grand"><span>Total</span><span>${money(t.total)}</span></div>
      ${t.deposit ? `<div><span>Deposit Due (${e.deposit_pct}%)</span><span>${money(t.deposit)}</span></div>` : ''}`;
  };
  drawTot();
  document.querySelectorAll('[data-o]').forEach((cb) => (cb.onchange = () => { cb.checked ? chosen.add(Number(cb.dataset.o)) : chosen.delete(Number(cb.dataset.o)); drawTot(); }));
  const sign = document.getElementById('sign');
  if (e.signed) {
    sign.innerHTML = `<div class="sigblock"><div class="lbl">Accepted & Signed</div><img src="${h(e.signed.signature)}" alt="Signature of ${h(e.signed.name)}"><div><b>${h(e.signed.name)}</b></div><div class="muted">${h(fmtT(e.signed.at))}</div></div>`;
  } else if (e.can_sign && !preview) {
    sign.innerHTML = `<div class="signbox noprint"><h2>Accept This Estimate</h2>
      <label class="lbl" for="nm">Your Full Name</label><input id="nm" autocomplete="name" placeholder="Type your full name">
      <div class="lbl" style="margin-top:12px">Signature <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">· draw with your finger or mouse</span></div>
      <canvas id="pad" width="700" height="180" aria-label="Signature pad"></canvas>
      <div style="text-align:right"><button class="link" id="clr" type="button">Clear signature</button></div>
      <label class="agree"><input type="checkbox" id="ag"> I have read and agree to the estimate and terms above, including any optional upgrades I selected.</label>
      <div class="err" id="err"></div>
      <div class="acts"><button class="btn big" id="acc" type="button">Accept & Sign</button><button class="link" id="dec" type="button">Decline estimate</button></div>
      <div id="decbox" style="display:none"><label class="lbl" for="why">Reason (optional)</label><textarea id="why" placeholder="Let us know if anything should change"></textarea><button class="btn ghost" id="decgo" type="button">Confirm Decline</button></div>
    </div>`;
    const pad = document.getElementById('pad'), ctx = pad.getContext('2d'); let drawing = false, inked = 0;
    ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#12302D';
    const pos = (ev) => { const b = pad.getBoundingClientRect(); return [(ev.clientX - b.left) * pad.width / b.width, (ev.clientY - b.top) * pad.height / b.height]; };
    pad.addEventListener('pointerdown', (ev) => { drawing = true; pad.setPointerCapture(ev.pointerId); const [x, y] = pos(ev); ctx.beginPath(); ctx.moveTo(x, y); ev.preventDefault(); });
    pad.addEventListener('pointermove', (ev) => { if (!drawing) return; const [x, y] = pos(ev); ctx.lineTo(x, y); ctx.stroke(); inked++; ev.preventDefault(); });
    const end = () => { drawing = false; }; pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
    document.getElementById('clr').onclick = () => { ctx.clearRect(0, 0, pad.width, pad.height); inked = 0; };
    const err = (m) => (document.getElementById('err').textContent = m || '');
    document.getElementById('acc').onclick = async () => {
      const name = document.getElementById('nm').value.trim();
      if (name.length < 2) return err('Please type your full name.');
      if (inked < 5) return err('Please draw your signature in the box.');
      if (!document.getElementById('ag').checked) return err('Please tick the box to agree to the terms.');
      err(''); const b = document.getElementById('acc'); b.disabled = true; b.textContent = 'Submitting…';
      const r = await fetch(location.pathname.replace('/e/', '/api/public/estimates/') + '/accept', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, signature: pad.toDataURL('image/png'), agree: true, options: [...chosen] }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { err(d.error || 'Something went wrong. Please try again.'); b.disabled = false; b.textContent = 'Accept & Sign'; return; }
      await load(true); window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    document.getElementById('dec').onclick = () => { document.getElementById('decbox').style.display = 'block'; };
    document.getElementById('decgo').onclick = async () => {
      if (!confirm('Decline this estimate?')) return;
      const r = await fetch(location.pathname.replace('/e/', '/api/public/estimates/') + '/decline', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason: document.getElementById('why').value }) });
      if (r.ok) load(true); else err('Could not decline. Please call us.');
    };
  } else if (e.can_sign && preview) {
    sign.innerHTML = '<div class="box noprint">Preview mode: your client will see Accept & Sign and Decline here. Views from this preview are not counted.</div>';
  }
  drawPay(e);
}

function drawPay(e) {
  const el = document.getElementById('pay'), pm = e.payment;
  if (!pm || !['accepted', 'completed'].includes(e.status)) { el.innerHTML = ''; return; }
  const justPaid = new URLSearchParams(location.search).get('paid') === '1';
  let html = '';
  if (pm.status === 'paid') html = `<div class="paybox paid"><div class="lbl">Payment</div><b>Paid in full · ${money(pm.paid)}</b><div class="muted">Thank you!</div></div>`;
  else {
    const parts = [];
    if (pm.status === 'deposit_paid') parts.push(`<div><b>Deposit received · ${money(pm.paid)}</b></div><div class="muted">Balance remaining: ${money(pm.balance_due)}</div>`);
    if (justPaid && pm.status === 'unpaid') parts.push('<div><b>Thank you! Your payment is processing.</b> This page updates once it clears.</div>');
    let btns = '';
    if (pm.can_pay && !preview) btns = `<div class="acts noprint" style="margin-top:10px">${pm.deposit_due >= 0.5 ? `<button class="btn big" data-pay="deposit">Pay deposit · ${money(pm.deposit_due)}</button>` : ''}${pm.balance_due >= 0.5 ? `<button class="btn ${pm.deposit_due >= 0.5 ? 'ghost' : 'big'}" data-pay="balance">${pm.deposit_due >= 0.5 ? 'Pay full amount' : 'Pay balance'} · ${money(pm.balance_due)}</button>` : ''}</div><div class="muted noprint" style="font-size:13px;margin-top:6px">Secure card payment by Stripe.</div><div class="err" id="payErr"></div>`;
    else if (pm.can_pay && preview) btns = '<div class="muted noprint" style="font-size:13px">Preview: your client sees Pay buttons here.</div>';
    if (parts.length || btns) html = `<div class="paybox"><div class="lbl">Payment</div>${parts.join('')}${btns}</div>`;
  }
  el.innerHTML = html;
  el.querySelectorAll('[data-pay]').forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    const r = await fetch(location.pathname.replace('/e/', '/api/public/estimates/') + '/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: b.dataset.pay }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.url) location.href = d.url; else { document.getElementById('payErr').textContent = d.error || 'Could not start payment. Please call us.'; b.disabled = false; }
  }));
}
load().catch((err) => { p.innerHTML = `<div class="in">Could not load: ${h(err.message)}</div>`; });
