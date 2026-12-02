// Invoice money and validation. Amounts are integer cents. The Worker recomputes totals on save.
export const INVOICE_STATUSES = ['draft', 'issued', 'paid', 'void'];
export const BRAND = {
  company_name: 'Acme Painting',
  owner_name: 'Alex Owner',
  email: 'owner@example.com',
  phone: '(555) 555-0100',
  place: 'Springfield, IL',
};

const PLACEHOLDER = {
  company_name: new Set(['', 'your company', 'company name', 'paint company']),
  owner_name: new Set(['', 'your name', 'owner', 'owner name']),
  company_email: new Set(['', 'hello@example.com', 'email@example.com', 'you@example.com']),
  company_phone: new Set(['', '(555) 555-0100', '555-555-0100', '(555)555-0100']),
  company_address: new Set(['', 'city, state', 'address', 'your address', 'address / service area']),
};

const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
function pick(settings, key, fallback, placeholders) {
  const raw = String(settings?.[key] ?? '').trim();
  if (!raw || placeholders.has(norm(raw))) return fallback;
  return raw;
}

/** Real brand values when Admin still has the sample placeholders. Does not write settings. */
export function businessFromSettings(settings) {
  return {
    biz_name: pick(settings, 'company_name', BRAND.company_name, PLACEHOLDER.company_name),
    biz_owner: pick(settings, 'owner_name', BRAND.owner_name, PLACEHOLDER.owner_name),
    biz_email: pick(settings, 'company_email', BRAND.email, PLACEHOLDER.company_email),
    biz_phone: pick(settings, 'company_phone', BRAND.phone, PLACEHOLDER.company_phone),
    biz_place: pick(settings, 'company_address', BRAND.place, PLACEHOLDER.company_address),
  };
}

export function escapeHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function todayISO(timeZone = 'America/Chicago', date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function formatCents(cents) {
  const n = Number(cents);
  if (!Number.isFinite(n)) return '$0.00';
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(Math.trunc(n));
  const dollars = Math.floor(a / 100).toLocaleString('en-US');
  return sign + '$' + dollars + '.' + String(a % 100).padStart(2, '0');
}

export function centsToInput(cents) {
  const n = Number(cents) || 0;
  const a = Math.abs(Math.trunc(n));
  return (n < 0 ? '-' : '') + Math.floor(a / 100) + '.' + String(a % 100).padStart(2, '0');
}

export function formatQty(milli) {
  const n = Number(milli) || 0;
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(Math.trunc(n));
  const frac = String(a % 1000).padStart(3, '0').replace(/0+$/, '');
  return sign + Math.floor(a / 1000) + (frac ? '.' + frac : '');
}

function asDecimalString(input) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return input.toFixed(6).replace(/\.?0+$/, '');
  }
  return String(input ?? '').trim().replace(/[$,\s]/g, '');
}

/** Dollars to cents, half up. Empty is 0 when allowEmpty. Rejects negatives and non-numbers. */
export function parseMoneyToCents(input, { allowEmpty = true } = {}) {
  if (input == null || input === '') return allowEmpty ? 0 : null;
  const s = asDecimalString(input);
  if (s == null) return null;
  if (!s) return allowEmpty ? 0 : null;
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  if (whole.length > 9) return null;
  let cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (frac.length > 2 && Number(frac[2]) >= 5) cents += 1;
  if (!Number.isSafeInteger(cents) || cents > 100_000_000_00) return null;
  return cents;
}

