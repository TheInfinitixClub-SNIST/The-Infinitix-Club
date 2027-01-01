// Client for the HACK-INFI API (/api/*: Vite proxy locally, Netlify → Render in production).
import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(public status: number, message: string, public data?: any) {
    super(message);
  }
}

interface Opts {
  method?: string; body?: unknown; keepalive?: boolean; signal?: AbortSignal;
  /** Only for actions the server recognises when they arrive twice (submit, payment): the reply can get lost on a bad connection. */
  retry?: boolean;
  /** Told how many seconds we wait, when the server has a line and says when to come back. */
  onLine?: (seconds: number) => void;
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Reading is tried again by itself when the connection drops or the server is busy or restarting. Changes are not, unless `retry` says it is safe. */
export async function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const most = opts.retry ? 5 : !opts.method || opts.method === 'GET' ? 3 : 1;
  const began = Date.now();
  for (let tries = 1; ; tries++) {
    try { return await once<T>(path, opts); } catch (e: any) {
      const turn = Number(e.data?.retryIn);
      if (opts.retry && turn > 0 && Date.now() - began < 15 * 60_000) { // in line: wait for our turn, however many teams there are
        opts.onLine?.(turn);
        await pause(turn * 1000 + Math.random() * 500);
        tries--;
        continue;
      }
      if (tries >= most || ![0, 502, 503, 504].includes(e.status) || navigator.onLine === false) throw e;
      await pause(700 * tries + Math.random() * (opts.retry ? 2500 : 800)); // spread out, so 1,500 phones don't all come back in the same second
    }
  }
}
async function once<T>(path: string, opts: Opts): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method || 'GET',
      keepalive: opts.keepalive,
      signal: opts.signal ?? AbortSignal.timeout?.(30_000),
      credentials: 'same-origin',
      headers: { 'x-hk': '1', ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch (e: any) {
    throw new ApiError(0, navigator.onLine === false ? "You're offline. Check your internet and try again."
      : e?.name === 'TimeoutError' ? 'This is taking too long. Your internet may be slow. Please try again.' : "We couldn't reach the server. Check your internet and try again.");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json.error || json.message || (res.status === 502 || res.status === 504 ? 'The server is restarting. Please try again in a few seconds.' : `Something went wrong (${res.status}). Please try again.`), json);
  return json as T;
}

let reports = 0;
/** Tells the organisers (console → System) about an error in this browser. Only the message and the page, never what was typed. */
export function reportError(message: string, stack = '') {
  if (!message || ++reports > 5) return;
  fetch('/api/report/browser', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: message.slice(0, 300), stack: stack.slice(0, 800), page: location.pathname }) }).catch(() => {});
}

/* ---------- Event settings, shared by everything on the page ---------- */
let settings: any = null;
let settingsError: ApiError | null = null;
let settingsAt = 0;
let settingsLoad: Promise<void> | null = null;
let edge = 0;
const watchers = new Set<() => void>();
export function loadSettings(): Promise<void> {
  settingsLoad ||= api('/public/settings').then((s) => {
    settings = s; settingsError = null; settingsAt = Date.now();
    // Registration opens or closes while the page is open: ask again at that moment, by the server's clock and not the phone's.
    clearTimeout(edge);
    const next = [s.regOpensAt, s.regClosesAt].map((d) => Date.parse(d) - Date.parse(s.now)).filter((ms) => ms > 0 && ms < 2 ** 31 - 2000);
    if (next.length) edge = window.setTimeout(loadSettings, Math.min(...next) + 1000);
  }, (e) => { settingsError = e; }).finally(() => { settingsLoad = null; watchers.forEach((w) => w()); });
  return settingsLoad;
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && watchers.size && Date.now() - settingsAt > 60_000) loadSettings(); });
}
export function useSettings() {
  const [, redraw] = useState(0);
  useEffect(() => {
    const w = () => redraw((n) => n + 1);
    watchers.add(w);
    if (!settings || Date.now() - settingsAt > 60_000) loadSettings();
    return () => { watchers.delete(w); };
  }, []);
  return { data: settings, error: settings ? null : settingsError, loading: !settings && !settingsError, reload: loadSettings };
}

export const inIST = (d: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) =>
  new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...opts }).replace(/\b(am|pm)\b/, (x) => x.toUpperCase());

/** What every Register button on the site says, and whether it can be used. The server decides; this only puts it into words. */
export function registration(s: any): { can: boolean; cta: string; short: string; note: string } {
  const w = s?.window;
  const by = s?.regClosesAt ? `Register by ${inIST(s.regClosesAt)} IST` : '';
  switch (w?.state) {
    case 'maintenance': return { can: false, cta: 'Back soon', short: 'Back soon', note: w.reason };
    case 'paused': return { can: false, cta: 'Registrations paused', short: 'Paused', note: w.reason };
    case 'soon': return { can: false, cta: 'Opening soon', short: 'Opens soon', note: w.reason };
    case 'closed': return { can: false, cta: 'Registrations closed', short: 'Closed', note: w.reason };
    case 'waitlist': return { can: true, cta: 'Join waiting list', short: 'Waiting list', note: `${s.spotsLeft ? 'Free places go to the teams already waiting.' : 'All places are taken.'} Join the waiting list for free, and pay only if a place opens.${by && ` ${by}.`}` };
    case 'limited': return { can: true, cta: 'Register now', short: 'Register', note: `Only ${s.spotsLeft} ${s.spotsLeft === 1 ? 'place' : 'places'} left. ${by}` };
    default: return { can: true, cta: 'Register now', short: 'Register', note: by }; // also while loading, or when the server can't be reached: the next page explains
  }
}

