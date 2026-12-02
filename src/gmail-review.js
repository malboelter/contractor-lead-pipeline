// Import reviewed Gmail evidence into D1. Nothing here sends or drafts mail.
import { json, bad, body, str } from './util.js';
import { logPartnerEvent } from './partners.js';
import { MESSAGE_PURPOSES, normalizeGmailReview } from '../public/gmail-review.js';

function sqlQuote(value) {
  if (value == null) return 'NULL';
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function logText(message) {
  const dir = message.direction === 'in' ? 'Mailbox, received' : 'Mailbox, outgoing';
  const kind = MESSAGE_PURPOSES[message.purpose] || 'mailbox note';
  return `${dir} (${kind}): ${[message.subject, message.summary].filter(Boolean).join('. ')}`.slice(0, 500);
}

function messageSql(message) {
  const q = (v) => sqlQuote(v);
  const email = q(message.email);
  const mid = q(message.message_id);
  const body = q(logText(message));
  const occurred = q(message.occurred_at);
  const cols = `${q(message.message_id)}, ${q(message.thread_id)}, ${q(message.thread_url)}, ${email},`;
  return [
    `INSERT INTO gmail_messages (message_id, thread_id, thread_url, email, contact_kind, contact_id, direction, subject, summary, occurred_at)
SELECT ${cols} 'client', c.id, ${q(message.direction)}, ${q(message.subject)}, ${q(message.summary)}, ${occurred}
FROM clients c
WHERE lower(trim(c.email)) = ${email}
  AND (SELECT COUNT(*) FROM clients WHERE lower(trim(email)) = ${email}) = 1
  AND NOT EXISTS (SELECT 1 FROM gmail_messages WHERE message_id = ${mid})`,
    `INSERT INTO gmail_messages (message_id, thread_id, thread_url, email, contact_kind, contact_id, direction, subject, summary, occurred_at)
SELECT ${cols} 'partner', p.id, ${q(message.direction)}, ${q(message.subject)}, ${q(message.summary)}, ${occurred}
FROM partners p
WHERE lower(trim(p.email)) = ${email}
  AND (SELECT COUNT(*) FROM partners WHERE lower(trim(email)) = ${email}) = 1
  AND NOT EXISTS (SELECT 1 FROM gmail_messages WHERE message_id = ${mid})`,
    `INSERT OR IGNORE INTO client_events (client_id, kind, key, body, created_at)
SELECT contact_id, 'email', ${q('gmail:' + message.message_id)}, ${body}, occurred_at
FROM gmail_messages WHERE message_id = ${mid} AND contact_kind = 'client'`,
    `INSERT OR IGNORE INTO partner_events (partner_id, kind, body, source, external_id, occurred_at)
SELECT contact_id, 'email', ${body}, 'inbox', ${mid}, occurred_at
FROM gmail_messages WHERE message_id = ${mid} AND contact_kind = 'partner'`,
    message.direction === 'out'
      ? `UPDATE partners SET last_connected_at = (SELECT max(occurred_at) FROM partner_events WHERE partner_id = partners.id AND kind IN ('call','text','email','meeting','other')), updated_at = datetime('now')
WHERE id = (SELECT contact_id FROM gmail_messages WHERE message_id = ${mid} AND contact_kind = 'partner' AND direction = 'out')`
      : null,
  ].filter(Boolean);
}

function suggestionSql(item) {
  const email = sqlQuote(item.email);
  return `INSERT INTO gmail_suggestions (email, display_name, role, partner_type, evidence, thread_url, message_id, occurred_at)
SELECT ${email}, ${sqlQuote(item.display_name)}, ${sqlQuote(item.role)}, ${sqlQuote(item.partner_type)}, ${sqlQuote(item.evidence)}, ${sqlQuote(item.thread_url)}, ${sqlQuote(item.message_id)}, ${sqlQuote(item.occurred_at)}
WHERE NOT EXISTS (SELECT 1 FROM clients WHERE lower(trim(email)) = ${email})
  AND NOT EXISTS (SELECT 1 FROM partners WHERE lower(trim(email)) = ${email})
ON CONFLICT(email) DO UPDATE SET
  evidence = excluded.evidence,
  thread_url = excluded.thread_url,
  message_id = excluded.message_id,
  occurred_at = excluded.occurred_at,
  last_seen_at = datetime('now'),
  updated_at = datetime('now')`;
}

export function gmailReviewToSql(review) {
  return [...review.messages.flatMap(messageSql), ...review.suggestions.map(suggestionSql)];
}

export async function gmailReady(db) {
  const row = await db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'gmail_suggestions'`).first();
  return !!row;
}

export async function importGmailReview(db, payload) {
  const parsed = normalizeGmailReview(payload);
  if (!parsed.ok) return parsed;
  if (parsed.empty) return { ok: true, empty: true, imported: false, messages: 0, logged: 0, suggestions: 0, scan: parsed.scan };
  if (!(await gmailReady(db))) return { ok: false, error: 'Apply schema/migrations/012_gmail_review.sql first.' };
  for (const stmt of gmailReviewToSql(parsed)) await db.prepare(stmt).run();
  const ids = parsed.messages.map((m) => m.message_id);
  let logged = 0;
  if (ids.length) {
    const found = await db.prepare(`SELECT COUNT(*) AS n FROM gmail_messages WHERE message_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).first();
    logged = Number(found && found.n) || 0;
  }
  return { ok: true, messages: parsed.messages.length, logged, suggestions: parsed.suggestions.length };
}

