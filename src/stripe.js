// Stripe Checkout in TEST mode. Fully dormant until the STRIPE_SECRET_KEY secret is set
// (wrangler secret put STRIPE_SECRET_KEY). The webhook also needs STRIPE_WEBHOOK_SECRET.
// No Stripe SDK: plain REST + Web Crypto HMAC, so it runs on the free Workers tier.
import { json, bad, body, logEvent } from './util.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const estNo = (id) => 'EST-' + (1000 + Number(id));
const money = (n) => '$' + r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function stripeStatus(env) {
  const key = env.STRIPE_SECRET_KEY || '';
  const test = /^(sk|rk)_test_/.test(key);
  return {
    enabled: !!key && test,
    key_set: !!key,
    live_key_rejected: !!key && !test,
    webhook_set: !!env.STRIPE_WEBHOOK_SECRET,
    mode: key ? (test ? 'test' : 'live (blocked)') : null,
  };
}

// Amounts due for an estimate: deposit first, then the remaining balance.
export function amountsDue(e) {
  const total = r2(e.total), paid = r2(e.amount_paid);
  const deposit = r2(e.deposit_amt);
  const balance = r2(Math.max(0, total - paid));
  const depositDue = !e.deposit_paid_at && !e.paid_in_full_at && deposit > 0 ? r2(Math.min(deposit, balance)) : 0;
  return { total, paid, deposit, deposit_due: depositDue, balance_due: balance };
}

export function paymentStatus(e) {
  if (e.paid_in_full_at || (r2(e.total) > 0 && r2(e.amount_paid) >= r2(e.total))) return 'paid';
  if (e.deposit_paid_at || r2(e.amount_paid) > 0) return 'deposit_paid';
  return 'unpaid';
}

async function stripeForm(env, path, params) {
  const res = await fetch('https://api.stripe.com/v1/' + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
    body: new URLSearchParams(params).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data.error && data.error.message) || 'Stripe error ' + res.status);
  return data;
}

