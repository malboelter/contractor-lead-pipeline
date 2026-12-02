/** Today outreach card and the "Became client" link on a lead or builder. */
export function outreachCardHtml(outreach, esc) {
  const h = esc || ((value) => String(value ?? ''));
  if (!outreach) return '';
  if (!outreach.ready) {
    return `<div class="card outreach"><div class="card-h"><h2>Outreach</h2></div><p class="small muted" style="margin:0">Apply schema/migrations/019_outreach.sql once. Then this card counts Nextdoor, Craigslist, builders, and referral partners.</p></div>`;
  }
  const undated = ['nextdoor', 'craigslist', 'builders'].reduce((sum, key) => sum + (Number(outreach.undated && outreach.undated[key]) || 0), 0);
  const row = (source) => `<a class="outreach-row" href="${h(source.href)}"><span class="src">${h(source.label)}</span><span><b>${Number(source.today) || 0}</b><span>Today</span></span><span><b>${Number(source.month) || 0}</b><span>This month</span></span><span><b>${Number(source.converted) || 0}</b><span>Clients</span></span></a>`;
  const dated = undated
    ? `${undated} older reach-out${undated === 1 ? '' : 's'} ha${undated === 1 ? 's' : 've'} no saved time, so ${undated === 1 ? 'that row stays' : 'those rows stay'} off Today and This Month.`
    : 'Rows with no saved reach-out time stay off Today and This Month.';
  return `<div class="card outreach">
    <div class="card-h"><h2>Outreach</h2><span class="small muted">${h(outreach.month_label || '')} · Central Time</span></div>
    <div class="outreach-metrics">
      <div class="outreach-metric"><div class="k">Today</div><div class="v">${Number(outreach.today_total) || 0}</div><div class="s">Reach-outs</div></div>
      <div class="outreach-metric"><div class="k">This month</div><div class="v">${Number(outreach.month_total) || 0}</div><div class="s">${h(outreach.month_label || '')}</div></div>
      <div class="outreach-metric"><div class="k">Became clients</div><div class="v">${Number(outreach.converted_total) || 0}</div><div class="s">Linked reach-outs</div></div>
    </div>
    <div class="outreach-sources">${(outreach.sources || []).map(row).join('')}</div>
    <p class="small muted outreach-note">${dated} A client total counts a reach-out that is linked to a client. A partner counts once when a referred client is on file.</p>
  </div>`;
}

export async function becameClientModal(ctx, opts) {
  const { api, $, h, modal, closeModal, toast } = ctx;
  let clients = [];
  try {
    clients = (await api('/api/clients')).clients || [];
  } catch (e) { toast(e.message || 'Could not load clients'); return; }
  const linked = opts.linked;
  const options = clients.map((client) => `<option value="${h(client.id)}">${h(client.name)}</option>`).join('');
  const m = modal(`<button class="x" type="button" aria-label="Close">×</button>
    <h2 id="becameTitle">${h(opts.title || 'Became a client')}</h2>
    <p class="muted" style="margin-top:-4px">This links a client for the outreach count. It does not change the review status, the note, or send a message.</p>
    ${linked ? `<p class="note-ok">Linked to ${h(linked.name || 'a client')}.</p>` : ''}
    <form id="becameForm" class="add-post-form">
      <label for="becamePick">Existing client</label>
      <input id="becameFind" placeholder="Filter by name" autocomplete="off">
      <select id="becamePick" size="5">${options || '<option value="">No clients yet</option>'}</select>
      <div class="row add-post-actions">
        <button type="button" class="btn" id="becameClear"${linked ? '' : ' hidden'}>Remove link</button>
        <span class="spacer"></span>
        <button type="button" class="btn primary" id="becameUse">Link selected client</button>
      </div>
      <label for="becameName">Or add a new client</label>
      <input id="becameName" maxlength="200" autocomplete="name" placeholder="Name" value="${h(opts.suggestName || '')}">
      <div class="grid g2" style="gap:0 12px">
        <div><label for="becamePhone">Phone</label><input id="becamePhone" maxlength="50" autocomplete="tel" value="${h(opts.phone || '')}"></div>
        <div><label for="becameEmail">Email</label><input id="becameEmail" maxlength="200" autocomplete="email" value="${h(opts.email || '')}"></div>
      </div>
      <label for="becameCity">City</label>
      <input id="becameCity" maxlength="100" value="${h(opts.city || '')}">
      <p id="becameErr" class="form-error" role="alert" hidden></p>
      <div class="row add-post-actions"><span class="spacer"></span><button type="submit" class="btn primary" id="becameNew">Add client and link</button></div>
    </form>`);
  const box = $('.box', m);
  if (box) {
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'becameTitle');
  }
  const pick = $('#becamePick', m);
  const find = $('#becameFind', m);
  const err = $('#becameErr', m);
  const showErr = (msg) => { err.hidden = !msg; err.textContent = msg || ''; };
  const paint = () => {
    const q = find.value.trim().toLowerCase();
    const rows = clients.filter((client) => !q || String(client.name || '').toLowerCase().includes(q));
    pick.innerHTML = rows.length ? rows.map((client) => `<option value="${h(client.id)}">${h(client.name)}</option>`).join('') : '<option value="">No matching client</option>';
  };
  find.oninput = paint;
  let pending = false;
  const run = async (body, button) => {
    if (pending) return;
    showErr('');
    pending = true;
    button.disabled = true;
    try {
      await opts.save(body);
      closeModal();
      toast(body.clear ? 'Client link removed' : 'Linked to a client');
      if (opts.onDone) opts.onDone();
    } catch (e) {
      pending = false;
      button.disabled = false;
      showErr(e.message || 'Could not save that link.');
    }
  };
  $('#becameUse', m).onclick = () => {
    const id = Number(pick.value);
    if (!id) { showErr('Choose a client, or add a new one.'); return; }
    run({ client_id: id }, $('#becameUse', m));
  };
  const clear = $('#becameClear', m);
  if (clear) clear.onclick = () => run({ clear: true }, clear);
  $('#becameForm', m).onsubmit = (event) => {
    event.preventDefault();
    const name = $('#becameName', m).value.trim();
    if (!name) { showErr('Enter a name for the new client.'); $('#becameName', m).focus(); return; }
    run({
      name,
      phone: $('#becamePhone', m).value,
      email: $('#becameEmail', m).value,
      city: $('#becameCity', m).value,
      source: opts.source || '',
    }, $('#becameNew', m));
  };
  (find.value ? find : $('#becameName', m)).focus();
}
