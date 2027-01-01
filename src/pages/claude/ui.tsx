// Small UI kit for /claude, in the main site's palette (#0b0d19 navy, cyan #00f2fe → purple #b57bff).
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { X, Loader2, CheckCircle2, AlertTriangle, Info } from 'lucide-react';
import { PAY_LABEL, REG_LABEL } from '../../lib/hk.ts';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export const Card: React.FC<{ title?: React.ReactNode; action?: React.ReactNode; className?: string; children: React.ReactNode }> = ({ title, action, className, children }) => (
  <section className={cx('min-w-0 rounded-xl border border-white/[0.08] bg-[#11142a] p-4 sm:p-5', className)}>
    {(title || action) && (
      <div className="mb-4 flex items-center justify-between gap-3">
        {title && <h2 className="text-sm font-semibold text-white">{title}</h2>}
        {action}
      </div>
    )}
    {children}
  </section>
);

const TONES: Record<string, string> = {
  slate: 'bg-slate-500/15 text-slate-300 ring-slate-400/25',
  amber: 'bg-amber-400/15 text-amber-200 ring-amber-300/30',
  sky: 'bg-sky-400/15 text-sky-200 ring-sky-300/30',
  emerald: 'bg-emerald-400/15 text-emerald-200 ring-emerald-300/30',
  rose: 'bg-rose-500/15 text-rose-200 ring-rose-400/30',
  orange: 'bg-orange-400/15 text-orange-200 ring-orange-300/30',
  violet: 'bg-violet-400/15 text-violet-200 ring-violet-300/30',
  cyan: 'bg-cyan-400/15 text-cyan-200 ring-cyan-300/30',
};
export const Badge: React.FC<{ tone?: keyof typeof TONES | string; children: React.ReactNode; className?: string }> = ({ tone = 'slate', children, className }) => (
  <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset', TONES[tone] || TONES.slate, className)}>{children}</span>
);
const PAY_TONE: Record<string, string> = { not_paid: 'slate', pending: 'amber', under_review: 'sky', approved: 'emerald', rejected: 'rose', resubmit: 'orange', refunded: 'violet', superseded: 'slate' };
const REG_TONE: Record<string, string> = { draft: 'slate', submitted: 'sky', waitlisted: 'orange', confirmed: 'emerald', cancelled: 'rose' };
export const PayBadge: React.FC<{ s: string }> = ({ s }) => <Badge tone={PAY_TONE[s]}>{PAY_LABEL[s] || s}</Badge>;
export const RegBadge: React.FC<{ s: string }> = ({ s }) => <Badge tone={REG_TONE[s]}>{REG_LABEL[s] || s}</Badge>;
const JOB_TONE: Record<string, string> = { ok: 'emerald', sent: 'emerald', mock: 'violet', failed: 'rose', pending: 'amber', processing: 'sky', delivered: 'emerald', queued: 'amber', none: 'slate', skipped: 'slate' };
const JOB_LABEL: Record<string, string> = { ok: 'Sent', sent: 'Sent', mock: 'Mock (not sent)', failed: 'Failed', pending: 'Waiting', processing: 'Sending', delivered: 'Delivered', queued: 'Waiting', none: '—', skipped: 'Skipped' };
export const JobBadge: React.FC<{ s: string; okLabel?: string }> = ({ s, okLabel }) => <Badge tone={JOB_TONE[s]}>{s === 'ok' && okLabel ? okLabel : JOB_LABEL[s] || s}</Badge>;
/** Result of the automatic OCR pre-check of the screenshot. Advisory: approval stays manual. */
export const AutoBadge: React.FC<{ a?: { status: string } | null }> = ({ a }) =>
  !a ? <Badge tone="slate">Auto-check…</Badge> : a.status === 'auto_verified' ? <Badge tone="cyan">Partially verified</Badge> : <Badge tone="amber">Under verification</Badge>;
export const FLAG_LABEL: Record<string, string> = { duplicate_utr: 'Duplicate UTR', duplicate_receipt: 'Reused receipt', amount_mismatch: 'Amount mismatch' };

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'success' | 'subtle'; size?: 'sm' | 'md'; busy?: boolean };
export const Btn: React.FC<BtnProps> = ({ variant = 'ghost', size = 'md', busy, className, children, disabled, ...rest }) => (
  <button
    {...rest}
    disabled={disabled || busy}
    className={cx(
      'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:cursor-not-allowed disabled:opacity-50',
      size === 'sm' ? 'px-2.5 py-1.5 text-xs max-sm:min-h-11' : 'px-3.5 py-2 text-sm max-sm:min-h-11', // thumbs need 44px
      variant === 'primary' && 'bg-gradient-to-r from-cyan-400 to-violet-500 text-[#0b0d19] hover:brightness-110',
      variant === 'ghost' && 'border border-white/15 text-slate-200 hover:bg-white/5',
      variant === 'subtle' && 'text-slate-300 hover:bg-white/5',
      variant === 'danger' && 'bg-rose-500/90 text-white hover:bg-rose-500',
      variant === 'success' && 'bg-emerald-500 text-[#04110b] hover:bg-emerald-400',
      className,
    )}
  >
    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
    {children}
  </button>
);

