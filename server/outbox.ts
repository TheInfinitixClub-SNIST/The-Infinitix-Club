// The email queue. Every email is first saved in hk_email_log (in the same transaction as the change it is about), then sent.
// If the mail service is down, the server restarts or the daily limit is reached, it waits here and is tried again.
// Nothing polls: a timer is set for the next due email, so an idle database can still go to sleep.
import type pg from 'pg';
import nodemailer from 'nodemailer';
import crypto from 'node:crypto';
import { env, kv, pool, q1 } from './core';
import { alertOrganisers, logEvent } from './events';

export interface Mail { subject: string; html: string; text: string }
type Attachment = { filename: string; content: Buffer | Uint8Array; cid?: string; contentType?: string };
export type MailStatus = 'sent' | 'mock' | 'queued' | 'failed';

const transport = env.smtp.host && env.smtp.user && env.smtp.pass
  ? nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.port === 465,
      auth: { user: env.smtp.user, pass: env.smtp.pass },
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000, // the defaults wait up to 10 minutes
      ...(process.env.SMTP_INSECURE === '1' && !env.production ? { ignoreTLS: true } : {}), // local test mail server only
    })
  : null;
export const mailReady = () => !!transport;

const num = (name: string, fallback: number) => { const v = Number(process.env[name]); return process.env[name] && Number.isFinite(v) ? v : fallback; };
// Brevo's free plan stops at 300 a day; we stop ourselves just before, and the rest go out the next day, most important first.
export const DAILY_LIMIT = num('MAIL_DAILY_LIMIT', /brevo|sendinblue/.test(env.smtp.host) ? 290 : 0);
const WORKERS = num('MAIL_CONCURRENCY', 2);
const STUCK_MS = num('MAIL_STUCK_MS', 3 * 60_000); // a send that takes longer than this was cut off by a restart
// Waits after each failed try, in minutes: about a day in all, which covers a long outage.
const BACKOFF = (process.env.MAIL_BACKOFF_MIN || '1,2,5,10,20,40,60,120,240,360,480').split(',').map(Number);

/** Emails that are put together at the moment they're sent, because they carry files (entry passes). */
const builders = new Map<string, (registrationId: string) => Promise<{ mail: Mail; attachments: Attachment[] } | null>>();
export const onBuild = (name: string, fn: (registrationId: string) => Promise<{ mail: Mail; attachments: Attachment[] } | null>) => builders.set(name, fn);
/** Told about every final result (the confirmation email's status is also shown on the participant). */
let onResult: (row: { id: number; template: string; registration_id: string | null }, status: 'sent' | 'mock' | 'queued' | 'failed', error?: string) => Promise<void> = async () => {};
export const onMailResult = (fn: typeof onResult) => { onResult = fn; };

export interface Outgoing {
  to: string;
  template: string;
  registrationId: string | null;
  by: string;
  mail?: Mail;
  /** Instead of `mail`: the name of a builder above. */
  build?: string;
  subject?: string;
  /** The same key is never queued twice, whatever is clicked or retried. */
  key?: string;
  /** 1 = entry passes … 9 = announcements. When the daily limit is near, low numbers go first. */
  priority?: number;
}

/** Saves an email in the queue. Pass the transaction's client so it is saved together with the change, or not at all. Returns null for a duplicate. */
export async function queueMail(o: Outgoing, c: pg.PoolClient | pg.Pool = pool): Promise<number | null> {
  const row = (await c.query(
    `insert into hk_email_log (registration_id, to_email, subject, template, status, html, body_text, builder, sent_by, dedupe_key, priority, next_attempt_at)
     values ($1, $2, $3, $4, 'pending', $5, $6, $7, $8, $9, $10, now()) on conflict (dedupe_key) where dedupe_key is not null do nothing returning id`,
    [o.registrationId, o.to, o.mail?.subject || o.subject || o.template, o.template, o.mail?.html || null, o.mail?.text || null, o.build || null, o.by, o.key || null, o.priority ?? 5])).rows[0];
  return row ? Number(row.id) : null;
}

/** Queues an email and tries to send it straight away. If that takes too long or fails, it stays in the queue and is retried. */
export async function sendMail(o: Outgoing & { waitMs?: number }): Promise<{ status: MailStatus; error?: string; id?: number }> {
  const id = await queueMail(o);
  if (id === null) return { status: 'queued', error: 'This email was already queued or sent.' };
  const now = sendNow(id).finally(() => wake());
  const out = await Promise.race([now, new Promise<null>((r) => setTimeout(() => r(null), o.waitMs ?? 8000).unref())]);
  return { id, ...(out || { status: 'queued' as const }) };
}

