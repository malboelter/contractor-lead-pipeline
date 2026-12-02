import { chicagoWeek, entryMinutes } from './timeclock.js';

export async function viewTimeclock(v, ctx) {
  const { api, $, $$, toast, h, emptyState, modal, closeModal } = ctx;
  const [people, estimates] = await Promise.all([
    api('/api/employees'),
    api('/api/estimates').catch(() => ({ estimates: [] })),
  ]);
  let employees = people.employees || [];
  let open = people.open || [];
  let weekDate = new Date().toISOString();
  const jobs = (estimates.estimates || []).filter((row) => row.status === 'accepted' || row.status === 'completed');
  const jobName = (id) => {
    const job = (estimates.estimates || []).find((row) => row.id === id);
    return job ? (job.title || job.number || ('Job ' + job.id)) : '';
  };
  const draw = async () => {
    const week = await api('/api/timeclock/week?date=' + encodeURIComponent(weekDate));
    const openIds = new Set(open.map((entry) => entry.employee_id));
    const active = employees.filter((emp) => emp.active);
    v.innerHTML = `<div class="head"><div><h1>Time clock</h1><p>Hours for people who work here. Nothing is sent, and this does not change a quote or an invoice.</p></div>
      <button type="button" class="btn primary" id="addEmp">Add employee</button></div>
      ${active.length ? `<div id="clockList">${active.map((emp) => clockCard(emp, open.find((entry) => entry.employee_id === emp.id), h, jobs)).join('')}</div>` : emptyState('timeclock', 'No employees yet', 'When you hire someone, add them here. No one is on the clock until you do. Sign-in stays your Google account.', '')}
      <div class="card" style="margin-top:14px"><div class="row"><h2 style="margin:0">Week of ${h(week.week.start)} to ${h(week.week.end)}</h2>
        <span class="spacer"></span><button type="button" class="btn sm" id="prevWeek">Previous</button><button type="button" class="btn sm" id="nextWeek">Next</button></div>
        <p class="small muted">Monday through Sunday, America/Chicago. A shift counts in the week it starts. Overtime is time past 40 hours.</p>
        ${(week.people || []).filter((person) => person.minutes || active.some((emp) => emp.id === person.employee_id)).map((person) => `<div class="expense-row"><div><b>${h(person.name)}</b><div class="small muted">${hoursText(person.hours)} h${person.overtime_hours ? ' · OT ' + hoursText(person.overtime_hours) + ' h' : ''}${person.cost_cents ? ' · ' + money(person.cost_cents) : ''}</div>${locationLines(week.entries, person.employee_id, h, jobName)}</div></div>`).join('') || '<p class="small muted">No completed shifts this week.</p>'}
        <p class="small muted">A map link opens that clock reading in Google Maps. Job addresses are stored as text, so distance from the job site is not calculated.</p>
        <div class="row" style="margin-top:10px"><label class="small" for="csvFrom">From</label><input id="csvFrom" type="date" value="${h(week.week.start)}" style="max-width:160px"><label class="small" for="csvTo">To</label><input id="csvTo" type="date" value="${h(week.week.end)}" style="max-width:160px"><a class="btn sm" id="csvLink" href="/api/timeclock/export.csv?from=${h(week.week.start)}&to=${h(week.week.end)}">Download CSV</a></div>
      </div>
      <div class="card" style="margin-top:14px"><h2>Add a past shift</h2>
        <form id="manualShift" class="builder-form"><div class="grid g2" style="gap:0 12px">
          <div><label for="msEmp">Employee</label><select id="msEmp">${employees.map((emp) => `<option value="${emp.id}">${h(emp.name)}</option>`).join('')}</select></div>
          <div><label for="msJob">Job</label><select id="msJob"><option value="">No job</option>${jobs.map((job) => `<option value="${job.id}">${h(job.title || ('Job ' + job.id))}</option>`).join('')}</select></div>
          <div><label for="msIn">Clock in</label><input id="msIn" type="datetime-local" required></div>
          <div><label for="msOut">Clock out</label><input id="msOut" type="datetime-local" required></div>
          <div><label for="msBreak">Break minutes</label><input id="msBreak" inputmode="numeric" value="0"></div>
          <div><label for="msNotes">Notes</label><input id="msNotes" maxlength="500"></div>
        </div><p id="msErr" class="form-error" role="alert" hidden></p>
        <div class="row add-post-actions"><span class="spacer"></span><button type="submit" class="btn primary">Save shift</button></div></form></div>
      ${employees.some((emp) => !emp.active) ? `<div class="card" style="margin-top:14px"><h2>Inactive</h2>${employees.filter((emp) => !emp.active).map((emp) => `<div class="row"><span>${h(emp.name)}</span><span class="spacer"></span><button type="button" class="btn sm" data-on="${emp.id}">Reactivate</button></div>`).join('')}</div>` : ''}`;
    $$('[data-in]', v).forEach((btn) => (btn.onclick = () => punch(btn, 'in')));
    $$('[data-out]', v).forEach((btn) => (btn.onclick = () => punch(btn, 'out')));
    $$('[data-off]', v).forEach((btn) => (btn.onclick = () => deactivate(btn.dataset.off)));
    $$('[data-on]', v).forEach((btn) => (btn.onclick = () => setActive(btn.dataset.on, true)));
    $$('[data-edit-entry]', v).forEach((btn) => (btn.onclick = () => editOpen(open.find((entry) => entry.id === Number(btn.dataset.editEntry)))));
    $('#addEmp').onclick = () => employeeForm(null);
    $('#prevWeek').onclick = () => { weekDate = shiftWeek(week.week.start, -7); draw(); };
    $('#nextWeek').onclick = () => { weekDate = shiftWeek(week.week.end, 2); draw(); };
    $('#csvFrom').onchange = () => updateCsv();
    $('#csvTo').onchange = () => updateCsv();
    $('#manualShift').onsubmit = saveManual;
    if (openIds.size) startTicker();
  };
  function updateCsv() {
    const link = $('#csvLink');
    if (link) link.href = '/api/timeclock/export.csv?from=' + $('#csvFrom').value + '&to=' + $('#csvTo').value;
  }
  async function refreshPeople() {
    const fresh = await api('/api/employees');
    employees = fresh.employees || [];
    open = fresh.open || [];
    await draw();
  }
  async function punch(btn, dir) {
    btn.disabled = true;
    const id = btn.dataset.in || btn.dataset.out;
    try {
      const location = await captureLocation();
      if (dir === 'in') {
        const job = $('#job-' + id);
        await api('/api/time-entries/clock-in', { method: 'POST', body: { employee_id: Number(id), estimate_id: job && job.value ? Number(job.value) : null, location } });
        toast(location.location_status ? 'Clocked in. No location.' : 'Clocked in');
      } else {
        await api('/api/time-entries/clock-out', { method: 'POST', body: { employee_id: Number(id), location } });
        toast(location.location_status ? 'Clocked out. No location.' : 'Clocked out');
      }
      await refreshPeople();
    } catch (e) { btn.disabled = false; toast(e.message); }
  }
  async function deactivate(id) {
    if (!confirm('Deactivate this employee? Their past hours stay. They cannot clock in until you reactivate them.')) return;
    const emp = employees.find((row) => row.id === Number(id));
    try {
      await api('/api/employees/' + id, { method: 'PUT', body: { ...emp, hourly_rate_cents: emp.hourly_rate_cents, active: false } });
      toast('Employee deactivated');
      await refreshPeople();
    } catch (e) { toast(e.message); }
  }
  async function setActive(id, active) {
    const emp = employees.find((row) => row.id === Number(id));
    try {
      await api('/api/employees/' + id, { method: 'PUT', body: { ...emp, active } });
      toast(active ? 'Employee reactivated' : 'Employee deactivated');
      await refreshPeople();
    } catch (e) { toast(e.message); }
  }
  function employeeForm(row) {
    const m = modal(`<button class="x" type="button" aria-label="Close">×</button><h2>${row ? 'Edit employee' : 'Add employee'}</h2>
      <form id="empForm" class="builder-form">
        <label for="empName">Name</label><input id="empName" required maxlength="80" value="${h(row && row.name)}">
        <label for="empPhone">Phone</label><input id="empPhone" maxlength="40" value="${h(row && row.phone)}">
        <label for="empEmail">Email</label><input id="empEmail" maxlength="200" value="${h(row && row.email)}">
        <label for="empRate">Hourly rate (optional)</label><input id="empRate" inputmode="decimal" placeholder="0.00" value="${row && row.hourly_rate_cents != null ? (row.hourly_rate_cents / 100).toFixed(2) : ''}">
        <p id="empErr" class="form-error" role="alert" hidden></p>
        <div class="row add-post-actions"><button type="button" class="btn" id="empCancel">Cancel</button><span class="spacer"></span><button class="btn primary" type="submit">Save</button></div>
      </form>`);
    $('#empCancel', m).onclick = () => closeModal();
    $('#empForm', m).onsubmit = async (ev) => {
      ev.preventDefault();
      const err = $('#empErr', m);
      const dollars = $('#empRate', m).value.trim();
      let hourly = null;
      if (dollars) {
        const cents = Math.round(Number(dollars) * 100);
        if (!Number.isFinite(cents) || cents < 0) { err.hidden = false; err.textContent = 'Enter an hourly rate like 28.50, or leave it blank.'; return; }
        hourly = cents;
      }
      try {
        await api(row ? '/api/employees/' + row.id : '/api/employees', { method: row ? 'PUT' : 'POST', body: { name: $('#empName', m).value, phone: $('#empPhone', m).value, email: $('#empEmail', m).value, hourly_rate_cents: hourly, active: row ? row.active : true } });
        closeModal();
        toast(row ? 'Employee saved' : 'Employee added');
        await refreshPeople();
      } catch (e) { err.hidden = false; err.textContent = e.message; }
    };
  }
  async function saveManual(ev) {
    ev.preventDefault();
    const err = $('#msErr');
    err.hidden = true;
    try {
      await api('/api/time-entries', { method: 'POST', body: {
        employee_id: Number($('#msEmp').value), estimate_id: $('#msJob').value ? Number($('#msJob').value) : null,
        clock_in_at: localInputToIso($('#msIn').value), clock_out_at: localInputToIso($('#msOut').value),
        break_minutes: Number($('#msBreak').value) || 0, notes: $('#msNotes').value,
      } });
      toast('Shift saved');
      await refreshPeople();
    } catch (e) { err.hidden = false; err.textContent = e.message; }
  }
  function editOpen(entry) {
    if (!entry) return;
    if (!confirm('Edit this open shift? The change will be marked as edited.')) return;
    const note = prompt('Note for this shift', entry.notes || '');
    if (note == null) return;
    api('/api/time-entries/' + entry.id, { method: 'PUT', body: { notes: note, clock_in_at: entry.clock_in_at, clock_out_at: entry.clock_out_at } })
      .then(() => { toast('Shift updated'); return refreshPeople(); })
      .catch((e) => toast(e.message));
  }
  function startTicker() {
    clearInterval(viewTimeclock.timer);
    viewTimeclock.timer = setInterval(() => {
      $$('[data-elapsed]').forEach((node) => {
        const start = node.getAttribute('data-elapsed');
        node.textContent = elapsedLabel(start);
      });
    }, 30000);
  }
  await draw();
}

