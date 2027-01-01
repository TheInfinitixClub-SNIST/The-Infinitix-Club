// Is everything working? Health checks for the uptime monitor, the console's System page, error reports from browsers,
// delivery reports from the mail service, backups on demand, and the end-of-event deletion of student data.
import express, { Router } from 'express';
import crypto from 'node:crypto';
import { requirePerm, rateLimit } from './auth';
import { alertOrganisers, alertsReady, flushEvents, logEvent } from './events';
import { audit, bad, getSettings, HttpError, kv, pool, q, q1, tx } from './core';
import { DAILY_LIMIT, deliveryReport, mailReady } from './outbox';
import { backupReady, lastBackup, runBackup, snapshot, wipeBackups } from './backup';
import { ocrWaiting } from './receiptCheck';
import { submitsWaiting } from './student';
import { placesChanged } from './places';

const started = new Date();
const timed = async (fn: () => Promise<unknown>) => {
  const t = performance.now();
  try {
    await Promise.race([fn(), new Promise((_, no) => setTimeout(() => no(new Error('no answer in 5 seconds')), 5000).unref())]);
    return { ok: true, ms: Math.round(performance.now() - t) };
  } catch (err: any) { return { ok: false, ms: Math.round(performance.now() - t), error: String(err.message).slice(0, 200) }; }
};
const probe = async () => {
  const [db, redis] = await Promise.all([timed(() => pool.query('select 1')), timed(() => kv.ping())]);
  return { db, redis };
};

let last: { at: number; ok: boolean; body: object } | null = null;
/** Public, for the uptime monitor. /api/health says the server is up (and lets the database sleep); /api/health/full also asks the database and Redis. */
export function healthRoutes(): Router {
  const r = express.Router();
  r.get('/', (_req, res) => { res.json({ ok: true }); });
  r.get('/full', async (_req, res) => {
    if (!last || Date.now() - last.at > 20_000) { // however often it is called, the database is asked at most every 20 seconds
      const { db, redis } = await probe();
      last = { at: Date.now(), ok: db.ok && redis.ok, body: { ok: db.ok && redis.ok, database: db.ok ? 'ok' : 'down', sessions: redis.ok ? 'ok' : 'down' } };
      if (!db.ok) void alertOrganisers('db-down', 'The database is not answering. Students see "try again in a few seconds"; nothing that was saved is lost.');
      if (!redis.ok) void alertOrganisers('redis-down', 'The session store (Redis) is not answering, so nobody can sign in right now.');
      if (db.ok) void flushEvents();
    }
    res.status(last.ok ? 200 : 503).json(last.body);
  });
  return r;
}

/** Errors in students' browsers, and delivery reports from Brevo. No sign-in needed, so strictly limited in size and number. */
export function reportRoutes(): Router {
  const r = express.Router();
  r.post('/browser', rateLimit('browser-error', 300, 60), express.json({ limit: '4kb' }), (req, res) => {
    const m = String(req.body?.message || '').slice(0, 300);
    if (m) logEvent('warn', 'browser', `${m} (${String(req.body?.page || '').split('?')[0].slice(0, 80)})`, { detail: { browser: String(req.headers['user-agent'] || '').slice(0, 160), stack: String(req.body?.stack || '').slice(0, 800) } });
    res.json({ ok: true });
  });
  const secret = process.env.BREVO_WEBHOOK_SECRET || '';
  r.post('/mail/:secret', rateLimit('mail-report', 1200, 60), express.json({ limit: '64kb' }), async (req, res) => {
    const given = Buffer.from(String(req.params.secret)), want = Buffer.from(secret);
    if (secret.length < 20 || given.length !== want.length || !crypto.timingSafeEqual(given, want)) throw new HttpError(404, 'Not found');
    for (const e of [req.body].flat().slice(0, 100)) if (e?.['message-id']) await deliveryReport(String(e.event), String(e['message-id']), String(e.reason || ''));
    res.json({ ok: true });
  });
  return r;
}

const DELETE_WORDS = 'DELETE ALL STUDENT DATA';

