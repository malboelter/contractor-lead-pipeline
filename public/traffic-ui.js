/** Website Traffic tab: your website's visitors from Cloudflare Web Analytics + our own form data. */
const RANGE_LABEL = { '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' };
let selectedRange = '7d';
let gen = 0;

const nf = new Intl.NumberFormat('en-US');
const fmtN = (n) => nf.format(Math.round(Number(n) || 0));
let regionNames = null;
try { regionNames = new Intl.DisplayNames(['en'], { type: 'region' }); } catch { regionNames = null; }
export function countryName(code) {
  const c = String(code || '').toUpperCase();
  if (!c || c === 'XX' || c === 'T1') return 'Unknown';
  try { return (regionNames && regionNames.of(c)) || c; } catch { return c; }
}
const BROWSER = { MobileSafari: 'Safari (iPhone/iPad)', ChromeMobile: 'Chrome (phone)', ChromeMobileIOS: 'Chrome (iPhone)', SamsungBrowser: 'Samsung Internet', FacebookApp: 'Facebook app', InstagramApp: 'Instagram app' };
const DEVICE = { mobile: 'Phone', desktop: 'Computer', tablet: 'Tablet' };
const IPCLASS = { clean: 'Regular visitors', searchEngine: 'Search-engine crawlers', monitoringService: 'Monitoring services', unknown: 'Unknown', noRecord: 'Unknown', whitelist: 'Allow-listed', badHost: 'Known bad hosts', scan: 'Scanners', tor: 'Tor', backupService: 'Backup services', securityScanner: 'Security scanners' };
export const prettyBrowser = (b) => BROWSER[b] || b || 'Unknown';
export const prettyDevice = (d) => DEVICE[d] || (d ? d[0].toUpperCase() + d.slice(1) : 'Unknown');

/** Label for a series bucket: hourly buckets are UTC hour ISO strings, daily buckets are Central dates. */
export function bucketLabel(t, range) {
  if (range === '24h') return new Date(t).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric' });
  const [y, m, d] = String(t).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
}

function listCard(h, title, sub, rows, { label, value, value2, valueName = 'Page views', value2Name } = {}) {
  if (!rows || !rows.length) return `<div class="card tr-card"><h2>${title}</h2>${sub ? `<p class="muted tr-sub">${sub}</p>` : ''}<p class="muted">No data for this range yet.</p></div>`;
  const max = Math.max(1, ...rows.map(value));
  return `<div class="card tr-card"><h2>${title}</h2>${sub ? `<p class="muted tr-sub">${sub}</p>` : ''}
    <div class="tr-list"><div class="tr-li tr-lh"><span>${''}</span><b>${valueName}</b>${value2 ? `<b>${value2Name}</b>` : ''}</div>
    ${rows.map((r) => `<div class="tr-li"><span class="tr-nm" title="${h(label(r))}">${h(label(r))}<i class="tr-bar"><i style="width:${Math.max(2, Math.round((value(r) / max) * 100))}%"></i></i></span><b>${fmtN(value(r))}</b>${value2 ? `<b class="muted">${fmtN(value2(r))}</b>` : ''}</div>`).join('')}</div></div>`;
}

/** Full label for tooltips and the table: "Mon, Nov 16" or "Mon, Nov 16 · 5 PM" (Central). */
export function fullLabel(t, range) {
  if (range === '24h') {
    const d = new Date(t);
    return d.toLocaleDateString('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric' });
  }
  const [y, m, dd] = String(t).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd, 12)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
}

/** Row label; the oldest bucket only covers part of its day/hour, so say so. */
export function rowLabel(series, i, range) {
  const base = fullLabel(series[i].t, range);
  if (i === 0 && series.length > 1) return base + (range === '24h' ? ' (partial hour)' : ' (partial day)');
  if (i === series.length - 1 && series.length > 1) return base + ' (so far)';
  return base;
}