function clockCard(emp, open, h, jobs) {
  const working = !!open;
  return `<article class="card lead-card">
    <div class="row"><h2 style="margin:0">${h(emp.name)}</h2><span class="spacer"></span>${working ? '<span class="pill reached_out">Clocked in</span>' : ''}</div>
    ${working ? `<p class="small" data-elapsed="${h(open.clock_in_at)}">${elapsedLabel(open.clock_in_at)}</p><p class="small muted">${open.estimate_id ? 'On a job' : 'No job selected'}</p>${placeHtml(open.clock_in_location, h)}` : `<label class="small" for="job-${emp.id}">Job (optional)</label><select id="job-${emp.id}"><option value="">No job</option>${jobs.map((job) => `<option value="${job.id}">${h(job.title || ('Job ' + job.id))}</option>`).join('')}</select>`}
    <div class="row" style="margin-top:10px">${working
      ? `<button type="button" class="btn primary" data-out="${emp.id}" style="min-height:48px">Clock out</button><button type="button" class="btn sm" data-edit-entry="${open.id}">Edit</button>`
      : `<button type="button" class="btn primary" data-in="${emp.id}" style="min-height:48px">Clock in</button>`}
      <span class="spacer"></span><button type="button" class="btn sm" data-off="${emp.id}">Deactivate</button></div>
  </article>`;
}

