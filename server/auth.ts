// Google OAuth 2.0 (authorization-code flow, server side), Redis-backed sessions, roles and permissions.
import type { Request, Response, NextFunction, Router } from 'express';
import express from 'express';
import { env, kv, pool, q1, randomToken, sessionSecret, HttpError, audit } from './core';
import crypto from 'node:crypto';

export type Role = 'super' | 'payment' | 'coordinator' | 'gate';
export interface User { id: string; email: string; name: string | null; picture: string | null }
declare global {
  namespace Express {
    interface Request { user?: User; role?: Role | null; sid?: string }
  }
}

// Enforced on the server for every admin endpoint; the UI only mirrors this list.
export const PERMS = {
  'regs.view': ['super', 'payment', 'coordinator'],
  'regs.edit': ['super', 'coordinator'],
  'regs.manual': ['super', 'payment', 'coordinator'], // approving the payment still needs pay.decide
  'system': ['super', 'coordinator'],
  'pay.view': ['super', 'payment'],
  'pay.decide': ['super', 'payment'],
  'mail.send': ['super', 'payment', 'coordinator'],
  'gate.scan': ['super', 'coordinator', 'gate'],
  'checkin.reverse': ['super', 'coordinator'],
  'passes.manage': ['super', 'coordinator'],
  'announce': ['super', 'coordinator'],
  'eval': ['super', 'coordinator'],
  'ideas.review': ['super', 'coordinator'],
  'stays': ['super', 'payment', 'coordinator'],
  'export': ['super', 'payment', 'coordinator'],
  'settings': ['super'],
  'admins': ['super'],
  'audit': ['super'],
  'sheets': ['super'],
} as const satisfies Record<string, Role[]>;
export type Perm = keyof typeof PERMS;
export const can = (role: Role | null | undefined, p: Perm) => !!role && (PERMS[p] as readonly Role[]).includes(role);
export const permsOf = (role: Role | null | undefined) => (Object.keys(PERMS) as Perm[]).filter((p) => can(role, p));

const COOKIE = 'hk_sid';
const STATE_COOKIE = 'hk_os';
const SESSION_TTL = 7 * 24 * 3600;

const sign = (v: string) => `${v}.${crypto.createHmac('sha256', sessionSecret).update(v).digest('base64url')}`;
const unsign = (s: string | undefined) => {
  if (!s) return null;
  const i = s.lastIndexOf('.');
  const v = s.slice(0, i);
  const good = Buffer.from(sign(v));
  const got = Buffer.from(s);
  return good.length === got.length && crypto.timingSafeEqual(good, got) ? v : null;
};
const cookies = (req: Request) =>
  Object.fromEntries(
    (req.headers.cookie || '').split(';').map((c) => {
      const i = c.indexOf('=');
      return [c.slice(0, i).trim(), decodeURIComponent(c.slice(i + 1).trim())];
    }),
  );
const setCookie = (res: Response, name: string, value: string, maxAgeSec: number) =>
  res.append(
    'Set-Cookie',
    `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${env.production ? '; Secure' : ''}`,
  );

async function startSession(res: Response, userId: string) {
  const sid = randomToken();
  await kv.set(`sess:${sid}`, JSON.stringify({ uid: userId }), SESSION_TTL);
  setCookie(res, COOKIE, sign(sid), SESSION_TTL);
}