function publicSuggestion(row) {
  return {
    id: row.id, email: row.email, display_name: row.display_name, role: row.role, partner_type: row.partner_type,
    evidence: row.evidence, thread_url: row.thread_url, occurred_at: row.occurred_at, status: row.status, note: row.note,
    accepted_id: row.accepted_id, first_seen_at: row.first_seen_at,
  };
}

export async function gmailReviewApi(request, env, url, path) {
  const db = env.DB;
  if (!(await gmailReady(db))) return bad('Gmail review is not set up yet. Apply schema/migrations/012_gmail_review.sql, then reload.', 503);
  const m = request.method;
  if (path === '/api/gmail-review' && m === 'GET') {
    const [suggestions, messages, counts] = await Promise.all([
      db.prepare(`SELECT * FROM gmail_suggestions ORDER BY last_seen_at DESC, id DESC LIMIT 200`).all(),
      db.prepare(`SELECT m.*, CASE WHEN m.contact_kind = 'client' THEN (SELECT name FROM clients WHERE id = m.contact_id) ELSE (SELECT name FROM partners WHERE id = m.contact_id) END AS contact_name
        FROM gmail_messages m ORDER BY occurred_at DESC, id DESC LIMIT 100`).all(),
      db.prepare(`SELECT status, COUNT(*) AS n FROM gmail_suggestions GROUP BY status`).all(),
    ]);
    const tally = { new: 0, accepted: 0, passed: 0 };
    for (const row of counts.results) if (tally[row.status] != null) tally[row.status] = Number(row.n) || 0;
    return json({
      suggestions: suggestions.results.map(publicSuggestion),
      messages: messages.results.map((row) => ({ id: row.id, email: row.email, contact_kind: row.contact_kind, contact_id: row.contact_id, contact_name: row.contact_name, direction: row.direction, subject: row.subject, summary: row.summary, thread_url: row.thread_url, occurred_at: row.occurred_at })),
      counts: tally,
    });
  }
  const one = path.match(/^\/api\/gmail-suggestions\/(\d+)\/(status|note)$/);
  if (!one) return bad('Not found', 404);
  const id = Number(one[1]);
  const row = await db.prepare('SELECT * FROM gmail_suggestions WHERE id = ?').bind(id).first();
  if (!row) return bad('Suggestion not found', 404);
  if (one[2] === 'note' && m === 'PUT') {
    const note = str((await body(request)).note, 500);
    await db.prepare(`UPDATE gmail_suggestions SET note = ?, updated_at = datetime('now') WHERE id = ?`).bind(note, id).run();
    return json({ suggestion: publicSuggestion(await db.prepare('SELECT * FROM gmail_suggestions WHERE id = ?').bind(id).first()) });
  }
  if (one[2] === 'status' && m === 'POST') {
    const status = String((await body(request)).status || '');
    if (!['new', 'accepted', 'passed'].includes(status)) return bad('Status must be new, accepted, or passed.');
    let acceptedId = row.accepted_id;
    if (status === 'accepted' && !acceptedId) {
      const existingClient = await db.prepare(`SELECT id FROM clients WHERE lower(trim(email)) = ?`).bind(row.email).first();
      const existingPartner = await db.prepare(`SELECT id FROM partners WHERE lower(trim(email)) = ?`).bind(row.email).first();
      if (row.role === 'client') {
        if (existingClient) acceptedId = existingClient.id;
        else {
          const res = await db.prepare(`INSERT INTO clients (name, email, source, stage, notes) VALUES (?, ?, 'Gmail review', 'potential', ?)`).bind(row.display_name, row.email, 'Added from a Gmail suggestion. No message was sent.').run();
          acceptedId = res.meta.last_row_id;
          await db.prepare(`INSERT INTO client_events (client_id, kind, body) VALUES (?, 'system', ?)`).bind(acceptedId, 'Added from a Gmail suggestion as Potential Clients. No message was sent.').run();
        }
      } else if (existingPartner) acceptedId = existingPartner.id;
      else {
        const res = await db.prepare(`INSERT INTO partners (name, email, type) VALUES (?, ?, ?)`).bind(row.display_name, row.email, row.partner_type || 'other').run();
        acceptedId = res.meta.last_row_id;
        await logPartnerEvent(db, acceptedId, 'system', 'Added from a Gmail suggestion. No message was sent.');
      }
    }
    await db.prepare(`UPDATE gmail_suggestions SET status = ?, accepted_id = ?, updated_at = datetime('now') WHERE id = ?`).bind(status, acceptedId, id).run();
    return json({ suggestion: publicSuggestion(await db.prepare('SELECT * FROM gmail_suggestions WHERE id = ?').bind(id).first()) });
  }
  return bad('Not found', 404);
}
