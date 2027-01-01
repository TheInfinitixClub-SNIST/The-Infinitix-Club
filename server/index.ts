// HACK-INFI API server (Render web service). The website stays on Netlify, which proxies /api/* here,
// so cookies are first-party on theinfinitixclub.netlify.app.
import express, { NextFunction, Request, Response } from 'express';
import { env, migrate, HttpError, isDbDown, pool } from './core';
import { alertOrganisers, collectConsoleErrors, flushEvents, logEvent } from './events';
import { authRoutes, loadSession, csrf, rateLimit } from './auth';
import { publicRoutes, studentRoutes, fileRoutes, turnAwayWhenFull } from './student';
import { adminRoutes } from './admin';
import { backfillReceiptChecks, countRequest } from './receiptCheck';
import { noCompressedBodies } from './uploads';
import { dropPublicInfo, planTidy, stopPlaces, tidyPlaces } from './places';
import { stopMail, wake } from './outbox';
import { healthRoutes, reportRoutes } from './system';
import { planBackups, stopBackups } from './backup';

collectConsoleErrors();
// A mistake in background work is recorded, and students are still served. After an error that leaves the process in an unknown state it restarts.
process.on('unhandledRejection', (err: any) => console.error('[server] unhandled', err));
process.on('uncaughtException', (err) => {
  console.error('[server] crash', err);
  void alertOrganisers('crash', `The server hit an unexpected error and is restarting: ${err.message}`);
  setTimeout(() => process.exit(1), 1500);
});

const app = express();
app.set('trust proxy', true); // Render → (Netlify →) client: use X-Forwarded-For for rate limits
app.disable('x-powered-by');
let stopping = false;
app.use((req, res, next) => {
  countRequest(res);
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  res.setHeader('x-frame-options', 'SAMEORIGIN'); // our own console shows receipts and email previews in a frame
  if (env.production) res.setHeader('strict-transport-security', 'max-age=31536000');
  if (req.path.startsWith('/api/admin')) res.setHeader('x-robots-tag', 'noindex, nofollow');
  if (stopping) res.setHeader('connection', 'close'); // the next request goes to the new server
  next();
});

// /api/health must not query the database: Render calls it non-stop, which would keep Neon awake (and billed) day and night.
app.use('/api/health', healthRoutes());

app.use(noCompressedBodies);
app.use('/api/report', reportRoutes());

// Before loadSession, which reads the database: these pages are the same for everyone, and a whole campus can share one address.
app.use('/api/public', rateLimit('public', 30_000, 60), publicRoutes());
// Organisers' changes show at once. (Students' changes that matter to everyone are announced where they happen, see places.ts.)
app.use('/api/admin', (req, res, next) => { if (req.method !== 'GET') res.on('finish', () => void dropPublicInfo()); next(); });

app.post('/api/student/submit', turnAwayWhenFull);
// Signed-in people are limited one by one; visitors share their address's limit.
app.use('/api', loadSession, csrf, rateLimit('api', 3000, 60, (r) => (r.user ? `u:${r.user.id}` : `ip:${r.ip || 'x'}`), (r) => (r.user ? 3000 : 30_000)));
app.use('/api/auth', authRoutes());
app.use('/api/files', fileRoutes());
app.use('/api/student', studentRoutes());
app.use('/api/admin', adminRoutes());
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return void res.destroy();
  if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message, ...err.extra });
  // The caller's mistake, not ours: an ID that isn't one, a duplicate, a body that is too big or isn't JSON.
  if (err.code === '22P02') return void res.status(404).json({ error: 'Not found' });
  if (err.code === '23505') return void res.status(409).json({ error: 'That clashes with something already saved, such as a team name in use.' });
  if (err.status === 413) return void res.status(413).json({ error: 'That is too large to send.' });
  if (err.status >= 400 && err.status < 500) return void res.status(err.status).json({ error: "That request couldn't be read." });
  if (isDbDown(err) || /max retries per request|ECONNREFUSED|Connection is closed/i.test(String(err.message))) {
    console.error(`[db] ${req.method} ${req.path}: ${err.message}`);
    void alertOrganisers('db-down', `The database or session store is not answering (${String(err.message).slice(0, 120)}).`);
    res.setHeader('retry-after', '5');
    return void res.status(503).json({ error: 'We are having a short problem on our side. Please try again in a few seconds. Nothing you already saved is lost.' });
  }
  console.error(`[api] ${req.method} ${req.path}`, err); // bodies are never logged
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

/** The database may be waking up or restarting at the same moment as we are: keep trying for two minutes before giving up. */
async function prepare() {
  for (let tries = 1; ; tries++) {
    try { return await migrate(); } catch (err: any) {
      if (tries >= 24 || !isDbDown(err)) throw err;
      console.warn(`[api] waiting for the database (${err.message})`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

prepare()
  .then(() => {
    const server = app.listen(env.port, () => console.log(`[api] listening on ${env.port} (${env.production ? 'production' : 'dev'})`));
    // A new version is taking over: finish what students are in the middle of and the email being sent, then stop (Render allows 30 seconds).
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      stopPlaces(); stopBackups();
      setTimeout(() => process.exit(0), 25_000).unref();
      await Promise.all([new Promise((r) => server.close(r)), stopMail()]);
      await flushEvents();
      await pool.end().catch(() => {});
      process.exit(0);
    };
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);

    void dropPublicInfo(); // the copy of the settings that visitors get may have been made by the version before this one
    // Pick up whatever the last stop or crash interrupted: unsent emails, unread screenshots, passed deadlines, a missed backup.
    wake();
    backfillReceiptChecks().catch((err) => console.error('[receipt-check] backfill', err.message));
    tidyPlaces().then(planTidy).catch((err) => console.error('[places]', err.message));
    planBackups().catch((err) => console.error('[backup]', err.message));
    if (env.production) logEvent('info', 'server', `Started (version ${(process.env.RENDER_GIT_COMMIT || 'local').slice(0, 7)})`);
    // Render's free plan sleeps after 15 idle minutes; a self-ping keeps the gate scanner instant (same trick as Overlay).
    if (env.keepAwakeUrl) setInterval(() => fetch(env.keepAwakeUrl).catch(() => {}), 10 * 60 * 1000);
  })
  .catch((err) => {
    console.error('[api] startup failed', err);
    process.exit(1);
  });
