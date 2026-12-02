import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filenameFromDisposition, invoicePdfUrl, isPdfBytes, loadInvoicePdf, pdfCacheKey, sharePdfFile,
} from '../public/invoice-share.js';

const PDF = new TextEncoder().encode('%PDF-1.4\n%fixture\n');

function response({ ok = true, status = 200, type = 'application/pdf', disposition = 'attachment; filename="INV-1001.pdf"', body = PDF } = {}) {
  return {
    ok, status,
    headers: { get(name) { return String(name).toLowerCase() === 'content-type' ? type : disposition; } },
    async arrayBuffer() { return body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength); },
  };
}

test('share passes the PDF file and does not choose a destination', async () => {
  const file = new File([PDF], 'INV-1001.pdf', { type: 'application/pdf' });
  let seen = null;
  const result = await sharePdfFile(file, {
    canShare: () => true,
    share: (payload) => { seen = payload; return Promise.resolve(); },
  });
  assert.equal(result.ok, true);
  assert.equal(result.sends, false);
  assert.equal(result.target_forced, false);
  assert.equal(seen.title, 'INV-1001.pdf');
  assert.equal(seen.files[0], file);
  assert.equal(seen.files[0].type, 'application/pdf');
  assert.equal(JSON.stringify(seen).includes('example.com'), false);
  assert.equal(seen.url, undefined);
  assert.equal(seen.text, undefined);
});

test('unsupported browsers do not call share', async () => {
  const file = new File([PDF], 'INV-1001.pdf', { type: 'application/pdf' });
  let called = false;
  const missing = await sharePdfFile(file, { canShare: null, share: () => { called = true; } });
  assert.equal(missing.reason, 'unsupported');
  const declined = await sharePdfFile(file, { canShare: () => false, share: () => { called = true; } });
  assert.equal(declined.reason, 'unsupported');
  assert.equal(called, false);
});

test('cancelling the share sheet is quiet and other failures are reported', async () => {
  const file = new File([PDF], 'INV-1001.pdf', { type: 'application/pdf' });
  const cancel = Object.assign(new Error('aborted'), { name: 'AbortError' });
  const cancelled = await sharePdfFile(file, { canShare: () => true, share: () => Promise.reject(cancel) });
  assert.equal(cancelled.reason, 'cancelled');
  assert.equal(cancelled.sends, false);
  const failed = await sharePdfFile(file, { canShare: () => true, share: () => Promise.reject(new Error('blocked')) });
  assert.equal(failed.reason, 'failed');
});

test('PDF fetch checks the authenticated path, MIME, signature, and safe filename', async () => {
  let called = '';
  const file = await loadInvoicePdf(async (url) => { called = url; return response(); }, '/api/invoices/12/pdf');
  assert.equal(called, '/api/invoices/12/pdf');
  assert.equal(file.name, 'INV-1001.pdf');
  assert.equal(file.type, 'application/pdf');
  assert.equal(isPdfBytes(new Uint8Array(await file.arrayBuffer())), true);
  assert.equal(filenameFromDisposition("attachment; filename*=UTF-8''INV-42.pdf"), 'INV-42.pdf');
  assert.equal(filenameFromDisposition('attachment; filename="../../riley.quinn@example.com.pdf"'), 'invoice.pdf');
  await assert.rejects(() => loadInvoicePdf(async () => response({ ok: false, status: 500 }), '/api/invoices/12/pdf'), /Could not download/);
  await assert.rejects(() => loadInvoicePdf(async () => response({ type: 'text/html' }), '/api/invoices/12/pdf'), /not a PDF/);
  await assert.rejects(() => loadInvoicePdf(async () => response({ body: new TextEncoder().encode('<html>') }), '/api/invoices/12/pdf'), /not a PDF/);
  let leaked = false;
  await assert.rejects(() => loadInvoicePdf(async () => { leaked = true; return response(); }, '/api/public/invoices/12/pdf'), /Unexpected PDF address/);
  assert.equal(leaked, false);
  assert.equal(invoicePdfUrl(12), '/api/invoices/12/pdf');
  assert.equal(invoicePdfUrl('nope'), '');
});

test('a saved invoice key changes when the record changes, so an old file is not reused', () => {
  assert.equal(pdfCacheKey({ id: 4, updated_at: '2026-11-06 12:00:00' }), '4:2026-11-06 12:00:00');
  assert.notEqual(pdfCacheKey({ id: 4, updated_at: '2026-11-06 12:00:00' }), pdfCacheKey({ id: 4, updated_at: '2026-11-06 12:05:00' }));
  assert.equal(pdfCacheKey({}), '');
});