const columns = 'id, registration_id, to_email, subject, template, html, body_text, builder, attempts';
/** Takes one email for sending. `for update skip locked` means two servers never take the same one. */
const claim = (where: string, args: unknown[]) => pool.query(
  `update hk_email_log set status = 'processing', locked_at = now(), attempts = attempts + 1
    where id = (select id from hk_email_log where status = 'pending' and ${where} order by priority, id limit 1 for update skip locked) returning ${columns}`, args).then((r) => r.rows[0]);

async function sendNow(id: number) {
  if (await limitReached()) { await holdUntilRoom(); return { status: 'queued' as const, error: LIMIT_NOTE }; }
  const row = await claim('id = $1', [id]);
  return row ? deliver(row) : { status: 'queued' as const };
}

const LIMIT_NOTE = `The daily email limit (${DAILY_LIMIT}) is reached. It will be sent when there is room again.`;
async function limitReached() {
  if (!DAILY_LIMIT) return false;
  const r = await q1(`select count(*) n from hk_email_log where sent_at > now() - interval '24 hours'`);
  return Number(r!.n) >= DAILY_LIMIT;
}
async function holdUntilRoom() {
  await pool.query(
    `update hk_email_log set error = $1, next_attempt_at = (select min(sent_at) + interval '24 hours 1 minute' from hk_email_log where sent_at > now() - interval '24 hours')
      where status = 'pending' and next_attempt_at <= now()`, [LIMIT_NOTE]);
  await alertOrganisers('mail-limit', `The daily limit of ${DAILY_LIMIT} emails is reached. Waiting emails will go out automatically later; entry passes can still be opened on the dashboard.`);
}

async function deliver(row: any): Promise<{ status: MailStatus; error?: string }> {
  const finish = async (status: 'sent' | 'mock', provider?: string, html?: string, subject?: string) => {
    await pool.query(
      `update hk_email_log set status = $2, error = null, provider_id = $3, locked_at = null, next_attempt_at = null, sent_at = case when $2 = 'sent' then now() end,
         html = coalesce($4, html), subject = coalesce($5, subject) where id = $1 and status = 'processing'`, [row.id, status, provider || null, html || null, subject || null]);
    await onResult(row, status);
    return { status };
  };
  try {
    let mail: Mail = { subject: row.subject, html: row.html || '', text: row.body_text || '' };
    let attachments: Attachment[] = [];
    if (row.builder) {
      const built = await builders.get(row.builder)?.(row.registration_id);
      if (!built) { // e.g. refunded before the pass email went out
        await pool.query(`update hk_email_log set status = 'failed', error = 'No longer needed', locked_at = null, next_attempt_at = null where id = $1`, [row.id]);
        return { status: 'failed', error: 'No longer needed' };
      }
      mail = built.mail; attachments = built.attachments;
    }
    if (!transport) return await finish('mock', undefined, mail.html, mail.subject);
    const info = await transport.sendMail({
      from: env.smtp.from,
      to: row.to_email,
      replyTo: env.smtp.from.match(/<([^>]+)>/)?.[1] || env.smtp.user, // relay logins (e.g. Brevo) aren't real inboxes
      subject: mail.subject, html: mail.html, text: mail.text,
      // Always the same for the same email: if a restart makes us send it twice, mail apps show it once.
      messageId: `<hk-${row.id}-${crypto.createHash('sha256').update(`${row.id}:${row.to_email}`).digest('hex').slice(0, 16)}@${new URL(env.appBaseUrl).hostname}>`,
      attachments: attachments.map((a) => ({ ...a, content: Buffer.from(a.content) })),
    });
    return await finish('sent', info.messageId, mail.html, mail.subject);
  } catch (err: any) {
    const error = String(err.message || err).slice(0, 500);
    // The address itself is refused: trying again can't help. Anything else (service down, limits, wrong password) is worth another try.
    const hopeless = err.command === 'RCPT TO' && err.responseCode >= 550 && err.responseCode <= 553;
    const last = hopeless || row.attempts > BACKOFF.length;
    const wait = BACKOFF[Math.min(row.attempts, BACKOFF.length) - 1] * (0.85 + Math.random() * 0.3);
    await pool.query(
      `update hk_email_log set status = $2, error = $3, locked_at = null, next_attempt_at = case when $2 = 'pending' then now() + $4 * interval '1 minute' end where id = $1`,
      [row.id, last ? 'failed' : 'pending', error, wait]);
    const status = last ? 'failed' as const : 'queued' as const;
    await onResult(row, status, error);
    if (last) await alertOrganisers(`mail-failed-${row.id}`, `An email to a team leader (${row.template.replace(/_/g, ' ')}) could not be delivered after ${row.attempts} tr${row.attempts === 1 ? 'y' : 'ies'}: ${error}. Open System to resend it.`);
    else if (row.attempts === 3) await alertOrganisers('mail-down', `Emails are failing and being retried: ${error}`);
    else logEvent('warn', 'mail', `Email ${row.id} (${row.template}) failed, try ${row.attempts}: ${error}`);
    return { status, error };
  }
}