function captureLocation() {
  return new Promise((resolve) => {
    const geo = globalThis.navigator && navigator.geolocation;
    if (!geo || typeof geo.getCurrentPosition !== 'function') return resolve({ location_status: 'unavailable' });
    let settled = false;
    const finish = (value) => { if (settled) return; settled = true; resolve(value); };
    const timer = setTimeout(() => finish({ location_status: 'timeout' }), 8000);
    geo.getCurrentPosition((pos) => {
      clearTimeout(timer);
      const coords = pos && pos.coords || {};
      finish({ lat: coords.latitude, lng: coords.longitude, accuracy_m: coords.accuracy, captured_at: new Date(pos.timestamp || Date.now()).toISOString() });
    }, (err) => {
      clearTimeout(timer);
      const code = err && err.code;
      finish({ location_status: code === 1 ? 'denied' : code === 3 ? 'timeout' : 'unavailable' });
    }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 });
  });
}

function mapsLink(lat, lng) {
  return 'https://www.google.com/maps?q=' + encodeURIComponent(lat + ',' + lng);
}

function placeHtml(spot, h) {
  if (!spot) return '';
  if (spot.lat == null || spot.lng == null) return '<p class="small"><span class="pill">No location</span></p>';
  const accuracy = spot.accuracy_m == null ? '' : ' · ± ' + Math.round(Number(spot.accuracy_m)) + ' m';
  return `<p class="small"><a href="${h(mapsLink(spot.lat, spot.lng))}" target="_blank" rel="noopener noreferrer">Map</a>${h(accuracy)}</p>`;
}

