// Gmail compose links only. Nothing here sends mail or attaches a file.
// A website cannot detect whether the Gmail app is installed.

export function gmailWebUrl({ to = '', subject = '', body = '' } = {}) {
  return 'https://mail.google.com/mail/?view=cm&fs=1'
    + '&to=' + encodeURIComponent(to)
    + '&su=' + encodeURIComponent(subject)
    + '&body=' + encodeURIComponent(body);
}

/** iPhone and iPad Gmail app compose scheme. Direct navigation only; no timed web fallback. */
export function gmailIosAppUrl({ to = '', subject = '', body = '' } = {}) {
  return 'googlegmail://co'
    + '?to=' + encodeURIComponent(to)
    + '&subject=' + encodeURIComponent(subject)
    + '&body=' + encodeURIComponent(body);
}

/**
 * Android Chrome intent. Chrome opens com.google.android.gm when that package resolves,
 * otherwise it opens browser_fallback_url. The fallback is not a second scripted navigation.
 * Opaque mailto (no "//") so the address is not parsed as a URL user/host pair.
 */
export function gmailAndroidAppUrl({ to = '', subject = '', body = '', webUrl } = {}) {
  const fallback = webUrl || gmailWebUrl({ to, subject, body });
  const ssp = encodeURIComponent(to)
    + '?subject=' + encodeURIComponent(subject)
    + '&body=' + encodeURIComponent(body);
  return 'intent:' + ssp
    + '#Intent;scheme=mailto;action=android.intent.action.SENDTO;package=com.google.android.gm'
    + ';S.browser_fallback_url=' + encodeURIComponent(fallback)
    + ';end';
}

export function detectGmailPlatform(ua, { maxTouchPoints = 0 } = {}) {
  const s = String(ua || '');
  if (/iPad|iPhone|iPod/i.test(s)) return 'ios';
  if (/Macintosh/i.test(s) && Number(maxTouchPoints) > 1) return 'ios';
  if (/Android/i.test(s)) return 'android';
  return 'desktop';
}

export function gmailComposeLinks(fields = {}, platform = 'desktop') {
  const web_url = gmailWebUrl(fields);
  const ios_app_url = gmailIosAppUrl(fields);
  const android_app_url = gmailAndroidAppUrl({ ...fields, webUrl: web_url });
  const app_url = platform === 'ios' ? ios_app_url : platform === 'android' ? android_app_url : null;
  return {
    platform,
    web_url,
    app_url,
    ios_app_url,
    android_app_url,
    primary: app_url ? 'app' : 'web',
    app_install_detected: false,
    attaches_pdf: false,
    sends_email: false,
  };
}