/** Raw-body upload with progress (fetch has no upload progress). Waits and tries again when the server is busy with other uploads (503)
    or the connection drops. Sending a receipt twice is harmless: the server keeps one unused upload per person. */
export async function upload<T = any>(path: string, file: File | Blob, onProgress?: (pct: number) => void): Promise<T> {
  for (let tries = 1; ; tries++) {
    try { return await uploadOnce<T>(path, file, onProgress); } catch (e: any) {
      if (tries >= (e.status === 503 ? 6 : [0, 502, 504].includes(e.status) ? 3 : 1)) throw e;
      onProgress?.(0);
      await new Promise((r) => setTimeout(r, 2000 + Math.random() * 3000)); // not all at the same moment again
    }
  }
}
function uploadOnce<T>(path: string, file: File | Blob, onProgress?: (pct: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api${path}`);
    x.setRequestHeader('x-hk', '1');
    x.setRequestHeader('content-type', file.type || 'application/octet-stream');
    if (file instanceof File) x.setRequestHeader('x-file-name', encodeURIComponent(file.name));
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    x.onload = () => {
      let json: any = {};
      try { json = JSON.parse(x.responseText); } catch {}
      x.status < 300 ? resolve(json) : reject(new ApiError(x.status, json.error || `Upload failed (${x.status})`));
    };
    x.onerror = () => reject(new ApiError(0, 'Network error during upload. Check your connection and retry.'));
    x.send(file);
  });
}

/** Tiny fetch hook: { data, error, loading, reload }. */
export function useApi<T = any>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path);
  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e: any) {
      setError(e);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

/** useState that survives a refresh, or the phone closing the tab while the student is in their UPI app. This tab only; cleared by clearTabState(). */
const TAB = 'hk-tab:';
export function useTabState<T>(key: string, initial: () => T) {
  const [value, set] = useState<T>(() => {
    try { const kept = sessionStorage.getItem(TAB + key); if (kept) return JSON.parse(kept); } catch { /* private mode */ }
    return initial();
  });
  useEffect(() => { try { sessionStorage.setItem(TAB + key, JSON.stringify(value)); } catch { /* private mode */ } }, [key, value]);
  return [value, set] as const;
}
export const clearTabState = (key = '') => {
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(TAB + key)) sessionStorage.removeItem(k); } catch { /* private mode */ }
};

export type ProblemRow ={ id: string; track: string; title: string; core: string };
let problems: ProblemRow[] | null = null;
/** The 60 problem statements, fetched after the page is on screen: they are far bigger than the form that uses them. */
export function useProblems(): ProblemRow[] {
  const [list, setList] = useState<ProblemRow[]>(problems || []);
  useEffect(() => {
    if (!problems) import('../data/problems.json').then((m) => { problems = m.default as ProblemRow[]; setList(problems); }).catch(() => { /* offline: the choice is optional */ });
  }, []);
  return list;
}

export const signInUrl =(next: string) => `/api/auth/google?next=${encodeURIComponent(next)}`;
export const devSignInUrl = (email: string, next: string) => `/api/auth/dev?email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`;
export async function signOut(to = '/hackathon') {
  await api('/auth/logout', { method: 'POST' }).catch(() => {});
  clearTabState();
  window.location.href = to;
}

export const AUTH_ERRORS: Record<string, string> = {
  google_not_configured: "Google sign-in isn't switched on yet. The organisers are setting it up — please try again soon.",
  state: 'The sign-in link expired. Please try again.',
  cancelled: 'Sign-in was cancelled.',
  expired: 'You have been signed out. Sign in again to continue. Everything you saved is still there.',
  email_unverified: 'Your Google account email is not verified.',
  google_failed: "Google sign-in didn't work. Please try again. If your account isn't on the test list yet, ask the organisers.",
};

export const PAY_LABEL: Record<string, string> = {
  not_paid: 'Not Paid',
  pending: 'Verification Pending',
  under_review: 'Under Review',
  approved: 'Approved',
  rejected: 'Rejected',
  resubmit: 'Resubmission Required',
  refunded: 'Refunded',
  superseded: 'Replaced',
};
export const PAY_TONE: Record<string, string> = {
  not_paid: 'slate', pending: 'amber', under_review: 'sky', approved: 'emerald', rejected: 'rose', resubmit: 'orange', refunded: 'violet', superseded: 'slate',
};
export const REG_LABEL: Record<string, string> = { draft: 'Draft', submitted: 'Submitted', waitlisted: 'Waiting list', confirmed: 'Confirmed', cancelled: 'Cancelled' };

export const inr = (n: number | null | undefined) => (n == null ? '—' : `₹${Number(n).toLocaleString('en-IN')}`);
export const when = (v?: string | null) => (v ? new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');

/** UPI deep link with the exact amount and the registration reference as the note. */
export const upiLink = (s: { upiId: string; upiName: string }, amount: number, ref: string) =>
  `upi://pay?${new URLSearchParams({ pa: s.upiId, pn: s.upiName, am: amount.toFixed(2), cu: 'INR', tn: `HACK-INFI ${ref}` }).toString().replace(/\+/g, '%20')}`; // UPI apps don't read + as a space
