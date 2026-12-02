/** Workers AI helpers (env.AI binding). No outside API keys. */
export const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const FALLBACK_MODEL = '@cf/meta/llama-3.1-8b-instruct-fp8-fast';

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('AI timed out')), ms))]);
}
function aiText(res) {
  if (!res) return '';
  if (typeof res === 'string') return res;
  if (typeof res.response === 'string') return res.response;
  if (res.response && typeof res.response === 'object') return JSON.stringify(res.response);
  if (res.result && typeof res.result.response === 'string') return res.result.response;
  return '';
}
function parseJson(raw) {
  if (raw && typeof raw === 'object') return raw;
  const s = String(raw || '');
  try { return JSON.parse(s); } catch {}
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch {} }
  return null;
}

const ESTIMATE_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { price_id: { type: 'integer' }, quantity: { type: 'number' }, description: { type: 'string' }, optional: { type: 'boolean' } },
        required: ['price_id', 'quantity', 'description'],
      },
    },
    upgrades: {
      type: 'array',
      items: {
        type: 'object',
        properties: { price_id: { type: 'integer' }, quantity: { type: 'number' }, description: { type: 'string' } },
        required: ['price_id', 'quantity', 'description'],
      },
    },
    assumptions: { type: 'array', items: { type: 'string' } },
  },
  required: ['items', 'upgrades', 'assumptions'],
};

export function roomMeasurements(j) {
  return (Array.isArray(j && j.rooms) ? j.rooms : []).slice(0, 30).map((r) => {
    const floor = Number(r.floor_sqft) || 0, ht = Number(r.ceiling_height) || 8;
    const perim = floor ? Math.round(4 * Math.sqrt(floor)) : 0;
    const wall = Number(r.wall_sqft) || (floor ? Math.round(perim * ht) : 0);
    return { name: String(r.name || '').trim(), floor, wall, ceiling: floor, trim_lf: perim };
  }).filter((r) => r.name && (r.wall || r.floor));
}

function describeJob(j) {
  const out = [];
  if (j.job_type) out.push('Job type: ' + j.job_type);
  if (j.title) out.push('Project: ' + j.title);
  if (j.total_sqft) out.push('Total floor area (sq ft): ' + j.total_sqft);
  if (Array.isArray(j.rooms) && j.rooms.length) {
    out.push('Rooms / areas:');
    for (const r of j.rooms.slice(0, 30)) {
      const bits = [r.name || 'Area'];
      const floor = Number(r.floor_sqft) || 0, ht = Number(r.ceiling_height) || 8;
      const perim = floor ? Math.round(4 * Math.sqrt(floor)) : 0;
      if (floor) bits.push('floor ' + floor + ' sq ft (ceiling area ' + floor + ' sq ft, trim/baseboard about ' + perim + ' linear ft)');
      if (Number(r.wall_sqft)) bits.push('wall area ' + Number(r.wall_sqft) + ' sq ft (measured)');
      else if (floor) bits.push('wall area about ' + Math.round(perim * ht) + ' sq ft (calculated, use this number)');
      if (r.ceiling_height) bits.push('ceiling height ' + r.ceiling_height + ' ft');
      if (r.surfaces) bits.push('surfaces: ' + r.surfaces);
      out.push('- ' + bits.join(', '));
    }
  }
  if (Array.isArray(j.surfaces) && j.surfaces.length) out.push('Surfaces to paint: ' + j.surfaces.join(', '));
  if (j.coats) out.push('Coats: ' + j.coats);
  if (j.prep) out.push('Prep level: ' + j.prep);
  if (j.color_change) out.push('Color change: ' + j.color_change);
  if (j.description) out.push('Job notes from the painter: ' + String(j.description).slice(0, 2500));
  return out.join('\n');
}

