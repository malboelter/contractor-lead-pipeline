// Builder prospect list. Text is data, not instructions. Nothing here sends email.

export const BUILDER_STATUSES = [
  ['target', 'Target'],
  ['contacted', 'Contacted'],
  ['meeting', 'Meeting set'],
  ['working', 'Working with'],
  ['not_fit', 'Not a fit'],
];
export const BUILDER_TYPES = {
  custom: 'Custom / luxury',
  semi_custom: 'Semi-custom',
  design_build: 'Design-build',
  production: 'Production',
  other: 'Other',
};
export const BUILDER_TIERS = ['A', 'B', 'C'];
export const DEFAULT_PORTFOLIO_URL = 'https://example.com/portfolio';
export const DEFAULT_BUILDER_SUBJECT = "Quick question about your interiors";
export const DEFAULT_BUILDER_BODY = `Hi {{contact_first_name}},

I'm Alex Owner, owner of Acme Painting, a painting and wallcovering company based in Springfield. I've been following {{company}}'s work around {{area}}, and I'd love to be a resource for your clients' finishing details.

We install designer wallpaper and decorative wall finishes, and we also handle interior and exterior painting, so one crew can take a room from bare drywall to finished.

Why builders work with us:
- Clean, careful installs on high end materials, including large and double height walls
- Clear communication and a schedule we keep, so your punch list doesn't wait on us
- One call for wallpaper, decorative walls and paint

You can see some of our recent work here: {{portfolio_url}}

Would you have 15 to 20 minutes in the next couple of weeks for a quick coffee or a walk through at one of your current builds? I'd love to learn how you like to work with your trades.

Thanks,
Alex Owner
Acme Painting
(555) 555-0100 | owner@example.com
example.com`;
export const DEFAULT_AREA_FALLBACK = 'your area';
export const MAX_EMAIL_AREAS = 3;

// "Oakdale, Elmwood, Riverton" -> "Oakdale, Elmwood and Riverton". Keeps the first few so the sentence stays short.
export function joinAreas(value, max = MAX_EMAIL_AREAS) {
  const seen = new Set();
  const parts = [];
  for (const raw of String(value || '').split(/\s*(?:,|;|\/|\||\band\b|&)\s*/i)) {
    const part = raw.replace(/\s+/g, ' ').trim();
    const key = part.toLowerCase();
    if (!part || seen.has(key)) continue;
    seen.add(key);
    parts.push(part);
  }
  const list = parts.slice(0, Math.max(1, max));
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
}

const STATUS_KEYS = new Set(BUILDER_STATUSES.map(([key]) => key));
const TYPE_KEYS = new Set(Object.keys(BUILDER_TYPES));

function clean(value, max) {
  if (value == null) return '';
  const s = String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : '';
}

