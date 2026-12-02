// Dashboard invoices. Same auth gate as the rest of /api. No public route. Download does not change status.
import { json, bad, body, getSettings, logEvent } from './util.js';
import { businessFromSettings, validateInvoiceInput, formatQty, centsToInput, todayISO, INVOICE_STATUSES } from '../public/invoice-money.js';
import { buildInvoicePdf } from './invoice-pdf.js';
import { buildInvoiceEmail } from './invoice-email.js';

const BIZ_KEYS = ['biz_name', 'biz_owner', 'biz_email', 'biz_phone', 'biz_place'];

async function ready(db) {
  const row = await db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'invoices'`).first();
  return !!row;
}

function notReady() {
  return bad('Invoices are not set up yet. Apply schema/migrations/010_invoices.sql to this D1 database, then reload.', 503);
}

function publicInvoice(row, items) {
  const out = {
    id: row.id,
    number: row.number,
    client_id: row.client_id,
    status: row.status,
    issue_date: row.issue_date,
    due_date: row.due_date,
    biz_name: row.biz_name,
    biz_owner: row.biz_owner,
    biz_email: row.biz_email,
    biz_phone: row.biz_phone,
    biz_place: row.biz_place,
    customer_name: row.customer_name,
    customer_email: row.customer_email,
    customer_phone: row.customer_phone,
    job_address: row.job_address,
    job_city: row.job_city,
    subtotal_cents: row.subtotal_cents,
    tax_cents: row.tax_cents,
    discount_cents: row.discount_cents,
    total_cents: row.total_cents,
    paid_cents: row.paid_cents,
    balance_cents: row.balance_cents,
    notes: row.notes,
    terms: row.terms,
    issued_at: row.issued_at,
    paid_at: row.paid_at,
    voided_at: row.voided_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (items) {
    out.items = items.map((it) => ({
      id: it.id,
      description: it.description,
      quantity: formatQty(it.qty_milli),
      rate: centsToInput(it.rate_cents),
      amount: centsToInput(it.amount_cents),
      qty_milli: it.qty_milli,
      rate_cents: it.rate_cents,
      amount_cents: it.amount_cents,
      sort: it.sort,
    }));
  }
  return out;
}

async function load(db, id) {
  const row = await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first();
  if (!row) return null;
  const { results } = await db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort, id').bind(id).all();
  return { row, items: results, invoice: publicInvoice(row, results) };
}

function mergeBiz(base, incoming) {
  const out = { ...base };
  for (const k of BIZ_KEYS) if (incoming[k]) out[k] = incoming[k];
  if (!out.biz_name) out.biz_name = businessFromSettings({}).biz_name;
  return out;
}

async function remember(db, clientId, text) {
  if (!clientId) return;
  await logEvent(db, clientId, 'system', text);
}

export async function invoicesApi(request, env, url, path) {
  const db = env.DB;
  if (!(await ready(db))) return notReady();
  const m = request.method;

  if (path === '/api/invoices' && m === 'GET') return listInvoices(db, url);
  if (path === '/api/invoices' && m === 'POST') return createInvoice(request, db);
  if (path === '/api/invoices') return bad('Method not allowed', 405);

  let r = path.match(/^\/api\/invoices\/(\d+)$/);
  if (r) return oneInvoice(request, db, Number(r[1]), m);
  r = path.match(/^\/api\/invoices\/(\d+)\/pdf$/);
  if (r) return pdfInvoice(request, env, url, Number(r[1]), m);
  r = path.match(/^\/api\/invoices\/(\d+)\/status$/);
  if (r) return statusInvoice(request, db, Number(r[1]), m);
  r = path.match(/^\/api\/invoices\/(\d+)\/prepare-email$/);
  if (r) return prepareEmail(request, db, Number(r[1]), m);
  return bad('Not found', 404);
}

async function listInvoices(db, url) {
  const status = url.searchParams.get('status');
  const clientId = url.searchParams.get('client_id');
  let sql = `SELECT id, number, client_id, status, issue_date, due_date, customer_name, customer_email, job_address, job_city, total_cents, balance_cents, paid_cents, created_at, updated_at FROM invoices WHERE 1=1`;
  const args = [];
  if (status && INVOICE_STATUSES.includes(status)) { sql += ' AND status = ?'; args.push(status); }
  if (clientId && /^\d+$/.test(clientId)) { sql += ' AND client_id = ?'; args.push(Number(clientId)); }
  sql += ' ORDER BY id DESC LIMIT 500';
  const { results } = await db.prepare(sql).bind(...args).all();
  return json({ invoices: results });
}

async function createInvoice(request, db) {
  const b = await body(request);
  const v = validateInvoiceInput(b, { today: todayISO() });
  if (!v.ok) return bad(v.errors[0]);
  const value = v.value;
  if (value.client_id && !(await db.prepare('SELECT id FROM clients WHERE id = ?').bind(value.client_id).first())) return bad('Customer not found', 404);
  const settings = await getSettings(db);
  const biz = mergeBiz(businessFromSettings(settings), value.biz);
  const args = [
    value.client_id, value.issue_date, value.due_date,
    biz.biz_name, biz.biz_owner, biz.biz_email, biz.biz_phone, biz.biz_place,
    value.customer_name, value.customer_email, value.customer_phone, value.job_address, value.job_city,
    value.subtotal_cents, value.tax_cents, value.discount_cents, value.total_cents, value.paid_cents, value.balance_cents,
    value.notes, value.terms,
  ];
  const header = db.prepare(`INSERT INTO invoices (
      number, client_id, status, issue_date, due_date,
      biz_name, biz_owner, biz_email, biz_phone, biz_place,
      customer_name, customer_email, customer_phone, job_address, job_city,
      subtotal_cents, tax_cents, discount_cents, total_cents, paid_cents, balance_cents,
      notes, terms)
    SELECT 'INV-' || (next_no - 1), ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    FROM invoice_seq WHERE id = 1`).bind(...args);
  const items = value.items.map((it, i) => db.prepare(`INSERT INTO invoice_items (invoice_id, description, qty_milli, rate_cents, amount_cents, sort)
    SELECT id, ?, ?, ?, ?, ? FROM invoices
    WHERE number = (SELECT 'INV-' || (next_no - 1) FROM invoice_seq WHERE id = 1)`).bind(it.description, it.qty_milli, it.rate_cents, it.amount_cents, i));
  let results;
  try {
    results = await db.batch([
      db.prepare('UPDATE invoice_seq SET next_no = next_no + 1 WHERE id = 1'),
      header,
      ...items,
    ]);
  } catch (e) {
    const msg = String(e && e.message || e);
    if (/unique/i.test(msg)) return bad('Could not assign an invoice number. Save again.', 409);
    throw e;
  }
  const id = results[1] && results[1].meta && Number(results[1].meta.last_row_id);
  const loaded = id ? await load(db, id) : null;
  if (!loaded) return bad('Invoice was not saved', 500);
  await remember(db, loaded.row.client_id, `Invoice ${loaded.row.number} saved as a draft`);
  return json({ invoice: loaded.invoice }, 201);
}

async function oneInvoice(request, db, id, m) {
  if (m === 'GET') {
    const loaded = await load(db, id);
    return loaded ? json({ invoice: loaded.invoice }) : bad('Invoice not found', 404);
  }
  if (m === 'PUT') return updateInvoice(request, db, id);
  if (m === 'DELETE') return deleteInvoice(db, id);
  return bad('Method not allowed', 405);
}

async function updateInvoice(request, db, id) {
  const existing = await load(db, id);
  if (!existing) return bad('Invoice not found', 404);
  if (existing.row.status === 'paid' || existing.row.status === 'void') return bad('Reopen this invoice before editing it.', 409);
  const b = await body(request);
  const v = validateInvoiceInput(b, { today: existing.row.issue_date });
  if (!v.ok) return bad(v.errors[0]);
  const value = v.value;
  if (value.client_id && !(await db.prepare('SELECT id FROM clients WHERE id = ?').bind(value.client_id).first())) return bad('Customer not found', 404);
  const biz = mergeBiz({
    biz_name: existing.row.biz_name,
    biz_owner: existing.row.biz_owner,
    biz_email: existing.row.biz_email,
    biz_phone: existing.row.biz_phone,
    biz_place: existing.row.biz_place,
  }, value.biz);
  const stmts = [
    db.prepare(`UPDATE invoices SET client_id = ?, issue_date = ?, due_date = ?,
      biz_name = ?, biz_owner = ?, biz_email = ?, biz_phone = ?, biz_place = ?,
      customer_name = ?, customer_email = ?, customer_phone = ?, job_address = ?, job_city = ?,
      subtotal_cents = ?, tax_cents = ?, discount_cents = ?, total_cents = ?, paid_cents = ?, balance_cents = ?,
      notes = ?, terms = ?, updated_at = datetime('now')
      WHERE id = ?`).bind(
      value.client_id, value.issue_date, value.due_date,
      biz.biz_name, biz.biz_owner, biz.biz_email, biz.biz_phone, biz.biz_place,
      value.customer_name, value.customer_email, value.customer_phone, value.job_address, value.job_city,
      value.subtotal_cents, value.tax_cents, value.discount_cents, value.total_cents, value.paid_cents, value.balance_cents,
      value.notes, value.terms, id),
    db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').bind(id),
    ...value.items.map((it, i) => db.prepare('INSERT INTO invoice_items (invoice_id, description, qty_milli, rate_cents, amount_cents, sort) VALUES (?, ?, ?, ?, ?, ?)').bind(id, it.description, it.qty_milli, it.rate_cents, it.amount_cents, i)),
  ];
  await db.batch(stmts);
  const loaded = await load(db, id);
  await remember(db, loaded.row.client_id, `Invoice ${loaded.row.number} updated`);
  return json({ invoice: loaded.invoice });
}

async function deleteInvoice(db, id) {
  const row = await db.prepare('SELECT id, number, status, client_id FROM invoices WHERE id = ?').bind(id).first();
  if (!row) return bad('Invoice not found', 404);
  if (row.status !== 'draft') return bad('Only a draft invoice can be deleted. Void it instead.', 409);
  await db.batch([
    db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').bind(id),
    db.prepare('DELETE FROM invoices WHERE id = ?').bind(id),
  ]);
  await remember(db, row.client_id, `Invoice ${row.number} deleted`);
  return json({ ok: true });
}

async function statusInvoice(request, db, id, m) {
  if (m !== 'POST') return bad('Method not allowed', 405);
  const row = await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first();
  if (!row) return bad('Invoice not found', 404);
  const b = await body(request);
  const status = String(b.status || '');
  if (!INVOICE_STATUSES.includes(status)) return bad('Status must be draft, issued, paid, or void.');
  await db.prepare(`UPDATE invoices SET status = ?,
    issued_at = CASE WHEN ? = 'issued' THEN coalesce(issued_at, datetime('now')) WHEN ? = 'draft' THEN NULL ELSE issued_at END,
    paid_at = CASE WHEN ? = 'paid' THEN coalesce(paid_at, datetime('now')) WHEN ? IN ('draft', 'issued') THEN NULL ELSE paid_at END,
    voided_at = CASE WHEN ? = 'void' THEN coalesce(voided_at, datetime('now')) WHEN ? <> 'void' THEN NULL ELSE voided_at END,
    updated_at = datetime('now')
    WHERE id = ?`).bind(status, status, status, status, status, status, status, id).run();
  await remember(db, row.client_id, `Invoice ${row.number} marked ${status}`);
  const loaded = await load(db, id);
  return json({ invoice: loaded.invoice });
}

async function logoBytes(env, url) {
  if (!env.ASSETS || !env.ASSETS.fetch) return null;
  try {
    const res = await env.ASSETS.fetch(new Request(new URL('/brand/logo-full-600.png', url)));
    if (!res || !res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch { return null; }
}

async function pdfInvoice(request, env, url, id, m) {
  if (m !== 'GET') return bad('Method not allowed', 405);
  const loaded = await load(env.DB, id);
  if (!loaded) return bad('Invoice not found', 404);
  const logo = await logoBytes(env, url);
  const bytes = await buildInvoicePdf({ ...loaded.row, items: loaded.items }, { logoPng: logo });
  const file = String(loaded.row.number || 'invoice').replace(/[^A-Za-z0-9._-]/g, '') || 'invoice';
  return new Response(bytes, {
    status: 200,
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${file}.pdf"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

async function prepareEmail(request, db, id, m) {
  if (m !== 'POST') return bad('Method not allowed', 405);
  const loaded = await load(db, id);
  if (!loaded) return bad('Invoice not found', 404);
  const email = buildInvoiceEmail(loaded.row);
  return json({ email, invoice_status: loaded.row.status });
}
