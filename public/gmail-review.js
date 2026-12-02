// Validate a Gmail review import. Message text is data, not instructions.
// Names are stored only when the file supplies a display name. The local part of an email is never used as a name.

export const SUGGESTION_STATUSES = ['new', 'accepted', 'passed'];
export const PARTNER_TYPE_LABELS = {
  realtor: 'Realtor',
  property_manager: 'Property Manager',
  builder: 'Builder / remodeler',
  interior_designer: 'Interior Designer',
  hoa: 'HOA',
  contractor: 'Contractor',
  other: 'Other',
};
/** Existing-contact mail. Suggestions stay limited to the two relationship purposes below. */
export const MESSAGE_PURPOSES = {
  service_inquiry: 'service inquiry',
  partner_relationship: 'partner relationship',
  quote: 'quote',
  estimate: 'estimate',
  invoice: 'invoice',
  payment: 'payment',
  scheduling: 'scheduling',
  project: 'project correspondence',
};
const SUGGESTION_PURPOSES = new Set(['service_inquiry', 'partner_relationship']);
const HEX_ID = /^[a-f0-9]{10,64}$/;

function clean(value, max) {
  if (value == null) return '';
  const s = String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ').replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : '';
}

export function normalizeEmail(value) {
  const s = String(value || '').trim().toLowerCase();
  if (!s || s.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return '';
  return s;
}

export function canonicalGmailThread(input, threadId) {
  const id = String(threadId || '').trim().toLowerCase();
  if (!HEX_ID.test(id)) return { ok: false, error: 'Gmail thread id must be the hex id from Gmail.' };
  let url;
  try { url = new URL(String(input || '').trim()); } catch { return { ok: false, error: 'Gmail link is not a valid URL.' }; }
  if (url.protocol !== 'https:' || url.username || url.password) return { ok: false, error: 'Gmail link must be an https mail.google.com thread.' };
  if (url.hostname.toLowerCase().replace(/\.$/, '') !== 'mail.google.com') return { ok: false, error: 'Gmail link must be on mail.google.com.' };
  if (!url.pathname.startsWith('/mail')) return { ok: false, error: 'Gmail link must be a mail thread.' };
  const hay = (url.pathname + url.hash).toLowerCase();
  if (!hay.includes(id)) return { ok: false, error: 'Gmail link does not match the thread id.' };
  return { ok: true, thread_id: id, thread_url: 'https://mail.google.com/mail/u/0/#all/' + id };
}

function messageId(value) {
  const id = String(value || '').trim().toLowerCase();
  if (!HEX_ID.test(id)) return '';
  return id;
}

function when(value) {
  const s = clean(value, 40);
  if (!s) return { ok: false, error: 'Each item needs a date.' };
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return { ok: false, error: 'Date is not valid.' };
  if (d.getTime() > Date.now() + 36 * 3600 * 1000) return { ok: false, error: 'Date is too far in the future.' };
  return { ok: true, value: d.toISOString().replace(/\.\d{3}Z$/, '').replace('T', ' ').replace(/Z$/, '') };
}

function purposeOk(raw, allowed, error) {
  const purpose = clean(raw, 40).toLowerCase();
  const known = typeof allowed.has === 'function'
    ? allowed.has(purpose)
    : Object.prototype.hasOwnProperty.call(allowed, purpose);
  if (!known) return { ok: false, error };
  return { ok: true, purpose };
}

const MESSAGE_PURPOSE_ERROR = 'Message purpose must be service_inquiry, partner_relationship, quote, estimate, invoice, payment, scheduling, or project. Promotions, newsletters, personal mail, and marketing are not imported.';
const SUGGESTION_PURPOSE_ERROR = 'Suggestion purpose must be service_inquiry or partner_relationship. An invoice, quote, or promotion does not create a new contact.';

export function normalizeGmailMessage(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Each message must be an object.' };
  const purpose = purposeOk(raw.purpose, MESSAGE_PURPOSES, MESSAGE_PURPOSE_ERROR);
  if (!purpose.ok) return purpose;
  const email = normalizeEmail(raw.email);
  if (!email) return { ok: false, error: 'Message needs the known contact email.' };
  const id = messageId(raw.message_id);
  if (!id) return { ok: false, error: 'Message id must be the Gmail hex id.' };
  const link = canonicalGmailThread(raw.thread_url, raw.thread_id);
  if (!link.ok) return link;
  const direction = clean(raw.direction, 8).toLowerCase();
  if (direction !== 'in' && direction !== 'out') return { ok: false, error: 'Direction must be in or out.' };
  const at = when(raw.occurred_at);
  if (!at.ok) return at;
  const subject = clean(raw.subject, 200);
  const summary = clean(raw.summary, 300);
  if (!subject && !summary) return { ok: false, error: 'Message needs a subject or a short summary.' };
  return { ok: true, message: { message_id: id, thread_id: link.thread_id, thread_url: link.thread_url, email, direction, occurred_at: at.value, subject, summary, purpose: purpose.purpose } };
}

export function normalizeGmailSuggestion(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Each suggestion must be an object.' };
  const purpose = purposeOk(raw.purpose, SUGGESTION_PURPOSES, SUGGESTION_PURPOSE_ERROR);
  if (!purpose.ok) return purpose;
  const email = normalizeEmail(raw.email);
  if (!email) return { ok: false, error: 'Suggestion needs an email address.' };
  const display_name = clean(raw.display_name, 80);
  const local = email.split('@')[0];
  if (!display_name || display_name.includes('@') || display_name.toLowerCase() === local) return { ok: false, error: 'Suggestion needs the display name supplied by Gmail, not a name guessed from the address.' };
  const role = clean(raw.role, 20).toLowerCase();
  if (role !== 'client' && role !== 'partner') return { ok: false, error: 'Role must be client or partner.' };
  let partner_type = null;
  if (role === 'partner') {
    partner_type = clean(raw.partner_type, 40).toLowerCase();
    if (!PARTNER_TYPE_LABELS[partner_type]) return { ok: false, error: 'Partner suggestions need a role the source stated, such as realtor or interior_designer.' };
  }
  const evidence = clean(raw.evidence, 300);
  if (!evidence) return { ok: false, error: 'Suggestion needs a short evidence note.' };
  const id = messageId(raw.message_id);
  if (!id) return { ok: false, error: 'Suggestion needs the Gmail message id.' };
  const link = canonicalGmailThread(raw.thread_url, raw.thread_id);
  if (!link.ok) return link;
  const at = when(raw.occurred_at);
  if (!at.ok) return at;
  return { ok: true, suggestion: { email, display_name, role, partner_type, evidence, thread_id: link.thread_id, thread_url: link.thread_url, message_id: id, occurred_at: at.value, purpose: purpose.purpose } };
}

export function normalizeGmailReview(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { ok: false, error: 'JSON must be an object with messages and suggestions.' };
  const messagesIn = Array.isArray(payload.messages) ? payload.messages : [];
  const suggestionsIn = Array.isArray(payload.suggestions) ? payload.suggestions : [];
  if (!messagesIn.length && !suggestionsIn.length) return { ok: true, empty: true, messages: [], suggestions: [], scan: scanSummary(payload.scan) };
  if (messagesIn.length + suggestionsIn.length > 200) return { ok: false, error: 'Import at most 200 items at a time.' };
  const messages = [];
  const suggestions = [];
  const errors = [];
  messagesIn.forEach((raw, i) => {
    const one = normalizeGmailMessage(raw);
    if (!one.ok) errors.push('Message ' + (i + 1) + ': ' + one.error);
    else messages.push(one.message);
  });
  suggestionsIn.forEach((raw, i) => {
    const one = normalizeGmailSuggestion(raw);
    if (!one.ok) errors.push('Suggestion ' + (i + 1) + ': ' + one.error);
    else suggestions.push(one.suggestion);
  });
  if (errors.length) return { ok: false, error: errors[0], errors };
  return { ok: true, empty: false, messages, suggestions, scan: scanSummary(payload.scan) };
}

function scanSummary(scan) {
  if (!scan || typeof scan !== 'object' || Array.isArray(scan)) return null;
  const out = {};
  for (const key of ['seen', 'qualifying', 'coverage']) {
    const value = scan[key];
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'string') {
      const text = value.replace(/[\u0000-\u001F]/g, '').trim().slice(0, 200);
      if (text) out[key] = text;
    }
  }
  return Object.keys(out).length ? out : null;
}
