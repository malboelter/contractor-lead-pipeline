// Shared estimate math (used by the browser editor and the Worker, which is authoritative on save).
export function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

export function computeTotals(items, s) {
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const lines = (items || []).map((it) => {
    const quantity = round2(num(it.quantity));
    const rate = round2(num(it.rate));
    return { ...it, quantity, rate, amount: round2(quantity * rate) };
  });
  // Optional upgrades only count when selected (by the client on the estimate page, or by you).
  const included = (l) => !Number(l.optional) || !!Number(l.selected);
  const subtotal = round2(lines.filter(included).reduce((a, l) => a + l.amount, 0));
  const options_total = round2(lines.filter((l) => Number(l.optional)).reduce((a, l) => a + l.amount, 0));
  const markupPct = num(s && s.markup_pct), taxPct = num(s && s.tax_pct), depPct = num(s && s.deposit_pct), minJob = num(s && s.minimum_job);
  const markup_amt = round2(subtotal * markupPct / 100);
  let pre = round2(subtotal + markup_amt);
  let min_adjust = 0;
  if (lines.filter(included).length && minJob > 0 && pre < minJob) { min_adjust = round2(minJob - pre); pre = round2(minJob); }
  const tax_amt = round2(pre * taxPct / 100);
  const total = round2(pre + tax_amt);
  const deposit_amt = round2(total * depPct / 100);
  return { lines, subtotal, markup_amt, min_adjust, tax_amt, total, deposit_amt, options_total };
}

export function money(n) {
  return (Number(n) || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}
