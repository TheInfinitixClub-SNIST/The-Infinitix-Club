// HACK-INFI organiser console at /claude (never linked from the public site; every API call is role-checked server-side).
import React, { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  LayoutDashboard, Users, UsersRound, Wallet, ScanLine, ClipboardCheck, Mail, Megaphone, Sheet, FileDown, Settings as Cog,
  ShieldCheck, ScrollText, LogOut, Menu, X, Loader2, AlertTriangle, Info, CheckCircle2, ExternalLink, Trophy, Lightbulb, BedDouble, Bus, UserPlus, Activity,
} from 'lucide-react';
import { Manual } from './Manual.tsx';
import { System } from './System.tsx';
import { Stays } from './Stays.tsx';
import { Buses } from './Buses.tsx';
import { Ideas } from './Ideas.tsx';
import { useApi, signInUrl, signOut, AUTH_ERRORS, inr, when } from '../../lib/hk.ts';
const InfinitixBadge: React.FC<{ size: number }> = ({ size }) => (
  <span className="inline-flex items-center rounded-md bg-white px-1.5 py-1"><img src="/infinitix_logo_1.png" alt="The Infinitix Club" style={{ height: size * 0.6 }} className="w-auto" /></span>
);
import { Card, Badge, PayBadge, Bars, HBars, ErrorLine, Skeleton, ToastProvider, cx } from './ui.tsx';
import { Payments } from './Payments.tsx';
import { Participants, Teams } from './People.tsx';
import { Scanner } from './Scanner.tsx';
import { Evaluation } from './Evaluation.tsx';
import { Attendance, Emails, Announcements, Sheets, Reports, Settings, Admins, Audit } from './Ops.tsx';

type Section = { key: string; label: string; icon: React.ElementType; perm: string; badge?: 'pending' | 'failed' };
const SECTIONS: Section[] = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard, perm: 'regs.view' },
  { key: 'participants', label: 'Participants', icon: Users, perm: 'regs.view' },
  { key: 'teams', label: 'Teams', icon: UsersRound, perm: 'regs.view' },
  { key: 'manual', label: 'Manual entry', icon: UserPlus, perm: 'regs.manual' },
  { key: 'payments', label: 'Payment verification', icon: Wallet, perm: 'pay.view', badge: 'pending' },
  { key: 'stays', label: 'Accommodation', icon: BedDouble, perm: 'stays' },
  { key: 'buses', label: 'College buses', icon: Bus, perm: 'stays' },
  { key: 'ideas', label: 'Past submissions', icon: Lightbulb, perm: 'ideas.review' },
  { key: 'scanner', label: 'Gate scanner', icon: ScanLine, perm: 'gate.scan' },
  { key: 'attendance', label: 'Attendance', icon: ClipboardCheck, perm: 'gate.scan' },
  { key: 'evaluation', label: 'Evaluation', icon: Trophy, perm: 'eval' },
  { key: 'emails', label: 'Email', icon: Mail, perm: 'mail.send', badge: 'failed' },
  { key: 'announcements', label: 'Announcements', icon: Megaphone, perm: 'regs.view' },
  { key: 'sheets', label: 'Google Sheets', icon: Sheet, perm: 'sheets' },
  { key: 'reports', label: 'Reports & exports', icon: FileDown, perm: 'export' },
  { key: 'system', label: 'System health', icon: Activity, perm: 'system' },
  { key: 'settings', label: 'Settings', icon: Cog, perm: 'settings' },
  { key: 'admins', label: 'Admins & roles', icon: ShieldCheck, perm: 'admins' },
  { key: 'audit', label: 'Audit log', icon: ScrollText, perm: 'audit' },
];
const ROLE_LABEL: Record<string, string> = { super: 'Super Admin', payment: 'Payment Admin', coordinator: 'Event Coordinator', gate: 'Gate Volunteer' };

function useNoIndex(title: string) {
  useEffect(() => {
    document.title = title;
    const m = document.createElement('meta');
    m.name = 'robots';
    m.content = 'noindex, nofollow';
    document.head.appendChild(m);
    return () => m.remove();
  }, [title]);
}

