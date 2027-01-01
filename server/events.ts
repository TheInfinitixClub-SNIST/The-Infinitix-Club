// One place for errors and important events (console → System), and alerts to the organisers' phones.
import { env, isDbDown, kv, pool } from './core';

type Level = 'info' | 'warn' | 'error';
type Row = { at: Date; level: Level; source: string; message: string; email: string | null; detail: string | null };
// Kept here while the database is unreachable, and written once it is back.
const waiting: Row[] = [];
let writing = false;

// Never store what people typed: only messages, with anything that looks like a secret or a token cut out.
const clean = (s: string) => s.replace(/(postgres(ql)?|redis(s)?):\/\/\S+/gi, '[address]').replace(/HKPASS:\S+/g, '[pass]').replace(/(Bearer|password|secret|token)["'=:\s]+\S+/gi, '$1 [hidden]').slice(0, 1000);

async function write() {
  if (writing) return;
  writing = true;
  try {
    while (waiting.length) {
      const r = waiting[0];
      try {
        await pool.query(`insert into hk_events (at, level, source, message, email, detail) values ($1, $2, $3, $4, $5, $6)`, [r.at, r.level, r.source, r.message, r.email, r.detail]);
      } catch (err) {
        if (isDbDown(err)) return void setTimeout(write, 5000).unref(); // still down: keep everything and try again soon
        console.warn('[events] not saved:', (err as Error).message); // this one can't be stored: don't let it hold up the rest
      }
      waiting.splice(waiting.indexOf(r), 1);
    }
  } finally { writing = false; }
}

export function logEvent(level: Level, source: string, message: string, extra: { email?: string; detail?: object } = {}) {
  waiting.push({ at: new Date(), level, source, message: clean(message), email: extra.email || null, detail: extra.detail ? JSON.stringify(extra.detail).slice(0, 4000) : null });
  if (waiting.length > 500) waiting.shift();
  void write();
}
export const flushEvents = write;

/** Everything the code already reports with console.error is collected too, so nothing is only in Render's 7-day log. */
export function collectConsoleErrors() {
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    original(...args);
    const text = args.map((a) => (a instanceof Error ? `${a.message}${a.stack ? `\n${a.stack.split('\n').slice(1, 4).join('\n')}` : ''}` : String(a))).join(' ');
    logEvent('error', text.match(/^\[([\w-]+)\]/)?.[1] || 'server', text);
  };
}

const webhook = process.env.ALERT_WEBHOOK_URL || '';
export const alertsReady = () => !!webhook;
const lastLocal = new Map<string, number>();
/** Tells the organisers now, at most once every 30 minutes for the same problem. Works with Discord, Slack and ntfy.sh addresses. */
export async function alertOrganisers(kind: string, message: string) {
  logEvent('error', 'alert', message, { detail: { kind } });
  if (!webhook) return;
  if (Date.now() - (lastLocal.get(kind) || 0) < 30 * 60_000) return;
  lastLocal.set(kind, Date.now());
  // Several servers share the same pause; if Redis itself is the problem, send anyway.
  if ((await kv.incr(`alert:${kind}`, 1800).catch(() => 1)) > 1) return;
  const text = `HACK-INFI: ${clean(message)}\n${env.appBaseUrl}/claude?s=system`;
  await fetch(webhook, /ntfy/.test(webhook)
    ? { method: 'POST', body: text, headers: { title: 'HACK-INFI alert', priority: 'high' }, signal: AbortSignal.timeout(8000) }
    : { method: 'POST', body: JSON.stringify({ content: text, text }), headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000) },
  ).catch((err) => logEvent('warn', 'alert', `The alert could not be sent: ${err.message}`));
}