export async function draftEstimateItems(ai, job, prices, settings) {
  if (!ai || typeof ai.run !== 'function') return { ok: false, error: 'Workers AI is not configured' };
  const active = prices.filter((p) => p.active);
  if (!active.length) return { ok: false, error: 'The price list is empty. Add prices in Admin first.' };
  const priceLines = active.map((p) => `${p.id} | ${p.category} | ${p.name} | per ${p.unit} | $${p.rate}${p.description ? ' | ' + p.description : ''}`).join('\n');
  const system = [
    'You are an estimating assistant for a residential painting company.',
    'Build line items for a painting estimate using ONLY the price list provided. Every item must use a price_id from the list.',
    'Return JSON: {"items":[{"price_id":<id>,"quantity":<number>,"description":"<short client-friendly line, e.g. Living room walls, 2 coats>"}],"upgrades":[{"price_id":<id>,"quantity":<number>,"description":"<short line>"}],"assumptions":["<short note>"]}.',
    'Rules:',
    '- Quantity is in the unit of that price (sq ft, linear ft, gallon, hour, each, room, job). Never put a dollar amount in quantity.',
    '- Use the wall area, ceiling area and trim linear ft numbers given for each room exactly as written; do not recalculate them. If a room has no size, assume a typical size and say so in assumptions.',
    '- If only a total square footage is given for a whole house interior, wall area is about 3 x floor area; exterior siding is about 1.5 x floor area of a one-story home.',
    '- "sq ft" area rates are LABOR ONLY, so also add paint/primer gallons: gallons = area x coats / coverage (interior and ceiling ~350 sq ft per gallon per coat, exterior ~300, stain ~200), rounded up.',
    '- Prefer area/linear rates over hourly labor. Use hourly prep labor only for prep the notes describe (e.g. heavy scraping, many repairs) and estimate hours realistically.',
    '- Use one line per room/area per surface when rooms are given, and put the room name in each description (never combine rooms in one line). Add a supplies line once per job. Add add-ons only when the notes or form ask for them.',
    '- Pick the 1-coat refresh rate only when the notes say same color or 1 coat; otherwise use 2 coats.',
    '- Keep assumptions short (max 6), stating any measurements you had to assume so the painter can check them.',
    '- Do not include tax, markup, minimums or deposits; the app adds those.',
    '- The company does painting, WALLPAPER and DECORATIVE WALLS. For wallpaper jobs use the wallpaper category: removal of existing paper (only if the notes say there is old paper), wall prep/primer (sizing), then installation per sq ft of wall area, choosing the premium rate for grasscloth, murals, or pattern-matched paper. Do not add paint gallons for wallpaper unless walls are also being painted; wallpaper rolls are supplied by the client unless the notes say otherwise.',
    '- For decorative walls (accent/feature walls, faux finishes, limewash, Venetian plaster, stripes or patterns, murals, wainscot or board and batten) use the decorative category. An accent wall is usually one wall, not the whole room. Add base-coat paint gallons only if the finish needs a painted base.',
    '- Match the job type: interior, exterior, both, wallpaper or decorative. A wallpaper or decorative job can still include painting lines if the notes ask for them.',
    '- "items" is the requested scope only. "upgrades" MUST contain 1 to 3 optional extras the client did not ask for but might like (for example ceilings or trim in the same rooms, interior doors, an accent wall, pressure washing before exterior paint), using price list items. Never repeat requested work in upgrades.',
  ].join('\n');
  const user = `PRICE LIST (id | category | name | unit | rate | notes):\n${priceLines}\n\nJOB:\n${describeJob(job)}`;
  const messages = [{ role: 'system', content: system }, { role: 'user', content: user }];

  const tries = [
    [MODEL, { response_format: { type: 'json_schema', json_schema: ESTIMATE_SCHEMA } }],
    [MODEL, {}],
    [FALLBACK_MODEL, {}],
  ];
  let lastErr = null;
  for (const [model, extra] of tries) {
    try {
      const res = await withTimeout(ai.run(model, { messages, max_tokens: 1500, temperature: 0.2, ...extra }), 50000);
      const parsed = parseJson(res && typeof res.response === 'object' ? res.response : aiText(res));
      if (!parsed || !Array.isArray(parsed.items)) throw new Error('AI did not return line items');
      const raw = parsed.items.map((x) => ({ ...x, optional: x && x.optional === true }));
      if (Array.isArray(parsed.upgrades)) for (const u of parsed.upgrades.slice(0, 3)) raw.push({ ...u, optional: true });
      const v = validateItems(raw, active, job);
      if (/exterior/i.test(String(job.job_type || ''))) {
        const nm = new Map(active.map((p) => [p.id, String(p.name).toLowerCase()]));
        v.items = v.items.filter((x) => !x.optional || !/interior|ceiling|cabinet|wallpaper|furniture/.test(nm.get(x.price_id) || ''));
      }
      if (!v.items.some((x) => x.optional)) addFallbackUpgrades(v.items, active, job);
      if (!v.items.length) throw new Error('AI returned no usable line items');
      const rooms = roomMeasurements(job);
      let assumptions = (Array.isArray(parsed.assumptions) ? parsed.assumptions : []).map((a) => String(a).slice(0, 300));
      if (rooms.length) {
        assumptions = assumptions.filter((a) => !/wall area|ceiling area|trim length|linear f|perimeter/i.test(a));
        assumptions.unshift('Measurements used: ' + rooms.map((r) => `${r.name} walls ${r.wall} sq ft, ceiling ${r.ceiling} sq ft, trim ${r.trim_lf} linear ft`).join('; ') + ' (wall area from floor sq ft assumes 8 ft ceilings and square rooms unless you entered wall sq ft).');
      }
      assumptions = assumptions.slice(0, 8);
      return { ok: true, model, items: v.items, assumptions, dropped: v.dropped };
    } catch (e) { lastErr = e; }
  }
  return { ok: false, error: 'AI could not draft this estimate (' + (lastErr && lastErr.message) + '). Add lines by hand or try again.' };
}