const Stat: React.FC<{ label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string; onClick?: () => void }> = ({ label, value, sub, tone = 'text-white', onClick }) => (
  <button onClick={onClick} disabled={!onClick} className="rounded-xl border border-white/[0.08] bg-[#11142a] p-4 text-left enabled:hover:border-cyan-400/30">
    <div className="text-xs text-slate-400">{label}</div>
    <div className={cx('mt-1 text-2xl font-semibold tabular-nums', tone)}>{value}</div>
    {sub && <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>}
  </button>
);

const Overview: React.FC<{ demo: string; perms: string[]; go: (s: string, preset?: Record<string, string>) => void }> = ({ demo, perms, go }) => {
  const d = useApi(`/admin/overview?demo=${demo}`, []);
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) d.reload(); }, 30000); return () => clearInterval(t); }, [d.reload]);
  if (d.loading && !d.data) return <Skeleton rows={10} />;
  if (d.error) return <ErrorLine error={d.error} retry={d.reload} />;
  const { stats: s, daily, colleges, hourly, recentRegs, recentPays, recentCheckins, alerts } = d.data;
  const money = perms.includes('pay.view');
  const day = (x: string) => new Date(x).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return (
    <div className="space-y-5">
      {alerts.length > 0 && (
        <ul className="space-y-2">
          {alerts.map((a: any, i: number) => (
            <li key={i} className={cx('flex items-start gap-2 rounded-lg border px-3 py-2 text-sm', a.level === 'error' ? 'border-rose-400/30 bg-rose-500/10 text-rose-100' : a.level === 'warn' ? 'border-amber-300/30 bg-amber-400/10 text-amber-100' : 'border-cyan-400/25 bg-cyan-400/5 text-cyan-100')}>
              {a.level === 'info' ? <Info className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}{a.text}
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Registrations" value={s.registrations} sub={`${s.drafts} drafts in progress`} onClick={() => go('participants')} />
        <Stat label="Participants" value={s.participants} sub={`${s.teams} teams`} onClick={() => go('teams')} />
        <Stat label="Confirmed" value={s.confirmed} tone="text-emerald-300" sub={`${s.conversion}% of sign-ups`} onClick={() => go('participants', { status: 'confirmed' })} />
        {money && <Stat label="Awaiting verification" value={s.pending + s.underReview} tone="text-amber-200" sub={`${s.underReview} under review`} onClick={() => go('payments')} />}
        <Stat label="Not paid yet" value={s.notPaid} sub="submitted, no receipt" onClick={() => go('participants', { payment: 'not_paid' })} />
        {money && <Stat label="Rejected / resubmit" value={`${s.rejected} / ${s.resubmit}`} tone="text-rose-200" onClick={() => go('payments', { preset: 'rejected' })} />}
        {money && <Stat label="Verified revenue" value={inr(s.verifiedRevenue)} tone="text-emerald-300" sub={`expected ${inr(s.expectedRevenue)}`} />}
        <Stat label="Entry passes" value={s.passes} sub={`${s.refunded} refunded`} />
        <Stat label="Checked in" value={s.checkedIn} tone="text-cyan-300" sub={`${s.yetToArrive} yet to arrive`} onClick={() => go('attendance')} />
        <Stat label="Slots left" value={s.slotsLeft ?? '∞'} sub={s.maxTeams ? `of ${s.maxTeams} teams` : 'no cap'} />
        <Stat label="Waiting list" value={s.waitlisted} onClick={() => go('teams', { status: 'waitlisted' })} />
        <Stat label="Cancelled" value={s.cancelled} onClick={() => go('participants', { status: 'cancelled' })} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Registrations per day (last 21 days)">
          <Bars data={daily.map((x: any) => ({ label: day(x.day), value: x.registrations }))} />
          <div className="mt-1 flex justify-between text-[10px] text-slate-500"><span>{day(daily[0].day)}</span><span>today</span></div>
        </Card>
        {money ? (
          <Card title="Verified revenue per day">
            <Bars data={daily.map((x: any) => ({ label: day(x.day), value: x.revenue }))} format={inr} color="from-emerald-500 to-emerald-300" />
            <div className="mt-1 flex justify-between text-[10px] text-slate-500"><span>{day(daily[0].day)}</span><span>today</span></div>
          </Card>
        ) : <Card title="Check-ins by hour"><Bars data={hourly.map((x: any) => ({ label: x.hour, value: x.n }))} /></Card>}
        <Card title="Payment status">
          <HBars data={[
            { label: 'Approved', value: s.approved, tone: 'bg-emerald-400' }, { label: 'Verification pending', value: s.pending, tone: 'bg-amber-300' },
            { label: 'Under review', value: s.underReview, tone: 'bg-sky-300' }, { label: 'Resubmission', value: s.resubmit, tone: 'bg-orange-300' },
            { label: 'Rejected', value: s.rejected, tone: 'bg-rose-400' }, { label: 'Not paid', value: s.notPaid, tone: 'bg-slate-400' },
          ]} />
        </Card>
        <Card title="Top colleges"><HBars data={colleges.map((c: any) => ({ label: c.college, value: c.n, tone: 'bg-violet-400' }))} /></Card>
        {money && <Card title="Check-ins by hour"><Bars data={hourly.map((x: any) => ({ label: x.hour, value: x.n }))} /></Card>}
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Latest registrations">
          <ul className="space-y-2 text-sm">{recentRegs.length ? recentRegs.map((r: any) => <li key={r.id} className="flex justify-between gap-2"><span className="truncate text-slate-200">{r.team_name || r.name} <span className="font-mono text-xs text-slate-500">{r.ref}</span></span><span className="whitespace-nowrap text-xs text-slate-500">{when(r.submitted_at)}</span></li>) : <li className="text-xs text-slate-500">None yet</li>}</ul>
        </Card>
        {money && (
          <Card title="Payment activity">
            <ul className="space-y-2 text-sm">{recentPays.length ? recentPays.map((p: any) => <li key={p.id} className="flex items-center justify-between gap-2"><span className="truncate text-slate-200">{p.team_name || p.ref} · {inr(p.claimed_amount)}</span><PayBadge s={p.status} /></li>) : <li className="text-xs text-slate-500">None yet</li>}</ul>
          </Card>
        )}
        <Card title="Latest check-ins">
          <ul className="space-y-2 text-sm">{recentCheckins.length ? recentCheckins.map((c: any, i: number) => <li key={i} className="flex justify-between gap-2"><span className="truncate text-slate-200">{c.name}</span><span className="whitespace-nowrap text-xs text-slate-500">{c.gate} · {when(c.created_at)}</span></li>) : <li className="text-xs text-slate-500">Nobody yet</li>}</ul>
        </Card>
      </div>
    </div>
  );
};

const SignIn: React.FC<{ next: string; notAdmin?: string; expired?: boolean }> = ({ next, notAdmin, expired }) => {
  const err = expired ? 'expired' : new URLSearchParams(location.search).get('auth_error');
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0b0d19] p-4">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#11142a] p-7 text-center">
        <div className="flex justify-center"><InfinitixBadge size={56} /></div>
        <h1 className="mt-4 text-lg font-semibold text-white">Organiser sign-in</h1>
        <p className="mt-1 text-sm text-slate-400">Use the Google account an admin added for you.</p>
        {notAdmin && <p className="mt-4 rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{notAdmin} isn't an organiser. Ask a Super Admin to add you, or <button className="underline" onClick={() => signOut(next)}>switch account</button>.</p>}
        {err && <p className="mt-4 rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{AUTH_ERRORS[err] || 'Sign-in failed.'}</p>}
        <a href={signInUrl(next)} className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-100">
          <svg viewBox="0 0 48 48" className="h-4 w-4" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" /><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" /><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" /><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" /></svg>
          Continue with Google
        </a>
      </div>
    </div>
  );
};

const Console: React.FC<{ scannerOnly?: boolean }> = ({ scannerOnly }) => {
  useNoIndex(scannerOnly ? 'Gate scanner' : 'HACK-INFI · Organisers');
  const me = useApi('/auth/me');
  const role: string | null = me.data?.role || null;
  const perms: string[] = me.data?.perms || [];
  const [params, setParams] = useSearchParams();
  const settings = useApi(role ? '/public/settings' : null, [role]);
  const [demoView, setDemoView] = useState<string>('');
  const demo = demoView || (settings.data?.demoMode ? '1' : '0');
  const badges = useApi(role ? `/admin/badges?demo=${demo}` : null, [role, demo]);
  useEffect(() => { if (!role) return; const t = setInterval(() => { if (!document.hidden) badges.reload(); }, 30000); return () => clearInterval(t); }, [role, badges.reload]);
  const [nav, setNav] = useState(false);
  const allowed = SECTIONS.filter((s) => perms.includes(s.perm) && (s.key !== 'ideas' || badges.data?.hasIdeas));
  const section = scannerOnly ? 'scanner' : allowed.find((s) => s.key === params.get('s'))?.key || allowed[0]?.key;
  const preset = Object.fromEntries([...params.entries()].filter(([k]) => k !== 's'));
  const go = (s: string, p: Record<string, string> = {}) => { setParams({ s, ...p }); setNav(false); window.scrollTo(0, 0); };

  if (me.loading && !me.data) return <div className="flex min-h-screen items-center justify-center bg-[#0b0d19]"><Loader2 className="h-6 w-6 animate-spin text-cyan-300" /></div>;
  const next = scannerOnly ? '/claude/scanner' : '/claude';
  // No internet or the server is restarting is not the same as being signed out.
  if (!me.data && me.error) return <div className="flex min-h-screen items-center justify-center bg-[#0b0d19] p-4"><div className="w-full max-w-md"><ErrorLine error={me.error} retry={me.reload} /></div></div>;
  if (badges.error?.status === 401) return <SignIn next={next} expired />;
  if (!me.data?.user) return <SignIn next={next} />;
  if (!role) return <SignIn next={next} notAdmin={me.data.user.email} />;

  const current = SECTIONS.find((s) => s.key === section);
  const count = (b?: string) => (b === 'pending' ? badges.data?.pending : b === 'failed' ? badges.data?.failedEmails : 0) || 0;

  if (scannerOnly || (role === 'gate' && section === 'scanner' && allowed.length <= 2 && params.get('full') !== '1')) {
    return (
      <div className="min-h-screen bg-[#0b0d19] text-slate-100">
        <header className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3">
          <InfinitixBadge size={28} />
          <span className="text-sm font-semibold">Gate scanner</span>
          {demo === '1' && <Badge tone="amber">DEMO DATA</Badge>}
          <span className="ml-auto hidden text-xs text-slate-500 sm:inline">{me.data.user.email}</span>
          {allowed.length > 1 && <Link to="/claude?s=attendance&full=1" className="inline-flex min-h-11 items-center px-1 text-xs text-cyan-300 hover:underline">Attendance</Link>}
          <button onClick={() => signOut(next)} className="min-h-11 px-1 text-xs text-slate-400 hover:text-white">Sign out</button>
        </header>
        <Scanner demo={demo} standalone />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0b0d19] text-slate-100 lg:flex">
      <aside className={cx('fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-white/[0.06] bg-[#0d1022] transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0', nav ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex items-center gap-2.5 px-4 py-4">
          <InfinitixBadge size={30} />
          <div className="leading-tight"><div className="text-sm font-semibold text-white">HACK-INFI</div><div className="text-[11px] text-slate-500">Organiser console</div></div>
          <button className="ml-auto flex h-11 w-11 items-center justify-center rounded text-slate-400 lg:hidden" onClick={() => setNav(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2" aria-label="Sections">
          {allowed.map((s) => (
            <button key={s.key} onClick={() => go(s.key)} aria-current={section === s.key ? 'page' : undefined}
              className={cx('flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm max-lg:min-h-11', section === s.key ? 'bg-white/[0.07] text-white' : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200')}>
              <s.icon className="h-4 w-4" /> {s.label}
              {count(s.badge) > 0 && <span className={cx('ml-auto rounded-full px-1.5 text-[11px] font-semibold', s.badge === 'failed' ? 'bg-rose-500 text-white' : 'bg-amber-300 text-[#1a1300]')}>{count(s.badge)}</span>}
            </button>
          ))}
        </nav>
        <div className="border-t border-white/[0.06] p-3">
          <div className="flex items-center gap-2.5">
            {me.data.user.picture ? <img src={me.data.user.picture} alt="" referrerPolicy="no-referrer" className="h-8 w-8 rounded-full" /> : <span className="h-8 w-8 rounded-full bg-white/10" />}
            <div className="min-w-0 flex-1"><div className="truncate text-xs text-slate-200">{me.data.user.email}</div><div className="text-[11px] text-slate-500">{ROLE_LABEL[role]}</div></div>
            <button onClick={() => signOut('/claude')} className="flex items-center justify-center rounded p-1.5 text-slate-400 hover:bg-white/10 hover:text-white max-lg:h-11 max-lg:w-11" aria-label="Sign out" title="Sign out"><LogOut className="h-4 w-4" /></button>
          </div>
        </div>
      </aside>
      {nav && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setNav(false)} />}

      <main className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b border-white/[0.06] bg-[#0b0d19]/90 px-4 py-3 backdrop-blur sm:px-6">
          <button className="-my-1 -ml-2 flex h-11 w-11 items-center justify-center rounded text-slate-300 lg:hidden" onClick={() => setNav(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <h1 className="text-base font-semibold text-white">{current?.label}</h1>
          <div className="ml-auto flex items-center gap-2 text-xs">
            <span className="text-slate-500">Data:</span>
            <div className="flex rounded-lg border border-white/10 p-0.5" role="group" aria-label="Show demo or real data">
              {[['0', 'Real'], ['1', 'Demo']].map(([v, l]) => (
                <button key={v} onClick={() => setDemoView(v)} className={cx('rounded-md px-2.5 py-1 max-sm:min-h-10', demo === v ? (v === '1' ? 'bg-amber-300 text-[#1a1300]' : 'bg-emerald-400 text-[#04110b]') : 'text-slate-400')}>{l}</button>
              ))}
            </div>
            <a href="/hackathon" target="_blank" rel="noreferrer" className="hidden items-center gap-1 text-slate-400 hover:text-white sm:inline-flex">Public page <ExternalLink className="h-3 w-3" /></a>
          </div>
        </header>
        {settings.data?.demoMode && (
          <div className="border-b border-amber-300/20 bg-amber-400/10 px-4 py-1.5 text-center text-xs text-amber-100 sm:px-6">
            Demo mode is ON — new registrations are test data. Turn it off in Settings when you go live.
          </div>
        )}
        <div className="p-4 sm:p-6">
          {section === 'overview' && <Overview demo={demo} perms={perms} go={go} />}
          {section === 'participants' && <Participants demo={demo} perms={perms} preset={preset} />}
          {section === 'teams' && <Teams demo={demo} perms={perms} status={preset.status} />}
          {section === 'manual' && <Manual perms={perms} go={go} />}
          {section === 'system' && <System perms={perms} go={go} />}
          {section === 'payments' && <Payments demo={demo} preset={preset.preset} />}
          {section === 'stays' && <Stays demo={demo} perms={perms} />}
          {section === 'buses' && <Buses demo={demo} perms={perms} />}
          {section === 'ideas' && <Ideas demo={demo} />}
          {section === 'scanner' && <Scanner demo={demo} />}
          {section === 'attendance' && <Attendance demo={demo} perms={perms} />}
          {section === 'evaluation' && <Evaluation demo={demo} />}
          {section === 'emails' && <Emails />}
          {section === 'announcements' && <Announcements perms={perms} />}
          {section === 'sheets' && <Sheets />}
          {section === 'reports' && <Reports demo={demo} perms={perms} />}
          {section === 'settings' && <Settings onSaved={() => { settings.reload(); badges.reload(); }} />}
          {section === 'admins' && <Admins me={me.data.user.email} />}
          {section === 'audit' && <Audit />}
          {!current && <p className="text-sm text-slate-400"><CheckCircle2 className="mr-1 inline h-4 w-4" />Nothing to show for your role.</p>}
        </div>
      </main>
    </div>
  );
};

export const ClaudeAdmin: React.FC = () => <ToastProvider><Console /></ToastProvider>;
export const ClaudeScanner: React.FC = () => <ToastProvider><Console scannerOnly /></ToastProvider>;
