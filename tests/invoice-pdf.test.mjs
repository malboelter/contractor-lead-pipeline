import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { PDFDocument } from 'pdf-lib';
import { buildInvoicePdf } from '../src/invoice-pdf.js';
import { BRAND } from '../public/invoice-money.js';

const logo = readFileSync(new URL('../public/brand/logo-full-600.png', import.meta.url));

function hexToAscii(hex) {
  let out = '';
  for (let i = 0; i + 1 < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  return out;
}

function pdfText(bytes) {
  const buf = Buffer.from(bytes);
  const parts = [];
  let i = 0;
  while (i < buf.length) {
    const idx = buf.indexOf('\nstream\n', i);
    if (idx < 0) break;
    const start = idx + 8;
    const end = buf.indexOf('endstream', start);
    if (end < 0) break;
    let data = buf.subarray(start, end);
    if (data.length && data[data.length - 1] === 10) data = data.subarray(0, data.length - 1);
    if (data.length && data[data.length - 1] === 13) data = data.subarray(0, data.length - 1);
    try {
      const text = inflateSync(data).toString('latin1');
      parts.push(text);
      for (const hex of text.matchAll(/<([0-9A-Fa-f]{4,})>/g)) parts.push(hexToAscii(hex[1]));
    } catch { /* image bytes */ }
    i = end + 9;
  }
  return parts.join('\n');
}

function model(items) {
  return {
    number: 'INV-1001',
    status: 'draft',
    issue_date: '2026-11-01',
    due_date: '2026-11-15',
    biz_name: BRAND.company_name,
    biz_owner: BRAND.owner_name,
    biz_email: BRAND.email,
    biz_phone: BRAND.phone,
    biz_place: BRAND.place,
    customer_name: 'Riley Quinn',
    customer_email: 'riley.quinn@example.com',
    customer_phone: '(555) 010-0199',
    job_address: '1 Test Lane',
    job_city: 'Exampletown',
    items,
    subtotal_cents: items.reduce((a, it) => a + it.amount_cents, 0),
    tax_cents: 0,
    discount_cents: 0,
    total_cents: items.reduce((a, it) => a + it.amount_cents, 0),
    paid_cents: 0,
    balance_cents: items.reduce((a, it) => a + it.amount_cents, 0),
    notes: 'Fixture note for the sample PDF.',
    terms: '',
  };
}

test('pdf bytes, brand text, and a single page for a short invoice', async () => {
  const bytes = await buildInvoicePdf(model([
    { description: 'Paint living room walls', qty_milli: 2000, rate_cents: 4000, amount_cents: 8000 },
  ]), { logoPng: logo });
  assert.equal(String.fromCharCode(...bytes.slice(0, 5)), '%PDF-');
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 1);
  const text = pdfText(bytes);
  assert.match(text, /INV-1001/);
  assert.match(text, /Riley Quinn/);
  assert.match(text, /Alex Owner/);
  assert.match(text, /\(555\) 555-0100/);
  assert.match(text, /owner@example.com/);
  assert.match(text, /Springfield, IL/);
  assert.match(text, /Balance due/);
  assert.equal(text.includes('123 Main'), false);
  assert.match(Buffer.from(bytes).toString('latin1'), /\/Image/);
});

test('long line lists paginate with the invoice number still present', async () => {
  const items = Array.from({ length: 48 }, (_, i) => ({
    description: `Room ${i + 1}: two coats on walls, ceilings, and trim, including patch and caulk before paint.`,
    qty_milli: 1000,
    rate_cents: 15000,
    amount_cents: 15000,
  }));
  const bytes = await buildInvoicePdf(model(items), { logoPng: logo });
  const doc = await PDFDocument.load(bytes);
  assert.ok(doc.getPageCount() > 1, 'expected multiple pages, got ' + doc.getPageCount());
  const text = pdfText(bytes);
  assert.match(text, /INV-1001/);
  assert.match(text, /Page 1 of /);
  assert.match(text, /Room 48/);
  assert.match(text, /Balance due/);
});
