// HACK-INFI API server (Render web service). The website stays on Netlify, which proxies /api/* here,
// so cookies are first-party on theinfinitixclub.netlify.app.
import express, { NextFunction, Request, Response } from 'express';
import { env, migrate, HttpError } from './core';
import { authRoutes, loadSession, csrf, rateLimit } from './auth';
import { publicRoutes, dropPublicInfo, studentRoutes, fileRoutes } from './student';
import { adminRoutes } from './admin';
import { backfillReceiptChecks } from './receiptCheck';
import { noCompressedBodies } from './uploads';

const app = express();
app.set('trust proxy', true); // Render → (Netlify →) client: use X-Forwarded-For for rate limits
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  res.setHeader('x-frame-options', 'SAMEORIGIN'); // our own console shows receipts and email previews in a frame
  if (env.production) res.setHeader('strict-transport-security', 'max-age=31536000');
  if (req.path.startsWith('/api/admin')) res.setHeader('x-robots-tag', 'noindex, nofollow');
  next();
});

// Must not query the database: Render and the self-ping call this non-stop, which kept Neon awake and used up its free
// hours (400 a month). The server only starts listening after migrate() has reached the database.
app.get('/api/health', (_req, res) => { res.json({ ok: true }); });

app.use(noCompressedBodies);

// Before loadSession, which reads the database: these pages are the same for everyone.
app.use('/api/public', rateLimit('public', 3000, 60), publicRoutes());
app.use('/api', (req, res, next) => { if (req.method !== 'GET') res.on('finish', dropPublicInfo); next(); });

// Signed-in people are limited one by one; visitors share their IP's limit (a whole campus can be one IP).
app.use('/api', loadSession, csrf, rateLimit('api', 3000, 60, (r) => (r.user ? `u:${r.user.id}` : r.ip || 'x')));
app.use('/api/auth', authRoutes());
app.use('/api/files', fileRoutes());
app.use('/api/student', studentRoutes());
app.use('/api/admin', adminRoutes());
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message });
  // The caller's mistake, not ours: an ID that isn't one, a duplicate, a body that is too big or isn't JSON.
  if (err.code === '22P02') return void res.status(404).json({ error: 'Not found' });
  if (err.code === '23505') return void res.status(409).json({ error: 'That clashes with something already saved, such as a team name in use.' });
  if (err.status === 413) return void res.status(413).json({ error: 'That is too large to send.' });
  if (err.status >= 400 && err.status < 500) return void res.status(err.status).json({ error: "That request couldn't be read." });
  console.error(`[api] ${req.method} ${req.path}`, err); // bodies are never logged
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

migrate()
  .then(() => {
    const server = app.listen(env.port, () => console.log(`[api] listening on ${env.port} (${env.production ? 'production' : 'dev'})`));
    // A new version is taking over: finish what students are in the middle of, then stop (Render allows 30 seconds).
    process.once('SIGTERM', () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 25_000).unref();
    });
    backfillReceiptChecks().catch((err) => console.error('[receipt-check] backfill', err.message));
    // Render's free plan sleeps after 15 idle minutes; a self-ping keeps the gate scanner instant (same trick as Overlay).
    if (env.keepAwakeUrl) setInterval(() => fetch(env.keepAwakeUrl).catch(() => {}), 10 * 60 * 1000);
  })
  .catch((err) => {
    console.error('[api] startup failed', err);
    process.exit(1);
  });
