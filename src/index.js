/** Contractor Lead Pipeline: Worker router. Static UI is served from /public by the ASSETS binding (no Worker CPU). */
import { getUser, gate, isPublicPath, authRoutes, authEnabled } from './auth.js';
import { json, bad, body, str, token, STAGES, STAGE_KEYS, stageLabel, getSettings, logEvent } from './util.js';
import { computeTotals, money } from '../public/calc.js';
import { draftEstimateItems, composeEmail, composeText, PARTNER_TYPES } from './ai.js';
import { reports } from './reports.js';
import { extrasApi, colorsForEstimates, SHEENS } from './extras.js';
import { scheduleApi, icsFeed, eventsBetween } from './schedule.js';
import { photosApi, listPhotos, publicPhoto, publicPhotoList, deletePhotoRows } from './photos.js';
import { jobExpensesApi, deleteJobCosts } from './job-expenses.js';
import { buildersApi } from './builders.js';
import { timeclockApi } from './timeclock.js';
import { siteApi } from './site.js';
import { paymentsApi, stripeWebhook, publicCheckout, stripeStatus, amountsDue, paymentStatus } from './stripe.js';
import { partnersApi, partnersDue, logPartnerEvent, sqlTime, CONTACT_KINDS } from './partners.js';
import { invoicesApi } from './invoices.js';
import { nextdoorApi } from './nextdoor.js';
import { gmailReviewApi } from './gmail-review.js';
import { normalizeJobSource } from '../public/job-source.js';
import { hasColumn } from './outreach.js';
import { trafficApi } from './traffic.js';
import { projectApi, saveAgreed, addSupplies, decorateClients, listSupplies, projectReady } from './project.js';

const SETTING_KEYS = ['company_name', 'company_tagline', 'company_phone', 'company_email', 'company_address', 'owner_name', 'review_link', 'tax_pct', 'markup_pct', 'minimum_job', 'deposit_pct', 'estimate_valid_days', 'terms', 'partner_green_days', 'partner_red_days', 'monthly_goal', 'weather_threshold_f', 'weather_zip', 'weather_place', 'weather_lat', 'weather_lon'];
const PRICE_CATS = ['labor', 'sqft', 'material', 'addon', 'wallpaper', 'decorative'];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      // Public, read-only client estimate page + its data (unguessable token link).
      if (path.startsWith('/e/')) return env.ASSETS.fetch(new Request(new URL('/estimate', url), request));
      const pub = path.match(/^\/api\/public\/estimates\/([a-f0-9]{32})$/);
      if (pub && request.method === 'GET') return publicEstimate(env, pub[1], url.searchParams.get('preview') === '1');
      const pubAct = path.match(/^\/api\/public\/estimates\/([a-f0-9]{32})\/(accept|decline)$/);
      if (pubAct && request.method === 'POST') return publicDecision(request, env, pubAct[1], pubAct[2]);
      const pubPh = path.match(/^\/api\/public\/estimates\/([a-f0-9]{32})\/photos\/(\d+)$/);
      if (pubPh && request.method === 'GET') return publicPhoto(env, pubPh[1], Number(pubPh[2]));

      if (path === '/api/public/lead' || path === '/api/public/colors') { const sr = await siteApi(request, env, path); if (sr) return sr; }
      const pubPay = path.match(/^\/api\/public\/estimates\/([a-f0-9]{32})\/checkout$/);
      if (pubPay && request.method === 'POST') return publicCheckout(request, env, url, pubPay[1]);
      if (path === '/api/stripe/webhook' && request.method === 'POST') return stripeWebhook(request, env);

      const feed = path.match(/^\/ics\/([a-f0-9]{32})\/schedule\.ics$/);
      if (feed && request.method === 'GET') return icsFeed(env, url, feed[1]);
      if (path.startsWith('/auth/')) return authRoutes(request, env, url);
      if (isPublicPath(path)) { if (!path.startsWith('/api/')) return env.ASSETS.fetch(request); return bad('Not found', 404); }
      const user = await getUser(request, env);
      if (authEnabled(env)) { const g = await gate(request, env, url, user); if (g) return g; }
      if (!user) return bad('Sign in required', 401);
      if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);
      return await api(request, env, url, path, user);
    } catch (e) {
      console.log('error', path, e && e.stack);
      return bad('Server error: ' + (e && e.message), 500);
    }
  },
};