/** If the model suggested no upgrades, offer a few sensible ones straight from the price list. */
function addFallbackUpgrades(items, prices, job) {
  const lc = (t) => String(t || '').toLowerCase();
  const find = (re, cat) => prices.find((p) => (!cat || p.category === cat) && re.test(lc(p.name)));
  const has = (re) => items.some((i) => re.test(lc(i.description) + ' ' + lc((prices.find((p) => p.id === i.price_id) || {}).name)));
  const rooms = roomMeasurements(job), names = rooms.map((r) => r.name).join(' & ');
  const ext = /exterior|siding/.test(lc(job.job_type) + ' ' + lc(job.description)) || has(/siding|exterior/);
  const add = (p, q, d) => { if (p && q > 0 && items.filter((i) => i.optional).length < 3) items.push({ price_id: p.id, category: p.category, description: d, quantity: q, unit: p.unit, rate: Number(p.rate), optional: 1, selected: 0 }); };
  if (ext) {
    const siding = items.filter((i) => /siding|exterior/.test(lc(i.description))).reduce((a, i) => a + (lc(i.unit) === 'sq ft' ? Number(i.quantity) : 0), 0);
    if (!has(/pressure/)) add(find(/pressure/), Math.round(siding || 1000), 'Upgrade: pressure wash before painting');
    if (!has(/trim/)) add(find(/trim/, 'sqft'), 150, 'Upgrade: exterior trim refresh');
  } else {
    const ceil = rooms.reduce((a, r) => a + r.ceiling, 0), trim = rooms.reduce((a, r) => a + r.trim_lf, 0);
    if (ceil && !has(/ceiling/)) add(find(/ceiling/, 'sqft'), ceil, `Upgrade: ceilings${names ? ' in ' + names : ''}, 2 coats`);
    if (trim && !has(/trim|baseboard/)) add(find(/trim/, 'sqft'), trim, `Upgrade: trim & baseboards${names ? ' in ' + names : ''}`);
    if (!has(/accent/)) add(find(/accent/), 1, 'Upgrade: accent wall in a second color');
  }
}

/** Never trust AI rates or ids: rates always come from the price list. */
export function validateItems(rawItems, activePrices, job = null) {
  const byId = new Map(activePrices.map((p) => [Number(p.id), p]));
  const items = []; let dropped = 0;
  for (const it of rawItems.slice(0, 40)) {
    const p = byId.get(Number(it && it.price_id));
    let q = Number(it && it.quantity);
    if (!p || !Number.isFinite(q) || q <= 0 || q > 100000) { dropped++; continue; }
    const unit = String(p.unit || '').toLowerCase();
    if (['gallon', 'each', 'room', 'job'].includes(unit)) q = Math.ceil(q);
    else if (unit === 'hour') q = Math.ceil(q * 2) / 2;
    else q = Math.round(q);
    items.push({
      price_id: p.id, category: p.category,
      description: String((it && it.description) || p.name).replace(/\s*\(SAMPLE\)/gi, '').slice(0, 200) || p.name,
      quantity: q, unit: p.unit, rate: Number(p.rate), optional: it && it.optional === true ? 1 : 0, selected: 0,
    });
  }
  if (job) correctRoomQuantities(items, job, activePrices);
  return { items, dropped };
}

