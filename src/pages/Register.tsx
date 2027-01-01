import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Plus, Trash2, ShieldCheck, Loader2, Copy, Check, Download, Smartphone, Upload, FileText,
  RefreshCw, Lock, AlertTriangle, Clock, CloudCheck, LogOut,
} from 'lucide-react';
import { Help, RegisterNote } from '../components/Register.tsx';
import { MaintenanceBar } from '../components/Fallback.tsx';
import { InfinitixBadge } from '../components/PixelArt.tsx';
import { QrImage } from '../components/QrImage.tsx';
import { EVENT } from '../data/event.ts';
import { COLLEGES } from '../data/colleges.ts';
import { api, upload, useApi, useSettings, loadSettings, registration, inIST, signInUrl, devSignInUrl, signOut, useProblems, useTabState, clearTabState, AUTH_ERRORS, inr, upiLink } from '../lib/hk.ts';

/* ============================================================================
   Registration: Google sign-in → team details (autosaved) → review → submit →
   pay by UPI → upload receipt + UTR. Payment is verified by an organiser in
   /claude — nothing here confirms a payment.
   ========================================================================== */

type MemberForm = { name: string; email: string; phone: string; college: string; branch: string; roll: string; year: string };
type Draft = { team_name: string; problem: string; members: MemberForm[] };

// text-base (16px) on inputs: iOS Safari zooms the page into any field smaller than that.
const field = 'w-full bg-[#0c0a1f] border-2 border-[#3d2f85] px-3.5 py-3 text-base text-white placeholder:text-[#6f69a0] focus:outline-none focus:border-[#9b6cff] transition-colors disabled:opacity-60 disabled:cursor-not-allowed';
const label = 'block text-sm text-[#d6d1f5] mb-1.5';
const card = 'px p-5 sm:p-7';
const primaryBtn = 'px-btn w-full inline-flex items-center justify-center gap-2 px-6 py-3 font-semibold text-base disabled:opacity-50 disabled:cursor-not-allowed';
const ghostBtn = 'px-ghost inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const blankMember = (): MemberForm => ({ name: '', email: '', phone: '', college: '', branch: '', roll: '', year: '' });
const opt = <span className="text-[#8f89bf]">(optional)</span>;

/* ---------- College autocomplete (Telangana + AP list; any other name can still be typed) ---------- */
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const COLLEGE_INDEX = COLLEGES.map(([name, short, place]) => ({ name, short, place, value: `${name} (${short})`, n: squash(name), s: squash(short), p: squash(place) }));

function matchColleges(q: string) {
  const t = squash(q);
  if (!t) return [];
  const words = t.split(' ');
  const scored: { c: (typeof COLLEGE_INDEX)[number]; r: number }[] = [];
  for (const c of COLLEGE_INDEX) {
    const hay = `${c.n} ${c.s} ${c.p}`;
    let r = -1;
    if (c.s === t) r = 0;
    else if (c.s.startsWith(t)) r = 1;
    else if (c.n.startsWith(t)) r = 2;
    else if (words.every((w) => hay.split(' ').some((h) => h.startsWith(w)))) r = 3;
    else if (hay.includes(t)) r = 4;
    if (r >= 0) scored.push({ c, r });
  }
  return scored.sort((a, b) => a.r - b.r || a.c.name.localeCompare(b.c.name)).slice(0, 8).map((x) => x.c);
}

const CollegeInput: React.FC<{ id: string; value: string; onChange: (v: string) => void }> = ({ id, value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const list = open ? matchColleges(value) : [];
  const exact = COLLEGE_INDEX.find((c) => c.value === value);
  const choose = (v: string) => { onChange(v); setOpen(false); };
  const listId = `${id}-list`;
  return (
    <div className="relative">
      <input
        id={id}
        className={field}
        value={value}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={list.length > 0}
        aria-controls={listId}
        aria-activedescendant={list.length ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder="Type to search — e.g. SNIST, CBIT, JNTU"
        onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (!list.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % list.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + list.length) % list.length); }
          else if (e.key === 'Enter') { e.preventDefault(); choose(list[active].value); }
          else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {list.length > 0 && !exact && (
        <ul id={listId} role="listbox" className="absolute z-20 left-0 right-0 mt-1 max-h-72 overflow-y-auto overscroll-contain bg-[#120f33] border-2 border-[#5b45b8] shadow-xl">
          {list.map((c, i) => (
            <li
              key={c.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown (not click) so the input's blur doesn't close the list before the pick lands
              onMouseDown={(e) => { e.preventDefault(); choose(c.value); }}
              onMouseEnter={() => setActive(i)}
              className={`px-3.5 py-2.5 cursor-pointer border-b border-white/5 last:border-0 ${i === active ? 'bg-[#3a2477]' : ''}`}
            >
              <span className="block text-[15px] text-white leading-snug">{c.name}</span>
              <span className="block text-xs text-[#a49fcf] mt-0.5"><b className="text-[#5ff0e6] font-semibold">{c.short}</b> · {c.place}</span>
            </li>
          ))}
        </ul>
      )}
      {exact && <p className="mt-1 text-xs text-[#a49fcf]"><Check className="inline w-3.5 h-3.5 text-[#5ff0e6]" /> <b className="text-[#5ff0e6]">{exact.short}</b> · {exact.place}</p>}
      {open && value.trim().length >= 3 && !list.length && (
        <p className="mt-1 text-xs text-[#8f89bf]">Not in our list — that's fine, just type your college's full name.</p>
      )}
    </div>
  );
};
const MAX_FILE = 10 * 1024 * 1024;

export const Shell: React.FC<{ children: React.ReactNode; user?: any }> = ({ children, user }) => (
  <main className="hk px-stars min-h-screen text-white">
    <nav className="px sticky top-0 z-30 mx-3 sm:mx-auto max-w-5xl mt-3 flex items-center justify-between px-4 py-2.5" style={{ ['--pc' as string]: '#3d2f85' }}>
      <Link to="/hackathon" aria-label="Back to the hackathon page" className="-my-1 min-h-11 flex items-center gap-2">
        <ArrowLeft className="w-4 h-4 text-[#b57bff]" />
        <InfinitixBadge showText={false} />
      </Link>
      <span className="hk-px whitespace-nowrap text-sm text-[#d6d1f5] max-[350px]:hidden">{EVENT.name} {EVENT.edition}</span>
      {user ? (
        <button onClick={() => signOut('/register')} className="-my-1 -mr-2 min-h-11 whitespace-nowrap px-2 text-xs text-[#bdb8e0] hover:text-white inline-flex items-center gap-1.5">
          <LogOut className="w-3.5 h-3.5" /> Sign out
        </button>
      ) : <span className="w-16" />}
    </nav>
    <MaintenanceBar />
    <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14">{children}</div>
    <footer className="flex flex-wrap justify-center pb-8 text-sm">
      {([['/terms', 'Terms'], ['/privacy', 'Privacy policy'], ['/privacy#cookies', 'Cookies']] as const).map(([to, text]) => (
        <Link key={to} to={to} className="inline-flex min-h-11 items-center px-3 text-[#a49fcf] underline hover:text-white">{text}</Link>
      ))}
    </footer>
  </main>
);

const Steps: React.FC<{ at: number }> = ({ at }) => {
  const names = ['Sign in', 'Team details', 'Review', 'Payment'];
  return (
    <ol className="flex items-center justify-center gap-2 sm:gap-3 mb-10" aria-label="Registration progress">
      {names.map((n, i) => (
        <React.Fragment key={n}>
          <li className="flex items-center gap-2" aria-current={i === at ? 'step' : undefined}>
            <span className={`w-7 h-7 flex items-center justify-center text-xs font-bold border-2 ${i < at ? 'bg-[#0f2430] border-[#5ff0e6] text-[#5ff0e6]' : i === at ? 'bg-[#8b4dff] border-[#d2b4ff] text-white' : 'bg-[#131034] border-[#3d2f85] text-[#6f69a0]'}`}>
              {i < at ? <Check className="w-4 h-4" /> : i + 1}
            </span>
            <span className={`hidden sm:block text-xs ${i <= at ? 'text-white' : 'text-slate-500'}`}>{n}</span>
          </li>
          {i < names.length - 1 && <span className="w-5 sm:w-9 h-px bg-white/15" aria-hidden />}
        </React.Fragment>
      ))}
    </ol>
  );
};

export const ErrorBox: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="alert" className="flex gap-2.5 border-2 border-rose-400/50 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-rose-300" />
    <div>{children}</div>
  </div>
);

