// Puts a backup into an EMPTY database. See docs/RECOVERY.md.
//   DATABASE_URL=<new empty database> BACKUP_DATABASE_URL=<backup database> npx tsx server/restore.ts            (latest nightly copy)
//   DATABASE_URL=<new empty database> npx tsx server/restore.ts path/to/hack-infi-backup.json.gz                  (a downloaded file)
import fs from 'node:fs';
import pg from 'pg';
import { gunzipSync } from 'node:zlib';
import { migrate, pool } from './core';
import { TABLES } from './backup';

async function main() {
  const file = process.argv[2];
  const url = process.env.BACKUP_DATABASE_URL || '';
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to the new, empty database.');
  if (!file && !url) throw new Error('Give a backup file, or set BACKUP_DATABASE_URL.');
  const b = url ? new pg.Client({ connectionString: url, ssl: /sslmode=require|neon\.tech/.test(url) ? { rejectUnauthorized: true } : undefined }) : null;
  await b?.connect();
  const raw: Buffer = file ? fs.readFileSync(file) : (await b!.query('select data from hk_backup_runs order by id desc limit 1')).rows[0]?.data;
  if (!raw) throw new Error('No backup found.');
  const backup = JSON.parse(gunzipSync(raw).toString()) as { at: string; tables: Record<string, any[]> };
  console.log(`Backup from ${backup.at}`);

  await migrate();
  if (Number((await pool.query('select count(*) n from hk_registrations')).rows[0].n)) throw new Error('This database already has registrations. Restore only into an empty one.');
  const c = await pool.connect();
  let missing = 0;
  try {
    await c.query('begin');
    await c.query('delete from hk_admins; delete from hk_settings; delete from hk_meta;'); // the defaults migrate() just made
    for (const t of TABLES) {
      const rows = backup.tables[t] || [];
      if (t === 'hk_files') {
        for (const r of rows) {
          const f = b ? (await b.query('select bytes from hk_backup_files where id = $1', [r.id])).rows[0] : null;
          if (!f) missing++;
          r.bytes = `\\x${(f?.bytes as Buffer | undefined)?.toString('hex') || ''}`;
        }
      }
      // Emails that were still waiting are not sent again by surprise: an organiser looks at them first.
      if (t === 'hk_email_log') for (const r of rows) if (['pending', 'processing'].includes(r.status)) Object.assign(r, { status: 'failed', error: 'Restored from a backup: check if it is still needed, then press Send again', next_attempt_at: null, locked_at: null });
      for (let i = 0; i < rows.length; i += 200) {
        await c.query(`insert into ${t} select * from jsonb_populate_recordset(null::${t}, $1::jsonb)`, [JSON.stringify(rows.slice(i, i + 200))]);
      }
      console.log(`  ${t}: ${rows.length}`);
    }
    for (const t of ['hk_email_log', 'hk_audit', 'hk_reg_history']) await c.query(`select setval(pg_get_serial_sequence('${t}', 'id'), greatest((select coalesce(max(id), 1) from ${t}), 1))`);
    await c.query('commit');
  } catch (err) { await c.query('rollback'); throw err; } finally { c.release(); }
  if (missing) console.log(`Note: ${missing} receipt picture(s) were not in this backup.`);
  console.log('Done. Now point the server at this database.');
  await b?.end();
  await pool.end();
  process.exit(0);
}
main().catch((err) => { console.error(err.message); process.exit(1); });