export function normBuilderName(value) {
  return String(value || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

export function websiteDomain(value) {
  let s = clean(value, 300);
  if (!s) return '';
  if (/^(javascript|data|vbscript):/i.test(s)) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let url;
  try { url = new URL(s); } catch { return ''; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
  if (url.username || url.password) return '';
  let host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('www.')) host = host.slice(4);
  if (!host || !host.includes('.') || host.includes(' ')) return '';
  return host;
}

export function builderDedupeKey(raw) {
  const domain = websiteDomain(raw && raw.website);
  if (domain) return 'web:' + domain;
  const name = normBuilderName(raw && raw.company);
  if (!name) return '';
  return 'name:' + name + '|' + normBuilderName(raw && raw.office_city);
}

function httpUrl(value, label) {
  const s = clean(value, 300);
  if (!s) return { ok: true, value: null };
  if (/^(javascript|data|vbscript):/i.test(s)) return { ok: false, error: label + ' must be an http or https link.' };
  const withScheme = /^https?:\/\//i.test(s) ? s : 'https://' + s;
  let url;
  try { url = new URL(withScheme); } catch { return { ok: false, error: label + ' is not a valid link.' }; }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return { ok: false, error: label + ' must be an http or https link.' };
  return { ok: true, value: url.toString().slice(0, 300) };
}

function emailOk(value) {
  const s = clean(value, 200);
  if (!s) return { ok: true, value: null };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return { ok: false, error: 'Email does not look valid.' };
  return { ok: true, value: s };
}

function dateOk(value, label) {
  const s = clean(value, 10);
  if (!s) return { ok: true, value: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return { ok: false, error: label + ' must be a YYYY-MM-DD date.' };
  return { ok: true, value: s };
}

export function normalizeBuilderType(value) {
  const s = clean(value, 40).toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  const aliases = {
    custom: 'custom', luxury: 'custom', 'custom/luxury': 'custom', 'custom / luxury': 'custom',
    semi_custom: 'semi_custom', 'semi-custom': 'semi_custom', semicustom: 'semi_custom',
    design_build: 'design_build', 'design-build': 'design_build', designbuild: 'design_build',
    production: 'production', other: 'other',
  };
  return aliases[s] || null;
}

export function normalizeBuilderStatus(value) {
  const s = clean(value, 40).toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  const aliases = {
    target: 'target', contacted: 'contacted', meeting: 'meeting', 'meeting set': 'meeting',
    working: 'working', 'working with': 'working', not_fit: 'not_fit', 'not a fit': 'not_fit',
  };
  return aliases[s] || (STATUS_KEYS.has(s) ? s : null);
}

export function normalizeBuilder(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Builder details are missing.' };
  const company = clean(raw.company, 160);
  if (!company) return { ok: false, error: 'Company name is required.' };
  if (String(raw.company || '').length > 160) return { ok: false, error: 'Company name is too long.' };
  const website = httpUrl(raw.website, 'Website');
  if (!website.ok) return website;
  const form = httpUrl(raw.contact_form_url, 'Contact form');
  if (!form.ok) return form;
  const source = httpUrl(raw.source_url, 'Source link');
  if (!source.ok) return source;
  const email = emailOk(raw.email);
  if (!email.ok) return email;
  const follow = dateOk(raw.next_follow_up, 'Next follow-up');
  if (!follow.ok) return follow;
  const type = normalizeBuilderType(raw.builder_type);
  if (clean(raw.builder_type, 40) && !type) return { ok: false, error: 'Builder type must be custom, semi-custom, design-build, production, or other.' };
  const status = normalizeBuilderStatus(raw.status) || 'target';
  if (clean(raw.status, 40) && !normalizeBuilderStatus(raw.status)) return { ok: false, error: 'Status is not one of the builder statuses.' };
  let tier = clean(raw.tier, 4).toUpperCase();
  if (tier && !BUILDER_TIERS.includes(tier)) return { ok: false, error: 'Priority must be A, B, or C.' };
  if (!tier) tier = null;
  const record = {
    company,
    website: website.value,
    phone: clean(raw.phone, 40) || null,
    email: email.value,
    contact_form_url: form.value,
    contact_name: clean(raw.contact_name, 80) || null,
    contact_title: clean(raw.contact_title, 80) || null,
    office_city: clean(raw.office_city, 80) || null,
    areas: clean(raw.areas, 300) || null,
    builder_type: type,
    tier,
    status,
    next_follow_up: follow.value,
    notes: clean(raw.notes, 4000) || null,
    source_url: source.value,
  };
  const dedupe_key = builderDedupeKey(record);
  if (!dedupe_key) return { ok: false, error: 'Company name is required.' };
  return { ok: true, builder: { ...record, dedupe_key } };
}

export function firstName(value) {
  const s = clean(value, 80);
  if (!s) return '';
  return s.split(' ')[0];
}

export function renderBuilderEmail(template, builder, portfolioUrl) {
  const map = {
    contact_first_name: firstName(builder && builder.contact_name) || 'there',
    company: (builder && builder.company) || '',
    area: joinAreas(builder && builder.areas) || joinAreas(builder && builder.office_city) || DEFAULT_AREA_FALLBACK,
    portfolio_url: portfolioUrl || DEFAULT_PORTFOLIO_URL,
  };
  const possessive = (name) => (/s$/i.test(name) ? name + "'" : name + "'s");
  const fill = (text) => String(text || '').replace(/\{\{\s*company\s*\}\}['\u2019]s\b/g, () => possessive(map.company)).replace(/\{\{\s*(contact_first_name|company|area|portfolio_url)\s*\}\}/g, (_, key) => map[key]);
  return {
    to: (builder && builder.email) || '',
    subject: fill(template && template.subject),
    body: fill(template && template.body),
  };
}
