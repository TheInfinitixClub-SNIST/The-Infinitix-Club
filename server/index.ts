// HACK-INFI API server (Render web service). The website stays on Netlify, which proxies /api/* here,
// so cookies are first-party on theinfinitixclub.netlify.app.
import express, { NextFunction, Request, Response } from 'express';
import { env, migrate, HttpError } from './core';
import { authRoutes, loadSession, csrf, rateLimit } from './auth';
import { publicRoutes, dropPublicInfo, studentRoutes, fileRoutes } from './student';
import { adminRoutes } from './admin';
import { backfillReceiptChecks } from './receiptCheck';

const app = express();
app.set('trust proxy', true); // Render → (Netlify →) client: use X-Forwarded-For for rate limits
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  res.setHeader('x-frame-options', 'DENY');
  if (env.production) res.setHeader('strict-transport-security', 'max-age=31536000');
  if (req.path.startsWith('/api/admin')) res.setHeader('x-robots-tag', 'noindex, nofollow');
  next();
});

// Must not query the database: Render and the self-ping call this non-stop, which kept Neon awake and used up its free
// hours (400 a month). The server only starts listening after migrate() has reached the database.
app.get('/api/health', (_req, res) => { res.json({ ok: true }); });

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
  const status = err instanceof HttpError ? err.status : err.type === 'entity.too.large' ? 413 : 500;
  if (status >= 500) console.error(`[api] ${req.method} ${req.path}`, err); // bodies are never logged
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on our side. Please try again.' : err.message });
});

migrate()
  .then(() => {
    app.listen(env.port, () => console.log(`[api] listening on ${env.port} (${env.production ? 'production' : 'dev'})`));
    backfillReceiptChecks().catch((err) => console.error('[receipt-check] backfill', err.message));
    // Render's free plan sleeps after 15 idle minutes; a self-ping keeps the gate scanner instant (same trick as Overlay).
    if (env.keepAwakeUrl) setInterval(() => fetch(env.keepAwakeUrl).catch(() => {}), 10 * 60 * 1000);
  })
  .catch((err) => {
    console.error('[api] startup failed', err);
    process.exit(1);
  });