/** Bar chart. opts.labels puts the value above each bar; every column carries a tooltip (hover, tap or focus). */
export function chart(h, series, range, keys, opts = {}) {
  if (!series || !series.length) return '';
  const max = Math.max(1, ...series.map((p) => Math.max(...keys.map(([k]) => p[k] || 0))));
  const every = series.length > 14 ? Math.ceil(series.length / 7) : series.length > 8 ? 2 : 1;
  const labels = !!opts.labels;
  return `<div class="tr-chartwrap"><div class="tr-chart${labels ? ' tr-labeled' : ''}" role="img" aria-label="${h(keys.map(([, l]) => l).join(' and '))} over time">
    ${series.map((p, i) => {
      const tip = [rowLabel(series, i, range), ...keys.map(([k, l]) => `${l}: ${fmtN(p[k])}`)].join('|');
      return `<div class="tr-col" tabindex="0" data-tip="${h(tip)}" aria-label="${h(tip.replace(/\|/g, ', '))}">
      <div class="tr-bars">${keys.map(([k], j) => `<div class="tr-b">${labels && p[k] ? `<em class="k${j}">${fmtN(p[k])}</em>` : ''}<i class="k${j}" style="height:${p[k] ? Math.max(3, Math.round((p[k] / max) * (labels ? 82 : 100))) : 0}%"></i></div>`).join('')}</div>
      <span>${i % every === 0 ? h(bucketLabel(p.t, range)) : ''}</span></div>`;
    }).join('')}
  </div><div class="tr-tip" hidden></div></div><div class="tr-legend">${keys.map(([, l], j) => `<span><i class="k${j}"></i>${h(l)}</span>`).join('')}${labels ? '<span class="muted tr-hint">Tap or hover a bar for details</span>' : ''}</div>`;
}