/** LLMs are unreliable at arithmetic: force room wall/ceiling/trim quantities to the measured or calculated numbers, then re-derive that room's paint gallons. */
function correctRoomQuantities(items, job, prices) {
  const rooms = roomMeasurements(job);
  const coats = Math.max(1, Number(job.coats) || 2);
  const byId = new Map(prices.map((p) => [Number(p.id), p]));
  const lc = (t) => String(t || '').toLowerCase();
  const roomsOf = (it) => { const d = lc(it.description); if (/\ball rooms\b|whole (house|home)|throughout/.test(d)) return rooms; return rooms.filter((r) => d.includes(lc(r.name)) || (lc(r.name).split(/\s+/)[0].length > 3 && d.includes(lc(r.name).split(/\s+/)[0]))); };
  const surfaceOf = (it) => { const t = lc(it.description) + ' ' + lc((byId.get(it.price_id) || {}).name); return /ceiling/.test(t) ? 'ceiling' : /trim|baseboard/.test(t) ? 'trim' : /wall/.test(t) ? 'wall' : /siding|exterior/.test(t) ? 'siding' : /deck|fence|stain/.test(t) ? 'deck' : null; };
  const surfacesIn = (t) => ['wall', 'ceiling', 'siding', 'deck'].filter((k) => new RegExp(k === 'wall' ? 'wall' : k === 'siding' ? 'siding|exterior' : k === 'deck' ? 'deck|fence|stain' : 'ceiling').test(t));
  const area = {};
  for (const it of items) {
    if (it.category !== 'sqft' && !(it.category === 'wallpaper' && lc(it.unit) === 'sq ft' && !/accent|feature|one wall|mural|border/.test(lc(it.description)))) continue;
    const rs = roomsOf(it), sf = surfaceOf(it);
    if (!rs.length || !sf) continue;
    const target = rs.reduce((a, r) => a + (sf === 'wall' ? r.wall : sf === 'ceiling' ? r.ceiling : r.trim_lf), 0);
    if (target > 0) { it.quantity = target; area[rs.map((r) => r.name).sort().join('+') + '|' + sf] = target; }
  }
  for (const it of items) {
    if (it.category !== 'material' || lc(it.unit) !== 'gallon') continue;
    const pname = lc((byId.get(it.price_id) || {}).name);
    if (/primer|enamel/.test(pname)) continue;
    const rs = roomsOf(it), sf = surfaceOf(it) || (/(interior|exterior) paint/.test(pname) ? 'wall' : null);
    let a = 0;
    if (rs.length && (sf === 'wall' || sf === 'ceiling')) a = area[rs.map((r) => r.name).sort().join('+') + '|' + sf] || 0;
    if (!a && !rs.length) {
      // Whole-job paint line: total the area lines for every surface it mentions.
      let sfs = surfacesIn(lc(it.description));
      if (!sfs.length) sfs = /ceiling/.test(pname) ? ['ceiling'] : /exterior/.test(pname) ? ['siding'] : /stain/.test(pname) ? ['deck'] : /interior/.test(pname) ? ['wall'] : [];
      for (const x of items) if (!x.optional && x.category === 'sqft' && lc(x.unit) === 'sq ft' && sfs.includes(surfaceOf(x))) a += Number(x.quantity) || 0;
    }
    if (!a) continue;
    const m = /covers about (\d+)/i.exec((byId.get(it.price_id) || {}).description || '');
    const cover = m ? Number(m[1]) : 350;
    it.quantity = Math.max(1, Math.ceil((a * coats) / cover));
  }
}