export function mountSystem(r: Router) {
  r.get('/system', requirePerm('system'), async (_req, res) => {
    const health = await probe();
    const base = {
      health, startedAt: started, version: (process.env.RENDER_GIT_COMMIT || 'local').slice(0, 7), memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      pool: { open: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount }, queues: { submits: submitsWaiting(), screenshots: ocrWaiting() },
      alerts: alertsReady(), backup: { ready: backupReady(), last: await lastBackup() }, mail: { ready: mailReady(), dailyLimit: DAILY_LIMIT || null }, email: null as any, events: [] as any[], stuck: [] as any[],
    };
    if (!health.db.ok) return void res.json(base); // still useful when the database is the problem
    const [m] = await q(
      `select count(*) filter (where status in ('pending', 'processing')) as waiting, count(*) filter (where status = 'failed') as failed, count(*) filter (where status = 'delivered') as delivered,
              count(*) filter (where sent_at > now() - interval '24 hours') as today, min(next_attempt_at) filter (where status = 'pending') as next,
              (select error from hk_email_log where status = 'pending' and error is not null order by id desc limit 1) as why from hk_email_log`);
    base.email = { waiting: Number(m.waiting), failed: Number(m.failed), delivered: Number(m.delivered), sentToday: Number(m.today), nextTry: m.next, why: m.why };
    base.events = await q(`select id, at, level, source, message, email, detail from hk_events order by at desc limit 150`);
    // Forms that look finished but were never submitted: people who may need a call.
    base.stuck = await q(
      `select r.ref, u.email, r.draft->>'team_name' as team, r.draft->'members'->0->>'phone' as phone, r.updated_at,
              (select e.message from hk_events e where e.email = u.email and e.source in ('submit', 'payment') order by e.at desc limit 1) as last_problem
         from hk_registrations r join hk_users u on u.id = r.user_id
        where r.status = 'draft' and r.updated_at > now() - interval '30 days' and r.updated_at < now() - interval '15 minutes' and jsonb_typeof(r.draft->'members') = 'array' and jsonb_array_length(r.draft->'members') >= 2
          and coalesce(r.draft->'members'->1->>'name', '') <> '' and not exists (select 1 from hk_members m join hk_registrations x on x.id = m.registration_id where m.email = u.email and x.status in ('submitted', 'waitlisted', 'confirmed'))
        order by r.updated_at desc limit 100`);
    res.json(base);
  });

  r.post('/system/backup', requirePerm('settings'), rateLimit('backup', 6, 3600), async (req, res) => {
    if (!backupReady()) throw new HttpError(409, 'No backup database is set up yet. Use "Download a copy" meanwhile.');
    const out = await runBackup();
    await audit(req.user!.email, 'backup.run', null, out);
    res.json({ ok: true, ...out });
  });
  r.get('/system/backup.json.gz', requirePerm('settings'), rateLimit('backup-file', 20, 3600), async (req, res) => {
    const { data, rows } = await snapshot();
    await audit(req.user!.email, 'backup.download', null, { rows });
    res.setHeader('content-type', 'application/gzip');
    res.setHeader('content-disposition', `attachment; filename="hack-infi-backup-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.json.gz"`);
    res.setHeader('cache-control', 'private, no-store');
    res.send(data);
  });
  r.post('/system/test-alert', requirePerm('settings'), rateLimit('test-alert', 5, 600), async (req, res) => {
    if (!alertsReady()) throw new HttpError(409, 'No alert address is set up (ALERT_WEBHOOK_URL on Render).');
    await alertOrganisers(`test-${Date.now()}`, `Test alert, sent by ${req.user!.email}. Alerts are working.`);
    res.json({ ok: true });
  });

  // ---------- The promise to delete student data (privacy page: by 20 April 2027) ----------
  const inventory = () => q1(
    `select (select count(*) from hk_registrations) as registrations, (select count(*) from hk_members) as people, (select count(*) from hk_files where kind = 'receipt') as receipts,
            (select count(*) from hk_email_log) as emails, (select count(*) from hk_users u where not exists (select 1 from hk_admins a where a.email = u.email)) as accounts, (select count(*) from hk_audit) as audit_entries`);
  r.get('/system/retention', requirePerm('settings'), async (_req, res) => {
    const s = await getSettings();
    res.json({ counts: await inventory(), deleteBy: '2027-04-20', allowedFrom: new Date(Date.parse(s.endsAt) + 86400_000), words: DELETE_WORDS, backups: backupReady() });
  });
  r.post('/system/retention/delete', requirePerm('settings'), express.json(), async (req, res) => {
    const s = await getSettings();
    if (Date.now() < Date.parse(s.endsAt) + 86400_000) throw new HttpError(409, 'Student data can only be deleted after the event.');
    if (req.body?.confirm !== DELETE_WORDS) throw bad(`Type ${DELETE_WORDS} to confirm.`);
    const before = await inventory();
    await tx(async (c) => {
      await c.query('delete from hk_registrations'); // members, payments, passes, check-ins, stays, buses, scores, history and emails go with it
      await c.query(`delete from hk_files where kind = 'receipt'`);
      await c.query('delete from hk_email_log');
      await c.query('delete from hk_events');
      await c.query('delete from hk_audit');
      await c.query(`update hk_files set owner_id = null`);
      await c.query('delete from hk_users u where not exists (select 1 from hk_admins a where a.email = u.email)');
      // The only thing that stays: who deleted it, when, and how much.
      await audit(req.user!.email, 'retention.delete', null, { deleted: before }, c);
    });
    await wipeBackups();
    placesChanged();
    res.json({ ok: true, deleted: before });
  });
}
