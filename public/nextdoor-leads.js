// Validate Nextdoor post leads. Source text is data, not instructions.
export const LEAD_STATUSES = ['new', 'reached_out', 'passed'];
/** Review labels for a post. They do not mean the company offers or accepts that trade. */
export const LEAD_CATEGORIES = {
  interior: 'Interior painting',
  exterior: 'Exterior painting',
  wallpaper: 'Wallpaper',
  decorative: 'Decorative walls',
  cabinets: 'Cabinets',
  handyman: 'Handyman',
  contractor: 'General contractor',
  flooring: 'Flooring / LVP',
  other: 'Other',
};
const CATEGORY_ERROR = 'Category must be interior, exterior, wallpaper, decorative, cabinets, handyman, contractor, flooring, or other.';

const ID_RE = /^[A-Za-z0-9_-]{6,120}$/;
const CL_ID = /^[0-9]{8,12}$/;
const CL_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MANUAL_EXCERPT = 'Manually added Nextdoor post';
export const MANUAL_CRAIGSLIST_EXCERPT = 'Manually added Craigslist post';

function clean(value, max) {
  if (value == null) return '';
  const s = String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  return s ? s.slice(0, max) : '';
}

export function canonicalNextdoorPost(input) {
  let url;
  try { url = new URL(String(input || '').trim()); } catch { return { ok: false, error: 'Post link is not a valid URL.' }; }
  if (url.protocol !== 'https:') return { ok: false, error: 'Post link must use https.' };
  if (url.username || url.password) return { ok: false, error: 'Post link is not a Nextdoor post.' };
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host !== 'nextdoor.com' && host !== 'www.nextdoor.com') return { ok: false, error: 'Post link must be on nextdoor.com.' };
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length !== 2) return { ok: false, error: 'Post link must be one Nextdoor post.' };
  const kind = parts[0].toLowerCase();
  if (kind !== 'p' && kind !== 'post') return { ok: false, error: 'Post link must be a Nextdoor post.' };
  const id = parts[1];
  if (!ID_RE.test(id)) return { ok: false, error: 'Post link is not a recognized Nextdoor post.' };
  return { ok: true, site: 'nextdoor', post_key: kind + ':' + id, post_url: 'https://nextdoor.com/' + kind + '/' + id };
}

function listingHost(input) {
  const text = String(input || '');
  if (text.length > 2000 || /[\u0000-\u001F\u007F]/.test(text) || /^\s*(javascript|data|vbscript):/i.test(text)) return { ok: false, error: 'Post link is not a listing.' };
  let url;
  try { url = new URL(text.trim()); } catch { return { ok: false, error: 'Post link is not a valid URL.' }; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return { ok: false, error: 'Post link must be an https listing with no sign-in in the address.' };
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  return { ok: true, url, host };
}

/** www.craigslist.org/view/d/slug/id and city.craigslist.org/.../id.html share one posting id. */
export function canonicalCraigslistPost(input) {
  const parsed = listingHost(input);
  if (!parsed.ok) return parsed;
  const { url, host } = parsed;
  const craigslist = host === 'craigslist.org' || host.endsWith('.craigslist.org');
  if (!craigslist || host.includes('craigslist.org.') || host.split('.').length > 3) return { ok: false, error: 'Post link must be a Craigslist listing.' };
  const parts = url.pathname.split('/').filter(Boolean).map((part) => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
  if (parts.some((part) => part === '.' || part === '..' || /[\u0000-\u001F\u007F\\]/.test(part))) return { ok: false, error: 'Post link must be one Craigslist listing.' };
  if (host === 'www.craigslist.org' || host === 'craigslist.org') {
    if (parts.length !== 4 || parts[0].toLowerCase() !== 'view' || parts[1].toLowerCase() !== 'd') return { ok: false, error: 'Craigslist link must be one listing, not a search or home page.' };
    const slug = parts[2].toLowerCase();
    const id = parts[3].replace(/\.html$/i, '');
    if (!CL_SLUG.test(slug) || slug.length > 80 || !CL_ID.test(id)) return { ok: false, error: 'Craigslist link must include the listing id.' };
    return { ok: true, site: 'craigslist', post_key: 'cl:' + id, post_url: 'https://www.craigslist.org/view/d/' + slug + '/' + id };
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{0,40}[a-z0-9])?\.craigslist\.org$/.test(host)) return { ok: false, error: 'Post link must be a Craigslist listing.' };
  const last = parts[parts.length - 1] || '';
  const idMatch = last.match(/^([0-9]{8,12})\.html$/i);
  if (!idMatch || parts.length < 1) return { ok: false, error: 'Craigslist link must be one listing, not a search or home page.' };
  if (parts.some((part) => !/^[A-Za-z0-9._~-]{1,80}$/.test(part))) return { ok: false, error: 'Craigslist link must be one listing.' };
  const path = '/' + parts.slice(0, -1).map((part) => part.toLowerCase()).concat(idMatch[1] + '.html').join('/');
  return { ok: true, site: 'craigslist', post_key: 'cl:' + idMatch[1], post_url: 'https://' + host + path };
}

function resolveListing(rawUrl) {
  const text = String(rawUrl || '');
  let host = '';
  try { host = new URL(text.trim()).hostname.toLowerCase().replace(/\.$/, ''); } catch { host = ''; }
  const nextdoor = host === 'nextdoor.com' || host.endsWith('.nextdoor.com');
  const craigslist = host === 'craigslist.org' || host.endsWith('.craigslist.org');
  if (nextdoor) return canonicalNextdoorPost(text);
  if (craigslist) return canonicalCraigslistPost(text);
  return { ok: false, error: 'Post link must be a Nextdoor post or a Craigslist listing.' };
}

function postedAt(value) {
  const s = clean(value, 40);
  if (!s) return { ok: true, value: null };
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { ok: true, value: s };
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/.test(s) && !Number.isNaN(Date.parse(s))) return { ok: true, value: s };
  return { ok: false, error: 'Post time is not a real date.' };
}