const EMAIL_PURPOSES = {
  estimate_sent: 'sending the client their painting estimate',
  followup_3: 'a friendly follow-up a few days after sending an estimate',
  followup_7: 'a second follow-up about a week after sending an estimate',
  project_scheduled: 'confirming the painting project is on the schedule',
  project_complete: 'thanking the client after the project is finished and asking for a review',
  touchup_6m: 'a six-month check-in offering touch-ups',
  touchup_1y: 'a one-year check-in and offer to estimate another project',
  referral_ask: 'asking a happy past client for referrals',
  general: 'a general note to a client',
  partner_thanks: 'thanking a referral partner for referring a client',
  partner_checkin: 'a friendly relationship check-in with a referral partner, offering to help their clients',
  partner_holiday: 'a warm holiday greeting to a referral partner thanking them for the year',
  partner_general: 'a friendly note to a referral partner',
};
const TEXT_PURPOSES = {
  text_estimate_ready: 'letting the client know their estimate is ready, with the link',
  text_followup: 'a light follow-up on an estimate that was sent',
  text_appointment: 'a reminder about an upcoming appointment',
  text_on_my_way: 'letting the client know you are on the way',
  text_thanks: 'thanking the client after the job and asking for a review',
  ptext_checkin: 'a friendly check-in with a referral partner',
  ptext_thanks: 'thanking a referral partner for a referral',
  general: 'a quick friendly text',
};
export const PARTNER_TYPES = { realtor: 'Realtor', property_manager: 'Property Manager', builder: 'Builder', interior_designer: 'Interior Designer', hoa: 'HOA', contractor: 'Contractor', other: 'Other' };
function partnerCtx(partner) {
  const out = [`Recipient is a referral partner (${PARTNER_TYPES[partner.type] || 'business contact'}${partner.company ? ' at ' + partner.company : ''}), not a client. Keep it relationship focused.`, `Recipient first name: ${(partner.name || '').split(/\s+/)[0]}`];
  if (partner.personal_notes) out.push(`Private relationship notes (optional: pick at most ONE single detail and mention it once naturally; never say you keep notes; nothing sensitive): ${String(partner.personal_notes).slice(0, 600)}`);
  if (partner.recent_referral) out.push(`Most recent client they referred: ${partner.recent_referral}`);
  return out;
}

/** Short SMS/iMessage draft. Never sent by the app; it opens the Messages app with the text filled in. */
export async function composeText(ai, { notes, purpose, client, partner, estimate, settings, template }) {
  if (!ai || typeof ai.run !== 'function') return { ok: false, error: 'Workers AI is not configured' };
  const ctx = [];
  if (partner) ctx.push(...partnerCtx(partner));
  else if (client) { ctx.push(`Client first name: ${(client.name || '').split(/\s+/)[0]}`); if (client.personal_notes) ctx.push(`Private notes (optional: at most ONE detail, only if natural; nothing sensitive): ${String(client.personal_notes).slice(0, 400)}`); }
  if (estimate) { ctx.push(`Project: ${estimate.title || 'painting project'}`); if (estimate.link && /estimate/.test(purpose || '')) ctx.push(`Estimate link (include exactly once): ${estimate.link}`); }
  if (settings) { ctx.push(`Sender name: ${settings.owner_name || ''}`); ctx.push(`Company: ${settings.company_name || ''}`); if (purpose === 'text_thanks') ctx.push(`Review link: ${settings.review_link || ''}`); }
  const system = [
    'You write short, friendly text messages (SMS / iMessage) for the owner of a small residential painting company.',
    'One to three sentences, under 280 characters. Casual but professional. At most one emoji, usually none. No hashtags, no em dashes.',
    'Use only facts provided. Never invent prices, dates, times or promises. Identify the sender by first name and company only if it reads naturally.',
    'Return JSON: {"text":"..."}.',
  ].join('\n');
  const user = `Purpose: ${TEXT_PURPOSES[purpose] || TEXT_PURPOSES.general}\n${ctx.join('\n')}\n\nWhat the owner wants to say (notes):\n${String(notes || '').slice(0, 1000) || '(none, write a natural version for the purpose)'}${template ? '\n\nStarting template for reference:\n' + String(template).slice(0, 600) : ''}`;
  const messages = [{ role: 'system', content: system }, { role: 'user', content: user }];
  let lastErr;
  for (const model of [MODEL, FALLBACK_MODEL]) {
    try {
      const res = await withTimeout(ai.run(model, { messages, max_tokens: 250, temperature: 0.5, response_format: { type: 'json_schema', json_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } } }), 30000);
      const p = parseJson(res && typeof res.response === 'object' ? res.response : aiText(res));
      if (!p || !p.text) throw new Error('Empty AI response');
      return { ok: true, text: String(p.text).replace(/[\u2014\u2013]/g, ', ').replace(/ ,/g, ',').replace(/\s+/g, ' ').trim().slice(0, 600), model };
    } catch (e) { lastErr = e; }
  }
  return { ok: false, error: 'AI draft failed (' + (lastErr && lastErr.message) + ')' };
}