/** Compact per-day (or per-hour) table, newest first, with a total row. */
export function seriesTable(h, series, range, keys) {
  if (!series || !series.length) return '';
  const rows = [...series].reverse();
  const tot = keys.map(([k]) => series.reduce((s, p) => s + (p[k] || 0), 0));
  return `<div class="tr-tablewrap"><table class="tr-table"><thead><tr><th>${range === '24h' ? 'Hour' : 'Day'}</th>${keys.map(([, l]) => `<th>${h(l)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((p, ri) => `<tr><td>${h(rowLabel(series, series.length - 1 - ri, range))}</td>${keys.map(([k]) => `<td>${fmtN(p[k])}</td>`).join('')}</tr>`).join('')}</tbody>
    <tfoot><tr><td>Total</td>${tot.map((n) => `<td>${fmtN(n)}</td>`).join('')}</tr></tfoot></table></div>`;
}

function bindChartTips(root) {
  root.querySelectorAll('.tr-chartwrap').forEach((wrap) => {
    const tip = wrap.querySelector('.tr-tip');
    let pinned = null;
    const show = (col) => {
      const [title, ...lines] = String(col.dataset.tip || '').split('|');
      tip.innerHTML = '';
      const b = document.createElement('b'); b.textContent = title; tip.appendChild(b);
      for (const l of lines) { const d = document.createElement('div'); d.textContent = l; tip.appendChild(d); }
      tip.hidden = false;
      const wr = wrap.getBoundingClientRect(), cr = col.getBoundingClientRect();
      const x = cr.left - wr.left + cr.width / 2;
      const w = tip.offsetWidth;
      tip.style.left = Math.max(0, Math.min(wrap.clientWidth - w, x - w / 2)) + 'px';
      wrap.querySelectorAll('.tr-col.on').forEach((c) => c.classList.remove('on'));
      col.classList.add('on');
    };
    const hide = () => { tip.hidden = true; wrap.querySelectorAll('.tr-col.on').forEach((c) => c.classList.remove('on')); };
    wrap.querySelectorAll('.tr-col').forEach((col) => {
      col.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !pinned) show(col); });
      col.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !pinned) hide(); });
      col.addEventListener('click', () => { if (pinned === col) { pinned = null; hide(); } else { pinned = col; show(col); } });
      col.addEventListener('focus', () => show(col));
      col.addEventListener('blur', () => { if (pinned !== col) hide(); });
    });
    const ch = wrap.querySelector('.tr-chart');
    if (ch.scrollWidth > ch.clientWidth) ch.scrollLeft = ch.scrollWidth; // newest at the right, in view
    ch.addEventListener('scroll', () => { pinned = null; hide(); }, { passive: true });
  });
}

function setupCard(d, ctx) {
  const { h } = ctx;
  return `<div class="card tr-setup"><h2>Connect Cloudflare analytics</h2>
    <p>Visitor numbers come from Cloudflare, and the dashboard needs a read-only analytics key to fetch them. Nothing is shown until that key is added, so no numbers here are guesses.</p>
    <ol><li>Cloudflare dashboard → <b>My Profile → API Tokens → Create Token → Custom token</b>.</li>
    <li>Permissions: <b>Account · Account Analytics · Read</b> and <b>Zone · Analytics · Read</b>.</li>
    <li>Account resources: your Cloudflare account. Zone resources: <b>${h(d.site)}</b> only.</li>
    <li>Create it, then run <code>npx wrangler secret put CF_ANALYTICS_TOKEN</code> and paste the key.</li></ol></div>`;
}

export function trafficHtml(d, ctx) {
  const { h, fmtDT, emptyState } = ctx;
  const r = d.rum || {}, z = d.zone || {}, f = d.forms || {};
  const range = d.range;
  const sampled = r.ok && r.sample_interval > 1;
  const approx = sampled ? '≈ ' : '';
  const tabs = `<div class="tabs2 tr-range" id="trRange">${Object.entries(RANGE_LABEL).map(([k, l]) => `<button data-range="${k}" class="${k === range ? 'on' : ''}">${l.replace('Last ', '')}</button>`).join('')}</div>`;
  const head = `<div class="head"><div><h1>Website Traffic</h1><p>${h(d.site)} · ${h(RANGE_LABEL[range])} · Central Time</p></div>${tabs}</div>`;
  if (!d.configured) {
    return head + setupCard(d, ctx) + formsBlock(d, ctx) ;
  }
  let body = '';
  if (r.ok) {
    const noData = !r.totals.pageviews;
    body += `<div class="card kpis tr-kpis">
      <div class="kpi"><div class="k">Visits</div><div class="v">${approx}${fmtN(r.totals.visits)}</div><div class="s">Arrivals from outside the site</div></div>
      <div class="kpi"><div class="k">Page views</div><div class="v">${approx}${fmtN(r.totals.pageviews)}</div><div class="s">Pages opened in a real browser</div></div>
      <div class="kpi"><div class="k">Pages per visit</div><div class="v">${r.totals.visits ? (r.totals.pageviews / r.totals.visits).toFixed(1) : '—'}</div><div class="s">Page views ÷ visits</div></div>
      <div class="kpi"><div class="k">Website requests</div><div class="v">${f.ok ? fmtN(f.total) : '—'}</div><div class="s">Estimate form submissions</div></div></div>`;
    body += `<p class="muted tr-note">From Cloudflare Web Analytics, which only counts browsers that run the page's script, so most bots and crawlers are left out (automated headless browsers are filtered out too). Cloudflare doesn't track individuals, so it reports visits rather than unique people. Your own visits to the public site are counted too. Pages you open inside this dashboard aren't counted.${sampled ? ` Cloudflare sampled this range (about 1 in ${fmtN(r.sample_interval)}), so these are estimates.` : ''}</p>`;
    if (noData) body += `<div class="card">${emptyState('reports', 'No visits recorded in this range', 'Cloudflare hasn\'t recorded any page views on ' + d.site + ' for this period.')}</div>`;
    else {
      body += `<div class="card tr-card"><h2>Visits and page views ${range === '24h' ? 'by hour' : 'by day'}</h2>${chart(h, r.series, range, [['visits', 'Visits'], ['pageviews', 'Page views']], { labels: true })}${seriesTable(h, r.series, range, [['visits', 'Visits'], ['pageviews', 'Page views']])}</div>`;
      body += `<div class="grid g2 tr-grid">
        ${listCard(h, 'Where visitors came from', 'Grouped by the site that sent them. “Direct / unknown” means typed in, bookmarked, or opened from an app or text that doesn\'t share where it came from.', r.sources.filter((x) => x.source !== 'Your own site' && x.source !== 'Your pipeline dashboard'), { label: (x) => x.source, value: (x) => x.visits, valueName: 'Visits', value2: (x) => x.pageviews, value2Name: 'Views' })}
        ${listCard(h, 'Top pages', '', r.pages, { label: (x) => x.path || '/', value: (x) => x.pageviews, valueName: 'Views', value2: (x) => x.visits, value2Name: 'Visits' })}
        ${listCard(h, 'Visitor locations', 'By country. Cloudflare Web Analytics doesn\'t report states or cities.', r.countries, { label: (x) => countryName(x.code), value: (x) => x.pageviews, valueName: 'Views', value2: (x) => x.visits, value2Name: 'Visits' })}
        ${listCard(h, 'Referring websites', 'The exact sites that linked to you.', r.referrers.filter((x) => !(x.host === d.site || x.host.endsWith('.' + d.site))), { label: (x) => x.host, value: (x) => x.pageviews, valueName: 'Views', value2: (x) => x.visits, value2Name: 'Visits' })}
        ${listCard(h, 'Devices', '', r.devices, { label: (x) => prettyDevice(x.name), value: (x) => x.pageviews, valueName: 'Views' })}
        ${listCard(h, 'Browsers', '', r.browsers, { label: (x) => prettyBrowser(x.name), value: (x) => x.pageviews, valueName: 'Views' })}
      </div>`;
    }
  } else {
    body += `<div class="card">${emptyState('reports', 'Visitor data unavailable', r.needs_permission ? 'The analytics key can\'t read Cloudflare Web Analytics. It needs <b>Account Analytics: Read</b>.' : h(r.error || 'Cloudflare analytics didn\'t answer. Try again in a minute.'))}</div>`;
  }
  body += formsBlock(d, ctx);
  body += zoneBlock(d, ctx);
  return head + body;
}