function spotHtml(spot, h) {
  if (!spot || spot.lat == null || spot.lng == null) return '<span class="pill">No location</span>';
  const accuracy = spot.accuracy_m == null ? '' : ' ± ' + Math.round(Number(spot.accuracy_m)) + ' m';
  return `<a href="${h(mapsLink(spot.lat, spot.lng))}" target="_blank" rel="noopener noreferrer">Map</a>${h(accuracy)}`;
}

function locationLines(entries, employeeId, h, jobName) {
  const mine = (entries || []).filter((entry) => entry.employee_id === employeeId);
  if (!mine.length) return '';
  return mine.map((entry) => {
    const job = entry.estimate_id && jobName ? jobName(entry.estimate_id) : '';
    const out = entry.clock_out_at ? 'Out ' + spotHtml(entry.clock_out_location, h) : 'Still clocked in';
    return `<div class="small" style="margin-top:4px">${h(chicagoStamp(entry.clock_in_at))}${job ? ' · ' + h(job) : ''} · In ${spotHtml(entry.clock_in_location, h)} · ${out}</div>`;
  }).join('');
}

function chicagoStamp(iso) {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function elapsedLabel(iso) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  const h = Math.floor(mins / 60);
  return 'On the clock · ' + h + 'h ' + (mins % 60) + 'm';
}
function hoursText(hours) {
  const n = Math.round((Number(hours) || 0) * 100) / 100;
  return n.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
}
function money(cents) {
  const n = Number(cents) || 0;
  return '$' + (n / 100).toFixed(2);
}
function shiftWeek(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days, 18)).toISOString();
}
function localInputToIso(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

export { entryMinutes, chicagoWeek };
