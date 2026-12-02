// Shared project value for no-estimate "agreed" amounts vs accepted estimates.
// Used by the dashboard and the Worker. Does not send messages or create jobs.

export function parseAgreedAmount(input) {
  if (input == null) return { ok: true, value: null };
  const raw = String(input).trim();
  if (!raw) return { ok: true, value: null };
  const s = raw.replace(/[$,\s]/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return { ok: false, error: 'Enter a dollar amount, like 1200 or 1,200.00.' };
  const n = Number(s);
  if (!Number.isFinite(n)) return { ok: false, error: 'Enter a dollar amount, like 1200 or 1,200.00.' };
  if (n < 0) return { ok: false, error: 'Amount cannot be negative.' };
  if (n > 10000000) return { ok: false, error: 'Amount is too large.' };
  return { ok: true, value: Math.round(n * 100) / 100 };
}

export function wonEstimates(estimates) {
  return (estimates || []).filter((e) => e && (e.status === 'accepted' || e.status === 'completed'));
}

/** Prefer an accepted/completed estimate total. Use the agreed amount only when there is no such estimate. Never add the two together. */
export function projectValue(client = {}, estimates = []) {
  const won = wonEstimates(estimates).sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
  const agreed = client.agreed_amount == null || client.agreed_amount === '' ? null : Number(client.agreed_amount);
  const agreedAmt = agreed != null && Number.isFinite(agreed) ? Math.round(agreed * 100) / 100 : null;
  if (won.length) {
    const estimate = won[won.length - 1];
    return {
      amount: Math.round((Number(estimate.total) || 0) * 100) / 100,
      source: 'estimate',
      estimate,
      agreed_amount: agreedAmt,
    };
  }
  if (client.accepted_total != null && client.accepted_total !== '') {
    return {
      amount: Math.round((Number(client.accepted_total) || 0) * 100) / 100,
      source: 'estimate',
      estimate: null,
      agreed_amount: agreedAmt,
    };
  }
  if (client.latest_status === 'accepted' || client.latest_status === 'completed') {
    return {
      amount: Math.round((Number(client.latest_total) || 0) * 100) / 100,
      source: 'estimate',
      estimate: null,
      agreed_amount: agreedAmt,
    };
  }
  if (agreedAmt != null) {
    return { amount: agreedAmt, source: 'agreed', estimate: null, agreed_amount: agreedAmt };
  }
  if (client.latest_total != null && client.latest_total !== '') {
    return {
      amount: Math.round((Number(client.latest_total) || 0) * 100) / 100,
      source: 'estimate',
      estimate: null,
      agreed_amount: null,
    };
  }
  return { amount: 0, source: null, estimate: null, agreed_amount: null };
}

export function attachProjectValue(client, estimates) {
  const value = projectValue(client, estimates);
  return {
    ...client,
    project_amount: value.source ? value.amount : null,
    project_amount_source: value.source,
  };
}