/** Loads the signed-in user and their admin role (read fresh each request, so revoking a role is immediate). */
export async function loadSession(req: Request, _res: Response, next: NextFunction) {
  try {
    const sid = unsign(cookies(req)[COOKIE]);
    if (sid) {
      const raw = await kv.get(`sess:${sid}`);
      if (raw) {
        const { uid } = JSON.parse(raw);
        const u = await q1<User & { role: Role | null }>(
          `select u.id, u.email, u.name, u.picture, a.role
             from hk_users u left join hk_admins a on a.email = u.email and a.active
            where u.id = $1`,
          [uid],
        );
        if (u) {
          req.sid = sid;
          req.role = u.role;
          req.user = { id: u.id, email: u.email, name: u.name, picture: u.picture };
        }
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

export const requireUser = (req: Request, _res: Response, next: NextFunction) =>
  req.user ? next() : next(new HttpError(401, 'Please sign in with Google first.'));

export const requirePerm = (p: Perm) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) return next(new HttpError(401, 'Please sign in.'));
  if (!can(req.role, p)) return next(new HttpError(403, "Your admin role doesn't allow this."));
  next();
};

/** CSRF: state-changing requests must carry our custom header (a cross-site form can't) and, if sent, our Origin. */
export function csrf(req: Request, _res: Response, next: NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (req.headers['x-hk'] !== '1') return next(new HttpError(403, 'Missing request header.'));
  const origin = req.headers.origin;
  if (origin && origin !== new URL(env.appBaseUrl).origin) return next(new HttpError(403, 'Cross-site request refused.'));
  next();
}

/** Fixed-window limiter backed by Redis. */
export const rateLimit = (name: string, limit: number, windowSec: number, key: (req: Request) => string = (r) => r.ip || 'x', limitFor?: (req: Request) => number) =>
  async (req: Request, res: Response, next: NextFunction) => {
    let n = 0;
    try { n = await kv.incr(`rl:${name}:${key(req)}`, windowSec); } catch (err: any) {
      console.error('[kv] rate limit unavailable', err.message); // Redis is down: serving students matters more than counting them
    }
    if (n <= (limitFor?.(req) ?? limit)) return next();
    res.setHeader('retry-after', String(Math.min(windowSec, 60)));
    next(new HttpError(429, 'Too many attempts. Wait a minute and try again.'));
  };

const safeNext = (n: unknown) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/hackathon/me');
const callbackUrl = () => env.googleCallbackUrl || `${env.appBaseUrl}/api/auth/google/callback`;

async function upsertUser(sub: string, email: string, name: string | null, picture: string | null) {
  // An organiser registered this person by hand before they ever signed in: Google has just proved the address is theirs, so the account is now theirs.
  await pool.query(`update hk_users set google_sub = $1 where email = $2 and google_sub = $3`, [sub, email.toLowerCase(), `manual:${email.toLowerCase()}`]);
  return (await q1<{ id: string }>(
    `insert into hk_users (google_sub, email, name, picture, last_login_at) values ($1, $2, $3, $4, now())
     on conflict (google_sub) do update set email = excluded.email, name = excluded.name, picture = excluded.picture, last_login_at = now()
     returning id`,
    [sub, email.toLowerCase(), name, picture],
  ))!;
}

export function authRoutes(): Router {
  const r = express.Router();
  // Per IP, and a whole campus (1,500 teams) can share one address. Google handles passwords, so nothing here can be guessed.
  r.use(rateLimit('auth', 20_000, 600));

  r.get('/google', async (req, res) => {
    const next = safeNext(req.query.next);
    if (!env.googleClientId || !env.googleClientSecret) {
      return res.redirect(`${env.appBaseUrl}${next}${next.includes('?') ? '&' : '?'}auth_error=google_not_configured`);
    }
    const state = randomToken();
    await kv.set(`oauth:${state}`, JSON.stringify({ next }), 600);
    setCookie(res, STATE_COOKIE, state, 600);
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    u.search = new URLSearchParams({
      client_id: env.googleClientId,
      redirect_uri: callbackUrl(),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    }).toString();
    res.redirect(u.toString());
  });

  r.get('/google/callback', async (req, res) => {
    const fail = (why: string, next = '/register') => {
      const [path, query = ''] = next.split('#')[0].split('?');
      const q = new URLSearchParams(query);
      q.set('auth_error', why);
      res.redirect(`${env.appBaseUrl}${path}?${q}`);
    };
    const state = String(req.query.state || '');
    const saved = state && cookies(req)[STATE_COOKIE] === state ? await kv.take(`oauth:${state}`) : null;
    setCookie(res, STATE_COOKIE, '', 0);
    // Google's page was opened twice, or Back was pressed after signing in: they are already signed in, so there is nothing to complain about.
    if (!saved && req.user) return res.redirect(`${env.appBaseUrl}/hackathon/me`);
    if (!saved) return fail('state');
    const { next } = JSON.parse(saved);
    if (req.query.error || !req.query.code) return fail('cancelled', next);
    try {
      const tok = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        signal: AbortSignal.timeout(10_000),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: String(req.query.code),
          client_id: env.googleClientId,
          client_secret: env.googleClientSecret,
          redirect_uri: callbackUrl(),
          grant_type: 'authorization_code',
        }),
      }).then((r) => r.json() as Promise<any>);
      if (!tok.id_token) throw new Error(`token exchange failed: ${tok.error || 'no id_token'}`);
      // The ID token came straight from Google's token endpoint over TLS, so its claims can be trusted (OIDC §3.1.3.7);
      // still check who it was issued to and that the email is verified.
      const c = JSON.parse(Buffer.from(tok.id_token.split('.')[1], 'base64url').toString());
      if (c.aud !== env.googleClientId || !['accounts.google.com', 'https://accounts.google.com'].includes(c.iss)) throw new Error('bad id_token');
      if (!c.email || !c.email_verified) return fail('email_unverified', next);
      const u = await upsertUser(c.sub, c.email, c.name || null, c.picture || null);
      await startSession(res, u.id);
      res.redirect(`${env.appBaseUrl}${next}`);
    } catch (err: any) {
      console.error('[auth] google callback failed:', err.message);
      fail('google_failed', next);
    }
  });

  // Local testing only (DEV_LOGIN=1 and not production): sign in as any email without Google.
  r.get('/dev', async (req, res) => {
    if (!env.devLogin) return res.status(404).end();
    const email = String(req.query.email || '').toLowerCase();
    if (!/^[^@\s]+@[^@\s]+$/.test(email)) return res.status(400).send('email?');
    const u = await upsertUser(`dev:${email}`, email, String(req.query.name || email.split('@')[0]), null);
    await startSession(res, u.id);
    res.redirect(`${env.appBaseUrl}${safeNext(req.query.next)}`);
  });

  r.post('/logout', async (req, res) => {
    if (req.sid) await kv.del(`sess:${req.sid}`);
    setCookie(res, COOKIE, '', 0);
    res.json({ ok: true });
  });

  r.get('/me', (req, res) => {
    res.json({ user: req.user || null, role: req.role || null, perms: permsOf(req.role), googleReady: !!env.googleClientId, devLogin: env.devLogin });
  });

  return r;
}

export { audit };