// Creates (or reuses an open) Checkout Session for the deposit or the balance.
export async function createCheckout(env, origin, estimateId, kind) {
  const st = stripeStatus(env);
  if (!st.enabled) return { error: st.live_key_rejected ? 'A live Stripe key is set. This app only accepts test keys (sk_test_…) right now.' : 'Stripe is not connected yet. Add STRIPE_SECRET_KEY (test mode) to turn on payment links.', status: 503 };
  if (!['deposit', 'balance'].includes(kind)) return { error: 'Unknown payment type', status: 400 };
  const db = env.DB;
  const e = await db.prepare('SELECT e.*, c.name AS client_name, c.email AS client_email FROM estimates e JOIN clients c ON c.id = e.client_id WHERE e.id = ?').bind(estimateId).first();
  if (!e) return { error: 'Estimate not found', status: 404 };
  if (!['accepted', 'completed'].includes(e.status)) return { error: 'Payment links are available once the estimate is accepted.', status: 409 };
  const due = amountsDue(e);
  const amount = kind === 'deposit' ? due.deposit_due : due.balance_due;
  if (!(amount >= 0.5)) return { error: kind === 'deposit' ? 'No deposit is due on this estimate.' : 'Nothing is left to pay on this estimate.', status: 409 };
  // Reuse a still-open session for the same amount (avoids piling up links).
  const open = await db.prepare(`SELECT * FROM payments WHERE estimate_id = ? AND kind = ? AND status = 'pending' AND amount = ? AND (expires_at IS NULL OR expires_at > datetime('now', '+10 minutes')) ORDER BY id DESC LIMIT 1`).bind(e.id, kind, amount).first();
  if (open && open.url) return { payment: open };
  const back = origin + '/e/' + e.share_token;
  const label = kind === 'deposit' ? 'Deposit' : 'Balance';
  const s = await stripeForm(env, 'checkout/sessions', {
    mode: 'payment',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(Math.round(amount * 100)),
    'line_items[0][price_data][product_data][name]': `${label} · ${estNo(e.id)} ${e.title || 'Painting project'}`.slice(0, 120),
    success_url: back + '?paid=1',
    cancel_url: back,
    client_reference_id: String(e.id),
    'metadata[estimate_id]': String(e.id),
    'metadata[kind]': kind,
    'payment_intent_data[metadata][estimate_id]': String(e.id),
    'payment_intent_data[metadata][kind]': kind,
    ...(e.client_email ? { customer_email: e.client_email } : {}),
  });
  const exp = s.expires_at ? new Date(s.expires_at * 1000).toISOString().replace('T', ' ').slice(0, 19) : null;
  await db.prepare('INSERT INTO payments (estimate_id, client_id, kind, amount, stripe_session_id, url, livemode, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(e.id, e.client_id, kind, amount, s.id, s.url, s.livemode ? 1 : 0, exp).run();
  await logEvent(db, e.client_id, 'system', `${label} payment link created for ${estNo(e.id)} (${money(amount)}, Stripe test mode)`);
  return { payment: await db.prepare('SELECT * FROM payments WHERE stripe_session_id = ?').bind(s.id).first() };
}

// ---- Webhook ----
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
function safeEq(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
export async function verifyStripeSignature(secret, header, payload, toleranceSec = 300, nowSec = Math.floor(Date.now() / 1000)) {
  if (!header) return false;
  const parts = header.split(',').map((p) => p.split('='));
  const t = Number((parts.find((p) => p[0] === 't') || [])[1]);
  const sigs = parts.filter((p) => p[0] === 'v1').map((p) => p[1]);
  if (!t || !sigs.length || Math.abs(nowSec - t) > toleranceSec) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`)));
  return sigs.some((s) => safeEq(s, mac));
}

export async function stripeWebhook(request, env) {
  if (!env.STRIPE_WEBHOOK_SECRET) return bad('Stripe webhook is not configured', 501);
  const payload = await request.text();
  if (!(await verifyStripeSignature(env.STRIPE_WEBHOOK_SECRET, request.headers.get('Stripe-Signature'), payload))) return bad('Bad signature', 400);
  let evt; try { evt = JSON.parse(payload); } catch { return bad('Bad JSON', 400); }
  const db = env.DB;
  if (evt.livemode && !/^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY || '')) return json({ ignored: 'live event in test setup' });
  const seen = await db.prepare('INSERT OR IGNORE INTO stripe_events (id, type) VALUES (?, ?)').bind(String(evt.id), String(evt.type)).run();
  if (!seen.meta.changes) return json({ received: true, duplicate: true });
  const s = evt.data && evt.data.object;
  if (!s || s.object !== 'checkout.session') return json({ received: true });
  const pay = await db.prepare('SELECT * FROM payments WHERE stripe_session_id = ?').bind(s.id).first();
  if (!pay) { await db.prepare('DELETE FROM stripe_events WHERE id = ?').bind(String(evt.id)).run(); return json({ received: true, unknown_session: true }); }
  if (evt.type === 'checkout.session.expired') {
    await db.prepare(`UPDATE payments SET status = 'expired' WHERE id = ? AND status = 'pending'`).bind(pay.id).run();
    return json({ received: true });
  }
  const paidNow = (evt.type === 'checkout.session.completed' && s.payment_status === 'paid') || evt.type === 'checkout.session.async_payment_succeeded';
  if (!paidNow || pay.status === 'paid') return json({ received: true });
  const amount = s.amount_total != null ? r2(s.amount_total / 100) : pay.amount;
  await db.prepare(`UPDATE payments SET status = 'paid', paid_at = datetime('now'), amount = ?, stripe_payment_intent = ? WHERE id = ?`).bind(amount, String(s.payment_intent || ''), pay.id).run();
  await db.prepare(`UPDATE estimates SET amount_paid = round(amount_paid + ?, 2),
      deposit_paid_at = CASE WHEN ? = 'deposit' THEN coalesce(deposit_paid_at, datetime('now')) ELSE deposit_paid_at END,
      updated_at = datetime('now') WHERE id = ?`).bind(amount, pay.kind, pay.estimate_id).run();
  await db.prepare(`UPDATE estimates SET paid_in_full_at = coalesce(paid_in_full_at, datetime('now')), deposit_paid_at = coalesce(deposit_paid_at, datetime('now')) WHERE id = ? AND total > 0 AND amount_paid >= total - 0.005`).bind(pay.estimate_id).run();
  await logEvent(db, pay.client_id, 'system', `${pay.kind === 'deposit' ? 'Deposit' : 'Balance'} paid online for ${estNo(pay.estimate_id)}: ${money(amount)} (Stripe test mode)`);
  return json({ received: true });
}

// Owner API: /api/stripe/status, /api/estimates/:id/payments (GET), /api/estimates/:id/checkout (POST {kind}), manual mark paid.
export async function paymentsApi(request, env, url, path) {
  const m = request.method;
  if (path === '/api/stripe/status' && m === 'GET') return json(stripeStatus(env));
  let r = path.match(/^\/api\/estimates\/(\d+)\/payments$/);
  if (r && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM payments WHERE estimate_id = ? ORDER BY id DESC').bind(Number(r[1])).all();
    return json({ payments: results, stripe: stripeStatus(env) });
  }
  r = path.match(/^\/api\/estimates\/(\d+)\/checkout$/);
  if (r && m === 'POST') {
    const b = await body(request);
    let out; try { out = await createCheckout(env, url.origin, Number(r[1]), b.kind); } catch (e) { return bad('Stripe could not create the link: ' + e.message, 502); }
    return out.error ? bad(out.error, out.status) : json(out);
  }
  return null;
}

export async function publicCheckout(request, env, url, tok) {
  const e = await env.DB.prepare('SELECT id FROM estimates WHERE share_token = ?').bind(tok).first();
  if (!e) return bad('Estimate not found', 404);
  const b = await body(request);
  let out; try { out = await createCheckout(env, url.origin, e.id, b.kind === 'balance' ? 'balance' : 'deposit'); } catch (err) { return bad('Online payment is unavailable right now. Please call us.', 502); }
  return out.error ? bad(out.error, out.status) : json({ url: out.payment.url });
}