/* ---------- Sign in ---------- */
// Google refuses to sign anyone in inside these apps' own browsers ("disallowed_useragent"), and its error page doesn't say what to do.
const IN_APP = /Instagram|FBAN|FBAV|FB_IAB|Snapchat|LinkedInApp|Line\/|; wv\)/.test(typeof navigator === 'undefined' ? '' : navigator.userAgent);
export const GoogleButton: React.FC<{ href: string }> = ({ href }) => (IN_APP ? (
  <div className="border-2 border-[#ffcb47]/60 bg-[#ffcb47]/10 p-4 text-left text-sm leading-relaxed">
    <p className="font-semibold text-white">Open this page in Chrome or Safari</p>
    <p className="mt-1 text-[#d6d1f5]">Google sign-in doesn't work inside this app. Tap the menu (⋮ or •••) and choose "Open in browser", or copy the link and paste it there.</p>
    <p className="mt-2"><CopyBtn text={window.location.href.split('#')[0]} label="link to this page" /></p>
  </div>
) : (
  <a href={href} className="inline-flex w-full items-center justify-center gap-3 bg-white text-[#1f1f1f] font-semibold px-5 py-3 border-2 border-white hover:bg-[#f1f1f1] transition-colors">
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
    Continue with Google
  </a>
));

const PICKED = 'hk-tab:ps';
const SignIn: React.FC<{ devLogin: boolean; error: string | null }> = ({ devLogin, error }) => {
  const [devEmail, setDevEmail] = useState('');
  // Remember the problem picked on the hackathon page: Google sends the student back to plain /register.
  const [params] = useSearchParams();
  const ps = params.get('ps');
  useEffect(() => { try { if (ps) sessionStorage.setItem(PICKED, ps); } catch { /* private mode */ } }, [ps]);
  return (
    <div className={`${card} max-w-md mx-auto text-center`}>
      <ShieldCheck className="w-10 h-10 mx-auto text-[#5ff0e6]" />
      <h2 className="mt-4 text-2xl">{registration(useSettings().data).cta === 'Join waiting list' ? 'Sign in to join the waiting list' : 'Sign in to register'}</h2>
      <RegisterNote className="mt-2 text-sm font-semibold text-[#5ff0e6]" />
      <p className="mt-2 text-sm text-[#bdb8e0]">We use your Google account so your registration, payment and entry pass stay linked to you. Sign in again any time to check your status.</p>
      {error && <div className="mt-5 text-left"><ErrorBox>{AUTH_ERRORS[error] || 'Sign-in failed. Please try again.'}</ErrorBox></div>}
      <div className="mt-6"><GoogleButton href={signInUrl('/register')} /></div>
      <p className="mt-4 text-xs text-[#8f89bf]">We only read your name, email and profile photo.</p>
      {devLogin && (
        <form className="mt-6 border-t border-white/10 pt-5 text-left" onSubmit={(e) => { e.preventDefault(); if (devEmail) window.location.href = devSignInUrl(devEmail, '/register'); }}>
          <p className="text-xs text-amber-300 mb-2">Local testing only (DEV_LOGIN) — never available on the live site.</p>
          <div className="flex gap-2">
            <input className={field} type="email" placeholder="test@student.test" value={devEmail} onChange={(e) => setDevEmail(e.target.value)} aria-label="Test email" />
            <button className={ghostBtn}>Go</button>
          </div>
        </form>
      )}
    </div>
  );
};

