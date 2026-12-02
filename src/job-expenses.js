// Private actual costs and receipt files for one estimate. Not part of the quote or invoice.
import { json, bad } from './util.js';
import { parseMoneyToCents } from '../public/invoice-money.js';
import { laborForEstimate } from './timeclock.js';

const D1_MAX = 1_000_000;
const R2_MAX = 8_000_000;
const COST_MAX = 100_000_000; // $1,000,000.00
const JOB_STATUSES = new Set(['accepted', 'completed']);

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

function toB64(buf) {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b64) {
  const s = atob(b64); const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

export function sniffReceipt(buf) {
  const u = new Uint8Array(buf);
  if (u.length >= 3 && u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'image/jpeg';
  if (u.length >= 8 && u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47 && u[4] === 0x0d && u[5] === 0x0a && u[6] === 0x1a && u[7] === 0x0a) return 'image/png';
  if (u.length >= 12 && u[0] === 0x52 && u[1] === 0x49 && u[2] === 0x46 && u[3] === 0x46 && u[8] === 0x57 && u[9] === 0x45 && u[10] === 0x42 && u[11] === 0x50) return 'image/webp';
  if (u.length >= 5 && u[0] === 0x25 && u[1] === 0x50 && u[2] === 0x44 && u[3] === 0x46 && u[4] === 0x2d) return 'application/pdf';
  return '';
}

export function safeReceiptName(raw, mime) {
  const ext = EXT[mime] || 'bin';
  let base = String(raw || '').replace(/\\/g, '/').split('/').pop() || '';
  base = base.replace(/[\u0000-\u001F\u007F"]/g, '').replace(/\.[A-Za-z0-9]{1,5}$/, '');
  base = base.replace(/[^A-Za-z0-9._ -]/g, '').trim().slice(0, 60);
  if (!base) base = 'receipt';
  return base + '.' + ext;
}

function limits(env) {
  const r2 = !!env.PHOTOS;
  return { storage: r2 ? 'r2' : 'd1', max_bytes: r2 ? R2_MAX : D1_MAX };
}

async function ready(db) {
  const row = await db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'job_expenses'`).first();
  return !!row;
}

async function job(db, estimateId) {
  return db.prepare('SELECT id, client_id, status, total FROM estimates WHERE id = ?').bind(estimateId).first();
}

function cleanText(value, max) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function expenseInput(raw) {
  const description = cleanText(raw.description, 200);
  if (!description) return { ok: false, error: 'Enter a short description for this cost.' };
  if (String(raw.description ?? '').length > 200) return { ok: false, error: 'Description is too long.' };
  const cents = parseMoneyToCents(raw.amount, { allowEmpty: false });
  if (cents == null) return { ok: false, error: 'Enter a cost greater than zero, like 12.50.' };
  if (cents <= 0) return { ok: false, error: 'Enter a cost greater than zero.' };
  if (cents > COST_MAX) return { ok: false, error: 'That cost is too large.' };
  let spent_on = cleanText(raw.spent_on, 10);
  if (spent_on && !/^\d{4}-\d{2}-\d{2}$/.test(spent_on)) return { ok: false, error: 'Use a real date, or leave the date blank.' };
  if (!spent_on) spent_on = null;
  const vendor = cleanText(raw.vendor, 80) || null;
  if (raw.vendor != null && String(raw.vendor).length > 80) return { ok: false, error: 'Vendor is too long.' };
  return { ok: true, expense: { description, amount_cents: cents, spent_on, vendor } };
}

function publicExpense(row) {
  return {
    id: row.id, estimate_id: row.estimate_id, description: row.description, amount_cents: row.amount_cents,
    spent_on: row.spent_on, vendor: row.vendor, created_at: row.created_at, updated_at: row.updated_at,
  };
}
function publicReceipt(row) {
  return {
    id: row.id, estimate_id: row.estimate_id, expense_id: row.expense_id, mime: row.mime, bytes: row.bytes,
    filename: row.filename, created_at: row.created_at,
    url: '/api/job-receipts/' + row.id + '/file',
    download_url: '/api/job-receipts/' + row.id + '/file?download=1',
  };
}

async function bundle(db, estimateId, editable, env) {
  const expenses = (await db.prepare('SELECT * FROM job_expenses WHERE estimate_id = ? ORDER BY id').bind(estimateId).all()).results;
  const receipts = (await db.prepare('SELECT id, estimate_id, expense_id, mime, bytes, filename, created_at FROM job_receipts WHERE estimate_id = ? ORDER BY id').bind(estimateId).all()).results;
  const total_cents = expenses.reduce((sum, row) => sum + (Number(row.amount_cents) || 0), 0);
  const labor = await laborForEstimate(db, estimateId);
  return { expenses: expenses.map(publicExpense), receipts: receipts.map(publicReceipt), total_cents, labor, editable, ...limits(env) };
}

async function removeReceipt(env, row) {
  if (row.storage === 'r2' && row.r2_key && env.PHOTOS) await env.PHOTOS.delete(row.r2_key).catch(() => {});
  await env.DB.prepare('DELETE FROM job_receipt_blobs WHERE receipt_id = ?').bind(row.id).run();
  await env.DB.prepare('DELETE FROM job_receipts WHERE id = ?').bind(row.id).run();
}

export async function deleteJobCosts(env, estimateId) {
  const db = env.DB;
  if (!(await ready(db))) return;
  const receipts = (await db.prepare('SELECT * FROM job_receipts WHERE estimate_id = ?').bind(estimateId).all()).results;
  for (const row of receipts) await removeReceipt(env, row);
  await db.prepare('DELETE FROM job_expenses WHERE estimate_id = ?').bind(estimateId).run();
}

export async function jobExpensesApi(request, env, url, path) {
  const db = env.DB;
  const m = request.method;
  if (!(await ready(db))) return bad('Apply schema/migrations/015_job_expenses.sql first.', 503);
  const list = path.match(/^\/api\/estimates\/(\d+)\/expenses$/);
  if (list && m === 'GET') {
    const estimate = await job(db, Number(list[1]));
    if (!estimate) return bad('Estimate not found', 404);
    return json(await bundle(db, estimate.id, JOB_STATUSES.has(estimate.status), env));
  }
  if (list && m === 'POST') {
    const estimate = await job(db, Number(list[1]));
    if (!estimate) return bad('Estimate not found', 404);
    if (!JOB_STATUSES.has(estimate.status)) return bad('Expenses are recorded while a job is in progress or completed.');
    let raw = {};
    try { raw = await request.json(); } catch { raw = {}; }
    const parsed = expenseInput(raw);
    if (!parsed.ok) return bad(parsed.error);
    const x = parsed.expense;
    const res = await db.prepare(`INSERT INTO job_expenses (estimate_id, description, amount_cents, spent_on, vendor) VALUES (?, ?, ?, ?, ?)`)
      .bind(estimate.id, x.description, x.amount_cents, x.spent_on, x.vendor).run();
    const row = await db.prepare('SELECT * FROM job_expenses WHERE id = ?').bind(res.meta.last_row_id).first();
    return json({ expense: publicExpense(row), ...(await bundle(db, estimate.id, true, env)) });
  }
  const upload = path.match(/^\/api\/estimates\/(\d+)\/receipts$/);
  if (upload && m === 'POST') {
    const estimate = await job(db, Number(upload[1]));
    if (!estimate) return bad('Estimate not found', 404);
    if (!JOB_STATUSES.has(estimate.status)) return bad('Expenses are recorded while a job is in progress or completed.');
    let expenseId = Number(url.searchParams.get('expense_id')) || null;
    if (expenseId) {
      const owned = await db.prepare('SELECT id FROM job_expenses WHERE id = ? AND estimate_id = ?').bind(expenseId, estimate.id).first();
      if (!owned) return bad('That cost belongs to another job.', 404);
    } else expenseId = null;
    const cap = limits(env);
    const declaredLen = Number(request.headers.get('content-length'));
    if (declaredLen > cap.max_bytes) return bad('That file is too large. The limit is ' + (cap.max_bytes / 1000000) + ' MB.');
    const buf = await request.arrayBuffer();
    if (!buf.byteLength) return bad('That file is empty.');
    if (buf.byteLength > cap.max_bytes) return bad('That file is too large. The limit is ' + (cap.max_bytes / 1000000) + ' MB.');
    const mime = sniffReceipt(buf);
    if (!mime) return bad('Upload a JPEG, PNG, WebP, or PDF. Other file types are not accepted.');
    const declared = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const alias = declared === 'image/jpg' ? 'image/jpeg' : declared;
    if (alias && alias !== 'application/octet-stream' && alias !== mime) return bad('That file does not match its type.');
    const filename = safeReceiptName(url.searchParams.get('filename'), mime);
    const storage = cap.storage;
    const res = await db.prepare(`INSERT INTO job_receipts (estimate_id, expense_id, storage, mime, bytes, filename) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(estimate.id, expenseId, storage, mime, buf.byteLength, filename).run();
    const id = res.meta.last_row_id;
    let r2Key = null;
    try {
      if (storage === 'r2') {
        r2Key = `receipts/${estimate.id}/${id}-${crypto.randomUUID().slice(0, 8)}`;
        await env.PHOTOS.put(r2Key, buf, { httpMetadata: { contentType: mime } });
        await db.prepare('UPDATE job_receipts SET r2_key = ? WHERE id = ?').bind(r2Key, id).run();
      } else {
        await db.prepare('INSERT INTO job_receipt_blobs (receipt_id, data) VALUES (?, ?)').bind(id, toB64(buf)).run();
      }
    } catch (e) {
      if (r2Key && env.PHOTOS) await env.PHOTOS.delete(r2Key).catch(() => {});
      await db.prepare('DELETE FROM job_receipt_blobs WHERE receipt_id = ?').bind(id).run();
      await db.prepare('DELETE FROM job_receipts WHERE id = ?').bind(id).run();
      return bad('The receipt could not be saved. Nothing was kept.', 500);
    }
    const row = await db.prepare('SELECT id, estimate_id, expense_id, mime, bytes, filename, created_at FROM job_receipts WHERE id = ?').bind(id).first();
    return json({ receipt: publicReceipt(row), ...(await bundle(db, estimate.id, true, env)) });
  }
  const one = path.match(/^\/api\/job-expenses\/(\d+)$/);
  if (one && (m === 'PUT' || m === 'DELETE')) {
    const row = await db.prepare('SELECT * FROM job_expenses WHERE id = ?').bind(Number(one[1])).first();
    if (!row) return bad('Cost not found', 404);
    const estimate = await job(db, row.estimate_id);
    if (!estimate || !JOB_STATUSES.has(estimate.status)) return bad('Expenses are recorded while a job is in progress or completed.');
    if (m === 'DELETE') {
      const files = (await db.prepare('SELECT * FROM job_receipts WHERE expense_id = ?').bind(row.id).all()).results;
      for (const file of files) await removeReceipt(env, file);
      await db.prepare('DELETE FROM job_expenses WHERE id = ?').bind(row.id).run();
      return json(await bundle(db, row.estimate_id, true, env));
    }
    let raw = {};
    try { raw = await request.json(); } catch { raw = {}; }
    const parsed = expenseInput(raw);
    if (!parsed.ok) return bad(parsed.error);
    const x = parsed.expense;
    await db.prepare(`UPDATE job_expenses SET description = ?, amount_cents = ?, spent_on = ?, vendor = ?, updated_at = datetime('now') WHERE id = ?`)
      .bind(x.description, x.amount_cents, x.spent_on, x.vendor, row.id).run();
    const saved = await db.prepare('SELECT * FROM job_expenses WHERE id = ?').bind(row.id).first();
    return json({ expense: publicExpense(saved), ...(await bundle(db, row.estimate_id, true, env)) });
  }
  const file = path.match(/^\/api\/job-receipts\/(\d+)\/file$/);
  if (file && m === 'GET') {
    const row = await db.prepare('SELECT * FROM job_receipts WHERE id = ?').bind(Number(file[1])).first();
    if (!row) return bad('Receipt not found', 404);
    let data;
    if (row.storage === 'r2') {
      if (!env.PHOTOS || !row.r2_key) return bad('Receipt storage is not connected', 503);
      const obj = await env.PHOTOS.get(row.r2_key);
      if (!obj) return bad('Receipt file is missing', 404);
      data = obj.body;
    } else {
      const blob = await db.prepare('SELECT data FROM job_receipt_blobs WHERE receipt_id = ?').bind(row.id).first();
      if (!blob) return bad('Receipt file is missing', 404);
      data = fromB64(blob.data);
    }
    const name = safeReceiptName(row.filename, row.mime);
    const download = url.searchParams.get('download') === '1';
    return new Response(data, { headers: {
      'content-type': row.mime,
      'x-content-type-options': 'nosniff',
      'content-disposition': (download ? 'attachment' : 'inline') + '; filename="' + name.replace(/"/g, '') + '"',
      'cache-control': 'private, no-store',
    } });
  }
  const receipt = path.match(/^\/api\/job-receipts\/(\d+)$/);
  if (receipt && m === 'DELETE') {
    const row = await db.prepare('SELECT * FROM job_receipts WHERE id = ?').bind(Number(receipt[1])).first();
    if (!row) return bad('Receipt not found', 404);
    const estimate = await job(db, row.estimate_id);
    if (!estimate || !JOB_STATUSES.has(estimate.status)) return bad('Expenses are recorded while a job is in progress or completed.');
    await removeReceipt(env, row);
    return json(await bundle(db, row.estimate_id, true, env));
  }
  return null;
}

export const receiptLimits = limits;