// 16px on phones: iPhones zoom the page into any smaller field.
export const input = 'w-full rounded-lg border border-white/10 bg-[#0b0d19] px-3 py-2 text-base sm:text-sm max-sm:min-h-11 text-white placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none focus:ring-1 focus:ring-cyan-400/40 [color-scheme:dark]';
export const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode; className?: string }> = ({ label, hint, children, className }) => (
  <label className={cx('block', className)}>
    <span className="mb-1 block text-xs font-medium text-slate-400">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-[11px] text-slate-500">{hint}</span>}
  </label>
);

export const Modal: React.FC<{ open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }> = ({ open, onClose, title, children, wide }) => {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-3 sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cx('w-full rounded-xl border border-white/10 bg-[#11142a] shadow-2xl', wide ? 'max-w-6xl' : 'max-w-lg')}>
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
          <h3 className="font-semibold text-white">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
};

export const Empty: React.FC<{ title: string; text?: string }> = ({ title, text }) => (
  <div className="rounded-lg border border-dashed border-white/10 px-6 py-10 text-center">
    <p className="text-sm font-medium text-slate-200">{title}</p>
    {text && <p className="mt-1 text-xs text-slate-500">{text}</p>}
  </div>
);
export const Skeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div className="space-y-2" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="h-9 animate-pulse rounded-lg bg-white/[0.04]" />)}</div>
);
export const ErrorLine: React.FC<{ error: any; retry?: () => void }> = ({ error, retry }) =>
  error ? (
    <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-100">
      <AlertTriangle className="h-4 w-4 shrink-0" /> {error.message || String(error)}
      {retry && <button onClick={retry} className="ml-auto underline">Retry</button>}
    </div>
  ) : null;

// ---------- Toasts ----------
type Toast = { id: number; text: string; tone: 'ok' | 'err' | 'info' };
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [list, setList] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random();
    setList((l) => [...l, { id, text, tone }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-[60] space-y-2" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={cx('flex max-w-sm items-start gap-2 rounded-lg border px-3.5 py-2.5 text-sm shadow-xl', t.tone === 'ok' && 'border-emerald-400/30 bg-[#0e2a22] text-emerald-100', t.tone === 'err' && 'border-rose-400/30 bg-[#2c0f18] text-rose-100', t.tone === 'info' && 'border-cyan-400/30 bg-[#0d2230] text-cyan-100')}>
            {t.tone === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : t.tone === 'err' ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> : <Info className="mt-0.5 h-4 w-4 shrink-0" />}
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
};

/** Simple vertical bar chart (no chart library). */
export const Bars: React.FC<{ data: { label: string; value: number }[]; format?: (n: number) => string; color?: string; height?: number }> = ({ data, format = String, color = 'from-cyan-400 to-violet-500', height = 140 }) => {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.some((d) => d.value)) return <p className="py-8 text-center text-xs text-slate-500">No data yet</p>;
  return (
    <div className="flex items-end gap-1" style={{ height }} role="img" aria-label={data.map((d) => `${d.label}: ${format(d.value)}`).join(', ')}>
      {data.map((d) => (
        <div key={d.label} className="group relative flex h-full flex-1 flex-col justify-end" title={`${d.label}: ${format(d.value)}`}>
          <div className={cx('w-full rounded-t bg-gradient-to-t', color)} style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value ? 2 : 0 }} />
        </div>
      ))}
    </div>
  );
};

/** Horizontal bars, for distributions. */
export const HBars: React.FC<{ data: { label: string; value: number; tone?: string }[] }> = ({ data }) => {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.some((d) => d.value)) return <p className="py-6 text-center text-xs text-slate-500">No data yet</p>;
  return (
    <ul className="space-y-2">
      {data.map((d) => (
        <li key={d.label} className="text-xs">
          <div className="mb-1 flex justify-between text-slate-300"><span className="truncate pr-2">{d.label}</span><span className="tabular-nums text-slate-400">{d.value}</span></div>
          <div className="h-1.5 rounded bg-white/5"><div className={cx('h-1.5 rounded', d.tone || 'bg-cyan-400')} style={{ width: `${(d.value / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
};

export function downloadUrl(url: string) {
  const a = document.createElement('a');
  a.href = url;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
