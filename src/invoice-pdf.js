// Branded invoice PDF. Standard fonts plus the dashboard logo (woff2 faces are for the web UI).
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { formatCents, formatQty } from '../public/invoice-money.js';

const NAVY = rgb(30 / 255, 58 / 255, 95 / 255);
const SAND = rgb(229 / 255, 225 / 255, 221 / 255);
const AQUA = rgb(195 / 255, 214 / 255, 230 / 255);
const TEAL = rgb(59 / 255, 126 / 255, 161 / 255);
const GOLD = rgb(176 / 255, 138 / 255, 62 / 255);
const INK = rgb(16 / 255, 35 / 255, 43 / 255);
const MUTED = rgb(94 / 255, 107 / 255, 112 / 255);
const WHITE = rgb(1, 1, 1);
const PAPER = rgb(250 / 255, 249 / 255, 247 / 255);

const PAGE_W = 612;
const PAGE_H = 792;
const LEFT = 48;
const RIGHT = 564;
const BOTTOM = 52;

function pdfSafe(font, text) {
  let out = '';
  for (const ch of String(text ?? '')) {
    if (ch === '\n' || ch === '\r' || ch === '\t') { out += ' '; continue; }
    try { font.encodeText(ch); out += ch; } catch { out += '?'; }
  }
  return out.replace(/[ ]{2,}/g, ' ').trim();
}

