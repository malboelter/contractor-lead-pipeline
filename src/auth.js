/**
 * Dashboard sign-in: Google (OpenID Connect, auth-code + PKCE), restricted to ALLOWED_EMAILS.
 * Pattern: OAuth + PKCE + HMAC-signed session cookie, hard email allowlist.
 *
 * Config:
 *   vars:    AUTH_ENABLED ("true" turns sign-in on; anything else = open, as before)
 *            ALLOWED_EMAILS (comma-separated, e.g. "owner@example.com")
 *   secrets: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SESSION_SECRET
 * Fails closed: AUTH_ENABLED=true with any secret missing shows "Sign-in not configured yet" and no data.
 * Redirect URI to register in Google Cloud: https://<host>/auth/google/callback
 */
const SESSION_COOKIE = '__Host-clp_session';
const STATE_COOKIE = '__Host-clp_oauth';
const SESSION_DAYS = 14;
const enc = new TextEncoder();

export const authEnabled = (env) => String(env.AUTH_ENABLED || '').toLowerCase() === 'true';
const configured = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.SESSION_SECRET && String(env.SESSION_SECRET).length >= 32);
export const allowedEmails = (env) => String(env.ALLOWED_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const isAllowed = (env, email) => !!email && allowedEmails(env).includes(String(email).toLowerCase());

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlBytes = (s) => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };
const b64urlJson = (o) => b64url(enc.encode(JSON.stringify(o)));
const jsonB64url = (s) => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));
const rand = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
function safeEq(a, b) { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
async function sign(env, purpose, obj) { const p = b64urlJson(obj); return p + '.' + await hmac(env.SESSION_SECRET, purpose + '.' + p); }
async function unsign(env, purpose, tok) {
  if (!tok || !String(tok).includes('.')) return null;
  const [p, s] = String(tok).split('.');
  if (!safeEq(s, await hmac(env.SESSION_SECRET, purpose + '.' + p))) return null;
  try { const o = jsonB64url(p); return o && o.exp > Date.now() ? o : null; } catch { return null; }
}
function cookies(request) {
  const out = {};
  for (const part of String(request.headers.get('cookie') || '').split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}
const cookie = (name, val, maxAge) => `${name}=${encodeURIComponent(val)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

/** Paths that must work without signing in (client estimate links, website lead intake, webhooks, calendar feed). */
export function isPublicPath(path) {
  return path.startsWith('/e/') || path.startsWith('/api/public/') || path.startsWith('/auth/') || path.startsWith('/ics/') ||
    path === '/api/stripe/webhook' || path === '/estimate' || path === '/estimate.html' || path.startsWith('/estimate.js') ||
    path === '/calc.js' || path.startsWith('/brand/') || path.startsWith('/fonts/') || path === '/favicon.ico' || path === '/manifest.webmanifest' || path === '/robots.txt';
}

/** Current user, or null. With AUTH_ENABLED off this keeps the old open behavior. */
export async function getUser(request, env) {
  if (!authEnabled(env)) return { email: 'owner', name: 'Owner', role: 'admin', auth: false };
  if (!configured(env)) return null;
  const s = await unsign(env, 'session', cookies(request)[SESSION_COOKIE]);
  if (!s || !isAllowed(env, s.email)) return null; // removing an email from ALLOWED_EMAILS revokes it on the next request
  return { email: s.email, name: s.name || s.email, role: 'admin', auth: true };
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function page(title, msg, { button = false, status = 200, headers = {}, app = 'Acme Painting' } = {}) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · ${esc(app)}</title>
<link rel="icon" href="/favicon.ico"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F3F0EC;font:16px/1.5 Inter,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0D2430}
.c{background:#fff;max-width:400px;width:calc(100% - 40px);padding:36px 30px;border-radius:18px;box-shadow:0 30px 60px -40px rgba(30,58,95,.5);text-align:center}img{width:190px;height:auto;margin:0 auto 14px;display:block}h1{font:600 21px/1.3 inherit;margin:0 0 8px}p{color:#5E6B70;margin:0 0 22px}
a.g{display:inline-flex;align-items:center;gap:10px;padding:12px 20px;border-radius:999px;border:1px solid #DDD6CD;color:#0D2430;text-decoration:none;font-weight:600}a.g:hover{background:#F3F0EC}svg{width:18px;height:18px}</style></head>
<body><main class="c"><img src="/brand/logo-full-600.png" alt="${esc(app)}"><h1>${esc(title)}</h1><p>${esc(msg)}</p>${button ? `<a class="g" href="/auth/google/start"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>Sign in with Google</a>` : ''}</main></body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', ...headers } });
}

/** Gate for non-public requests when sign-in is on. Returns a Response to send, or null to continue. */
export async function gate(request, env, url, user) {
  if (user) {
    // Extra CSRF check on top of SameSite=Lax: state-changing API calls must come from this origin.
    if (url.pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      const o = request.headers.get('origin');
      if (o && o !== url.origin) return new Response(JSON.stringify({ error: 'Bad origin' }), { status: 403, headers: { 'content-type': 'application/json' } });
    }
    return null;
  }
  if (url.pathname.startsWith('/api/')) return new Response(JSON.stringify({ error: 'Sign in required', signin: '/auth/login' }), { status: 401, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (!configured(env)) return page('Sign-in not configured yet', 'The dashboard is locked until Google sign-in is set up.', { status: 503, app: env.APP_TITLE || undefined });
  return Response.redirect(new URL('/auth/login', url).toString(), 302);
}

let JWKS = null, JWKS_AT = 0;
async function googleKey(kid) {
  if (!JWKS || Date.now() - JWKS_AT > 3600e3 || !JWKS.keys.some((k) => k.kid === kid)) {
    const r = await fetch('https://www.googleapis.com/oauth2/v3/certs'); if (!r.ok) throw new Error('jwks ' + r.status);
    JWKS = await r.json(); JWKS_AT = Date.now();
  }
  const jwk = JWKS.keys.find((k) => k.kid === kid); if (!jwk) throw new Error('unknown key');
  return crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
}
async function verifyIdToken(env, idt, nonce) {
  const [h, p, s] = String(idt).split('.'); if (!s) throw new Error('bad token');
  const head = jsonB64url(h); if (head.alg !== 'RS256') throw new Error('alg');
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', await googleKey(head.kid), b64urlBytes(s), enc.encode(h + '.' + p));
  if (!ok) throw new Error('signature');
  const c = jsonB64url(p), now = Date.now() / 1000;
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(c.iss)) throw new Error('iss');
  if (c.aud !== env.GOOGLE_CLIENT_ID) throw new Error('aud');
  if (!(c.exp > now - 60) || (c.iat && c.iat > now + 300)) throw new Error('exp');
  if (c.nonce !== nonce) throw new Error('nonce');
  return c;
}

/** /auth/* routes. */
export async function authRoutes(request, env, url) {
  const path = url.pathname;
  if (path === '/auth/logout') return new Response(null, { status: 302, headers: { location: '/auth/login', 'set-cookie': cookie(SESSION_COOKIE, '', 0) } });
  if (!authEnabled(env)) return Response.redirect(new URL('/', url).toString(), 302);
  if (!configured(env)) return page('Sign-in not configured yet', 'The dashboard is locked until Google sign-in is set up.', { status: 503, app: env.APP_TITLE || undefined });
  if (path === '/auth/login') {
    if (await getUser(request, env)) return Response.redirect(new URL('/', url).toString(), 302);
    const err = url.searchParams.get('error');
    const app = env.APP_TITLE || 'Acme Painting';
    return page(`${app} dashboard`, err ? `Sign-in failed: ${err}` : `Sign in with your ${app} Google account.`, { button: true, app });
  }
  if (path === '/auth/google/start') {
    const state = rand(), nonce = rand(), verifier = rand(48);
    const challenge = b64url(await crypto.subtle.digest('SHA-256', enc.encode(verifier)));
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    u.search = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: new URL('/auth/google/callback', url).toString(), response_type: 'code', scope: 'openid email profile',
      state, nonce, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account', ...(allowedEmails(env).length === 1 ? { login_hint: allowedEmails(env)[0] } : {}) }).toString();
    const st = await sign(env, 'oauth', { state, nonce, verifier, exp: Date.now() + 600e3 });
    return new Response(null, { status: 302, headers: { location: u.toString(), 'set-cookie': cookie(STATE_COOKIE, st, 600), 'cache-control': 'no-store' } });
  }
  if (path === '/auth/google/callback') {
    const fail = (m) => new Response(null, { status: 302, headers: { location: '/auth/login?error=' + encodeURIComponent(m), 'set-cookie': cookie(STATE_COOKIE, '', 0) } });
    const st = await unsign(env, 'oauth', cookies(request)[STATE_COOKIE]);
    if (!st || !safeEq(String(url.searchParams.get('state') || ''), st.state)) return fail('the sign-in link expired, please try again');
    if (url.searchParams.get('error')) return fail('Google sign-in was cancelled');
    const tr = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code: url.searchParams.get('code') || '', client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: new URL('/auth/google/callback', url).toString(), grant_type: 'authorization_code', code_verifier: st.verifier }) });
    const tj = await tr.json().catch(() => ({}));
    if (!tr.ok || !tj.id_token) { console.log('google token error', tr.status, tj.error); return fail('Google did not accept the sign-in'); }
    let c; try { c = await verifyIdToken(env, tj.id_token, st.nonce); } catch (e) { console.log('id_token invalid', e.message); return fail('could not verify the Google account'); }
    const email = String(c.email || '').toLowerCase();
    if (c.email_verified !== true && c.email_verified !== 'true') return fail('that Google email is not verified');
    if (!isAllowed(env, email)) { console.log('auth denied', email); return fail(`${email} is not allowed to use this dashboard`); }
    const sess = await sign(env, 'session', { email, name: c.name || '', exp: Date.now() + SESSION_DAYS * 864e5 });
    const h = new Headers({ location: '/', 'cache-control': 'no-store' });
    h.append('set-cookie', cookie(SESSION_COOKIE, sess, SESSION_DAYS * 86400)); h.append('set-cookie', cookie(STATE_COOKIE, '', 0));
    return new Response(null, { status: 302, headers: h });
  }
  return new Response('Not found', { status: 404 });
}
