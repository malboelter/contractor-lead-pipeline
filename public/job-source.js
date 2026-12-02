// Where one estimate came from. Private bookkeeping. Not shown on the customer estimate.
// A blank source means it was not recorded. Do not guess one from the client or from another job.

export const JOB_SOURCES = {
  nextdoor: 'Nextdoor',
  website: 'Website',
  referral: 'Referral',
  google: 'Google',
  facebook: 'Facebook',
  yard_sign: 'Yard sign',
  repeat: 'Repeat customer',
  other: 'Other',
};

function limited(value, max, label) {
  if (value == null || value === '') return { ok: true, value: '' };
  const raw = String(value);
  if (raw.length > max) return { ok: false, error: label + ' is too long.' };
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(raw)) return { ok: false, error: label + ' has characters that cannot be saved.' };
  const text = raw.replace(/\s+/g, ' ').trim();
  return { ok: true, value: text };
}

/** Returns apply:false when the request does not mention source, so a save can leave it alone. */
export function normalizeJobSource(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: true, apply: false };
  const keys = ['lead_source', 'lead_source_detail', 'referred_by_partner_id', 'referred_by_name'];
  if (!keys.some((key) => Object.prototype.hasOwnProperty.call(raw, key))) return { ok: true, apply: false };
  let lead_source = raw.lead_source == null ? '' : String(raw.lead_source).trim().toLowerCase();
  if (lead_source.length > 40) return { ok: false, error: 'Source is too long.' };
  if (lead_source && !Object.prototype.hasOwnProperty.call(JOB_SOURCES, lead_source)) return { ok: false, error: 'Source must be one of the listed channels, or leave it blank.' };
  const detail = limited(raw.lead_source_detail, 120, 'Source details');
  if (!detail.ok) return detail;
  const name = limited(raw.referred_by_name, 80, 'Referrer name');
  if (!name.ok) return name;
  let partner = null;
  const rawPartner = raw.referred_by_partner_id;
  if (rawPartner != null && String(rawPartner).trim() !== '') {
    partner = Number(rawPartner);
    if (!Number.isInteger(partner) || partner < 1) return { ok: false, error: 'Pick a saved partner or leave that blank.' };
  }
  return {
    ok: true,
    apply: true,
    source: {
      lead_source: lead_source || null,
      lead_source_detail: detail.value || null,
      referred_by_partner_id: partner,
      referred_by_name: name.value || null,
    },
  };
}
