/** Email the owner when a website inquiry is saved. A send failure must never block the save.
 * Config (all optional vars): LEAD_ALERT_EMAIL, LEAD_ALERT_FROM, APP_ORIGIN, SITE_DOMAIN, APP_TITLE. */
const DEFAULT_TO = 'owner@example.com';
const DEFAULT_FROM = 'website@example.com';
const DEFAULT_APP_ORIGIN = 'https://pipeline.example.com';
const DEFAULT_SITE_DOMAIN = 'example.com';
const DEFAULT_COMPANY = 'Acme Painting';

const appOrigin = (env) => String((env && env.APP_ORIGIN) || DEFAULT_APP_ORIGIN).replace(/\/+$/, '');

export function headerSafe(value) {
  return String(value ?? '').replace(/[\r\n\u0000]+/g, ' ').trim();
}

export function clientPipelineUrl(id, env = {}) {
  return `${appOrigin(env)}/#clients/${Number(id) || ''}`;
}

export function buildLeadAlert(lead = {}, env = {}) {
  const to = headerSafe(env.LEAD_ALERT_EMAIL || DEFAULT_TO) || DEFAULT_TO;
  const fromEmail = headerSafe(env.LEAD_ALERT_FROM || DEFAULT_FROM) || DEFAULT_FROM;
  const name = headerSafe(lead.name) || 'New website inquiry';
  const city = headerSafe(lead.city);
  const subject = `New website inquiry: ${name}${city ? ' (' + city + ')' : ''}`;
  const company = headerSafe(env.APP_TITLE) || DEFAULT_COMPANY;
  const siteDomain = headerSafe(env.SITE_DOMAIN) || DEFAULT_SITE_DOMAIN;
  const link = lead.id ? clientPipelineUrl(lead.id, env) : appOrigin(env);
  const lines = [
    `A new estimate request was submitted on ${siteDomain} and saved as a Potential Client.`,
    '',
    `Name: ${name}`,
    `Phone: ${headerSafe(lead.phone) || '—'}`,
    `Email: ${headerSafe(lead.email) || '—'}`,
    `Service requested: ${headerSafe(lead.services) || 'Not specified'}`,
    `Timeline: ${headerSafe(lead.timeline) || 'Not specified'}`,
    `City / town: ${city || '—'}`,
    `Address: ${headerSafe(lead.address) || '—'}`,
    '',
    'Message:',
    headerSafe(lead.details) || '(no details)',
    '',
    `Open in the pipeline: ${link}`,
    '',
    `This is an automatic alert from the ${company} website form. It is not a bulk or marketing message.`,
  ];
  const text = lines.join('\n');
  const htmlEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const html = `<p>A new estimate request was submitted on ${htmlEsc(siteDomain)} and saved as a Potential Client.</p>
<p><b>Name:</b> ${htmlEsc(name)}<br>
<b>Phone:</b> ${htmlEsc(lead.phone) || '—'}<br>
<b>Email:</b> ${htmlEsc(lead.email) || '—'}<br>
<b>Service requested:</b> ${htmlEsc(lead.services) || 'Not specified'}<br>
<b>Timeline:</b> ${htmlEsc(lead.timeline) || 'Not specified'}<br>
<b>City / town:</b> ${htmlEsc(city) || '—'}<br>
<b>Address:</b> ${htmlEsc(lead.address) || '—'}</p>
<p><b>Message:</b><br>${htmlEsc(lead.details || '(no details)').replace(/\n/g, '<br>')}</p>
<p><a href="${htmlEsc(link)}">Open this contact in the pipeline</a></p>
<p>This is an automatic alert from the ${htmlEsc(company)} website form. It is not a bulk or marketing message.</p>`;
  const from = { name: company, email: fromEmail };
  return {
    to,
    from,
    replyTo: headerSafe(lead.email) || undefined,
    subject,
    text,
    html,
  };
}

function rawMime(alert) {
  const fromAddr = alert.from.email || alert.from;
  const fromName = alert.from.name ? `"${headerSafe(alert.from.name).replace(/"/g, '')}" ` : '';
  const parts = [
    `From: ${fromName}<${fromAddr}>`,
    `To: <${alert.to}>`,
    alert.replyTo ? `Reply-To: <${headerSafe(alert.replyTo)}>` : null,
    `Subject: ${headerSafe(alert.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    alert.text,
  ];
  return parts.filter((l) => l != null).join('\r\n');
}

export async function notifyWebsiteLead(env, lead) {
  try {
    if (!env || !env.EMAIL || typeof env.EMAIL.send !== 'function') return { sent: false, skipped: true };
    const alert = buildLeadAlert(lead, env);
    try {
      await env.EMAIL.send(alert);
      return { sent: true };
    } catch (first) {
      try {
        const { EmailMessage } = await import('cloudflare:email');
        const fromAddr = alert.from.email;
        await env.EMAIL.send(new EmailMessage(fromAddr, alert.to, rawMime(alert)));
        return { sent: true };
      } catch {
        throw first;
      }
    }
  } catch (err) {
    const code = err && err.code;
    const message = err && err.message ? String(err.message) : String(err);
    console.error('Website lead alert failed', code || '', message);
    return { sent: false, error: message, code: code || null };
  }
}