export async function composeEmail(ai, { notes, purpose, client, partner, estimate, settings, template }) {
  if (!ai || typeof ai.run !== 'function') return { ok: false, error: 'Workers AI is not configured' };
  const ctx = [];
  if (partner) { ctx.push(...partnerCtx(partner)); client = null; }
  if (client) ctx.push(`Client first name: ${(client.name || '').split(/\s+/)[0]}`);
  if (client && client.city) ctx.push(`Client city: ${client.city}`);
  if (client && client.personal_notes) ctx.push(`Private relationship notes about the client (optional: pick at most ONE single detail, e.g. one pet or one color they love, and mention it once in a short natural phrase; do not list several names or details; never say you keep notes; never mention anything sensitive, health, money or family problems): ${String(client.personal_notes).slice(0, 600)}`);
  if (estimate) { ctx.push(`Project: ${estimate.title || 'painting project'}`); if (estimate.link) ctx.push(`Estimate link (include it exactly once): ${estimate.link}`); if (estimate.total_text) ctx.push(`Estimate total: ${estimate.total_text}`); }
  if (settings) { ctx.push(`Sender name: ${settings.owner_name || ''}`); ctx.push(`Company: ${settings.company_name || ''}`); ctx.push(`Phone: ${settings.company_phone || ''}`); if (purpose === 'project_complete') ctx.push(`Review link: ${settings.review_link || ''}`); }
  const system = [
    'You write short, warm, professional emails for the owner of a small residential painting company.',
    'Plain text only. 60 to 160 words. Friendly and confident, never pushy or salesy. No emojis, no em dashes, no exclamation-heavy hype.',
    'Use only facts provided. Never invent prices, dates, colors or promises.',
    'Return JSON: {"subject":"...","body":"..."}.',
    'Body format: "Hi <first name>," on its own line, a blank line, then 2 or 3 short paragraphs separated by blank lines (use \\n\\n), then a blank line, "Thank you," on its own line, the sender name on the next line and the company on the line after.',
    'If there is an estimate link, put it on its own line.',
  ].join('\n');
  const user = `Purpose: ${EMAIL_PURPOSES[purpose] || (partner ? EMAIL_PURPOSES.partner_general : EMAIL_PURPOSES.general)}\n${ctx.join('\n')}\n\nWhat the owner wants to say (notes):\n${String(notes || '').slice(0, 2000) || '(none, write a natural version for the purpose)'}\n${template ? '\nStarting template for reference:\n' + String(template).slice(0, 1500) : ''}`;
  const messages = [{ role: 'system', content: system }, { role: 'user', content: user }];
  let lastErr;
  for (const model of [MODEL, FALLBACK_MODEL]) {
    try {
      const res = await withTimeout(ai.run(model, { messages, max_tokens: 700, temperature: 0.4, response_format: { type: 'json_schema', json_schema: { type: 'object', properties: { subject: { type: 'string' }, body: { type: 'string' } }, required: ['subject', 'body'] } } }), 45000);
      const p = parseJson(res && typeof res.response === 'object' ? res.response : aiText(res));
      if (!p || !p.body) throw new Error('Empty AI response');
      const clean = (t) => String(t).replace(/[\u2014\u2013]/g, ', ').replace(/ ,/g, ',').trim();
      let b = clean(p.body).replace(/\r/g, '');
      if ((b.match(/\n/g) || []).length < 3) b = b.replace(/^(Hi [^,]+,)\s*/, '$1\n\n').replace(/\s*(Thank you,)\s*/, '\n\n$1\n').replace(/(https?:\/\/\S+?)([.,]?)(\s|$)/g, '\n$1\n$3').replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n');
      b = b.split('\n').filter((ln, i, a) => !(ln.trim() && a[i + 1] && a[i + 1].trim() !== ln.trim() && a[i + 1].trim().startsWith(ln.trim()))).join('\n');
      return { ok: true, subject: clean(p.subject || ''), body: b.trim(), model };
    } catch (e) { lastErr = e; }
  }
  return { ok: false, error: 'AI draft failed (' + (lastErr && lastErr.message) + ')' };
}