function wrap(font, text, size, maxW) {
  const words = pdfSafe(font, text).split(' ').filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let line = '';
  const pushWord = (word) => {
    if (font.widthOfTextAtSize(word, size) <= maxW) { line = word; return; }
    let buf = '';
    for (const ch of word) {
      const trial = buf + ch;
      if (font.widthOfTextAtSize(trial, size) <= maxW) buf = trial;
      else { if (buf) lines.push(buf); buf = ch; }
    }
    line = buf;
  };
  for (const word of words) {
    const trial = line ? line + ' ' + word : word;
    if (line && font.widthOfTextAtSize(trial, size) <= maxW) line = trial;
    else {
      if (line) lines.push(line);
      pushWord(word);
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

function drawRight(page, font, text, size, xRight, y, color) {
  const t = pdfSafe(font, text);
  const w = font.widthOfTextAtSize(t, size);
  page.drawText(t, { x: xRight - w, y, size, font, color });
}

export async function buildInvoicePdf(inv, { logoPng } = {}) {
  const doc = await PDFDocument.create();
  doc.setTitle(String(inv.number || 'Invoice').replace(/[^\w.-]+/g, ''));
  doc.setAuthor('Acme Painting');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let logo = null;
  if (logoPng && logoPng.byteLength) {
    try { logo = await doc.embedPng(logoPng); } catch { logo = null; }
  }

  let page;
  let y;
  const pages = [];

  const paintChrome = (continued) => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: PAPER });
    page.drawRectangle({ x: 0, y: PAGE_H - 28, width: PAGE_W, height: 28, color: NAVY });
    page.drawRectangle({ x: 0, y: PAGE_H - 34, width: PAGE_W, height: 6, color: GOLD });
    let cursor = PAGE_H - 48;
    if (logo) {
      const scale = Math.min(168 / logo.width, 64 / logo.height);
      const w = logo.width * scale;
      const h = logo.height * scale;
      page.drawImage(logo, { x: LEFT, y: cursor - h, width: w, height: h });
      cursor -= h + 14;
    } else {
      page.drawText(pdfSafe(bold, inv.biz_name || 'Acme Painting'), { x: LEFT, y: cursor - 16, size: 14, font: bold, color: NAVY });
      cursor -= 28;
    }
    page.drawText('INVOICE', { x: RIGHT - bold.widthOfTextAtSize('INVOICE', 18), y: PAGE_H - 78, size: 18, font: bold, color: NAVY });
    drawRight(page, bold, inv.number || '', 11, RIGHT, PAGE_H - 96, TEAL);
    drawRight(page, font, String(inv.status || 'draft').toUpperCase(), 9, RIGHT, PAGE_H - 110, MUTED);
    if (continued) {
      page.drawText('Continued', { x: LEFT, y: cursor, size: 9, font, color: MUTED });
      cursor -= 16;
    }
    y = cursor;
  };

  const rule = (yy) => page.drawLine({ start: { x: LEFT, y: yy }, end: { x: RIGHT, y: yy }, thickness: 0.6, color: AQUA });

  const tableHeader = () => {
    y -= 4;
    page.drawRectangle({ x: LEFT, y: y - 16, width: RIGHT - LEFT, height: 18, color: NAVY });
    const hy = y - 12;
    page.drawText('Description', { x: LEFT + 6, y: hy, size: 9, font: bold, color: WHITE });
    drawRight(page, bold, 'Qty', 9, 400, hy, WHITE);
    drawRight(page, bold, 'Rate', 9, 470, hy, WHITE);
    drawRight(page, bold, 'Amount', 9, RIGHT - 6, hy, WHITE);
    y -= 22;
  };

  const ensure = (need, withTable) => {
    if (y - need >= BOTTOM) return;
    paintChrome(true);
    if (withTable) tableHeader();
  };

  paintChrome(false);

  const place = [inv.biz_place, inv.biz_phone, inv.biz_email].filter(Boolean).join('  ·  ');
  page.drawText(pdfSafe(bold, inv.biz_name || 'Acme Painting'), { x: LEFT, y, size: 11, font: bold, color: NAVY });
  y -= 14;
  if (inv.biz_owner) { page.drawText(pdfSafe(font, inv.biz_owner), { x: LEFT, y, size: 10, font, color: INK }); y -= 13; }
  for (const line of wrap(font, place, 9, 280)) {
    page.drawText(line, { x: LEFT, y, size: 9, font, color: MUTED });
    y -= 12;
  }

  y -= 8;
  const boxTop = y;
  const addr = [inv.job_address, inv.job_city].filter(Boolean).join(', ') || '—';
  const addrLines = wrap(font, addr, 10, 180);
  const who = [inv.customer_phone, inv.customer_email].filter(Boolean);
  const nameLines = wrap(bold, inv.customer_name || '', 12, 200);
  const blockLines = Math.max(nameLines.length + who.length, addrLines.length, 2);
  const boxH = 28 + blockLines * 14 + 8;
  page.drawRectangle({ x: LEFT, y: boxTop - boxH, width: RIGHT - LEFT, height: boxH, color: SAND });
  page.drawText('BILL TO', { x: LEFT + 10, y: boxTop - 14, size: 8, font: bold, color: TEAL });
  page.drawText('JOB ADDRESS', { x: LEFT + 230, y: boxTop - 14, size: 8, font: bold, color: TEAL });
  page.drawText('ISSUE / DUE', { x: RIGHT - 110, y: boxTop - 14, size: 8, font: bold, color: TEAL });
  nameLines.forEach((line, i) => page.drawText(line, { x: LEFT + 10, y: boxTop - 32 - i * 14, size: 12, font: bold, color: INK }));
  who.forEach((line, i) => page.drawText(pdfSafe(font, line), { x: LEFT + 10, y: boxTop - 32 - nameLines.length * 14 - i * 13, size: 9, font, color: INK }));
  addrLines.forEach((line, i) => page.drawText(line, { x: LEFT + 230, y: boxTop - 32 - i * 13, size: 10, font, color: INK }));
  page.drawText(pdfSafe(font, inv.issue_date || ''), { x: RIGHT - 110, y: boxTop - 32, size: 10, font, color: INK });
  page.drawText(pdfSafe(font, inv.due_date || 'No due date'), { x: RIGHT - 110, y: boxTop - 46, size: 10, font, color: INK });
  y = boxTop - boxH - 16;

  tableHeader();
  const items = Array.isArray(inv.items) ? inv.items : [];
  items.forEach((it, index) => {
    const descLines = wrap(font, it.description || '', 10, 280);
    const rowH = Math.max(18, descLines.length * 13 + 6);
    ensure(rowH, true);
    if (index % 2 === 0) page.drawRectangle({ x: LEFT, y: y - rowH + 4, width: RIGHT - LEFT, height: rowH, color: rgb(1, 1, 1) });
    descLines.forEach((line, i) => page.drawText(line, { x: LEFT + 6, y: y - 12 - i * 13, size: 10, font, color: INK }));
    const mid = y - 12;
    drawRight(page, font, formatQty(it.qty_milli), 10, 400, mid, INK);
    drawRight(page, font, formatCents(it.rate_cents), 10, 470, mid, INK);
    drawRight(page, font, formatCents(it.amount_cents), 10, RIGHT - 6, mid, INK);
    y -= rowH;
    rule(y + 2);
  });

  const rows = [
    ['Subtotal', formatCents(inv.subtotal_cents)],
    ['Discount', formatCents(inv.discount_cents || 0)],
    ['Tax', formatCents(inv.tax_cents || 0)],
  ];
  const totalsH = 28 + rows.length * 16 + 52;
  ensure(totalsH, false);
  y -= 12;
  let ty = y;
  for (const [label, value] of rows) {
    drawRight(page, font, label, 10, 470, ty, MUTED);
    drawRight(page, font, value, 10, RIGHT, ty, INK);
    ty -= 16;
  }
  drawRight(page, bold, 'Total', 11, 470, ty, NAVY);
  drawRight(page, bold, formatCents(inv.total_cents), 11, RIGHT, ty, NAVY);
  ty -= 18;
  drawRight(page, font, 'Deposit / paid', 10, 470, ty, MUTED);
  drawRight(page, font, formatCents(inv.paid_cents || 0), 10, RIGHT, ty, INK);
  ty -= 22;
  page.drawRectangle({ x: 360, y: ty - 8, width: RIGHT - 360, height: 26, color: NAVY });
  page.drawText('Balance due', { x: 370, y: ty, size: 11, font: bold, color: WHITE });
  drawRight(page, bold, formatCents(inv.balance_cents), 12, RIGHT - 8, ty, GOLD);
  y = ty - 28;

  const blocks = [];
  if (inv.notes) blocks.push(['Notes', inv.notes]);
  if (inv.terms) blocks.push(['Terms', inv.terms]);
  for (const [label, text] of blocks) {
    ensure(32, false);
    y -= 8;
    page.drawText(label.toUpperCase(), { x: LEFT, y, size: 8, font: bold, color: TEAL });
    y -= 14;
    for (const para of String(text).split(/\n/)) {
      const lines = wrap(font, para, 10, RIGHT - LEFT) ;
      for (const line of lines) {
        ensure(16, false);
        page.drawText(line || ' ', { x: LEFT, y, size: 10, font, color: INK });
        y -= 13;
      }
    }
    y -= 6;
  }

  const foot = [inv.biz_phone, inv.biz_email, inv.biz_place].filter(Boolean).join('   ·   ');
  pages.forEach((p, i) => {
    const label = pdfSafe(font, foot);
    const max = 340;
    const shown = font.widthOfTextAtSize(label, 8) > max ? label.slice(0, 70) : label;
    p.drawText(shown, { x: LEFT, y: 28, size: 8, font, color: MUTED });
    drawRight(p, font, `Page ${i + 1} of ${pages.length}`, 8, RIGHT, 28, MUTED);
  });

  return doc.save();
}
