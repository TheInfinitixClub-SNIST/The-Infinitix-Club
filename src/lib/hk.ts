// Client for the HACK-INFI API (/api/*: Vite proxy locally, Netlify → Render in production).
import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(public status: number, message: string, public data?: any) {
    super(message);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; keepalive?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: opts.method || 'GET',
    keepalive: opts.keepalive,
    signal: opts.signal,
    credentials: 'same-origin',
    headers: { 'x-hk': '1', ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json.error || json.message || (res.status === 502 || res.status === 504 ? 'The server is waking up. Try again in a few seconds.' : `Request failed (${res.status})`), json);
  return json as T;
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
  `upi://pay?${new URLSearchParams({ pa: s.upiId, pn: s.upiName, am: amount.toFixed(2), cu: 'INR', tn: `HACK-INFI ${ref}` }).toString()}`;
