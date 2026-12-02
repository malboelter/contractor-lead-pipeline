/** Reports: computed in JS so months and date ranges follow Central Time exactly. Data volume for a small painting company is tiny. */
import { json, STAGES } from './util.js';
import { stagePipelineValue } from './project.js';

const TZ = 'America/Chicago';
const utc = (s) => (s ? new Date(String(s).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? '' : 'Z')) : null);
const ctDay = (d) => d.toLocaleDateString('en-CA', { timeZone: TZ }); // YYYY-MM-DD
const ctMonth = (d) => ctDay(d).slice(0, 7);
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const WON = ['accepted', 'completed'];

export async function reports(db, url) {
  const today = ctDay(new Date());
  const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('from') || '') ? url.searchParams.get('from') : '0000-01-01';
  const to = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('to') || '') ? url.searchParams.get('to') : today;
  const inRange = (s) => { const d = utc(s); if (!d || isNaN(d)) return false; const k = ctDay(d); return k >= from && k <= to; };

  const [est, cl] = await Promise.all([
    db.prepare(`SELECT e.id, e.client_id, e.status, e.total, e.sent_at, e.accepted_at, e.declined_at, e.completed_at, e.created_at FROM estimates e`).all(),
    db.prepare(`SELECT c.id, c.stage, c.source, c.created_at, c.referred_by_partner_id, c.agreed_amount, p.name AS partner_name FROM clients c LEFT JOIN partners p ON p.id = c.referred_by_partner_id`).all(),
  ]);
  const E = est.results, C = cl.results;

  // Activity in range (each event counted by its own date)
  const sent = E.filter((e) => e.sent_at && inRange(e.sent_at));
  const accepted = E.filter((e) => e.accepted_at && WON.includes(e.status) && inRange(e.accepted_at));
  const declined = E.filter((e) => e.status === 'declined' && e.declined_at && inRange(e.declined_at));
  const sum = (a) => r2(a.reduce((x, e) => x + (Number(e.total) || 0), 0));

  // Close rate: of estimates SENT in the range, how many were won (by count and by dollars).
  const sentWon = sent.filter((e) => WON.includes(e.status));
  const sentDeclined = sent.filter((e) => e.status === 'declined');
  const closeCount = sent.length ? sentWon.length / sent.length : null;
  const closeDollars = sum(sent) ? sum(sentWon) / sum(sent) : null;
  const decided = sentWon.length + sentDeclined.length;
  const days = accepted.map((e) => (utc(e.accepted_at) - utc(e.sent_at || e.created_at)) / 86400000).filter((d) => d >= 0);

  // Pipeline value by stage (current snapshot): accepted/completed estimate, else agreed amount if no estimate, else latest estimate. Never sum both.
  const byClient = new Map();
  for (const e of E) { const arr = byClient.get(e.client_id) || []; arr.push(e); byClient.set(e.client_id, arr); }
  const stages = STAGES.map((s) => {
    const cs = C.filter((c) => c.stage === s.key);
    const value = r2(cs.reduce((x, c) => x + stagePipelineValue(c, byClient.get(c.id) || []), 0));
    return { key: s.key, label: s.label, clients: cs.length, value };
  });

  // Monthly trend (CT months). Range "all" shows the last 12 months.
  const months = [];
  const endM = to.slice(0, 7);
  let startM = from === '0000-01-01' ? null : from.slice(0, 7);
  if (!startM) { const d = new Date(endM + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 11); startM = d.toISOString().slice(0, 7); }
  for (let d = new Date(startM + '-15T12:00:00Z'); d.toISOString().slice(0, 7) <= endM && months.length < 36; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 7));
  const trend = months.map((mo) => {
    const s = E.filter((e) => e.sent_at && ctMonth(utc(e.sent_at)) === mo);
    const w = E.filter((e) => e.accepted_at && WON.includes(e.status) && ctMonth(utc(e.accepted_at)) === mo);
    return { month: mo, sent: s.length, sent_value: sum(s), won: w.length, won_value: sum(w) };
  });

  // Lead sources: clients CREATED in range, by source (partner referrals grouped under the partner).
  const src = new Map();
  for (const c of C.filter((c) => inRange(c.created_at))) {
    const label = c.partner_name ? `Partner: ${c.partner_name}` : (c.source || '').trim() ? (c.source.trim()[0].toUpperCase() + c.source.trim().slice(1).toLowerCase()) : 'Not recorded';
    const o = src.get(label) || { source: label, partner: !!c.partner_name, leads: 0, won: 0, revenue: 0 };
    o.leads++;
    const wins = E.filter((e) => e.client_id === c.id && WON.includes(e.status));
    if (wins.length) { o.won++; o.revenue = r2(o.revenue + sum(wins)); }
    src.set(label, o);
  }
  const sources = [...src.values()].sort((a, b) => b.revenue - a.revenue || b.leads - a.leads);

  return json({
    range: { from: from === '0000-01-01' ? null : from, to },
    totals: {
      sent: { count: sent.length, value: sum(sent) },
      accepted: { count: accepted.length, value: sum(accepted) },
      declined: { count: declined.length, value: sum(declined) },
      close_rate_count: closeCount, close_rate_value: closeDollars,
      decided, open_from_range: sent.length - decided,
      avg_estimate: sent.length ? r2(sum(sent) / sent.length) : null,
      avg_days_to_close: days.length ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10 : null,
    },
    stages, trend, sources,
  });
}
