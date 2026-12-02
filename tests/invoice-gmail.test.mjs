import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectGmailPlatform, gmailAndroidAppUrl, gmailComposeLinks, gmailIosAppUrl, gmailWebUrl,
} from '../public/gmail-compose.js';
import { buildInvoiceEmail } from '../src/invoice-email.js';

const fields = {
  to: "josé.o'brien@example.com",
  subject: 'Invoice #1 & "trim"',
  body: 'Line 1\nLine 2; done? Cost is 100%.',
};

test('desktop compose stays on Gmail web and does not attach or send', () => {
  const links = gmailComposeLinks(fields, 'desktop');
  assert.equal(links.platform, 'desktop');
  assert.equal(links.primary, 'web');
  assert.equal(links.app_url, null);
  assert.equal(links.app_install_detected, false);
  assert.equal(links.attaches_pdf, false);
  assert.equal(links.sends_email, false);
  const web = new URL(links.web_url);
  assert.equal(web.origin + web.pathname, 'https://mail.google.com/mail/');
  assert.equal(web.searchParams.get('view'), 'cm');
  assert.equal(web.searchParams.get('to'), fields.to);
  assert.equal(web.searchParams.get('su'), fields.subject);
  assert.equal(web.searchParams.get('body'), fields.body);
  assert.equal(detectGmailPlatform('Mozilla/5.0 Macintosh', { maxTouchPoints: 0 }), 'desktop');
});

test('iPhone and iPad use the Gmail app scheme with an explicit web link', () => {
  assert.equal(detectGmailPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), 'ios');
  assert.equal(detectGmailPlatform('Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X)'), 'ios');
  assert.equal(detectGmailPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/17.0 Safari', { maxTouchPoints: 5 }), 'ios');
  const links = gmailComposeLinks(fields, 'ios');
  assert.equal(links.primary, 'app');
  assert.equal(links.app_install_detected, false);
  assert.match(links.app_url, /^googlegmail:\/\/co\?/);
  const app = new URL(links.app_url);
  assert.equal(app.searchParams.get('to'), fields.to);
  assert.equal(app.searchParams.get('subject'), fields.subject);
  assert.equal(app.searchParams.get('body'), fields.body);
  assert.equal(links.web_url, gmailWebUrl(fields));
  assert.equal(links.app_url, gmailIosAppUrl(fields));
  assert.doesNotMatch(links.app_url, /javascript:|setTimeout|attached=true/i);
});

test('Android intent targets the Gmail package and encodes a web fallback', () => {
  assert.equal(detectGmailPlatform('Mozilla/5.0 (Linux; Android 14; Pixel) Chrome/120.0.0.0'), 'android');
  const links = gmailComposeLinks(fields, 'android');
  const intent = links.app_url;
  assert.equal(intent, gmailAndroidAppUrl({ ...fields, webUrl: links.web_url }));
  assert.match(intent, /^intent:/);
  assert.doesNotMatch(intent, /^intent:\/\//);
  assert.match(intent, /scheme=mailto/);
  assert.match(intent, /action=android\.intent\.action\.SENDTO/);
  assert.match(intent, /package=com\.google\.android\.gm/);
  assert.equal(intent.indexOf('#Intent'), intent.lastIndexOf('#Intent'));
  const fallback = decodeURIComponent(intent.split('S.browser_fallback_url=')[1].replace(/;end$/, ''));
  const web = new URL(fallback);
  assert.equal(web.searchParams.get('to'), fields.to);
  assert.equal(web.searchParams.get('su'), fields.subject);
  assert.equal(web.searchParams.get('body'), fields.body);
  assert.equal(links.app_install_detected, false);
  assert.equal(links.attaches_pdf, false);
  assert.equal(links.sends_email, false);
});

test('prepare-email still reports the web compose URL and manual attachment', () => {
  const email = buildInvoiceEmail({
    number: 'INV-1001',
    customer_name: 'José Quinn',
    customer_email: fields.to,
    balance_cents: 8000,
    due_date: '2026-11-15',
    biz_name: 'Acme Painting',
    biz_owner: 'Alex Owner',
    biz_phone: '(555) 555-0100',
    biz_email: 'owner@example.com',
  });
  assert.equal(email.sends_email, false);
  assert.equal(email.attaches_pdf, false);
  assert.equal(email.app_install_detected, false);
  assert.match(email.gmail_url, /^https:\/\/mail\.google\.com\/mail\/\?view=cm/);
  assert.match(email.body, /not attached/i);
  assert.match(email.links.ios_app_url, /^googlegmail:\/\/co\?/);
  assert.match(email.links.android_app_url, /package=com\.google\.android\.gm/);
  assert.equal(email.links.web_url, email.gmail_url);
});