async function api(request, env, url, path, user) {
  const db = env.DB;
  const m = request.method;
  let r;

  if (path === '/api/bootstrap' && m === 'GET') {
    const [settings, prices, templates, partners, crews] = await Promise.all([
      getSettings(db),
      db.prepare('SELECT * FROM price_list ORDER BY category, sort, id').all(),
      db.prepare('SELECT * FROM email_templates ORDER BY sort, key').all(),
      db.prepare('SELECT id, name, company, type FROM partners ORDER BY name').all(),
      db.prepare('SELECT * FROM crews ORDER BY active DESC, sort, name').all(),
    ]);
    delete settings.weather_cache;
    return json({ stripe: stripeStatus(env), app: env.APP_TITLE || 'Acme Painting', user, stages: STAGES, settings, prices: prices.results, templates: templates.results, partners: partners.results, partner_types: PARTNER_TYPES, crews: crews.results, sheens: SHEENS });
  }
  if (path === '/api/invoices' || path.startsWith('/api/invoices/')) return invoicesApi(request, env, url, path);
  if (path === '/api/nextdoor-leads' || path.startsWith('/api/nextdoor-leads/')) return nextdoorApi(request, env, url, path);
  if (path === '/api/traffic') return trafficApi(request, env, url, path);
  if (path === '/api/builders' || path.startsWith('/api/builders/')) {
    const res = await buildersApi(request, env, url, path);
    if (res) return res;
  }
  if (path === '/api/employees' || path.startsWith('/api/employees/') || path.startsWith('/api/time-entries') || path.startsWith('/api/timeclock/')) {
    const res = await timeclockApi(request, env, url, path);
    if (res) return res;
  }
  if (path === '/api/gmail-review' || path.startsWith('/api/gmail-suggestions/')) return gmailReviewApi(request, env, url, path);
  if (path === '/api/stripe/status' || /^\/api\/estimates\/\d+\/(payments|checkout)$/.test(path)) {
    const res = await paymentsApi(request, env, url, path);
    if (res) return res;
  }
  if (path.startsWith('/api/colors') || path.startsWith('/api/crews') || path === '/api/today/dashboard' || /^\/api\/estimates\/\d+\/paint-colors$/.test(path)) {
    const res = await extrasApi(request, env, url, path);
    if (res) return res;
  }
  if (path.startsWith('/api/schedule')) {
    const res = await scheduleApi(request, env, url, path);
    if (res) return res;
  }
  if (path.startsWith('/api/photos')) {
    const res = await photosApi(request, env, url, path);
    if (res) return res;
  }
  if (path.startsWith('/api/job-expenses') || path.startsWith('/api/job-receipts') || /\/estimates\/\d+\/(expenses|receipts)$/.test(path)) {
    const res = await jobExpensesApi(request, env, url, path);
    if (res) return res;
  }
  if (path.startsWith('/api/partners') || path.startsWith('/api/integrations/')) {
    const res = await partnersApi(request, env, url, path, db);
    if (res) return res;
  }
  {
    const res = await projectApi(request, url, env, user);
    if (res) return res;
  }

  // ---------- Clients ----------
  if (path === '/api/clients' && m === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const stage = url.searchParams.get('stage');
    let sql = `SELECT c.*, (SELECT COUNT(*) FROM estimates e WHERE e.client_id = c.id) AS estimate_count,
      (SELECT e.total FROM estimates e WHERE e.client_id = c.id ORDER BY e.id DESC LIMIT 1) AS latest_total,
      (SELECT e.status FROM estimates e WHERE e.client_id = c.id ORDER BY e.id DESC LIMIT 1) AS latest_status,
      (SELECT e.total FROM estimates e WHERE e.client_id = c.id AND e.status IN ('accepted','completed') ORDER BY e.id DESC LIMIT 1) AS accepted_total,
      (SELECT e.id FROM estimates e WHERE e.client_id = c.id ORDER BY e.id DESC LIMIT 1) AS latest_estimate_id,
      (SELECT COUNT(*) FROM estimates e WHERE e.client_id = c.id AND e.status IN ('accepted','completed')) AS past_jobs,
      (SELECT coalesce(SUM(e.total),0) FROM estimates e WHERE e.client_id = c.id AND e.status IN ('accepted','completed')) AS lifetime_total
      , (SELECT p.name FROM partners p WHERE p.id = c.referred_by_partner_id) AS referred_by_name
      FROM clients c WHERE 1=1`;
    const args = [];
    if (stage && STAGE_KEYS.includes(stage)) { sql += ' AND c.stage = ?'; args.push(stage); }
    if (q) { sql += ` AND (lower(c.name) LIKE ? OR lower(coalesce(c.email,'')) LIKE ? OR lower(coalesce(c.phone,'')) LIKE ? OR lower(coalesce(c.address,'')) LIKE ? OR lower(coalesce(c.personal_notes,'')) LIKE ?)`; const like = '%' + q + '%'; args.push(like, like, like, like, like); }
    sql += ' ORDER BY c.stage_changed_at DESC LIMIT 1000';
    const { results } = await db.prepare(sql).bind(...args).all();
    return json({ clients: await decorateClients(db, results) });
  }
  if (path === '/api/clients' && m === 'POST') {
    const b = await body(request);
    const c = await createClient(db, b, 'Added manually');
    return json({ client: c });
  }
  if ((r = path.match(/^\/api\/clients\/(\d+)$/))) {
    const id = Number(r[1]);
    if (m === 'GET') {
      const c = await db.prepare('SELECT c.*, p.name AS referred_by_name, p.company AS referred_by_company FROM clients c LEFT JOIN partners p ON p.id = c.referred_by_partner_id WHERE c.id = ?').bind(id).first();
      if (!c) return bad('Client not found', 404);
      const [ev, est, td] = await Promise.all([
        db.prepare('SELECT * FROM client_events WHERE client_id = ? ORDER BY created_at DESC, id DESC LIMIT 200').bind(id).all(),
        db.prepare(`SELECT e.id, e.title, e.status, e.total, e.sent_at, e.accepted_at, e.completed_at, e.created_at, e.share_token, e.colors_used, e.job_type, e.job_input, e.deposit_amt, e.amount_paid, e.deposit_paid_at, e.paid_in_full_at,
          e.lead_source, e.lead_source_detail, e.referred_by_partner_id, e.referred_by_name,
          (SELECT COUNT(*) FROM estimate_items i WHERE i.estimate_id = e.id) AS item_count FROM estimates e WHERE e.client_id = ? ORDER BY e.id DESC`).bind(id).all(),
        db.prepare('SELECT * FROM todos WHERE client_id = ? ORDER BY done_at IS NOT NULL, due_date').bind(id).all(),
      ]);
      const estimates = est.results.map((e) => { const o = { ...e, number: estNo(e.id), rooms_summary: roomsSummary(e.job_input, e.job_type), payment_status: paymentStatus(e) }; delete o.job_input; return o; });
      const pc = await colorsForEstimates(db, estimates.map((e) => e.id));
      for (const e of estimates) e.paint_colors = pc.get(e.id) || [];
      const past = estimates.filter((e) => e.status === 'accepted' || e.status === 'completed');
      const photos = await listPhotos(db, { clientId: id });
      const supplies = await listSupplies(db, id);
      const [client] = await decorateClients(db, [c], { estimatesByClient: new Map([[id, estimates]]) });
      return json({ client, photos, events: ev.results, estimates, past_jobs: past, past_summary: { count: past.length, lifetime_total: Math.round(past.reduce((a, e) => a + (Number(e.total) || 0), 0) * 100) / 100 }, todos: td.results, supplies, supplies_open: supplies.filter((s) => !Number(s.picked_up)).length });
    }
    if (m === 'PATCH') {
      const b = await body(request);
      const fields = ['name', 'email', 'phone', 'address', 'city', 'source', 'notes', 'personal_notes'];
      const sets = [], args = [];
      for (const f of fields) if (f in b) { sets.push(`${f} = ?`); args.push(str(b[f], f === 'notes' || f === 'personal_notes' ? 5000 : 300)); }
      if ('name' in b && !str(b.name)) return bad('Name is required');
      let newRef;
      if ('referred_by_partner_id' in b) {
        const before = await db.prepare('SELECT name, referred_by_partner_id FROM clients WHERE id = ?').bind(id).first();
        newRef = Number(b.referred_by_partner_id) || null;
        if (newRef && !(await db.prepare('SELECT id FROM partners WHERE id = ?').bind(newRef).first())) return bad('Unknown referral partner');
        sets.push('referred_by_partner_id = ?'); args.push(newRef);
        if (newRef && before && before.referred_by_partner_id !== newRef) await logPartnerEvent(db, newRef, 'system', `Referred client: ${before.name}`);
      }
      if (sets.length) await db.prepare(`UPDATE clients SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`).bind(...args, id).run();
      if (b.stage) await moveStage(db, id, b.stage, 'Moved manually');
      if ('agreed_amount' in b || 'agreed_note' in b) {
        const saved = await saveAgreed(db, id, { amount: b.agreed_amount, note: b.agreed_note, why: 'edited' });
        if (!saved.ok) return bad(saved.error, 400);
      }
      return json({ client: await db.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first() });
    }
    if (m === 'DELETE') {
      const ests = await db.prepare('SELECT id FROM estimates WHERE client_id = ?').bind(id).all();
      const stmts = ests.results.flatMap((e) => [db.prepare('DELETE FROM estimate_items WHERE estimate_id = ?').bind(e.id), db.prepare('DELETE FROM estimate_colors WHERE estimate_id = ?').bind(e.id)]);
      await deletePhotoRows(env, (await db.prepare('SELECT * FROM photos WHERE client_id = ?').bind(id).all()).results);
      const invTable = await db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'invoices'`).first();
      if (invTable) stmts.push(db.prepare(`UPDATE invoices SET client_id = NULL, updated_at = datetime('now') WHERE client_id = ?`).bind(id));
      if (await hasColumn(db, 'nextdoor_leads', 'client_id')) stmts.push(db.prepare('UPDATE nextdoor_leads SET client_id = NULL WHERE client_id = ?').bind(id));
      if (await hasColumn(db, 'builders', 'client_id')) stmts.push(db.prepare('UPDATE builders SET client_id = NULL WHERE client_id = ?').bind(id));
      stmts.push(db.prepare('DELETE FROM schedule_events WHERE client_id = ?').bind(id), db.prepare('DELETE FROM payments WHERE client_id = ?').bind(id));
      if (await projectReady(db)) stmts.push(db.prepare('DELETE FROM project_supplies WHERE client_id = ?').bind(id));
      stmts.push(db.prepare('DELETE FROM estimates WHERE client_id = ?').bind(id), db.prepare('DELETE FROM client_events WHERE client_id = ?').bind(id), db.prepare('DELETE FROM todos WHERE client_id = ?').bind(id), db.prepare('DELETE FROM clients WHERE id = ?').bind(id));
      await db.batch(stmts);
      return json({ ok: true });
    }
  }
  if ((r = path.match(/^\/api\/clients\/(\d+)\/stage$/)) && m === 'POST') {
    const b = await body(request);
    if (!STAGE_KEYS.includes(b.stage)) return bad('Unknown stage');
    const id = Number(r[1]);
    if ('agreed_amount' in b || 'agreed_note' in b) {
      const saved = await saveAgreed(db, id, { amount: b.agreed_amount, note: b.agreed_note, why: 'moved to ' + stageLabel(b.stage) });
      if (!saved.ok) return bad(saved.error, 400);
    }
    if (Array.isArray(b.supplies) && b.supplies.length) {
      const added = await addSupplies(db, id, b.supplies, 'moved to ' + stageLabel(b.stage));
      if (!added.ok) return bad(added.error, 400);
    }
    await moveStage(db, id, b.stage, 'Moved manually');
    const client = await db.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first();
    return json({ ok: true, client, supplies: await listSupplies(db, id) });
  }
  if ((r = path.match(/^\/api\/clients\/(\d+)\/events$/)) && m === 'POST') {
    const b = await body(request);
    const kind = ['note', 'email', 'system', ...CONTACT_KINDS].includes(b.kind) ? b.kind : 'note';
    const text = str(b.body, 5000) || (CONTACT_KINDS.includes(kind) ? `${kind[0].toUpperCase() + kind.slice(1)} logged` : null);
    if (!text) return bad('Nothing to save');
    if (b.at) {
      const at = sqlTime(b.at);
      if (!at) return bad('That date is not valid (or is in the future)');
      await db.prepare('INSERT INTO client_events (client_id, kind, key, body, created_at) VALUES (?, ?, ?, ?, ?)').bind(Number(r[1]), kind, str(b.key, 100), text, at).run();
    } else await logEvent(db, Number(r[1]), kind, text, str(b.key, 100));
    return json({ ok: true });
  }

  if (path === '/api/pipeline' && m === 'GET') {
    const { results } = await db.prepare(`SELECT c.id, c.name, c.email, c.phone, c.address, c.city, c.stage, c.stage_changed_at, c.source, c.agreed_amount, c.agreed_note, substr(c.personal_notes, 1, 300) AS personal_notes,
      (SELECT COUNT(*) FROM estimates e WHERE e.client_id = c.id AND e.status IN ('accepted','completed')) AS past_jobs,
      (SELECT coalesce(SUM(e.total),0) FROM estimates e WHERE e.client_id = c.id AND e.status IN ('accepted','completed')) AS lifetime_total,
      (SELECT e.total FROM estimates e WHERE e.client_id = c.id AND e.status IN ('accepted','completed') ORDER BY e.id DESC LIMIT 1) AS accepted_total,
      (SELECT e.total FROM estimates e WHERE e.client_id = c.id AND e.status <> 'draft' ORDER BY e.id DESC LIMIT 1) AS latest_total,
      (SELECT e.title FROM estimates e WHERE e.client_id = c.id ORDER BY e.id DESC LIMIT 1) AS latest_title,
      (SELECT e.id FROM estimates e WHERE e.client_id = c.id ORDER BY e.id DESC LIMIT 1) AS latest_estimate_id,
      (SELECT e.status FROM estimates e WHERE e.client_id = c.id ORDER BY e.id DESC LIMIT 1) AS latest_status
      FROM clients c ORDER BY c.stage_changed_at DESC LIMIT 2000`).all();
    return json({ stages: STAGES, clients: await decorateClients(db, results) });
  }

  // ---------- Estimates ----------
  if (path === '/api/estimates' && m === 'GET') {
    const status = url.searchParams.get('status');
    let sql = `SELECT e.id, e.client_id, e.title, e.status, e.total, e.sent_at, e.created_at, e.updated_at, e.share_token, e.view_count, e.viewed_last_at, e.signed_at, e.amount_paid, e.deposit_paid_at, e.paid_in_full_at, c.name AS client_name FROM estimates e JOIN clients c ON c.id = e.client_id`;
    const args = [];
    if (status) { sql += ' WHERE e.status = ?'; args.push(status); }
    sql += ' ORDER BY e.id DESC LIMIT 500';
    const { results } = await db.prepare(sql).bind(...args).all();
    for (const e of results) e.payment_status = paymentStatus(e);
    return json({ estimates: results });
  }
  if (path === '/api/estimates' && m === 'POST') {
    const b = await body(request);
    let clientId = Number(b.client_id) || null;
    if (!clientId) {
      if (!b.new_client || !str(b.new_client.name)) return bad('Pick a client or enter a new client name');
      const c = await createClient(db, b.new_client, 'Added from the Estimates tab');
      clientId = c.id;
    } else if (!(await db.prepare('SELECT id FROM clients WHERE id = ?').bind(clientId).first())) return bad('Client not found', 404);
    const s = await getSettings(db);
    const tok = token();
    const src = await jobSourceValues(db, b);
    if (!src.ok) return bad(src.error);
    const jobSource = src.apply ? src.source : { lead_source: null, lead_source_detail: null, referred_by_partner_id: null, referred_by_name: null };
    const res = await db.prepare(`INSERT INTO estimates (client_id, title, job_type, job_input, markup_pct, tax_pct, deposit_pct, minimum_job, share_token, lead_source, lead_source_detail, referred_by_partner_id, referred_by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(clientId, str(b.title, 200) || 'Painting Estimate', str(b.job_type, 20), b.job_input ? JSON.stringify(b.job_input).slice(0, 20000) : null,
        Number(s.markup_pct) || 0, Number(s.tax_pct) || 0, Number(s.deposit_pct) || 0, Number(s.minimum_job) || 0, tok,
        jobSource.lead_source, jobSource.lead_source_detail, jobSource.referred_by_partner_id, jobSource.referred_by_name).run();
    const id = res.meta.last_row_id;
    await logEvent(db, clientId, 'estimate', `Estimate ${estNo(id)} started (draft)`);
    return json({ estimate: await loadEstimate(db, id) });
  }
  if ((r = path.match(/^\/api\/estimates\/(\d+)$/))) {
    const id = Number(r[1]);
    if (m === 'GET') { const e = await loadEstimate(db, id); return e ? json({ estimate: e }) : bad('Estimate not found', 404); }
    if (m === 'PUT') {
      const e = await db.prepare('SELECT * FROM estimates WHERE id = ?').bind(id).first();
      if (!e) return bad('Estimate not found', 404);
      const b = await body(request);
      const num = (v, d) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? d : Math.max(0, Number(v)));
      const cfg = { markup_pct: num(b.markup_pct, e.markup_pct), tax_pct: num(b.tax_pct, e.tax_pct), deposit_pct: num(b.deposit_pct, e.deposit_pct), minimum_job: num(b.minimum_job, e.minimum_job) };
      const rawItems = Array.isArray(b.items) ? b.items.slice(0, 100) : [];
      const items = rawItems.map((it) => ({ price_id: Number(it.price_id) || null, category: str(it.category, 20), description: str(it.description, 300) || 'Item', quantity: Number(it.quantity) || 0, unit: str(it.unit, 30), rate: Number(it.rate) || 0, optional: it.optional ? 1 : 0, selected: it.optional && it.selected ? 1 : 0 }));
      const t = computeTotals(items, cfg);
      const src = await jobSourceValues(db, b);
      if (!src.ok) return bad(src.error);
      const jobSource = src.apply ? src.source : { lead_source: e.lead_source || null, lead_source_detail: e.lead_source_detail || null, referred_by_partner_id: e.referred_by_partner_id || null, referred_by_name: e.referred_by_name || null };
      const stmts = [
        db.prepare(`UPDATE estimates SET colors_used = ?, title = ?, job_type = ?, job_input = ?, ai_notes = ?, notes = ?, markup_pct = ?, tax_pct = ?, deposit_pct = ?, minimum_job = ?, subtotal = ?, markup_amt = ?, min_adjust = ?, tax_amt = ?, total = ?, deposit_amt = ?, lead_source = ?, lead_source_detail = ?, referred_by_partner_id = ?, referred_by_name = ?, updated_at = datetime('now') WHERE id = ?`)
          .bind('colors_used' in b ? str(b.colors_used, 2000) : e.colors_used, str(b.title, 200) || e.title, str(b.job_type, 20) || e.job_type, b.job_input ? JSON.stringify(b.job_input).slice(0, 20000) : e.job_input, 'ai_notes' in b ? str(b.ai_notes, 4000) : e.ai_notes, 'notes' in b ? str(b.notes, 4000) : e.notes,
            cfg.markup_pct, cfg.tax_pct, cfg.deposit_pct, cfg.minimum_job, t.subtotal, t.markup_amt, t.min_adjust, t.tax_amt, t.total, t.deposit_amt,
            jobSource.lead_source, jobSource.lead_source_detail, jobSource.referred_by_partner_id, jobSource.referred_by_name, id),
        db.prepare('DELETE FROM estimate_items WHERE estimate_id = ?').bind(id),
        ...t.lines.map((l, i) => db.prepare('INSERT INTO estimate_items (estimate_id, price_id, category, description, quantity, unit, rate, amount, sort, optional, selected) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, l.price_id, l.category, l.description, l.quantity, l.unit, l.rate, l.amount, i, l.optional, l.selected)),
      ];
      await db.batch(stmts);
      return json({ estimate: await loadEstimate(db, id) });
    }
    if (m === 'DELETE') {
      await deleteJobCosts(env, id);
      await db.batch([db.prepare('DELETE FROM estimate_items WHERE estimate_id = ?').bind(id), db.prepare('UPDATE photos SET estimate_id = NULL WHERE estimate_id = ?').bind(id), db.prepare('UPDATE schedule_events SET estimate_id = NULL WHERE estimate_id = ?').bind(id), db.prepare('DELETE FROM estimate_colors WHERE estimate_id = ?').bind(id), db.prepare('DELETE FROM payments WHERE estimate_id = ?').bind(id), db.prepare('DELETE FROM estimates WHERE id = ?').bind(id)]);
      return json({ ok: true });
    }
  }
  if ((r = path.match(/^\/api\/estimates\/(\d+)\/source$/)) && m === 'PATCH') {
    const id = Number(r[1]);
    const existing = await db.prepare('SELECT id FROM estimates WHERE id = ?').bind(id).first();
    if (!existing) return bad('Estimate not found', 404);
    const b = await body(request);
    const src = await jobSourceValues(db, { ...b, lead_source: b.lead_source ?? '' });
    if (!src.ok) return bad(src.error);
    if (!src.apply) return bad('Say where the job came from, or leave the channel blank.');
    await db.prepare(`UPDATE estimates SET lead_source = ?, lead_source_detail = ?, referred_by_partner_id = ?, referred_by_name = ?, updated_at = datetime('now') WHERE id = ?`)
      .bind(src.source.lead_source, src.source.lead_source_detail, src.source.referred_by_partner_id, src.source.referred_by_name, id).run();
    return json({ estimate: await loadEstimate(db, id) });
  }
  if ((r = path.match(/^\/api\/estimates\/(\d+)\/colors$/)) && m === 'PATCH') {
    // Colors / products can be recorded at any status (usually after the job is done).
    const b = await body(request);
    await db.prepare(`UPDATE estimates SET colors_used = ?, updated_at = datetime('now') WHERE id = ?`).bind(str(b.colors_used, 2000), Number(r[1])).run();
    return json({ ok: true });
  }
  if ((r = path.match(/^\/api\/estimates\/(\d+)\/duplicate$/)) && m === 'POST') {
    const src = await db.prepare('SELECT * FROM estimates WHERE id = ?').bind(Number(r[1])).first();
    if (!src) return bad('Estimate not found', 404);
    const [s, itemsRes, pricesRes] = await Promise.all([
      getSettings(db),
      db.prepare('SELECT * FROM estimate_items WHERE estimate_id = ? ORDER BY sort, id').bind(src.id).all(),
      db.prepare('SELECT id, rate, active FROM price_list').all(),
    ]);
    const priceMap = new Map(pricesRes.results.map((p) => [p.id, p]));
    // Re-price at today's price list where the item came from it; custom lines keep their rate.
    const items = itemsRes.results.map((l) => { const p = l.price_id ? priceMap.get(l.price_id) : null; return { ...l, rate: p && p.active ? p.rate : l.rate }; });
    const cfg = { markup_pct: Number(s.markup_pct) || 0, tax_pct: Number(s.tax_pct) || 0, deposit_pct: Number(s.deposit_pct) || 0, minimum_job: Number(s.minimum_job) || 0 };
    const t = computeTotals(items, cfg);
    const res = await db.prepare(`INSERT INTO estimates (client_id, title, job_type, job_input, ai_notes, notes, colors_used, markup_pct, tax_pct, deposit_pct, minimum_job, subtotal, markup_amt, min_adjust, tax_amt, total, deposit_amt, share_token, lead_source, lead_source_detail, referred_by_partner_id, referred_by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(src.client_id, src.title, src.job_type, src.job_input, null, src.notes, src.colors_used, cfg.markup_pct, cfg.tax_pct, cfg.deposit_pct, cfg.minimum_job, t.subtotal, t.markup_amt, t.min_adjust, t.tax_amt, t.total, t.deposit_amt, token(), src.lead_source || null, src.lead_source_detail || null, src.referred_by_partner_id || null, src.referred_by_name || null).run();
    const nid = res.meta.last_row_id;
    if (t.lines.length) await db.batch(t.lines.map((l, i) => db.prepare('INSERT INTO estimate_items (estimate_id, price_id, category, description, quantity, unit, rate, amount, sort, optional, selected) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(nid, l.price_id, l.category, l.description, l.quantity, l.unit, l.rate, l.amount, i, l.optional || 0, 0)));
    await db.prepare('INSERT INTO estimate_colors (estimate_id, brand, color_number, name, hex, sheen, product, area, gallons, sort) SELECT ?, brand, color_number, name, hex, sheen, product, area, gallons, sort FROM estimate_colors WHERE estimate_id = ?').bind(nid, src.id).run();
    await logEvent(db, src.client_id, 'estimate', `Estimate ${estNo(nid)} started as a copy of ${estNo(src.id)} (re-priced at current rates)`);
    return json({ estimate: await loadEstimate(db, nid) });
  }
  if ((r = path.match(/^\/api\/estimates\/(\d+)\/ai-draft$/)) && m === 'POST') {
    const b = await body(request);
    const [prices, settings] = await Promise.all([db.prepare('SELECT * FROM price_list WHERE active = 1').all(), getSettings(db)]);
    const out = await draftEstimateItems(env.AI, b.job_input || {}, prices.results, settings);
    return json(out, out.ok ? 200 : 502);
  }
  if ((r = path.match(/^\/api\/estimates\/(\d+)\/status$/)) && m === 'POST') {
    const id = Number(r[1]);
    const b = await body(request);
    const e = await db.prepare('SELECT e.*, c.name AS client_name FROM estimates e JOIN clients c ON c.id = e.client_id WHERE e.id = ?').bind(id).first();
    if (!e) return bad('Estimate not found', 404);
    const n = await db.prepare('SELECT COUNT(*) AS n FROM estimate_items WHERE estimate_id = ?').bind(id).first();
    const map = {
      sent: { status: 'sent', col: 'sent_at', stage: 'estimate_sent', msg: `Estimate ${estNo(id)} sent (${money(e.total)})` },
      accepted: { status: 'accepted', col: 'accepted_at', stage: 'in_process', msg: `Estimate ${estNo(id)} accepted (${money(e.total)})` },
      declined: { status: 'declined', col: 'declined_at', stage: 'lost', msg: `Estimate ${estNo(id)} declined` },
      completed: { status: 'completed', col: 'completed_at', stage: 'past', msg: `Project complete (${estNo(id)})` },
      draft: { status: 'draft', col: null, stage: null, msg: `Estimate ${estNo(id)} reopened as a draft${e.signed_at ? ' (previous online signature cleared)' : ''}` },
    };
    const a = map[b.action];
    if (!a) return bad('Unknown action');
    if (a.status === 'sent' && !n.n) return bad('Add at least one line item before sending');
    await db.prepare(`UPDATE estimates SET status = ?${a.col ? `, ${a.col} = coalesce(${a.col}, datetime('now'))` : ''}, updated_at = datetime('now') WHERE id = ?`).bind(a.status, id).run();
    if (a.status === 'draft') await db.prepare(`UPDATE estimates SET signed_name = NULL, signature_png = NULL, signed_at = NULL, signed_ip = NULL, signed_ua = NULL, accepted_at = NULL, declined_at = NULL, decline_reason = NULL WHERE id = ?`).bind(id).run();
    if (a.col === 'sent_at' && b.resend) await db.prepare(`UPDATE estimates SET sent_at = datetime('now') WHERE id = ?`).bind(id).run();
    await logEvent(db, e.client_id, 'estimate', a.msg);
    if (a.stage) await moveStage(db, e.client_id, a.stage, `Automatic: ${a.msg}`);
    return json({ estimate: await loadEstimate(db, id) });
  }

  if (path === '/api/reports' && m === 'GET') return reports(db, url);
  // ---------- Today ----------
  if (path === '/api/today' && m === 'GET') return today(db);
  if (path === '/api/todos' && m === 'POST') {
    const b = await body(request);
    const title = str(b.title, 300);
    if (!title) return bad('Title required');
    await db.prepare('INSERT INTO todos (client_id, title, due_date) VALUES (?, ?, ?)').bind(Number(b.client_id) || null, title, /^\d{4}-\d{2}-\d{2}$/.test(b.due_date || '') ? b.due_date : null).run();
    return json({ ok: true });
  }
  if ((r = path.match(/^\/api\/todos\/(\d+)$/))) {
    if (m === 'PATCH') { const b = await body(request); await db.prepare(`UPDATE todos SET done_at = ${b.done ? "datetime('now')" : 'NULL'} WHERE id = ?`).bind(Number(r[1])).run(); return json({ ok: true }); }
    if (m === 'DELETE') { await db.prepare('DELETE FROM todos WHERE id = ?').bind(Number(r[1])).run(); return json({ ok: true }); }
  }

  // ---------- Email (compose only; nothing is ever sent from here) ----------
  if (path === '/api/compose-email' && m === 'POST') {
    const b = await body(request);
    const settings = await getSettings(db);
    const client = b.client_id ? await db.prepare('SELECT * FROM clients WHERE id = ?').bind(Number(b.client_id)).first() : null;
    let estimate = null;
    if (b.estimate_id) { const e = await db.prepare('SELECT * FROM estimates WHERE id = ?').bind(Number(b.estimate_id)).first(); if (e) estimate = { title: e.title, total_text: money(e.total), link: new URL('/e/' + e.share_token, url).toString() }; }
    const partner = b.partner_id ? await partnerForAI(db, Number(b.partner_id)) : null;
    const out = await composeEmail(env.AI, { notes: b.notes, purpose: b.purpose, client, partner, estimate, settings, template: b.template });
    return json(out, out.ok ? 200 : 502);
  }
  if (path === '/api/compose-text' && m === 'POST') {
    const b = await body(request);
    const settings = await getSettings(db);
    const client = b.client_id ? await db.prepare('SELECT * FROM clients WHERE id = ?').bind(Number(b.client_id)).first() : null;
    const partner = b.partner_id ? await partnerForAI(db, Number(b.partner_id)) : null;
    let estimate = null;
    if (b.estimate_id) { const e = await db.prepare('SELECT * FROM estimates WHERE id = ?').bind(Number(b.estimate_id)).first(); if (e) estimate = { title: e.title, link: new URL('/e/' + e.share_token, url).toString() }; }
    const out = await composeText(env.AI, { notes: b.notes, purpose: b.purpose, client, partner, estimate, settings, template: b.template });
    return json(out, out.ok ? 200 : 502);
  }

  // ---------- Admin ----------
  if (path === '/api/prices' && m === 'POST') {
    const b = await body(request);
    const v = priceFields(b); if (v.error) return bad(v.error);
    const res = await db.prepare('INSERT INTO price_list (category, name, unit, rate, description, active, sort) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(v.category, v.name, v.unit, v.rate, v.description, v.active, v.sort).run();
    return json({ price: await db.prepare('SELECT * FROM price_list WHERE id = ?').bind(res.meta.last_row_id).first() });
  }
  if ((r = path.match(/^\/api\/prices\/(\d+)$/))) {
    const id = Number(r[1]);
    if (m === 'PUT') {
      const b = await body(request);
      const v = priceFields(b); if (v.error) return bad(v.error);
      await db.prepare('UPDATE price_list SET category = ?, name = ?, unit = ?, rate = ?, description = ?, active = ?, sort = ? WHERE id = ?').bind(v.category, v.name, v.unit, v.rate, v.description, v.active, v.sort, id).run();
      return json({ price: await db.prepare('SELECT * FROM price_list WHERE id = ?').bind(id).first() });
    }
    if (m === 'DELETE') { await db.prepare('DELETE FROM price_list WHERE id = ?').bind(id).run(); return json({ ok: true }); }
  }
  if (path === '/api/settings' && m === 'PUT') {
    const b = await body(request);
    const stmts = [];
    for (const k of SETTING_KEYS) if (k in b) stmts.push(db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, String(b[k] ?? '').slice(0, 5000)));
    if (stmts.length) await db.batch(stmts);
    return json({ settings: await getSettings(db) });
  }
  if ((r = path.match(/^\/api\/templates\/([a-z0-9_]+)$/)) && m === 'PUT') {
    const b = await body(request);
    const t = await db.prepare('SELECT channel FROM email_templates WHERE key = ?').bind(r[1]).first();
    if (!t) return bad('Template not found', 404);
    if ((t.channel !== 'text' && !str(b.subject)) || !str(b.body)) return bad(t.channel === 'text' ? 'Message text is required' : 'Subject and body are required');
    await db.prepare('UPDATE email_templates SET subject = ?, body = ?, name = coalesce(?, name) WHERE key = ?').bind(str(b.subject, 300) || '', str(b.body, 10000), str(b.name, 100), r[1]).run();
    return json({ ok: true });
  }

  return bad('Not found', 404);
}

// ---------- helpers ----------
const estNo = (id) => 'EST-' + (1000 + Number(id));

function roomsSummary(jobInput, jobType) {
  let j = null; try { j = jobInput ? JSON.parse(jobInput) : null; } catch {}
  const rooms = j && Array.isArray(j.rooms) ? j.rooms.map((r) => String(r.name || '').trim()).filter(Boolean) : [];
  const parts = [];
  if (jobType) parts.push(jobType[0].toUpperCase() + jobType.slice(1));
  if (rooms.length) parts.push(rooms.slice(0, 5).join(', ') + (rooms.length > 5 ? ` +${rooms.length - 5} more` : ''));
  else if (j && j.total_sqft) parts.push(j.total_sqft + ' sq ft');
  return parts.join(' · ');
}

async function createClient(db, b, why) {
  const name = str(b.name, 200);
  if (!name) throw new Error('Name is required');
  const stage = STAGE_KEYS.includes(b.stage) ? b.stage : 'potential';
  let ref = Number(b.referred_by_partner_id) || null;
  if (ref && !(await db.prepare('SELECT id FROM partners WHERE id = ?').bind(ref).first())) ref = null;
  const res = await db.prepare('INSERT INTO clients (name, email, phone, address, city, source, notes, stage, referred_by_partner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(name, str(b.email, 200), str(b.phone, 50), str(b.address, 300), str(b.city, 100), str(b.source, 100), str(b.notes, 5000), stage, ref).run();
  const id = res.meta.last_row_id;
  if (ref) await logPartnerEvent(db, ref, 'system', `Referred client: ${name}`);
  await logEvent(db, id, 'system', `${why} as ${stageLabel(stage)}`);
  return db.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first();
}

async function moveStage(db, clientId, stage, why) {
  if (!STAGE_KEYS.includes(stage)) return;
  const c = await db.prepare('SELECT stage FROM clients WHERE id = ?').bind(clientId).first();
  if (!c || c.stage === stage) return;
  await db.prepare(`UPDATE clients SET stage = ?, stage_changed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).bind(stage, clientId).run();
  await logEvent(db, clientId, 'stage', `${stageLabel(c.stage)} → ${stageLabel(stage)} (${why})`);
}

async function jobSourceValues(db, raw) {
  const parsed = normalizeJobSource(raw);
  if (!parsed.ok || !parsed.apply) return parsed;
  const partner = parsed.source.referred_by_partner_id;
  if (partner && !(await db.prepare('SELECT id FROM partners WHERE id = ?').bind(partner).first())) return { ok: false, error: 'That referral partner is not in the partner list.' };
  return parsed;
}

async function loadEstimate(db, id) {
  const e = await db.prepare(`SELECT e.*, c.name AS client_name, c.email AS client_email, c.phone AS client_phone, c.address AS client_address, c.city AS client_city, c.stage AS client_stage, sp.name AS source_partner_name
    FROM estimates e JOIN clients c ON c.id = e.client_id LEFT JOIN partners sp ON sp.id = e.referred_by_partner_id WHERE e.id = ?`).bind(id).first();
  if (!e) return null;
  const { results } = await db.prepare('SELECT * FROM estimate_items WHERE estimate_id = ? ORDER BY sort, id').bind(id).all();
  e.items = results; e.number = estNo(id);
  e.photos = await listPhotos(db, { estimateId: id });
  e.paint_colors = (await colorsForEstimates(db, [id])).get(id) || [];
  e.payment_status = paymentStatus(e); e.amounts_due = amountsDue(e);
  e.payments = (await db.prepare('SELECT id, kind, amount, status, url, created_at, paid_at, expires_at FROM payments WHERE estimate_id = ? ORDER BY id DESC').bind(id).all()).results;
  try { e.job_input = e.job_input ? JSON.parse(e.job_input) : null; } catch { e.job_input = null; }
  return e;
}

async function publicEstimate(env, tok, preview) {
  const e = await env.DB.prepare('SELECT id, status FROM estimates WHERE share_token = ?').bind(tok).first();
  if (!e) return bad('Estimate not found', 404);
  // Count client views (not the owner's preview, not drafts). One small UPDATE, no extra reads.
  if (!preview && e.status !== 'draft') await env.DB.prepare(`UPDATE estimates SET view_count = view_count + 1, viewed_last_at = datetime('now'), viewed_first_at = coalesce(viewed_first_at, datetime('now')) WHERE id = ?`).bind(e.id).run();
  const full = await loadEstimate(env.DB, e.id);
  const s = await getSettings(env.DB);
  const f = 1 + (Number(full.markup_pct) || 0) / 100; // markup is folded into each line for the client view
  const r2 = (n) => Math.round(n * 100) / 100;
  return json({
    estimate: {
      number: full.number, title: full.title, status: full.status, sent_at: full.sent_at, created_at: full.created_at, notes: full.notes,
      client: { name: full.client_name, address: full.client_address, city: full.client_city },
      items: full.items.map((l) => ({ id: l.id, description: l.description, quantity: l.quantity, unit: l.unit, rate: r2(l.rate * f), amount: r2(l.amount * f), optional: !!l.optional, selected: !!l.selected })),
      subtotal: r2(full.subtotal + full.markup_amt), min_adjust: full.min_adjust, minimum_job: full.minimum_job, tax_pct: full.tax_pct, tax_amt: full.tax_amt, total: full.total, deposit_pct: full.deposit_pct, deposit_amt: full.deposit_amt,
      can_sign: full.status === 'sent',
      signed: full.signed_at ? { name: full.signed_name, at: full.signed_at, signature: full.signature_png } : null,
      accepted_at: full.accepted_at, declined_at: full.declined_at,
      photos: await publicPhotoList(env.DB, e.id, tok),
      payment: (() => { const st = stripeStatus(env); const d = full.amounts_due; return { status: full.payment_status, paid: d.paid, deposit_due: d.deposit_due, balance_due: d.balance_due, deposit_paid_at: full.deposit_paid_at, paid_in_full_at: full.paid_in_full_at, can_pay: st.enabled && ['accepted', 'completed'].includes(full.status) && d.balance_due >= 0.5 }; })(),
    },
    company: { name: s.company_name, tagline: s.company_tagline, phone: s.company_phone, email: s.company_email, address: s.company_address, terms: s.terms, valid_days: s.estimate_valid_days },
  });
}

async function publicDecision(request, env, tok, action) {
  const db = env.DB;
  const e = await db.prepare('SELECT * FROM estimates WHERE share_token = ?').bind(tok).first();
  if (!e) return bad('Estimate not found', 404);
  if (e.status !== 'sent') return bad(e.status === 'accepted' || e.status === 'completed' ? 'This estimate has already been accepted.' : e.status === 'declined' ? 'This estimate was declined.' : 'This estimate is not open for signing.', 409);
  const b = await body(request);
  const ip = request.headers.get('CF-Connecting-IP') || '';
  const ua = (request.headers.get('User-Agent') || '').slice(0, 300);
  if (action === 'decline') {
    const reason = str(b.reason, 1000);
    await db.prepare(`UPDATE estimates SET status = 'declined', declined_at = datetime('now'), decline_reason = ?, updated_at = datetime('now') WHERE id = ?`).bind(reason, e.id).run();
    await logEvent(db, e.client_id, 'estimate', `Client declined estimate ${estNo(e.id)} online${reason ? ': ' + reason : ''}`);
    await moveStage(db, e.client_id, 'lost', `Automatic: client declined ${estNo(e.id)} online`);
    return json({ ok: true, status: 'declined' });
  }
  const name = str(b.name, 120);
  const sig = String(b.signature || '');
  if (!name || name.length < 2) return bad('Please type your full name.');
  if (b.agree !== true) return bad('Please agree to the terms to accept.');
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sig) || sig.length < 400 || sig.length > 400000) return bad('Please draw your signature.');
  // Lock in the client's optional-upgrade choices and recompute the authoritative total.
  const { results: items } = await db.prepare('SELECT * FROM estimate_items WHERE estimate_id = ? ORDER BY sort, id').bind(e.id).all();
  const chosen = new Set((Array.isArray(b.options) ? b.options : []).map(Number));
  const lines = items.map((l) => ({ ...l, selected: l.optional ? (chosen.has(l.id) ? 1 : 0) : 0 }));
  const t = computeTotals(lines, e);
  const picked = lines.filter((l) => l.optional && l.selected).map((l) => l.description);
  const stmts = lines.filter((l) => l.optional).map((l) => db.prepare('UPDATE estimate_items SET selected = ? WHERE id = ?').bind(l.selected, l.id));
  stmts.push(db.prepare(`UPDATE estimates SET status = 'accepted', accepted_at = datetime('now'), signed_at = datetime('now'), signed_name = ?, signature_png = ?, signed_ip = ?, signed_ua = ?,
    subtotal = ?, markup_amt = ?, min_adjust = ?, tax_amt = ?, total = ?, deposit_amt = ?, updated_at = datetime('now') WHERE id = ? AND status = 'sent'`)
    .bind(name, sig, ip, ua, t.subtotal, t.markup_amt, t.min_adjust, t.tax_amt, t.total, t.deposit_amt, e.id));
  await db.batch(stmts);
  await logEvent(db, e.client_id, 'estimate', `Estimate ${estNo(e.id)} accepted & signed online by ${name} (${money(t.total)})${picked.length ? ' · Options chosen: ' + picked.join(', ') : ''}`);
  await moveStage(db, e.client_id, 'in_process', `Automatic: ${estNo(e.id)} signed online`);
  return json({ ok: true, status: 'accepted', total: t.total });
}

function priceFields(b) {
  const category = PRICE_CATS.includes(b.category) ? b.category : null;
  const name = str(b.name, 200), unit = str(b.unit, 30);
  const rate = Number(b.rate);
  if (!category) return { error: 'Pick a category' };
  if (!name || !unit) return { error: 'Name and unit are required' };
  if (!Number.isFinite(rate) || rate < 0) return { error: 'Rate must be a number' };
  return { category, name, unit, rate: Math.round(rate * 100) / 100, description: str(b.description, 500), active: b.active === false || b.active === 0 ? 0 : 1, sort: Number(b.sort) || 0 };
}

async function today(db) {
  const [todos, sent, accepted, done, viewed] = await Promise.all([
    db.prepare(`SELECT t.*, c.name AS client_name FROM todos t LEFT JOIN clients c ON c.id = t.client_id WHERE t.done_at IS NULL ORDER BY t.due_date IS NULL, t.due_date LIMIT 200`).all(),
    db.prepare(`SELECT e.id, e.client_id, e.title, e.total, e.sent_at, c.name AS client_name, c.email AS client_email,
      CAST(julianday('now') - julianday(e.sent_at) AS INTEGER) AS days FROM estimates e JOIN clients c ON c.id = e.client_id
      WHERE e.status = 'sent' AND julianday('now') - julianday(e.sent_at) >= 3`).all(),
    db.prepare(`SELECT e.id, e.client_id, e.title, e.accepted_at, e.signed_at, e.signed_name, c.name AS client_name, c.email AS client_email FROM estimates e JOIN clients c ON c.id = e.client_id WHERE e.status = 'accepted'`).all(),
    db.prepare(`SELECT e.id, e.client_id, e.title, e.completed_at, c.name AS client_name, c.email AS client_email,
      CAST(julianday('now') - julianday(e.completed_at) AS INTEGER) AS days FROM estimates e JOIN clients c ON c.id = e.client_id WHERE e.status = 'completed'`).all(),
    db.prepare(`SELECT e.id, e.client_id, e.title, e.total, e.view_count, e.viewed_last_at, c.name AS client_name, c.email AS client_email FROM estimates e JOIN clients c ON c.id = e.client_id
      WHERE e.status = 'sent' AND e.viewed_last_at IS NOT NULL AND julianday('now') - julianday(e.viewed_last_at) <= 7`).all(),
  ]);
  const keysRes = await db.prepare(`SELECT key FROM client_events WHERE key IS NOT NULL`).all();
  const keys = new Set(keysRes.results.map((x) => x.key));
  const f = [];
  const add = (key, template, label, row, extra) => { if (!keys.has(key)) f.push({ key, template, label, client_id: row.client_id, client_name: row.client_name, client_email: row.client_email, estimate_id: row.id, title: row.title, ...extra }); };
  for (const e of sent.results) {
    if (e.days >= 7) add(`followup_7:${e.id}`, 'followup_7', '7-Day Estimate Follow-Up', e, { detail: `Sent ${e.days} days ago · ${money(e.total)}` });
    else add(`followup_3:${e.id}`, 'followup_3', '3-Day Estimate Follow-Up', e, { detail: `Sent ${e.days} days ago · ${money(e.total)}` });
  }
  for (const e of accepted.results) add(`project_scheduled:${e.id}`, 'project_scheduled', e.signed_at ? '✍️ Signed Online · Send Project Scheduled Email' : 'Send Project Scheduled Email', e, { detail: e.signed_at ? `Signed by ${e.signed_name} on ${ctTime(e.signed_at)}` : 'Estimate accepted', signed: !!e.signed_at });
  for (const e of viewed.results) add(`viewed:${e.id}`, 'followup_3', `👀 Viewed Your Estimate${e.view_count > 1 ? ` (${e.view_count}×)` : ''}`, e, { detail: `Last viewed ${ctTime(e.viewed_last_at)} · not signed yet · ${money(e.total)}`, viewed_at: e.viewed_last_at });
  for (const e of done.results) {
    if (e.days <= 30) add(`project_complete:${e.id}`, 'project_complete', 'Thank-You + Review Request', e, { detail: `Completed ${e.days} days ago` });
    if (e.days >= 180 && e.days < 300) add(`touchup_6m:${e.id}`, 'touchup_6m', '6 Month Touch-Up Check-In', e, { detail: `Completed ${e.days} days ago` });
    if (e.days >= 365 && e.days < 450) add(`touchup_1y:${e.id}`, 'touchup_1y', '1 Year Check-In', e, { detail: `Completed ${e.days} days ago` });
  }
  const counts = await db.prepare('SELECT stage, COUNT(*) AS n FROM clients GROUP BY stage').all();
  const sentTotal = await db.prepare(`SELECT coalesce(SUM(total),0) AS t, COUNT(*) AS n FROM estimates WHERE status = 'sent'`).first();
  const partners_due = await partnersDue(db, await getSettings(db));
  const todayCT = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  const events_today = await eventsBetween(db, todayCT, todayCT);
  const sched = await db.prepare(`SELECT DISTINCT estimate_id FROM schedule_events WHERE type = 'job' AND estimate_id IS NOT NULL`).all();
  const scheduled = new Set(sched.results.map((x) => x.estimate_id));
  for (const x of f) if (x.template === 'project_scheduled') x.job_scheduled = scheduled.has(x.estimate_id);
  return json({ todos: todos.results, followups: f, counts: counts.results, open_estimates: sentTotal, partners_due, events_today, today: todayCT });
}

function ctTime(sqlUtc) {
  if (!sqlUtc) return '';
  const d = new Date(String(sqlUtc).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(sqlUtc) ? '' : 'Z'));
  if (isNaN(d)) return String(sqlUtc);
  return d.toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' CT';
}

async function partnerForAI(db, id) {
  const p = await db.prepare('SELECT * FROM partners WHERE id = ?').bind(id).first();
  if (!p) return null;
  const last = await db.prepare('SELECT name FROM clients WHERE referred_by_partner_id = ? ORDER BY created_at DESC LIMIT 1').bind(id).first();
  return { ...p, recent_referral: last ? last.name : null };
}