function formsBlock(d, ctx) {
  const { h, fmtDT } = ctx;
  const f = d.forms || {};
  if (!f.ok) return `<div class="card tr-card"><h2>Website estimate requests</h2><p class="muted">${h(f.error || 'Unavailable')}</p></div>`;
  return `<div class="card tr-card"><h2>Website estimate requests · ${fmtN(f.total)}</h2><p class="muted tr-sub">Submitted through the estimate form on ${h(d.site)} and saved in your pipeline. Consultation bookings made in the calendar embed aren't counted here.</p>
    ${f.total ? `${chart(h, f.series, d.range, [['submissions', 'Requests']])}<div class="mini-list">${f.recent.map((x) => `<a class="it" href="#clients/${Number(x.id)}" style="text-decoration:none;color:var(--ink)"><b>${h(x.name || 'Website inquiry')}</b>${x.city ? ` · ${h(x.city)}` : ''}<span class="muted" style="margin-left:auto">${h(fmtDT ? fmtDT(x.created_at) : x.created_at)}</span></a>`).join('')}</div>` : '<p class="muted">No website requests in this range.</p>'}</div>`;
}

function zoneBlock(d, ctx) {
  const { h } = ctx;
  const z = d.zone || {};
  if (!z.ok) {
    if (!d.configured) return '';
    const msg = z.needs_permission ? 'Add <b>Zone · Analytics · Read</b> for ' + h(d.site) + ' to the analytics key to see raw request totals here.' : h(z.error || 'Unavailable right now.');
    return `<div class="card tr-card tr-zone"><h2>All requests (incl. bots)</h2><p class="muted">${msg}</p></div>`;
  }
  const t = z.totals;
  const bots = z.ip_classes.filter((c) => c.type !== 'clean' && c.type !== 'unknown' && c.type !== 'noRecord').reduce((s, c) => s + c.requests, 0);
  return `<div class="card tr-card tr-zone"><h2>All requests (incl. bots)</h2>
    <p class="muted tr-sub">Every hit Cloudflare served for ${h(d.site)}, including images, crawlers and bots. These are requests, not people, so they run much higher than visits. Grouped by ${h(z.granularity)}.</p>
    <div class="tr-mini"><div><b>${fmtN(t.requests)}</b><span>Requests</span></div><div><b>${fmtN(t.page_views)}</b><span>HTML page loads</span></div><div><b>${fmtN(t.uniques_sum)}</b><span>Unique IPs${z.series.length > 1 ? ' (sum of each ' + (z.granularity.startsWith('hour') ? 'hour' : 'day') + ')' : ''}</span></div><div><b>${fmtN(bots)}</b><span>Known crawler / bot requests</span></div></div>
    ${listCard(h, 'Requests by country', '', z.countries.slice(0, 10), { label: (x) => countryName(x.code), value: (x) => x.requests, valueName: 'Requests' }).replace('class="card tr-card"', 'class="tr-inner"')}
  </div>`;
}

export async function viewTraffic(v, ctx) {
  const { api, $$, toast } = ctx;
  const my = ++gen;
  const load = async (fresh) => {
    const d = await api('/api/traffic?range=' + encodeURIComponent(selectedRange) + (fresh ? '&fresh=1' : ''));
    if (my !== gen || !String(location.hash).startsWith('#traffic')) return;
    v.innerHTML = trafficHtml(d, ctx) + `<p class="muted tr-foot">Updated ${new Date(d.generated_at).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' })} CT${d.cached ? ' (cached up to 5 min)' : ''} · <a href="#traffic" id="trRefresh">Refresh</a></p>`;
    $$('#trRange button', v).forEach((b) => (b.onclick = async () => { selectedRange = b.dataset.range; v.querySelector('#trRange').style.opacity = '.6'; try { await load(false); } catch (e) { toast(e.message); } }));
    bindChartTips(v);
    const rf = v.querySelector('#trRefresh'); if (rf) rf.onclick = async (e) => { e.preventDefault(); try { await load(true); } catch (er) { toast(er.message); } };
  };
  await load(false);
}
