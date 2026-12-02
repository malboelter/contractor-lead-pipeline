import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function openTestDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(join(root, 'schema/schema.sql'), 'utf8'));
  const dir = join(root, 'schema/migrations');
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(join(dir, name), 'utf8'));
  }
  return wrap(db);
}

function statement(db, sql) {
  let args = [];
  const api = {
    bind(...a) { args = a; return api; },
    async all() {
      return { results: db.prepare(sql).all(...args).map((r) => ({ ...r })) };
    },
    async first() {
      const row = db.prepare(sql).get(...args);
      return row ? { ...row } : null;
    },
    async run() {
      const info = db.prepare(sql).run(...args);
      return { success: true, meta: { last_row_id: Number(info.lastInsertRowid || 0), changes: Number(info.changes || 0) } };
    },
  };
  return api;
}

export function wrap(db) {
  return {
    prepare(sql) { return statement(db, sql); },
    async batch(stmts) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        try { db.exec('ROLLBACK'); } catch { /* already closed */ }
        throw e;
      }
    },
  };
}

export function sampleInvoice(over = {}) {
  return {
    customer_name: 'Riley Quinn',
    customer_email: 'riley.quinn@example.com',
    customer_phone: '(555) 010-0199',
    job_address: '1 Test Lane',
    job_city: 'Exampletown',
    issue_date: '2026-11-01',
    due_date: '2026-11-15',
    items: [{ description: 'Paint living room walls', quantity: '2', rate: '40.00' }],
    tax: '0',
    discount: '0',
    paid: '0',
    notes: 'Fake fixture note. No tax advice.',
    ...over,
  };
}
