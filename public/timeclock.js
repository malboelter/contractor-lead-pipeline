// Time clock math. Hours follow the America/Chicago calendar. Nothing here signs an employee in.

export function chicagoDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function chicagoWeek(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  const ymd = chicagoDate(date);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short' }).format(date);
  const offset = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[weekday];
  const [y, m, d] = ymd.split('-').map(Number);
  const startUtc = new Date(Date.UTC(y, m - 1, d));
  startUtc.setUTCDate(startUtc.getUTCDate() - offset);
  const endUtc = new Date(startUtc);
  endUtc.setUTCDate(endUtc.getUTCDate() + 6);
  const iso = (dt) => dt.toISOString().slice(0, 10);
  return { start: iso(startUtc), end: iso(endUtc) };
}

export function entryMinutes(entry) {
  if (!entry || !entry.clock_in_at || !entry.clock_out_at) return null;
  const start = new Date(entry.clock_in_at).getTime();
  const end = new Date(entry.clock_out_at).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const breakMinutes = Math.max(0, Number(entry.break_minutes) || 0);
  const minutes = Math.round((end - start) / 60000) - breakMinutes;
  if (minutes < 0) return null;
  return minutes;
}

export function summarizeWeek(entries, employees, week) {
  const people = new Map(employees.map((emp) => [emp.id, { ...emp, minutes: 0, cost_cents: 0, jobs: new Map() }]));
  for (const entry of entries) {
    if (!entry.clock_out_at) continue;
    if (chicagoDate(entry.clock_in_at) < week.start || chicagoDate(entry.clock_in_at) > week.end) continue;
    const minutes = entryMinutes(entry);
    if (minutes == null) continue;
    const person = people.get(entry.employee_id);
    if (!person) continue;
    person.minutes += minutes;
    const rate = Number(person.hourly_rate_cents);
    const cost = Number.isFinite(rate) && rate > 0 ? Math.round(minutes / 60 * rate) : 0;
    person.cost_cents += cost;
    const jobKey = entry.estimate_id || 0;
    const job = person.jobs.get(jobKey) || { estimate_id: entry.estimate_id || null, minutes: 0, cost_cents: 0 };
    job.minutes += minutes;
    job.cost_cents += cost;
    person.jobs.set(jobKey, job);
  }
  return [...people.values()].map((person) => {
    const hours = Math.round(person.minutes) / 60;
    const overtime = Math.max(0, hours - 40);
    return {
      employee_id: person.id,
      name: person.name,
      hourly_rate_cents: person.hourly_rate_cents,
      minutes: person.minutes,
      hours,
      overtime_hours: Math.round(overtime * 100) / 100,
      cost_cents: person.cost_cents,
      jobs: [...person.jobs.values()],
    };
  });
}

export function csvEscape(value) {
  const text = String(value ?? '');
  if (/[",\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
  return text;
}