/** Quantity to thousandths, half up at the 4th decimal. */
export function parseQtyMilli(input) {
  if (input == null || input === '') return null;
  const s = asDecimalString(input);
  if (s == null || !/^\d+(\.\d+)?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  if (whole.length > 7) return null;
  let milli = Number(whole) * 1000 + Number((frac + '000').slice(0, 3));
  if (frac.length > 3 && Number(frac[3]) >= 5) milli += 1;
  if (!Number.isSafeInteger(milli) || milli > 1_000_000_000) return null;
  return milli;
}

export function previewLine(it) {
  const description = String(it?.description ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  const qtyBlank = it?.quantity == null || String(it.quantity).trim() === '';
  const rateBlank = it?.rate == null || String(it.rate).trim() === '';
  if (!description && qtyBlank && rateBlank) return { blank: true };
  if (!description) return { error: 'Each line item needs a description.' };
  const qty = parseQtyMilli(qtyBlank ? '0' : it.quantity);
  const rate = parseMoneyToCents(rateBlank ? '0' : it.rate, { allowEmpty: false });
  if (qty == null || rate == null) return { error: 'Check quantity and rate.' };
  const amount_cents = lineAmountCents(qty, rate);
  if (amount_cents == null) return { error: 'Line amount is too large.' };
  return { amount_cents, qty_milli: qty, rate_cents: rate };
}

export function lineAmountCents(qtyMilli, rateCents) {
  const n = qtyMilli * rateCents;
  if (!Number.isSafeInteger(n)) return null;
  const q = Math.floor(n / 1000);
  const r = n % 1000;
  return r >= 500 ? q + 1 : q;
}

function cleanText(v, max) {
  const s = String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  return s ? s.slice(0, max) : '';
}

export function isIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function parseItems(raw) {
  const errors = [];
  if (!Array.isArray(raw)) return { errors: ['Add at least one line item.'], items: [] };
  if (raw.length > 100) errors.push('An invoice can have at most 100 line items.');
  const items = [];
  for (const it of raw.slice(0, 100)) {
    const description = cleanText(it?.description, 300);
    const qtyBlank = it?.quantity == null || String(it.quantity).trim() === '';
    const rateBlank = it?.rate == null || String(it.rate).trim() === '';
    if (!description && qtyBlank && rateBlank) continue;
    if (!description) { errors.push('Each line item needs a description.'); continue; }
    const qty = parseQtyMilli(qtyBlank ? '0' : it.quantity);
    const rate = parseMoneyToCents(rateBlank ? '0' : it.rate, { allowEmpty: false });
    if (qty == null) errors.push('Quantity must be a number zero or greater.');
    else if (rate == null) errors.push('Rate must be a dollar amount zero or greater.');
    else {
      const amount = lineAmountCents(qty, rate);
      if (amount == null) errors.push('A line amount is too large.');
      else items.push({ description, qty_milli: qty, rate_cents: rate, amount_cents: amount });
    }
  }
  if (!items.length) errors.push('Add at least one line item.');
  return { errors, items };
}

/** Line math plus tax, discount, and amount paid. Tax and discount default to 0. */
export function priceInvoice(body) {
  const { errors, items } = parseItems(body?.items);
  const tax = parseMoneyToCents(body?.tax ?? 0);
  const discount = parseMoneyToCents(body?.discount ?? 0);
  const paid = parseMoneyToCents(body?.paid ?? 0);
  if (tax == null) errors.push('Tax must be a dollar amount zero or greater.');
  if (discount == null) errors.push('Discount must be a dollar amount zero or greater.');
  if (paid == null) errors.push('Deposit / paid must be a dollar amount zero or greater.');
  if (errors.length || tax == null || discount == null || paid == null) return { ok: false, errors: [...new Set(errors)], items };
  const subtotal = items.reduce((a, it) => a + it.amount_cents, 0);
  if (discount > subtotal) return { ok: false, errors: ['Discount cannot be more than the subtotal.'], items };
  const total = subtotal - discount + tax;
  if (paid > total) return { ok: false, errors: ['Deposit / paid cannot be more than the total.'], items };
  return {
    ok: true,
    errors: [],
    items,
    value: {
      items,
      subtotal_cents: subtotal,
      tax_cents: tax,
      discount_cents: discount,
      total_cents: total,
      paid_cents: paid,
      balance_cents: total - paid,
    },
  };
}

export function validateInvoiceInput(body, { today } = {}) {
  const errors = [];
  const customer_name = cleanText(body?.customer_name, 200);
  if (!customer_name) errors.push('Customer name is required.');
  const customer_email = cleanText(body?.customer_email, 200);
  if (customer_email && !EMAIL_RE.test(customer_email)) errors.push('Enter a valid email address or leave it blank.');
  const issue_date = cleanText(body?.issue_date, 10) || today || todayISO();
  if (!isIsoDate(issue_date)) errors.push('Issue date must be a real date.');
  const dueRaw = cleanText(body?.due_date, 10);
  const due_date = dueRaw || null;
  if (due_date && !isIsoDate(due_date)) errors.push('Due date must be a real date or blank.');
  if (due_date && isIsoDate(issue_date) && due_date < issue_date) errors.push('Due date is before the issue date.');
  const priced = priceInvoice(body);
  errors.push(...priced.errors);
  const clientRaw = body?.client_id;
  let client_id = null;
  if (clientRaw != null && String(clientRaw).trim() !== '') {
    const n = Number(clientRaw);
    if (!Number.isInteger(n) || n <= 0) errors.push('Choose a saved customer or enter the customer manually.');
    else client_id = n;
  }
  const biz = {
    biz_name: cleanText(body?.biz_name, 200),
    biz_owner: cleanText(body?.biz_owner, 200),
    biz_email: cleanText(body?.biz_email, 200),
    biz_phone: cleanText(body?.biz_phone, 50),
    biz_place: cleanText(body?.biz_place, 300),
  };
  if (biz.biz_email && !EMAIL_RE.test(biz.biz_email)) errors.push('Business email on the invoice is not valid.');
  if (errors.length) return { ok: false, errors: [...new Set(errors)] };
  return {
    ok: true,
    errors: [],
    value: {
      client_id,
      customer_name,
      customer_email: customer_email || null,
      customer_phone: cleanText(body?.customer_phone, 50) || null,
      job_address: cleanText(body?.job_address, 300) || null,
      job_city: cleanText(body?.job_city, 100) || null,
      issue_date,
      due_date,
      notes: cleanText(body?.notes, 4000) || null,
      terms: cleanText(body?.terms, 2000) || null,
      biz,
      ...priced.value,
    },
  };
}
