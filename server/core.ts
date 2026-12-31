// Shared plumbing: env, Postgres, Redis (with an in-memory fallback for local dev), settings, audit, helpers.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import Redis from 'ioredis';

const e = process.env;
export const env = {
  production: e.NODE_ENV === 'production',
  port: Number(e.PORT || 8787),
  databaseUrl: e.DATABASE_URL || 'postgres://localhost/infinitix_hk',
  redisUrl: e.REDIS_URL || '',
  redisDb: Number(e.REDIS_DB || 0),
  appBaseUrl: (e.APP_BASE_URL || 'http://localhost:3420').replace(/\/$/, ''),
  googleClientId: e.GOOGLE_CLIENT_ID || '',
  googleClientSecret: e.GOOGLE_CLIENT_SECRET || '',
  googleCallbackUrl: e.GOOGLE_CALLBACK_URL || '',
  superAdminEmail: (e.ADMIN_EMAIL || 'hackinfi26@gmail.com').toLowerCase(),
  smtp: {
    host: e.SMTP_HOST || '',
    port: Number(e.SMTP_PORT || 465),
    user: e.SMTP_USER || '',
    pass: e.SMTP_APP_PASSWORD || '',
    from: e.MAIL_FROM || `The Infinitix Club <${e.SMTP_USER || 'hackinfi26@gmail.com'}>`,
  },
  sheetId: e.GOOGLE_SHEET_ID || '',
  serviceAccount: e.GOOGLE_SERVICE_ACCOUNT_CREDENTIALS || '',
  // Local testing only: lets scripts sign in without Google. Refused in production (see auth.ts).
  devLogin: e.DEV_LOGIN === '1' && e.NODE_ENV !== 'production',
  keepAwakeUrl: e.KEEP_AWAKE_URL || '',
};

if (env.production && (!e.SESSION_SECRET || e.SESSION_SECRET.length < 32)) {
  throw new Error('SESSION_SECRET (32+ chars) is required in production');
}
export const sessionSecret = e.SESSION_SECRET || 'dev-only-session-secret-not-for-production!!';

// ---------- Postgres ----------
// DATE columns as plain 'YYYY-MM-DD' strings: the default local-midnight Date shifts a day when serialised to UTC JSON.
pg.types.setTypeParser(1082, (v) => v);
export const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  ssl: /sslmode=require|neon\.tech|render\.com/.test(env.databaseUrl) ? { rejectUnauthorized: true } : undefined,
  max: 8,
  connectionTimeoutMillis: 10_000, // a stuck database gives an error the student can retry, not an endless spinner
  query_timeout: 30_000,
});
// Neon closes idle connections when it sleeps; without a listener that error would stop the whole server.
pool.on('error', (err) => console.error('[db] idle connection closed', err.message));

export async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(sql, params)).rows as T[];
}
export async function q1<T = any>(sql: string, params: unknown[] = []): Promise<T | null> {
  return ((await pool.query(sql, params)).rows[0] as T) ?? null;
}

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (err) {
    await c.query('rollback').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}

/** Applies server/migrations/*.sql once each, in order, under an advisory lock (safe with several instances). */
export async function migrate() {
  // Runs from the repo root (npm start / npm run server:dev / Render), so cwd-relative works for both tsx (ESM) and the CJS bundle.
  const dir = path.join(process.cwd(), 'server/migrations');
  if (!fs.existsSync(dir)) throw new Error(`migrations folder not found at ${dir}`);
  await tx(async (c) => {
    await c.query('select pg_advisory_xact_lock(724001)');
    await c.query('create table if not exists hk_schema_migrations (name text primary key, applied_at timestamptz not null default now())');
    const done = new Set((await c.query('select name from hk_schema_migrations')).rows.map((r) => r.name));
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      await c.query(fs.readFileSync(path.join(dir, f), 'utf8'));
      await c.query('insert into hk_schema_migrations (name) values ($1)', [f]);
      console.log(`[migrate] applied ${f}`);
    }
    await c.query(
      `insert into hk_settings (id, data) values (1, $1) on conflict (id) do nothing`,
      [JSON.stringify(DEFAULT_SETTINGS)],
    );
    await c.query(
      `insert into hk_admins (email, role, added_by) values ($1, 'super', 'bootstrap') on conflict (email) do nothing`,
      [env.superAdminEmail],
    );
  });
}

// ---------- Redis (sessions, OAuth state, rate limits) ----------
const mem = new Map<string, { v: string; exp: number }>();
const redis = env.redisUrl
  ? new Redis(env.redisUrl, { db: env.redisDb, keyPrefix: 'hk:', maxRetriesPerRequest: 1, connectTimeout: 5000 })
  : null;
if (!redis) {
  if (env.production) throw new Error('REDIS_URL is required in production');
  console.warn('[kv] REDIS_URL not set: using in-memory store (local dev only)');
}
redis?.on('error', (err) => console.error('[kv] redis error', err.message));