/* ---------- Team details ---------- */
const MemberFields: React.FC<{ m: MemberForm; i: number; locked?: boolean; missing: number; onChange: (m: MemberForm) => void; onRemove?: () => void; err: Record<string, string>; onLeave: (key: string) => void }> = ({ m, i, locked, missing, onChange, onRemove, err, onLeave }) => {
  const set = (k: keyof MemberForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange({ ...m, [k]: e.target.value });
  const id = (k: string) => `m${i}-${k}`;
  const msg = (k: string) => (err[`${i}.${k}`] ? <p id={`${id(k)}-err`} className="mt-1 text-sm text-rose-300">{err[`${i}.${k}`]}</p> : null);
  /** Ties a field to its message, for screen readers, and marks it red. Checked when the student leaves the field, not while typing. */
  const tie = (k: string) => ({ onBlur: () => onLeave(`${i}.${k}`), ...(err[`${i}.${k}`] ? { 'aria-invalid': true, 'aria-describedby': `${id(k)}-err` } : {}) });
  return (
    <fieldset className="min-w-0 border-2 border-[#2b2160] p-4 sm:p-5">
      <legend className="px-2 text-sm text-[#b57bff]">{i === 0 ? 'Team leader (you)' : `Member ${i + 1}`}{missing === 0 && <span className="ml-2 text-[#5ff0e6]"><Check className="inline h-4 w-4" aria-hidden /> Complete</span>}</legend>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Remove ${m.name || `member ${i + 1}`}`} className="float-right -mr-2 -mt-3 inline-flex min-h-11 items-center gap-1 px-2 text-sm text-[#bdb8e0] hover:text-rose-300">
          <Trash2 className="w-4 h-4" /> Remove
        </button>
      )}
      <div className="contents" onBlur={(e) => { if (e.target.id === id('college')) onLeave(`${i}.college`); }}>
      <div className="grid sm:grid-cols-2 gap-4 clear-both">
        <div>
          <label className={label} htmlFor={id('name')}>Full name</label>
          <input id={id('name')} className={field} value={m.name} onChange={set('name')} {...tie('name')} maxLength={80} autoComplete={i === 0 ? 'name' : 'off'} autoCapitalize="words" />
          {msg('name')}
        </div>
        <div>
          <label className={label} htmlFor={id('email')}>Email {locked && <Lock className="inline w-3 h-3 ml-1 text-[#8f89bf]" aria-label="locked" />}</label>
          <input id={id('email')} className={field} type="email" value={m.email} onChange={set('email')} {...tie('email')} disabled={locked} maxLength={120} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          {locked ? <p className="mt-1 text-xs text-[#a49fcf]">From your Google account, so it can't be changed.</p> : msg('email') || <p className="mt-1 text-xs text-[#a49fcf]">The Google account they will sign in with to open their entry pass.</p>}
        </div>
        <div>
          <label className={label} htmlFor={id('phone')}>Mobile number</label>
          <input id={id('phone')} className={field} type="tel" inputMode="numeric" maxLength={18} placeholder="10 digits" value={m.phone} onChange={set('phone')} {...tie('phone')} autoComplete={i === 0 ? 'tel-national' : 'off'} />
          {msg('phone')}
        </div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor={id('college')}>College</label>
          <CollegeInput id={id('college')} value={m.college} onChange={(v) => onChange({ ...m, college: v })} />
          {msg('college')}
        </div>
        <div>
          <label className={label} htmlFor={id('branch')}>Branch {opt}</label>
          <input id={id('branch')} className={field} value={m.branch} onChange={set('branch')} placeholder="e.g. CSE-DS" maxLength={60} />
        </div>
        <div>
          <label className={label} htmlFor={id('roll')}>College roll number {opt}</label>
          <input id={id('roll')} className={field} value={m.roll} onChange={set('roll')} placeholder="e.g. 23311A6701" maxLength={30} autoComplete="off" autoCapitalize="characters" />
        </div>
        <div>
          <label className={label} htmlFor={id('year')}>Year of study</label>
          <select id={id('year')} className={field} value={m.year} onChange={set('year')} {...tie('year')}>
            <option value="">Select…</option>
            {[1, 2, 3, 4].map((y) => <option key={y} value={y}>{['1st', '2nd', '3rd', '4th'][y - 1]} year</option>)}
          </select>
          {msg('year')}
        </div>
      </div>
      </div>
    </fieldset>
  );
};

function check(d: Draft, s: any) {
  const e: Record<string, string> = {};
  if (s.teamMode === 'team' && d.team_name.trim().length < 2) e.team_name = 'Enter a team name.';
  d.members.forEach((m, i) => {
    if (m.name.trim().length < 2) e[`${i}.name`] = 'Enter the full name.';
    if (!EMAIL_RE.test(m.email.trim())) e[`${i}.email`] = 'Enter a valid email.';
    if (!/^[6-9]\d{9}$/.test(phone10(m.phone))) e[`${i}.phone`] = 'Enter a 10-digit mobile number.';
    if (m.college.trim().length < 2) e[`${i}.college`] = 'Enter the college.';
    if (!m.year) e[`${i}.year`] = 'Choose the year.';
  });
  const emails = d.members.map((m) => m.email.trim().toLowerCase());
  emails.forEach((em, i) => { if (em && emails.indexOf(em) !== i) e[`${i}.email`] = 'Each member needs a different email.'; });
  const phones = d.members.map((m) => phone10(m.phone));
  phones.forEach((p, i) => { if (p && phones.indexOf(p) !== i) e[`${i}.phone`] = 'Each member needs a different mobile number.'; });
  return e;
}
/** Walking past an empty field is not a mistake yet; typing something wrong in it is. */
const filled = (d: Draft, key: string) => (key === 'team_name' ? !!d.team_name : !!d.members[Number(key.split('.')[0])]?.[key.split('.')[1] as keyof MemberForm]);
/** The same rule as the server: +91, 0, spaces and dashes don't matter. */
const phone10 = (v: string) => v.replace(/[^\d+]/g, '').replace(/^(\+?91|0)(?=\d{10}$)/, '');

export const ideaBy = (s: { ideaDeadline?: string }) =>
  s.ideaDeadline ? new Date(s.ideaDeadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'the deadline';

const draftKey = (uid: string) => `hk-draft:${uid}`;
type Saved = Partial<Draft> & { _save?: { tab: string; n: number }; _seen?: string };
const localDraft = (uid: string): Saved | null => {
  try { return JSON.parse(localStorage.getItem(draftKey(uid)) || 'null'); } catch { return null; }
};

/* Autosave. Every keystroke is copied to this device; 700 ms after the last one it goes to the server, and once the
   server has it the device's copy is removed. So a copy on the device always means "typed here, not sent yet".
   One queue for the whole page and one request at a time. Every save says which tab it is from, a number that only goes
   up, and the last version this form has seen: the server uses them to ignore a late save and to spot another device's changes. */
type SaveState = 'idle' | 'saving' | 'saved' | 'retrying' | 'signed-out' | { problem: string } | { clash: Saved };
const TAB_ID = (() => {
  const fresh = Math.random().toString(36).slice(2, 12);
  try { const id = sessionStorage.getItem('hk-tab-id') || fresh; sessionStorage.setItem('hk-tab-id', id); return id; } catch { return fresh; }
})();
const stamp = (d: Saved | null) => (d?._save ? `${d._save.tab}:${d._save.n}` : '');
const same = (d: Saved | null) => JSON.stringify([d?.team_name, d?.problem, d?.members?.map((m) => [m.name, m.email, m.phone, m.college, m.branch, m.roll, m.year])]);
const queue = {
  next: null as Draft | null, loop: null as Promise<void> | null, timer: 0, tell: (_: SaveState) => {},
  local: '', // what this tab last copied to the device
  n: 0, seen: '', base: '', clash: null as Saved | null,
};
/** Forgets this device's copy, unless another tab has typed something newer into it. */
const dropLocal = (uid: string, always = false) => {
  try { if (always || localStorage.getItem(draftKey(uid)) === queue.local) localStorage.removeItem(draftKey(uid)); } catch { /* private mode */ }
};

async function saveDraft(d: Draft) {
  for (;;) {
    const n = (queue.n = Math.max(Date.now(), queue.n + 1));
    try {
      // keepalive: still delivered when the student closes the page or switches to another app.
      const r = await api('/student/draft', { method: 'PUT', body: { ...d, _save: { tab: TAB_ID, n, seen: queue.seen } }, keepalive: true, signal: AbortSignal.timeout?.(25_000) });
      if (r.stale) { queue.n = r.n; continue; } // this device's clock went backwards
      queue.seen = `${TAB_ID}:${n}`;
      return;
    } catch (e: any) {
      const other: Saved | undefined = e.data?.draft;
      if (!other) throw e;
      if (same(other) !== same(d) && same(other) !== queue.base) { queue.clash = other; throw e; }
      queue.seen = stamp(other); // only our own earlier save, whose reply never reached us
    }
  }
}

function sendDraft(uid: string) {
  clearTimeout(queue.timer);
  if (queue.loop || !queue.next || queue.clash) return;
  queue.loop = (async () => {
    while (queue.next) {
      const body = queue.next;
      try {
        await saveDraft(body);
        if (queue.next === body) { queue.next = null; dropLocal(uid); queue.tell('saved'); }
      } catch (e: any) {
        if (queue.clash) queue.tell({ clash: queue.clash });
        else if (e.status === 401) queue.tell('signed-out');
        else if (e.status >= 400 && e.status < 500 && e.status !== 429) queue.tell({ problem: e.message });
        else { queue.tell('retrying'); queue.timer = window.setTimeout(() => sendDraft(uid), 4000); } // no internet, or the server is waking up
        break;
      }
    }
  })().finally(() => { queue.loop = null; });
}

function useAutosave(uid: string, d: Draft, unsent: boolean) {
  const [state, draw] = useState<SaveState>(() => (queue.clash ? { clash: queue.clash } : 'idle'));
  // Draws only when the label really changes. Setting it again for every letter made React redo the form after each one, and very fast typing hit its limit.
  const shown = useRef(state);
  const setState = (x: SaveState) => { if (shown.current !== x) { shown.current = x; draw(x); } };
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; if (!unsent && !queue.next) return; }
    queue.local = JSON.stringify({ ...d, _seen: queue.seen });
    try { localStorage.setItem(draftKey(uid), queue.local); } catch { /* private mode / full: the server copy still saves */ }
    queue.next = d;
    if (shown.current !== 'signed-out' && typeof shown.current !== 'object') setState('saving');
    clearTimeout(queue.timer);
    queue.timer = window.setTimeout(() => sendDraft(uid), 700);
  }, [d]);
  useEffect(() => {
    queue.tell = setState;
    const now = () => sendDraft(uid);
    const hidden = () => { if (document.visibilityState === 'hidden') now(); };
    window.addEventListener('online', now);
    window.addEventListener('pagehide', now);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('online', now);
      window.removeEventListener('pagehide', now);
      document.removeEventListener('visibilitychange', hidden);
      queue.tell = () => {};
      now();
    };
  }, [uid]);
  const settle = (other: Saved) => { queue.seen = stamp(other); queue.clash = null; setState('saving'); sendDraft(uid); };
  return [state, settle] as const;
}

/** Stays in view while scrolling through four members, so a student always knows whether their typing is safe. */
const SaveStatus: React.FC<{ state: SaveState; onKeep: (other: Saved) => void; onTake: (other: Saved) => void }> = ({ state, onKeep, onTake }) => {
  if (state === 'idle') return null;
  if (typeof state === 'object' && 'clash' in state) {
    const o = state.clash;
    const filled = o.members?.map((m) => m.name).filter(Boolean).join(', ');
    return (
      <div className="px sticky bottom-3 z-20 space-y-3 p-4 text-sm" style={{ ['--pc' as string]: '#ffcb47' }} role="alert">
        <p><b>You also changed this form on another device or tab.</b> Which one should we keep?</p>
        <p className="break-words text-[#bdb8e0]">The other one{o._save && `, saved ${new Date(o._save.n).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`}: <span className="text-white">{o.team_name || 'no team name'}</span>{filled && ` · ${filled}`}</p>
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => onKeep(o)} className={`${ghostBtn} min-h-11`}>Keep this one</button>
          <button type="button" onClick={() => onTake(o)} className={`${ghostBtn} min-h-11`}>Use the other</button>
        </div>
      </div>
    );
  }
  const bad = state !== 'saving' && state !== 'saved';
  return (
    <div className="pointer-events-none sticky bottom-3 z-20 flex justify-center pb-[env(safe-area-inset-bottom)]" role="status">
      <span className={`pointer-events-auto inline-flex items-center gap-2 border-2 bg-[#0c0a1f] px-3.5 py-2 text-sm ${bad ? 'border-amber-300/70 text-amber-100' : 'border-[#3d2f85] text-[#d6d1f5]'}`}>
        {state === 'saving' && <><Loader2 className="h-4 w-4 animate-spin" /> Saving…</>}
        {state === 'saved' && <><CloudCheck className="h-4 w-4 text-[#5ff0e6]" /> Saved</>}
        {bad && <AlertTriangle className="h-4 w-4 shrink-0" />}
        {state === 'retrying' && 'No connection. Your typing is kept on this device and will be saved when you\'re back online.'}
        {state === 'signed-out' && <span>You've been signed out. Your typing is kept on this device. <a href={signInUrl('/register')} className="font-semibold text-[#5ff0e6] underline">Sign in again</a></span>}
        {typeof state === 'object' && <span>Not saved: {state.problem}</span>}
      </span>
    </div>
  );
};

const DetailsForm: React.FC<{ s: any; user: any; live: Draft | null; server: Saved | null; onEdit: (d: Draft) => void; onReview: () => void }> = ({ s, user, live, server, onEdit, onReview }) => {
  const [params, setParams] = useSearchParams();
  const problems = useProblems();
  const minM =s.teamMode === 'individual' ? 1 : s.teamMin;
  const maxM = s.teamMode === 'individual' ? 1 : s.teamMax;
  // `live` is what was typed since the page opened (coming back from the review step); then anything this device
  // couldn't send; then the server's copy, which may have been typed on another device.
  const [unsent] = useState(() => (live ? null : localDraft(user.id)));
  // A problem picked on the hackathon page (?ps=GAI-03) replaces the one in the draft, once.
  const [picked] = useState(() => {
    let ps = params.get('ps');
    try { ps ||= sessionStorage.getItem(PICKED); } catch { /* private mode */ }
    return ps && /^[A-Z]{3,4}-\d{2}$/.test(ps) ? ps : '';
  });
  const fill = (from: Saved | null): Draft => {
    const members = (from?.members?.length ? from.members : [blankMember()]).map((m) => ({ ...blankMember(), ...m }));
    members[0] = { ...members[0], email: user.email, name: members[0].name || user.name || '' };
    while (members.length < minM) members.push(blankMember());
    return { team_name: from?.team_name || '', problem: from?.problem || '', members: members.slice(0, maxM) };
  };
  const [d, setD] = useState<Draft>(() => {
    const start = fill(live || unsent || queue.next || server);
    if (!live) { queue.seen = unsent ? unsent._seen || '' : stamp(server); queue.base = same(start); }
    return picked && !start.problem ? { ...start, problem: picked } : start;
  });
  // They already had a problem statement saved and picked another one on the hackathon page: never swap it without asking.
  const [swap, setSwap] = useState(() => (picked && d.problem && d.problem !== picked ? picked : ''));
  const title = (id: string) => `${id}${problems.find((p) => p.id === id) ? ` · ${problems.find((p) => p.id === id)!.title}` : ''}`;
  const wrong = check(d, s);
  const [left, setLeft] = useState<Set<string>>(() => new Set()); // fields the student has been in and left
  const [tried, setTried] = useState(false); // pressed Review once: now show everything that is missing
  const errors = Object.fromEntries(Object.entries(wrong).filter(([k]) => tried || (left.has(k) && filled(d, k))));
  const leave = (key: string) => setLeft((x) => (x.has(key) ? x : new Set(x).add(key)));
  const [saved, settle] = useAutosave(user.id, d, !!unsent || (!!picked && d.problem === picked));
  useEffect(() => { onEdit(d); }, [d]);
  useEffect(() => {
    clearTabState('ps');
    if (params.has('ps')) setParams((p) => { const n = new URLSearchParams(p); n.delete('ps'); return n; }, { replace: true });
  }, []);

  const setMember = (i: number) => (m: MemberForm) => setD((x) => ({ ...x, members: x.members.map((o, j) => (j === i ? m : o)) }));

  return (
    <form className="space-y-6" noValidate onSubmit={(e) => {
      e.preventDefault();
      setTried(true);
      const firstKey = Object.keys(wrong)[0];
      if (firstKey) { document.getElementById(firstKey === 'team_name' ? 'team_name' : `m${firstKey.replace('.', '-')}`)?.focus(); return; }
      onReview();
    }}>
      <section className="border-2 border-[#3d2f85] bg-[#0f0c26] p-4 text-sm leading-relaxed text-[#d6d1f5] sm:p-5" aria-label="How it works">
        <p><b className="text-white">You are the team leader.</b> You register and pay once for the whole team, and our emails come to you.</p>
        <p className="mt-2">Your members don't need to register. After the payment is approved, each of them signs in with the email you enter here and opens their own entry pass. So please check every email twice.</p>
      </section>
      <div className={card}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-xl">Team details</h2>
          <span className="inline-flex items-center gap-1.5 text-xs text-[#a49fcf]"><CloudCheck className="w-3.5 h-3.5" /> Saves as you type</span>
        </div>
        <div className="mt-5 grid sm:grid-cols-2 gap-4">
          {s.teamMode === 'team' && (
            <div>
              <label className={label} htmlFor="team_name">Team name</label>
              <input id="team_name" className={field} value={d.team_name} maxLength={40} onBlur={() => leave('team_name')} aria-invalid={!!errors.team_name} aria-describedby={errors.team_name ? 'team_name-err' : undefined} onChange={(e) => setD({ ...d, team_name: e.target.value })} />
              {errors.team_name && <p id="team_name-err" className="mt-1 text-sm text-rose-300">{errors.team_name}</p>}
            </div>
          )}
          <div className={s.teamMode === 'team' ? '' : 'sm:col-span-2'}>
            <label className={label} htmlFor="problem">Problem statement {opt}</label>
            <select id="problem" className={field} value={d.problem} onChange={(e) => { setSwap(''); setD({ ...d, problem: e.target.value }); }}>
              <option value="">Decide later</option>
              {d.problem && !problems.length && <option value={d.problem}>{d.problem}</option>}
              {[...new Set(problems.map((p) => p.track))].map((track) => (
                <optgroup key={track} label={track}>
                  {problems.filter((p) => p.track === track).map((p) => <option key={p.id} value={p.id}>{p.id} · {p.title}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          {swap && (
            <div className="border-2 border-[#ffcb47]/60 bg-[#ffcb47]/10 p-4 text-sm sm:col-span-2" role="alert">
              <p className="break-words">Your saved problem statement is <b>{title(d.problem)}</b>. Change it to <b>{title(swap)}</b>?</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <button type="button" onClick={() => setSwap('')} className={`${ghostBtn} min-h-11`}>Keep {d.problem}</button>
                <button type="button" onClick={() => { setD({ ...d, problem: swap }); setSwap(''); }} className={`${ghostBtn} min-h-11`}>Change to {swap}</button>
              </div>
            </div>
          )}
          {(() => {
            const p = problems.find((x) => x.id === d.problem);
            return p ? (
              <p className="sm:col-span-2 -mt-1 text-xs leading-relaxed text-[#a49fcf]">
                <b className="text-[#5ff0e6]">{p.id}</b> · {p.track} · {p.core}{' '}
                <Link to="/hackathon#problems" className="text-[#5ff0e6] hover:underline whitespace-nowrap">See all problems</Link>
              </p>
            ) : (
              <p className="sm:col-span-2 -mt-1 text-xs text-[#8f89bf]">
                Browse the full briefs on the <Link to="/hackathon#problems" className="text-[#5ff0e6] hover:underline">problem statements page</Link>.
              </p>
            );
          })()}
        </div>
      </div>

      {d.members.map((m, i) => (
        <MemberFields key={i} m={m} i={i} locked={i === 0} err={errors} onLeave={leave} missing={Object.keys(wrong).filter((k) => k.startsWith(`${i}.`)).length} onChange={setMember(i)}
          onRemove={i >= minM ? () => setD({ ...d, members: d.members.filter((_, j) => j !== i) }) : undefined} />
      ))}

      {d.members.length < maxM && (
        <button type="button" onClick={() => setD({ ...d, members: [...d.members, blankMember()] })} className={`${ghostBtn} w-full`}>
          <Plus className="w-4 h-4" /> Add team member ({d.members.length}/{maxM})
        </button>
      )}

      <div className="flex items-center justify-between gap-4 border-2 border-[#2b2160] px-4 py-3">
        <span className="text-sm text-[#bdb8e0]">Registration fee{s.feeMode === 'per_member' ? ` (${inr(s.fee)} × ${d.members.length})` : ' (whole team)'}</span>
        <span className="text-xl font-extrabold tabular-nums">{inr(s.feeMode === 'per_team' ? s.fee : s.fee * d.members.length)}</span>
      </div>
      {tried && Object.keys(wrong).length > 0 && (
        <ErrorBox>
          <p className="font-semibold">Please fix {Object.keys(wrong).length === 1 ? 'this' : `these ${Object.keys(wrong).length} things`} first:</p>
          <ul className="mt-1 list-disc pl-5">{Object.entries(wrong).slice(0, 6).map(([k, text]) => <li key={k}>{k === 'team_name' ? '' : k.startsWith('0.') ? 'Team leader: ' : `Member ${Number(k.split('.')[0]) + 1}: `}{text}</li>)}{Object.keys(wrong).length > 6 && <li>and {Object.keys(wrong).length - 6} more</li>}</ul>
        </ErrorBox>
      )}
      <button className={primaryBtn}>Review details <ArrowRight className="w-4 h-4" /></button>
      <SaveStatus state={saved} onKeep={settle} onTake={(other) => { queue.next = null; settle(other); setD(fill(other)); setTried(false); setLeft(new Set()); }} />
    </form>
  );
};

const Review: React.FC<{ d: Draft; s: any; onBack: () => void; onSubmitted: () => void }> = ({ d, s, onBack, onSubmitted }) => {
  const problems = useProblems();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fee = s.feeMode === 'per_team' ? s.fee : s.fee * d.members.length;
  const [inLine, setInLine] = useState(0); // above 0 while many teams submit together and we wait for our turn
  const [justFilled, setJustFilled] = useState(false); // the last place went while they were on this page
  const waiting = s.window.waitlist || justFilled;
  const submit = async () => {
    setBusy(true);
    setErr('');
    try {
      // Let any autosave still on its way land first, so it can't replace these details.
      clearTimeout(queue.timer);
      queue.next = null;
      await queue.loop;
      await saveDraft(d).catch((e) => { queue.next = d; throw e; }); // still unsent: the form sends it if they go back
      await api(`/student/submit${waiting ? '?waitlist=1' : ''}`, { method: 'POST', retry: true, onLine: setInLine });
      onSubmitted();
    } catch (e: any) {
      if (e.status === 409 && /join the waiting list/.test(e.message)) { setJustFilled(true); loadSettings(); }
      else setErr(e.status === 401 ? 'You have been signed out. Go back to the form and sign in again. Your details are kept on this device.' : e.message);
    } finally {
      setBusy(false);
      setInLine(0);
    }
  };
  return (
    <div className="space-y-6">
      <div className={card}>
        <h2 className="text-xl">Check everything</h2>
        <p className="mt-1 text-sm text-[#bdb8e0]">After you submit, changes go through the organisers.</p>
        <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          {s.teamMode === 'team' && <><dt className="text-[#8f89bf]">Team</dt><dd className="font-semibold">{d.team_name}</dd></>}
          <dt className="text-[#8f89bf]">Problem</dt><dd>{d.problem ? `${d.problem} · ${problems.find((p) => p.id === d.problem)?.title || ''}` : 'Decide later'}</dd>
          <dt className="text-[#8f89bf]">Fee</dt><dd className="font-bold">{waiting ? <>{inr(fee)}, <span className="text-[#ffcb47]">only if a place opens</span></> : inr(fee)}</dd>
        </dl>
        <ul className="mt-5 grid sm:grid-cols-2 gap-3">
          {d.members.map((m, i) => (
            <li key={i} className="border-2 border-[#2b2160] p-3.5 text-sm space-y-1 min-w-0">
              <p className="font-semibold text-white">{m.name}{i === 0 && <span className="ml-1.5 text-[10px] text-[#5ff0e6]">LEADER</span>}</p>
              <p className="text-[#d6d1f5] break-all">{m.email}</p>
              <p className="text-[#d6d1f5]">{m.phone}</p>
              <p className="text-[#bdb8e0]">{m.college}</p>
              <p className="text-[#bdb8e0]">{[m.branch, m.roll.toUpperCase(), m.year && `Year ${m.year}`].filter(Boolean).join(' · ')}</p>
            </li>
          ))}
        </ul>
      </div>
      {waiting && (
        <div className="border-2 border-[#ffcb47]/60 bg-[#ffcb47]/10 p-4 text-sm leading-relaxed" role="alert">
          <p className="font-semibold text-white">{justFilled ? 'The last place was taken a moment ago.' : s.spotsLeft ? 'Other teams are already waiting, and free places go to them first.' : 'All places are taken.'} You can join the waiting list.</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[#d6d1f5]">
            <li>It's free. Please don't pay anything now.</li>
            <li>Places go to waiting teams in order. If one opens, we email you, and then you pay.</li>
            <li>You can leave the list any time from your dashboard.</li>
          </ul>
        </div>
      )}
      {inLine > 0 && (
        <div className="flex gap-2.5 border-2 border-[#5ff0e6]/50 bg-[#0f2430] px-4 py-3 text-sm" role="status">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#5ff0e6]" aria-hidden />
          <p><b>You're in line.</b> Many teams are registering right now. Your details are saved. Keep this page open; it goes on by itself, usually within a few minutes.</p>
        </div>
      )}
      {err && <ErrorBox>{err}</ErrorBox>}
      <p className="text-sm leading-relaxed text-[#bdb8e0]">By submitting, you confirm your teammates agreed to share these details with us, and that your team accepts our <Link to="/terms" target="_blank" className="text-[#5ff0e6] underline">terms</Link> (including refunds) and <Link to="/privacy" target="_blank" className="text-[#5ff0e6] underline">privacy policy</Link>. We delete everything by 20 April 2027.</p>
      <div className="grid sm:grid-cols-[auto_1fr] gap-3">
        <button onClick={onBack} disabled={busy} className={`${ghostBtn} min-h-11`}><ArrowLeft className="w-4 h-4" /> Edit</button>
        <button onClick={submit} disabled={busy} className={primaryBtn}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} {busy ? 'Submitting…' : waiting ? 'Join the waiting list' : 'Submit & proceed to pay'}</button>
      </div>
    </div>
  );
};

/* ---------- Payment ---------- */
const CopyBtn: React.FC<{ text: string; label: string }> = ({ text, label: what }) => {
  const [ok, setOk] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); } catch {
      // Some phone browsers don't allow the modern way.
      const t = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
      t.style.cssText = 'position:fixed;opacity:0';
      document.body.append(t); t.select();
      const done = document.execCommand('copy');
      t.remove();
      if (!done) return void window.prompt(`Copy the ${what}:`, text);
    }
    setOk(true); setTimeout(() => setOk(false), 1500);
  };
  return (
    <button type="button" onClick={copy}
      className="-my-3 inline-flex min-h-11 items-center gap-1 px-2 align-middle text-sm text-[#5ff0e6] hover:underline" aria-label={`Copy ${what}`}>
      {ok ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {ok ? 'Copied' : 'Copy'}
    </button>
  );
};

async function shrinkIfHuge(file: File): Promise<File> {
  // Receipts over 2 MB (phone photos) are re-encoded to a readable JPEG; small files and PDFs are untouched.
  if (!file.type.startsWith('image/') || file.size <= 2 * 1024 * 1024) return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85));
  return blob ? new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' }) : file;
}

/** Also used for accommodation, with its own `endpoint` and `title`. */
export const PayStep: React.FC<{ s: any; reg: any; lastPayment: any; onDone: () => void; endpoint?: string; title?: string }> = ({ s, reg, lastPayment, onDone, endpoint = '/student/payment', title }) => {
  const amount = reg.fee_expected as number;
  const [qrUrl, setQrUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [drag, setDrag] = useState(false);
  // Kept through a refresh: phones often drop this tab while the student is in their UPI app. (The screenshot can't be kept; they choose it again.)
  const kept = `pay:${endpoint}:${reg.ref}:`;
  const [utr, setUtr] = useTabState(`${kept}utr`, () => '');
  const [claimed, setClaimed] = useTabState(`${kept}amount`, () => String(amount));
  const [paidOn, setPaidOn] = useTabState(`${kept}date`, () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10));
  const [progress, setProgress] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad/i.test(navigator.userAgent);
  const link = s.upiId ? upiLink(s, amount, reg.ref) : '';
  const ownQr: string | undefined = s.qrByAmount?.[String(amount)]; // organiser's own fixed-amount QR images, one per team size

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const pick = (f: File | undefined | null) => {
    setErr('');
    if (!f) return;
    if (!/^(image\/(png|jpe?g|webp)|application\/pdf)$/.test(f.type)) return setErr('Use a PNG, JPG, WEBP or PDF file.');
    if (f.size > MAX_FILE) return setErr('That file is over 10 MB.');
    setFile(f);
    setPreview(URL.createObjectURL(f));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!file) return setErr('Attach your payment screenshot or PDF receipt.');
    const u = utr.replace(/\s/g, '').toUpperCase();
    if (!/^[A-Z0-9]{8,35}$/.test(u)) return setErr('Enter the UPI transaction ID / UTR (letters and numbers, as shown in your app).');
    try {
      setProgress(0);
      const up = await upload<{ fileId: string }>('/student/receipt', await shrinkIfHuge(file), setProgress);
      await api(endpoint, { method: 'POST', retry: true, body: { fileId: up.fileId, utr: u, amount: Number(claimed), paidOn } });
      clearTabState(kept);
      onDone();
    } catch (e: any) {
      setErr(e.message);
      setProgress(null);
    }
  };

  if (!s.paymentsOpen) return <div className={card}><h2 className="text-xl">Payments are closed right now</h2><p className="mt-2 text-sm text-[#bdb8e0]">Your registration {reg.ref} is saved. Please come back here later to pay.</p></div>;
  if (!link && !ownQr && !s.qrFileId) return <div className={card}><h2 className="text-xl">Payment details are coming soon</h2><p className="mt-2 text-sm text-[#bdb8e0]">Your registration <b className="font-mono text-white">{reg.ref}</b> is saved. The payment QR hasn't been published yet, so please don't pay anyone. Come back to this page soon to pay {inr(amount)}.</p></div>;

  return (
    <div className="space-y-6">
      {lastPayment && ['rejected', 'resubmit'].includes(lastPayment.status) && (
        <ErrorBox><b>{lastPayment.status === 'rejected' ? 'Your last payment was not verified.' : 'Please resubmit your payment details.'}</b> {lastPayment.reason}{lastPayment.status === 'resubmit' && ' You do not need to pay again — just upload a clear receipt with the correct details.'}</ErrorBox>
      )}
      {reg.pay_by && (
        <div className="flex gap-2.5 border-2 border-[#ffcb47]/60 bg-[#ffcb47]/10 px-4 py-3 text-sm" role="status">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#ffcb47]" aria-hidden />
          <p>Your place is held until <b>{inIST(reg.pay_by)} IST</b>. Pay and upload your proof before then. Once it is uploaded, your place stays yours while we check it.</p>
        </div>
      )}
      <div className={card}>
        {reg.idea_status === 'shortlisted' && <p className="mb-4 text-sm text-[#5ff0e6]">🎉 Your team is shortlisted! Pay the hackathon fee to confirm your place.</p>}
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-xl">Pay {inr(amount)}{title && <span className="text-sm font-normal text-[#bdb8e0]"> · {title}</span>}{reg.stage === 'ideathon' && <span className="text-sm font-normal text-[#bdb8e0]"> · ideathon entry fee</span>}</h2>
          <span className="text-sm text-[#bdb8e0]">Registration ID <b className="text-white font-mono">{reg.ref}</b> <CopyBtn text={reg.ref} label="registration ID" /></span>
        </div>
        <div className="mt-5 grid md:grid-cols-2 gap-6 items-start">
          <div className="text-center">
            {isMobile && link && (
              // You can't scan a QR with the phone that shows it, so on phones the app button comes first.
              <div className="mb-6 border-b border-white/10 pb-5">
                <a href={link} className={primaryBtn}><Smartphone className="w-5 h-5" /> Pay {inr(amount)} in a UPI app</a>
                <p className="mt-3 text-xs text-[#a49fcf]">Doesn't open, or your app refuses? Download the QR below, then choose "Upload from gallery" in your UPI app's scanner.</p>
              </div>
            )}
            {ownQr && (
              <>
                <img src={`/api/files/${ownQr}`} alt={`Payment QR for ${inr(amount)}`} className="inline-block w-56 h-auto rounded" />
                <p className="mt-2 text-xs text-[#8f89bf]">This QR already has the exact amount ({inr(amount)}). Add your registration ID in the payment note if your app allows it.</p>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <a href={`/api/files/${ownQr}?download=1`} className={ghostBtn}><Download className="w-4 h-4" /> Download QR</a>
                </div>
              </>
            )}
            {link && !ownQr && (
              <>
                <div className="inline-block bg-white p-3"><QrImage data={link} size={200} alt={`UPI QR for ${inr(amount)}`} onReady={setQrUrl} /></div>
                <p className="mt-2 text-xs text-[#8f89bf]">This QR already has the exact amount and your registration ID.</p>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {qrUrl && <a href={qrUrl} download={`HACK-INFI-${reg.ref}-pay.png`} className={ghostBtn}><Download className="w-4 h-4" /> Download QR</a>}
                </div>
              </>
            )}
            {s.qrFileId && !ownQr && (
              <div className={link ? 'mt-6 pt-5 border-t border-white/10' : ''}>
                <p className="text-xs text-[#bdb8e0] mb-2">{link ? 'Or scan our official QR and type the amount:' : 'Scan our official QR and pay exactly this amount:'}</p>
                <img src={`/api/files/${s.qrFileId}`} alt="Official Infinitix payment QR" className="inline-block w-52 h-auto bg-white p-2" />
                <div className="mt-2"><a href={`/api/files/${s.qrFileId}?download=1`} className={ghostBtn}><Download className="w-4 h-4" /> Download QR</a></div>
              </div>
            )}
          </div>
          <div className="space-y-3 text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              <dt className="text-[#8f89bf]">Amount</dt><dd className="font-extrabold text-lg">{inr(amount)}</dd>
              <dt className="text-[#8f89bf]">Pay to</dt><dd><b>{s.upiName}</b>{!/infinitix/i.test(s.upiName) && <span className="mt-0.5 block text-xs leading-relaxed text-[#bdb8e0]">Collects the fees for The Infinitix Club. Your UPI app should show this name. If it shows someone completely different, stop and don't pay.</span>}</dd>
              {s.upiId && <><dt className="text-[#8f89bf]">UPI ID</dt><dd className="font-mono break-all">{s.upiId} <CopyBtn text={s.upiId} label="UPI ID" /></dd></>}
              <dt className="text-[#8f89bf]">Note</dt><dd className="font-mono">HACK-INFI {reg.ref}</dd>
            </dl>
            <ol className="list-decimal pl-5 space-y-1.5 text-[#d6d1f5]">
              <li>Scan with PhonePe, Google Pay, Paytm or any UPI app.</li>
              <li>Pay <b>exactly {inr(amount)}</b>. Some apps let you edit the amount — please don't.</li>
              <li>Add <b className="font-mono">{reg.ref}</b> in the payment note if your app allows it.</li>
              <li>Screenshot the success screen and upload it below with the UTR.</li>
            </ol>
            <p className="text-sm text-[#d6d1f5]">The fee is not refunded if your team cancels. <Link to="/terms#refunds" target="_blank" className="text-[#5ff0e6] underline">Refund terms</Link></p>
            <p className="text-xs text-[#8f89bf]">Upload the screenshot that shows the <b>amount, "Successful" and the UPI transaction ID / UTR</b> (open the payment's details in your app) — it gets checked faster. An organiser still matches every receipt against our account before confirming. Edited or reused screenshots are rejected.</p>
          </div>
        </div>
      </div>

      <form onSubmit={submit} className={`${card} space-y-5`}>
        <h2 className="text-xl">Upload your payment proof</h2>
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
          className={`border-2 border-dashed ${drag ? 'border-[#5ff0e6] bg-[#5ff0e6]/5' : 'border-[#3d2f85]'} p-5 text-center`}
        >
          <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="sr-only" id="receipt" onChange={(e) => pick(e.target.files?.[0])} />
          {!file ? (
            <label htmlFor="receipt" className="cursor-pointer block py-4">
              <Upload className="w-8 h-8 mx-auto text-[#b57bff]" />
              <span className="mt-2 block font-semibold">Drop the screenshot here, or tap to choose</span>
              <span className="block text-xs text-[#8f89bf] mt-1">PNG, JPG, WEBP or PDF · up to 10 MB · gallery works on phones</span>
            </label>
          ) : (
            <div className="space-y-3">
              {file.type === 'application/pdf'
                ? <object data={preview} type="application/pdf" className="w-full h-72 bg-white" aria-label="PDF preview"><p className="flex items-center justify-center gap-2 py-6"><FileText className="w-5 h-5" /> {file.name}</p></object>
                : <img src={preview} alt="Receipt preview" className="mx-auto max-h-80 w-auto" />}
              <div className="flex items-center justify-center gap-3 text-xs text-[#bdb8e0]">
                <span className="truncate max-w-[60%]">{file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB</span>
                <label htmlFor="receipt" className="cursor-pointer text-[#5ff0e6] hover:underline inline-flex items-center gap-1"><RefreshCw className="w-3.5 h-3.5" /> Replace</label>
              </div>
            </div>
          )}
        </div>
        <div className="grid sm:grid-cols-3 gap-4">
          <div className="sm:col-span-3">
            <label className={label} htmlFor="utr">UPI transaction ID / UTR</label>
            <input id="utr" className={`${field} font-mono uppercase`} value={utr} onChange={(e) => setUtr(e.target.value)} placeholder="e.g. 412345678901" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
          </div>
          <div>
            <label className={label} htmlFor="amt">Amount paid (₹)</label>
            <input id="amt" className={field} inputMode="numeric" value={claimed} onChange={(e) => setClaimed(e.target.value.replace(/\D/g, ''))} />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="paidon">Payment date</label>
            <input id="paidon" type="date" className={`${field} [color-scheme:dark]`} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </div>
        </div>
        {claimed && Number(claimed) !== amount && <p className="text-xs text-amber-200">That's different from {inr(amount)}. If you paid a different amount, an organiser will contact you.</p>}
        {err && <ErrorBox>{err}</ErrorBox>}
        {progress !== null && (
          <div aria-live="polite">
            <div className="h-2 bg-white/10"><div className="h-2 bg-[#5ff0e6] transition-all" style={{ width: `${progress}%` }} /></div>
            <p className="mt-1 text-xs text-[#8f89bf]">{progress < 100 ? `Uploading… ${progress}%` : 'Saving…'}</p>
          </div>
        )}
        <button className={primaryBtn} disabled={progress !== null}>{progress !== null && <Loader2 className="h-4 w-4 animate-spin" />} {progress !== null ? 'Sending…' : 'Submit payment for verification'}</button>
      </form>
      <Help regRef={reg.ref} title="Paid, but something went wrong?" text="Don't pay a second time. Keep your screenshot and contact us. We can add the payment for you." />
    </div>
  );
};

/* ---------- Page ---------- */
export const Register: React.FC = () => {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const auth = useApi('/auth/me');
  const settings = useSettings();
  const user = auth.data?.user;
  const me = useApi(user ? '/student/me' : null, [user?.id]);
  const expired = me.error?.status === 401; // signed out since this page opened
  // Review is its own history entry, so the phone's Back button returns to the form instead of leaving the page.
  const inReview = params.get('step') === 'review';
  // The form's latest content, kept here so the review step always shows it. Not state: that would draw the whole page again for every letter typed.
  const live = useRef<Draft | null>(null);
  const reg = me.data?.registration;
  const s = settings.data;

  useEffect(() => { document.title = `Register — ${EVENT.name} ${EVENT.edition}`; }, []);
  // Submitted (maybe on another device): a leftover copy of the form has no use here any more.
  useEffect(() => { if (user && reg && reg.status !== 'draft') dropLocal(user.id, true); }, [user, reg]);
  useEffect(() => {
    // Anything past payment, or a team member's view, lives on the dashboard.
    if (me.data?.asMember || (reg && (['pending', 'under_review', 'approved', 'refunded'].includes(reg.payment_status) || reg.status === 'cancelled'))) nav('/hackathon/me', { replace: true });
  }, [me.data, reg, nav]);

  const loading = auth.loading || settings.loading || (user && !me.data && !me.error);
  const failed = auth.error || settings.error || (me.data || expired ? null : me.error);
  const notNow = s && !s.window.open;

  let body: React.ReactNode;
  let step = 0;
  if (loading) body = <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-[#b57bff]" aria-label="Loading" /></div>;
  else if (failed) body = <ErrorBox>{(failed as Error).message} <button className="underline ml-1" onClick={() => { auth.reload(); settings.reload(); me.reload(); }}>Retry</button></ErrorBox>;
  else if (!user || expired) body = <SignIn devLogin={!!auth.data?.devLogin} error={expired ? 'expired' : params.get('auth_error')} />;
  else if (!reg || reg.status === 'draft') {
    if (notNow) {
      body = (
        <div className="space-y-6">
          <div className={`${card} text-center`}>
            <h2 className="text-xl">{registration(s).cta}</h2>
            <p className="mt-2 text-[15px] text-[#d6d1f5]">{s.window.reason}</p>
            {reg && <p className="mt-2 text-sm text-[#bdb8e0]">The details you typed are saved, but your team is <b className="text-white">not registered</b>.</p>}
            <Link to="/hackathon" className={`${ghostBtn} mt-5 min-h-11`}>Back to {EVENT.name}</Link>
          </div>
          <Help regRef={reg?.ref} />
        </div>
      );
    } else if (inReview && live.current && !Object.keys(check(live.current, s)).length) { step = 2; body = <Review d={live.current} s={s} onBack={() => nav(-1)} onSubmitted={() => { dropLocal(user.id, true); nav('/register', { replace: true }); me.reload(); }} />; }
    else { step = 1; body = <DetailsForm s={s} user={user} live={live.current} server={reg?.draft || null} onEdit={(d) => { live.current = d; }} onReview={() => { nav('/register?step=review'); window.scrollTo(0, 0); }} />; }
  } else if (reg.status === 'waitlisted') {
    step = 3;
    body = <div className={card}><h2 className="text-xl">You're {me.data.waitingPosition ? `number ${me.data.waitingPosition} ` : ''}on the waiting list</h2><p className="mt-2 text-[15px] text-[#d6d1f5]">Your details are saved with the ID <b className="font-mono text-white">{reg.ref}</b>. Please <b>don't pay yet</b>. If a place opens for you, we'll email {user.email}.</p><Link to="/hackathon/me" className={`${ghostBtn} mt-5 min-h-11`}>Open my dashboard</Link></div>;
  } else {
    step = 3;
    body = <PayStep s={s} reg={reg} lastPayment={me.data?.payments?.[0]} onDone={() => nav('/hackathon/me')} />;
  }

  return (
    <Shell user={user}>
      <h1 className="hk-title text-center text-xl sm:text-3xl leading-snug">Register your team</h1>
      {user && step > 0 && step < 3 && <RegisterNote className="mt-3 text-center text-sm font-semibold text-[#5ff0e6]" />}
      {s?.demoMode && <p className="mt-3 text-center text-xs text-amber-300">Demo mode — registrations here are test data.</p>}
      <div className="mt-8"><Steps at={user ? step : 0} /></div>
      {body}
      {(step === 1 || step === 2 || (!user && !loading)) && !notNow && <div className="mt-8"><Help regRef={reg?.ref} title="Problem with the website?" /></div>}
    </Shell>
  );
};