// ---------- The worker ----------
let timer: NodeJS.Timeout | undefined;
let running: Promise<void> | null = null;
let again = false;
let stopping = false;

/** Sends everything that is due, then sets a timer for the next one. Called after an email is queued, and once at start-up. */
export function wake() {
  if (stopping) return;
  if (running) { again = true; return; }
  running = work().catch((err) => { console.error('[mail] queue', err.message); plan(60_000); }).finally(() => { running = null; if (again) { again = false; wake(); } });
}
const plan = (ms: number) => { clearTimeout(timer); if (!stopping) timer = setTimeout(wake, Math.min(Math.max(ms, 250), 24 * 3600_000)); timer?.unref?.(); };

async function work() {
  // Cut off by a restart: nobody knows if it went out, so it is sent again with the same Message-ID.
  await pool.query(`update hk_email_log set status = 'pending', next_attempt_at = now(), locked_at = null where status = 'processing' and locked_at < now() - $1 * interval '1 millisecond'`, [STUCK_MS]);
  const loop = async () => {
    while (!stopping) {
      if (await limitReached()) return holdUntilRoom();
      const row = await claim('next_attempt_at <= now()', []);
      if (!row) return;
      await deliver(row);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, loop));
  const next = await q1(
    `select extract(epoch from min(case when status = 'pending' then next_attempt_at else locked_at + $1 * interval '1 millisecond' end) - now()) * 1000 as ms
       from hk_email_log where status in ('pending', 'processing')`, [STUCK_MS]);
  if (next?.ms != null) plan(Number(next.ms) + 50);
}

/** Finishes what is being sent right now and starts nothing new. What is left stays in the queue for the next start. */
export async function stopMail() {
  stopping = true;
  clearTimeout(timer);
  await running;
}

/** An organiser presses "Send again": a failed or waiting email goes back to the front; one that was sent is sent as a new copy. */
export async function resendMail(id: number, by: string): Promise<{ status: MailStatus; error?: string }> {
  const e = await q1(`select id, status, attempts, registration_id, to_email, subject, template, html, body_text, builder, priority from hk_email_log where id = $1`, [id]);
  if (!e) return { status: 'failed', error: 'Email not found' };
  if (e.status === 'processing') return { status: 'queued', error: 'It is being sent right now.' };
  let sendId = id;
  if (e.status === 'failed' || e.status === 'pending') {
    await pool.query(`update hk_email_log set status = 'pending', attempts = 0, next_attempt_at = now() where id = $1 and status in ('failed', 'pending')`, [id]);
  } else {
    // Two quick clicks make one copy, not two.
    if ((await kv.incr(`resend:${id}`, 30)) > 1) return { status: 'queued', error: 'A copy was sent a few seconds ago.' };
    const copy = await pool.query(
      `insert into hk_email_log (registration_id, to_email, subject, template, status, html, body_text, builder, sent_by, priority, next_attempt_at)
       select registration_id, to_email, subject, template, 'pending', case when builder is null then html end, body_text, builder, $2, priority, now() from hk_email_log where id = $1 returning id`, [id, by]);
    sendId = Number(copy.rows[0].id);
  }
  const out = await Promise.race([sendNow(sendId).finally(() => wake()), new Promise<null>((r) => setTimeout(() => r(null), 12_000).unref())]);
  return out || { status: 'queued' };
}

/** Delivery reports from Brevo (optional): turns "sent" into "delivered", or "failed" when the mailbox refused it. */
export async function deliveryReport(event: string, messageId: string, reason: string) {
  const ok = event === 'delivered';
  if (!ok && !['hard_bounce', 'blocked', 'invalid_email', 'invalid'].includes(event)) return;
  const e = await q1(
    `select id, template, registration_id, to_email from hk_email_log where provider_id = $1`, [messageId]);
  if (!e) return;
  await pool.query(ok
    ? `update hk_email_log set status = 'delivered', delivered_at = now(), error = null where id = $1 and status in ('sent', 'delivered')`
    : `update hk_email_log set status = 'failed', error = $2 where id = $1`, ok ? [e.id] : [e.id, `Refused by the mailbox (${event}): ${reason}`.slice(0, 500)]);
  if (!ok) {
    await onResult(e, 'failed', reason);
    await alertOrganisers(`mail-bounced-${e.id}`, `An email (${e.template.replace(/_/g, ' ')}) was refused by the receiving mailbox. Check the leader's address and contact the team.`);
  }
}
