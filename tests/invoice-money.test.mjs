import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRAND, businessFromSettings, centsToInput, escapeHtml, formatCents, formatQty,
  lineAmountCents, parseMoneyToCents, parseQtyMilli, priceInvoice, validateInvoiceInput,
} from '../public/invoice-money.js';
import { buildInvoiceEmail } from '../src/invoice-email.js';

test('money rounds half up and rejects negatives', () => {
  assert.equal(parseMoneyToCents('10'), 1000);
  assert.equal(parseMoneyToCents('10.1'), 1010);
  assert.equal(parseMoneyToCents('10.004'), 1000);
  assert.equal(parseMoneyToCents('10.005'), 1001);
  assert.equal(parseMoneyToCents('1,200.50'), 120050);
  assert.equal(parseMoneyToCents(''), 0);
  assert.equal(parseMoneyToCents('-1'), null);
  assert.equal(parseMoneyToCents('abc'), null);
  assert.equal(parseQtyMilli('1.5'), 1500);
  assert.equal(parseQtyMilli('0.3334'), 333);
  assert.equal(parseQtyMilli('0.3335'), 334);
  assert.equal(parseQtyMilli('-2'), null);
  assert.equal(lineAmountCents(1500, 1000), 1500);
  assert.equal(lineAmountCents(3000, 10), 30);
  assert.equal(lineAmountCents(1, 500), 1);
  assert.equal(formatCents(1099), '$10.99');
  assert.equal(formatCents(100000), '$1,000.00');
  assert.equal(formatCents(0), '$0.00');
  assert.equal(centsToInput(1099), '10.99');
  assert.equal(formatQty(1500), '1.5');
  assert.equal(formatQty(1000), '1');
});

test('tax, discount, and paid default to zero', () => {
  const priced = priceInvoice({ items: [{ description: 'Walls', quantity: '2', rate: '40' }] });
  assert.equal(priced.ok, true);
  assert.equal(priced.value.subtotal_cents, 8000);
  assert.equal(priced.value.tax_cents, 0);
  assert.equal(priced.value.discount_cents, 0);
  assert.equal(priced.value.paid_cents, 0);
  assert.equal(priced.value.balance_cents, 8000);
});

test('discount and paid cannot exceed the amount they apply to', () => {
  const over = priceInvoice({ items: [{ description: 'Walls', quantity: '1', rate: '10' }], discount: '10.01' });
  assert.equal(over.ok, false);
  const paid = priceInvoice({ items: [{ description: 'Walls', quantity: '1', rate: '10' }], paid: '11' });
  assert.equal(paid.ok, false);
  const exact = priceInvoice({ items: [{ description: 'Walls', quantity: '1', rate: '10' }], discount: '2', tax: '1', paid: '9' });
  assert.equal(exact.ok, true);
  assert.equal(exact.value.total_cents, 900);
  assert.equal(exact.value.balance_cents, 0);
});

test('validation requires a name, a real date, and one line', () => {
  const missing = validateInvoiceInput({ customer_name: '  ', items: [] }, { today: '2026-11-06' });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some((e) => /name/i.test(e)));
  const badEmail = validateInvoiceInput({ customer_name: 'Riley Quinn', customer_email: 'not-an-email', items: [{ description: 'Walls', quantity: '1', rate: '1' }] }, { today: '2026-11-06' });
  assert.equal(badEmail.ok, false);
  const badDue = validateInvoiceInput({
    customer_name: 'Riley Quinn', issue_date: '2026-11-06', due_date: '2026-11-01',
    items: [{ description: 'Walls', quantity: '1', rate: '1' }],
  });
  assert.equal(badDue.ok, false);
  const blankLine = validateInvoiceInput({
    customer_name: 'Riley Quinn <script>',
    items: [{ description: '', quantity: '', rate: '' }, { description: 'Walls', quantity: '1.5', rate: '10' }],
  }, { today: '2026-11-06' });
  assert.equal(blankLine.ok, true);
  assert.equal(blankLine.value.items.length, 1);
  assert.equal(blankLine.value.items[0].amount_cents, 1500);
  assert.equal(blankLine.value.customer_name, 'Riley Quinn <script>');
  assert.equal(escapeHtml(blankLine.value.customer_name), 'Riley Quinn &lt;script&gt;');
});

test('placeholders resolve to the real brand and do not imply a street address', () => {
  const biz = businessFromSettings({
    company_name: 'Acme Painting',
    owner_name: 'Your Name',
    company_email: 'hello@example.com',
    company_phone: '(555) 555-0100',
    company_address: 'City, State',
    tax_pct: '7',
  });
  assert.deepEqual(biz, {
    biz_name: BRAND.company_name,
    biz_owner: BRAND.owner_name,
    biz_email: BRAND.email,
    biz_phone: BRAND.phone,
    biz_place: BRAND.place,
  });
  assert.equal(biz.biz_place.includes('Street'), false);
  const custom = businessFromSettings({ company_phone: '(612) 555-0144', company_address: 'Springfield, IL' });
  assert.equal(custom.biz_phone, '(612) 555-0144');
  assert.equal(custom.biz_name, BRAND.company_name);
});

test('prepare-email tells the user to attach the PDF and does not send', () => {
  const email = buildInvoiceEmail({
    number: 'INV-1001',
    customer_name: 'Riley Quinn',
    customer_email: 'riley.quinn@example.com',
    balance_cents: 8000,
    due_date: '2026-11-15',
    biz_name: BRAND.company_name,
    biz_owner: BRAND.owner_name,
    biz_phone: BRAND.phone,
    biz_email: BRAND.email,
  });
  assert.equal(email.sends_email, false);
  assert.equal(email.attaches_pdf, false);
  assert.match(email.body, /not attached/i);
  assert.match(email.instructions, /does not send email/i);
  assert.equal(email.to, 'riley.quinn@example.com');
  assert.match(email.gmail_url, /^https:\/\/mail\.google\.com\/mail\/\?view=cm/);
  assert.doesNotMatch(email.gmail_url, /attached=true/i);
});
