// Copies of everything that matters, outside the main database: every night into a second database (BACKUP_DATABASE_URL), and on
// demand as a file from console → System. Restoring is done by server/restore.ts and described in docs/RECOVERY.md.
import pg from 'pg';
import { gzipSync } from 'node:zlib';
import { kv, pool } from './core';
import { alertOrganisers, logEvent } from './events';

/** In an order that satisfies the links between them, so a restore can insert them one after the other. */
export const TABLES = ['hk_settings', 'hk_admins', 'hk_meta', 'hk_users', 'hk_registrations', 'hk_members', 'hk_files', 'hk_payments', 'hk_passes', 'hk_checkins', 'hk_jobs',
  'hk_scores', 'hk_stays', 'hk_buses', 'hk_reg_history', 'hk_announcements', 'hk_email_log', 'hk_audit'] as const;
const url = process.env.BACKUP_DATABASE_URL || '';
export const backupReady = () => !!url;
const KEEP = 14;

/** Every table as JSON, all from the same moment. Receipts are left out (they are copied separately, once each), and so are the bodies of sent emails. */
export async function snapshot(): Promise<{ data: Buffer; rows: Record<string, number> }> {
  const c = await pool.connect();
  try {
    await c.query('begin isolation level repeatable read read only');
    const out: Record<string, unknown[]> = {};
    for (const t of TABLES) {
      const pick = t === 'hk_files' ? `to_jsonb(x) - 'bytes'` : t === 'hk_email_log' ? `case when status in ('pending', 'processing', 'failed') then to_jsonb(x) else to_jsonb(x) - 'html' - 'body_text' end` : 'to_jsonb(x)';
      out[t] = (await c.query(`select ${pick} as row from ${t} x`)).rows.map((r) => r.row);
    }
    await c.query('commit');
    return { data: gzipSync(JSON.stringify({ version: 1, at: new Date().toISOString(), tables: out })), rows: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])) };
  } catch (err) { await c.query('rollback').catch(() => {}); throw err; } finally { c.release(); }
}

const connect = async () => {
  const b = new pg.Client({ connectionString: url, ssl: /sslmode=require|neon\.tech/.test(url) ? { rejectUnauthorized: true } : undefined, connectionTimeoutMillis: 15_000, query_timeout: 120_000 });
  b.on('error', () => {});
  await b.connect();
  await b.query(`create table if not exists hk_backup_runs (id bigserial primary key, at timestamptz not null default now(), rows jsonb not null, data bytea not null);
    create table if not exists hk_backup_files (id uuid primary key, bytes bytea not null)`);
  return b;
};

let busy: Promise<{ rows: Record<string, number>; files: number; kb: number }> | null = null;
export function runBackup() {
  if (!url) return Promise.reject(new Error('BACKUP_DATABASE_URL is not set'));
  busy ||= (async () => {
    const b = await connect();
    try {
      const { data, rows } = await snapshot();
      // Receipts never change, so only the new ones are copied, one at a time to keep memory low.
      const have = new Set((await b.query('select id from hk_backup_files')).rows.map((r) => r.id));
      const ids = (await pool.query('select id from hk_files')).rows.map((r) => r.id as string);
      let files = 0;
      for (const id of ids) {
        if (have.has(id)) continue;
        const f = (await pool.query('select bytes from hk_files where id = $1', [id])).rows[0];
        if (f) { await b.query('insert into hk_backup_files (id, bytes) values ($1, $2) on conflict do nothing', [id, f.bytes]); files++; }
      }
      await b.query('insert into hk_backup_runs (rows, data) values ($1, $2)', [JSON.stringify(rows), data]);
      await b.query('delete from hk_backup_runs where id not in (select id from hk_backup_runs order by id desc limit $1)', [KEEP]);
      logEvent('info', 'backup', `Backup saved: ${rows.hk_registrations} registrations, ${files} new receipts, ${Math.round(data.length / 1024)} KB`);
      await kv.set('backup:last', JSON.stringify({ at: new Date().toISOString(), rows, kb: Math.round(data.length / 1024) }), 90 * 86400).catch(() => {});
      return { rows, files, kb: Math.round(data.length / 1024) };
    } finally { await b.end().catch(() => {}); }
  })().finally(() => { busy = null; });
  return busy;
}
export const lastBackup = async (): Promise<{ at: string; rows: Record<string, number>; kb: number } | null> => JSON.parse((await kv.get('backup:last').catch(() => null)) || 'null');

/** Deletes the copies as well, when student data is deleted for good. */
export async function wipeBackups() {
  if (!url) return;
  const b = await connect();
  try { await b.query('truncate hk_backup_runs, hk_backup_files'); } finally { await b.end().catch(() => {}); }
  await kv.del('backup:last').catch(() => {});
}

let timer: NodeJS.Timeout | undefined;
/** Every night at 02:30 IST. If the server was off at that time, the missed backup runs a few minutes after it starts. */
export async function planBackups() {
  if (!url) return;
  const run = async () => {
    // With several servers, only one makes tonight's backup.
    if ((await kv.incr(`backup:run:${new Date().toISOString().slice(0, 10)}`, 20 * 3600).catch(() => 1)) === 1) {
      await runBackup().catch((err) => alertOrganisers('backup', `Tonight's backup failed: ${err.message}`));
    }
    plan();
  };
  const plan = () => {
    const ist = new Date(Date.now() + 5.5 * 3600_000);
    const next = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + (ist.getUTCHours() * 60 + ist.getUTCMinutes() >= 150 ? 1 : 0), 2, 30) - 5.5 * 3600_000;
    timer = setTimeout(run, next - Date.now());
    timer.unref();
  };
  const last = await lastBackup();
  if (!last || Date.now() - Date.parse(last.at) > 26 * 3600_000) { timer = setTimeout(run, 3 * 60_000); timer.unref(); } else plan();
}
export const stopBackups = () => clearTimeout(timer);