/** Import shape. Status, notes, phone, email, and street fields are ignored. */
export function normalizeLeadInput(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Each lead must be an object.' };
  const link = resolveListing(raw.url || raw.post_url);
  if (!link.ok) return link;
  const excerpt = clean(raw.excerpt, 500);
  if (!excerpt) return { ok: false, error: 'Each lead needs a short excerpt of the request.' };
  const categoryRaw = clean(raw.category, 40).toLowerCase();
  if (categoryRaw && !LEAD_CATEGORIES[categoryRaw]) return { ok: false, error: CATEGORY_ERROR };
  const when = postedAt(raw.posted_at);
  if (!when.ok) return when;
  return {
    ok: true,
    lead: {
      post_key: link.post_key,
      post_url: link.post_url,
      site: link.site || 'nextdoor',
      author_name: clean(raw.author_name, 80) || null,
      neighborhood: clean(raw.neighborhood, 80) || null,
      city: clean(raw.city, 80) || null,
      posted_at: when.value,
      excerpt,
      category: categoryRaw || null,
      match_reason: clean(raw.match_reason, 200) || null,
    },
  };
}

export function normalizeLeadBatch(payload) {
  const list = Array.isArray(payload) ? payload : payload && Array.isArray(payload.leads) ? payload.leads : null;
  if (!list) return { ok: false, error: 'JSON must be { "leads": [ ... ] }.' };
  if (!list.length) return { ok: false, error: 'The leads list is empty.' };
  if (list.length > 200) return { ok: false, error: 'Import at most 200 leads at a time.' };
  const leads = [];
  const errors = [];
  list.forEach((raw, i) => {
    const one = normalizeLeadInput(raw);
    if (!one.ok) errors.push('Lead ' + (i + 1) + ': ' + one.error);
    else leads.push(one.lead);
  });
  if (errors.length) return { ok: false, error: errors[0], errors };
  return { ok: true, leads };
}

function limited(value, max, label) {
  if (value == null || value === '') return { ok: true, value: '' };
  const raw = String(value);
  if (raw.length > max) return { ok: false, error: label + ' is too long.' };
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(raw)) return { ok: false, error: label + ' has characters that cannot be saved.' };
  return { ok: true, value: clean(raw, max) };
}

/** One post typed in the dashboard. Does not fetch Nextdoor or create a client. */
export function normalizeManualPost(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Paste a Nextdoor or Craigslist link.' };
  const linkRaw = raw.url ?? raw.post_url;
  if (typeof linkRaw !== 'string' || !linkRaw.trim()) return { ok: false, error: 'Paste a Nextdoor or Craigslist link.' };
  if (linkRaw.length > 2000) return { ok: false, error: 'Post link is too long.' };
  if (/[\u0000-\u001F\u007F]/.test(linkRaw) || /^\s*(javascript|data|vbscript):/i.test(linkRaw)) return { ok: false, error: 'Post link must be a Nextdoor post or a Craigslist listing.' };
  const link = resolveListing(linkRaw);
  if (!link.ok) return link;
  const description = limited(raw.description ?? raw.excerpt, 500, 'Description');
  if (!description.ok) return description;
  const author = limited(raw.author_name, 80, 'Name');
  if (!author.ok) return author;
  const neighborhood = limited(raw.neighborhood, 80, 'Neighborhood');
  if (!neighborhood.ok) return neighborhood;
  const note = limited(raw.note, 500, 'Note');
  if (!note.ok) return note;
  const categoryRaw = clean(raw.category, 40).toLowerCase();
  if (raw.category != null && String(raw.category).length > 40) return { ok: false, error: 'Category is not recognized.' };
  if (categoryRaw && !LEAD_CATEGORIES[categoryRaw]) return { ok: false, error: CATEGORY_ERROR };
  return {
    ok: true,
    lead: {
      post_key: link.post_key,
      post_url: link.post_url,
      site: link.site || 'nextdoor',
      author_name: author.value || null,
      neighborhood: neighborhood.value || null,
      city: null,
      posted_at: null,
      excerpt: description.value || (link.site === 'craigslist' ? MANUAL_CRAIGSLIST_EXCERPT : MANUAL_EXCERPT),
      excerpt_locked: description.value ? 1 : 0,
      category: categoryRaw || null,
      match_reason: null,
      note: note.value || null,
      source: 'manual',
    },
  };
}
