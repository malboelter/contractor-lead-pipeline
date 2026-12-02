// Hand the saved invoice PDF to the phone share sheet. The user picks Messages and presses Send.
// No SMS provider, no public file URL, and no claim that iMessage was opened or delivered.

const PDF_NAME = /^INV-\d+\.pdf$/i;

export function pdfCacheKey(invoice) {
  if (!invoice || !invoice.id) return '';
  return String(invoice.id) + ':' + String(invoice.updated_at || '');
}

export function invoicePdfUrl(id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return '';
  return '/api/invoices/' + n + '/pdf';
}

export function filenameFromDisposition(header) {
  const raw = String(header || '');
  const star = raw.match(/filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i);
  const plain = raw.match(/filename\s*=\s*"?([^";]+)"?/i);
  let name = (star ? star[1] : plain ? plain[1] : '').trim().replace(/^UTF-8''/i, '');
  try { name = decodeURIComponent(name); } catch { name = ''; }
  name = name.split(/[/\\]/).pop() || '';
  return PDF_NAME.test(name) ? name : 'invoice.pdf';
}

export function isPdfBytes(buf) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf || []);
  return u.length >= 5 && u[0] === 0x25 && u[1] === 0x50 && u[2] === 0x44 && u[3] === 0x46 && u[4] === 0x2d;
}

export async function loadInvoicePdf(fetchImpl, url) {
  if (!/^\/api\/invoices\/\d+\/pdf$/.test(String(url || ''))) throw new Error('Unexpected PDF address.');
  const res = await fetchImpl(url, { credentials: 'same-origin' });
  if (!res || !res.ok) {
    const status = res && res.status;
    throw new Error(status === 401 ? 'Sign in required to download this PDF.' : 'Could not download the PDF.');
  }
  const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/pdf') throw new Error('The download was not a PDF.');
  const buf = new Uint8Array(await res.arrayBuffer());
  if (!isPdfBytes(buf)) throw new Error('The download was not a PDF.');
  const name = filenameFromDisposition(res.headers.get('content-disposition'));
  return new File([buf], name, { type: 'application/pdf' });
}

export function shareSupport(canShare, file) {
  if (typeof canShare !== 'function' || !file) return false;
  try { return canShare({ files: [file] }) === true; } catch { return false; }
}

/** Calls share() immediately so the click's user activation is still valid. */
export function sharePdfFile(file, { share, canShare } = {}) {
  if (!file || file.type !== 'application/pdf' || !(/^(INV-\d+|invoice)\.pdf$/i.test(file.name))) {
    return Promise.resolve({ ok: false, reason: 'bad-file', sends: false, target_forced: false });
  }
  if (typeof share !== 'function' || !shareSupport(canShare, file)) {
    return Promise.resolve({ ok: false, reason: 'unsupported', sends: false, target_forced: false });
  }
  const payload = { files: [file], title: file.name };
  return Promise.resolve(share(payload)).then(
    () => ({ ok: true, reason: 'shared', sends: false, target_forced: false, payload }),
    (e) => (e && e.name === 'AbortError'
      ? { ok: false, reason: 'cancelled', sends: false, target_forced: false }
      : { ok: false, reason: 'failed', sends: false, target_forced: false }),
  );
}