export const kv = {
  async get(k: string) {
    if (redis) return redis.get(k);
    const hit = mem.get(k);
    if (!hit || hit.exp < Date.now()) return null;
    return hit.v;
  },
  async set(k: string, v: string, ttlSec: number) {
    if (redis) await redis.set(k, v, 'EX', ttlSec);
    else mem.set(k, { v, exp: Date.now() + ttlSec * 1000 });
  },
  async del(k: string) {
    if (redis) await redis.del(k);
    else mem.delete(k);
  },
  /** Atomically takes a value (used for one-time OAuth state). */
  async take(k: string) {
    if (redis) return redis.getdel(k);
    const v = await kv.get(k);
    mem.delete(k);
    return v;
  },
  async incr(k: string, ttlSec: number): Promise<number> {
    if (redis) {
      const n = await redis.incr(k);
      if (n === 1) await redis.expire(k, ttlSec);
      return n;
    }
    const n = Number((await kv.get(k)) || 0) + 1;
    const hit = mem.get(k);
    mem.set(k, { v: String(n), exp: hit && hit.exp > Date.now() ? hit.exp : Date.now() + ttlSec * 1000 });
    return n;
  },
};

// ---------- Settings ----------
export const DEFAULT_SETTINGS = {
  name: 'HACK-INFI',
  edition: '2027',
  tagline: 'Build a working prototype with your team over two days at SNIST.',
  startsAt: '2027-01-19T09:00:00+05:30',
  endsAt: '2027-01-20T16:30:00+05:30',
  dateLabel: 'January 19–20, 2027',
  timeLabel: 'Day 1: 9 AM – 6 PM · Day 2: 9 AM – 4:30 PM',
  venue: 'SNIST Campus, Hyderabad',
  regOpensAt: '',
  regClosesAt: '2027-01-05T23:59:00+05:30',
  fee: 1199,
  feeMode: 'per_team' as 'per_member' | 'per_team',
  teamMode: 'team' as 'team' | 'individual',
  teamMin: 3,
  teamMax: 4,
  maxTeams: 150,
  upiId: '',
  upiName: 'The Infinitix Club',
  upiAccountName: '',      // bank account holder's name payers see on their receipt; used by the screenshot check, never sent to the public site
  evalCriteria: ['Innovation', 'Technical depth', 'Design / UX', 'Presentation', 'Impact'] as string[], // judging sheet, 10 marks each
  qrFileId: '',            // official QR uploaded in /claude → Settings
  contactEmail: 'hackinfi26@gmail.com',
  contactPhone: '',
  registrationsOpen: true,
  paymentsOpen: true,
  checkinOpen: true,
  demoMode: true,          // never switched off automatically: only a Super Admin can, in Settings
  rules: [] as string[],   // empty = the public page keeps its built-in rules
  staysOpen: true,         // accommodation bookings
  stayAcPrice: 0,          // per person per night; 0 = not announced, so students can book but not pay
  stayNonAcPrice: 0,
  stayBoys: '',            // hostel name, address, map link: emailed on the event day, never sent to the public site
  stayGirls: '',
  // Retained for older clients and existing entries only.
  ideathon: false,
  ideathonFee: 99,         // per team
  ideaDeadline: '2026-12-31T23:59:00+05:30',
};
export type Settings = typeof DEFAULT_SETTINGS;

export async function getSettings(): Promise<Settings> {
  const row = await q1<{ data: Settings }>('select data from hk_settings where id = 1');
  return { ...DEFAULT_SETTINGS, ...(row?.data || {}) };
}

export const feeFor = (s: Settings, members: number) => (s.feeMode === 'per_team' ? s.fee : s.fee * members);
export const ideaDeadlinePassed = (s: Settings) => !!s.ideaDeadline && Date.now() > Date.parse(s.ideaDeadline);

// ---------- Helpers ----------
// 32 symbols (no O/0/I/1), so one random byte maps evenly with & 31 — no modulo bias.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const randomCode = (len = 8) => Array.from(crypto.randomBytes(len), (b) => ALPHABET[b & 31]).join('');
export const randomToken = () => crypto.randomBytes(24).toString('base64url');

export async function audit(actor: string, action: string, registrationId: string | null, detail: object = {}, c?: pg.PoolClient) {
  await (c || pool).query('insert into hk_audit (actor, action, registration_id, detail) values ($1, $2, $3, $4)', [
    actor,
    action,
    registrationId,
    JSON.stringify(detail),
  ]);
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
export const bad = (msg: string) => new HttpError(400, msg);

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  not_paid: 'Not Paid',
  pending: 'Verification Pending',
  under_review: 'Under Review',
  approved: 'Approved',
  rejected: 'Rejected',
  resubmit: 'Resubmission Required',
  refunded: 'Refunded',
};
