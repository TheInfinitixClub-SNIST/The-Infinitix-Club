import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Loader2, Download, Check, Clock, AlertTriangle, MapPin, CalendarDays, Mail, Megaphone, FileText, Ticket, Lightbulb, Upload, RefreshCw } from 'lucide-react';
import { Shell, ErrorBox, GoogleButton, PayStep, ideaBy } from './Register.tsx';
import { Help, RegisterCta, RegisterNote } from '../components/Register.tsx';
import { BusCard } from './BusCard.tsx';
import { QrImage } from '../components/QrImage.tsx';
import { api, upload, useApi, useSettings, loadSettings, registration, inIST, useProblems, signInUrl, signOut, AUTH_ERRORS, PAY_LABEL, REG_LABEL, inr, when } from '../lib/hk.ts';

const card = 'px p-5 sm:p-7';
const ghostBtn = 'px-ghost inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold';
const TONE: Record<string, string> = {
  approved: 'text-emerald-300 border-emerald-400/50', pending: 'text-amber-200 border-amber-300/50', under_review: 'text-sky-200 border-sky-300/50',
  rejected: 'text-rose-200 border-rose-400/50', resubmit: 'text-orange-200 border-orange-300/50', not_paid: 'text-slate-300 border-slate-400/40', refunded: 'text-violet-200 border-violet-300/50',
};

const IDEA: Record<string, [string, string]> = {
  pending: ['Under review', 'text-amber-200 border-amber-300/50'],
  shortlisted: ['Shortlisted', 'text-emerald-300 border-emerald-400/50'],
  rejected: ['Not selected', 'text-rose-200 border-rose-400/50'],
};
const IDEA_TYPES = '.pdf,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation';

const IdeaCard: React.FC<{ reg: any; s: any; canEdit: boolean; onChange: () => void }> = ({ reg, s, canEdit, onChange }) => {
  const [progress, setProgress] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const f = reg.idea_file;
  const closed = !!s?.ideaDeadline && Date.now() > Date.parse(s.ideaDeadline);
  const by = s ? ideaBy(s) : '';
  const pick = async (file?: File | null) => {
    setErr('');
    if (!file) return;
    if (!/\.(pdf|pptx)$/i.test(file.name)) return setErr('Choose a PDF or a PowerPoint (.pptx) file. For an old .ppt, open it and save as PDF or .pptx.');
    if (file.size > 10 * 1024 * 1024) return setErr('That file is over 10 MB. Export a smaller PDF (compress images) and try again.');
    try {
      setProgress(0);
      await upload('/student/idea', file, setProgress);
      onChange();
    } catch (e: any) { setErr(e.message); } finally { setProgress(null); }
  };
  const [label, tone] = IDEA[reg.idea_status] || IDEA.pending;
  return (
    <section className={card} aria-labelledby="idea-h">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="idea-h" className="text-xl flex items-center gap-2"><Lightbulb className="w-5 h-5 text-[#5ff0e6]" /> Your idea</h2>
        <span className={`border-2 px-2.5 py-0.5 text-xs ${tone}`}>{label}</span>
      </div>
      <p className="mt-2 text-sm text-[#bdb8e0]">
        {reg.idea_status === 'shortlisted' ? "Congratulations — your idea is shortlisted for the hackathon!"
          : reg.idea_status === 'rejected' ? "Thank you for taking part. Your idea wasn't shortlisted this time."
          : closed ? (f ? 'Submissions are closed. Your file is with the reviewers — we\'ll email you the result.' : 'The submission deadline has passed.')
          : f ? `Uploaded. You can replace it until ${by}.` : `Upload your idea as a PDF or PowerPoint (.pptx), up to 10 MB, by ${by}.`}
      </p>
      {reg.idea_status === 'pending' && reg.stage === 'ideathon' && reg.payment_status !== 'approved' && (
        <p className="mt-1 text-xs text-amber-200">Your {inr(s?.ideathonFee ?? 99)} entry fee also has to be verified before we review the idea.</p>
      )}
      {f && (
        <div className="mt-4 flex items-center gap-3 border-2 border-[#2b2160] px-3.5 py-3 text-sm">
          <FileText className="w-4 h-4 text-[#b57bff] shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold truncate">{f.name}</div>
            <div className="text-xs text-[#8f89bf]">{f.size < 1048576 ? `${Math.max(1, Math.round(f.size / 1024))} KB` : `${(f.size / 1048576).toFixed(1)} MB`} · {when(f.at)}</div>
          </div>
          <a href="/api/student/idea" target="_blank" rel="noreferrer" className="shrink-0 text-[#5ff0e6] hover:underline text-xs">Open</a>
        </div>
      )}
      {canEdit && reg.idea_status === 'pending' && !closed && (
        <div className="mt-4">
          <input id="idea-file" type="file" accept={IDEA_TYPES} className="sr-only" disabled={progress !== null} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          <label htmlFor="idea-file" className={`${f ? ghostBtn : 'px-btn inline-flex items-center justify-center gap-2 px-5 py-3 font-semibold'} w-full cursor-pointer`}>
            {f ? <RefreshCw className="w-4 h-4" /> : <Upload className="w-4 h-4" />} {f ? 'Replace file' : 'Upload idea (PDF or PPTX)'}
          </label>
          {progress !== null && (
            <div className="mt-3" aria-live="polite">
              <div className="h-2 bg-white/10"><div className="h-2 bg-[#5ff0e6] transition-all" style={{ width: `${progress}%` }} /></div>
              <p className="mt-1 text-xs text-[#8f89bf]">{progress < 100 ? `Uploading… ${progress}%` : 'Saving…'}</p>
            </div>
          )}
          <p className="mt-2 text-xs text-[#8f89bf]">Tip: a PDF opens instantly for reviewers — export your slides as PDF if you can.</p>
        </div>
      )}
      {err && <div className="mt-3"><ErrorBox>{err}</ErrorBox></div>}
    </section>
  );
};

const Progress: React.FC<{ reg: any; payments: any[]; passes: any[]; checkins: any[] }> = ({ reg, payments, passes, checkins }) => {
  // Team members get no payment rows, so go by the registration's payment status.
  const paid = payments.length > 0 || reg.payment_status !== 'not_paid';
  const checkedIn = checkins.some((c) => passes.some((p) => p.member_id === c.member_id));
  const inReview = ['pending', 'under_review'].includes(reg.payment_status);
  const steps = reg.idea_status ? [
    { label: 'Registered', done: true },
    { label: 'Entry fee verified', done: reg.stage === 'hackathon' || reg.payment_status === 'approved', current: reg.stage === 'ideathon' && inReview },
    { label: 'Idea uploaded', done: !!reg.idea_file },
    { label: reg.idea_status === 'rejected' ? 'Not shortlisted' : 'Shortlisted', done: reg.idea_status === 'shortlisted', current: reg.idea_status === 'pending' && !!reg.idea_file },
    { label: 'Hackathon fee verified', done: reg.stage === 'hackathon' && reg.payment_status === 'approved', current: reg.stage === 'hackathon' && inReview },
    { label: 'Entry pass', done: passes.length > 0 },
  ] : [
    reg.status === 'waitlisted' ? { label: 'On the waiting list', done: true, current: true } : { label: 'Registered', done: true },
    { label: ['rejected', 'resubmit'].includes(reg.payment_status) ? 'Send proof again' : 'Payment sent', done: paid, current: ['rejected', 'resubmit'].includes(reg.payment_status) },
    { label: inReview ? 'Checking payment' : 'Payment approved', done: reg.payment_status === 'approved', current: inReview },
    { label: 'Entry pass ready', done: passes.length > 0 },
    // Only the passes this viewer can see (a member sees just their own).
    { label: 'Checked in', done: checkedIn },
  ];
  return (
    <ol className={`grid grid-cols-2 gap-2 ${steps.length === 6 ? 'sm:grid-cols-6' : 'sm:grid-cols-5'}`} aria-label="Your progress">
      {steps.map((s) => (
        <li key={s.label} className={`border-2 px-3 py-2.5 text-xs ${s.done && !s.current ? 'border-[#5ff0e6]/60 text-white' : s.current ? 'border-amber-300/60 text-amber-100' : 'border-[#2b2160] text-[#6f69a0]'}`}>
          <span className="flex items-center gap-1.5">{s.done && !s.current ? <Check className="w-3.5 h-3.5 text-[#5ff0e6]" /> : s.current ? <Clock className="w-3.5 h-3.5" /> : <span className="w-3.5 h-3.5 border border-current inline-block" />}{s.label}</span>
        </li>
      ))}
    </ol>
  );
};

/** The one thing to do now, in plain words, or that there is nothing to do. */
const NextStep: React.FC<{ data: any }> = ({ data }) => {
  const { registration: reg, payments = [], members = [], passes = [], asMember, waitingPosition, user } = data;
  const last = payments[0];
  const leader = members.find((m: any) => m.position === 0)?.name || 'your team leader';
  const pay = (text: string) => <Link to="/register" className="px-btn mt-4 inline-flex w-full items-center justify-center px-6 py-3 font-semibold">{text}</Link>;
  const box = (tone: 'do' | 'wait' | 'done' | 'bad', title: string, text: React.ReactNode, action?: React.ReactNode) => {
    const [Icon, color] = { do: [ArrowRight, '#ffcb47'], wait: [Clock, '#9fd3ff'], done: [Check, '#5ff0e6'], bad: [AlertTriangle, '#ff9aa8'] }[tone] as [React.ElementType, string];
    return (
      <section className={card} style={{ ['--pc' as string]: color }} aria-labelledby="next-h">
        <p className="text-sm font-semibold" style={{ color }}>{tone === 'do' ? 'Your next step' : tone === 'done' ? 'All done' : tone === 'wait' ? 'Nothing to do right now' : 'Please read'}</p>
        <h2 id="next-h" className="mt-1 flex items-start gap-2 text-xl"><Icon className="mt-1 h-5 w-5 shrink-0" style={{ color }} aria-hidden /> {title}</h2>
        <div className="mt-2 space-y-2 text-[15px] leading-relaxed text-[#d6d1f5]">{text}</div>
        {action}
      </section>
    );
  };
  if (reg.status === 'cancelled') return null; // its own card, with "Register again"
  if (reg.status === 'waitlisted') {
    return box('wait', waitingPosition ? `You are number ${waitingPosition} on the waiting list` : 'Your team is on the waiting list',
      <p>Please don't pay yet. If a place opens, we'll email {asMember ? leader : user.email}, and the payment button will appear here.</p>);
  }
  const ps = reg.payment_status;
  if (ps === 'approved' && passes.length) {
    return box('done', asMember ? 'Your entry pass is ready' : 'Your team is confirmed',
      <p>{asMember ? 'Your pass is below.' : 'The passes are below. Each member can also open their own by signing in with the email you entered.'} Download the PDF before you travel, because the internet at the gate may be slow. Bring your college ID.</p>);
  }
  if (ps === 'refunded') return box('wait', 'Your payment was refunded', <p>Your entry passes are no longer valid. Contact us if this is a mistake.</p>);
  if (asMember) return box('wait', 'Your team leader is handling this', <p><b className="text-white">{leader}</b> registers and pays for the team. Your entry pass will appear here once the payment is approved.</p>);
  if (['pending', 'under_review'].includes(ps)) {
    return box('wait', last?.auto_status === 'auto_verified' ? 'Payment received, final check' : 'We are checking your payment',
      <p>{last?.auto_status === 'auto_verified' ? 'Our automatic check found your transaction ID and amount on the screenshot. An organiser now confirms it in our bank account.' : 'An organiser is matching your payment with our bank account.'} This usually takes less than a day. You'll get an email{reg.stage === 'ideathon' ? '' : ' with your entry passes'}. Your place is safe, so please don't pay again.</p>);
  }
  if (ps === 'rejected' || ps === 'resubmit') {
    return box('bad', ps === 'rejected' ? "We couldn't verify your payment" : 'Please send your payment proof again',
      <>{last?.reason && <p>The organiser wrote: <b className="text-white">{last.reason}</b></p>}<p>{ps === 'resubmit' ? "You don't need to pay again. Upload a clear screenshot with the correct details." : 'If you did pay, upload the correct screenshot and transaction ID. If not, pay first.'}</p></>, pay('Send payment proof again'));
  }
  return box('do', `Pay ${inr(reg.fee_expected)}${reg.stage === 'ideathon' ? ' ideathon entry fee' : ' for your team'}`,
    <p>Pay by UPI, then upload the screenshot and transaction ID. {reg.pay_by ? <>Your place is held until <b className="text-white">{inIST(reg.pay_by)} IST</b>.</> : 'Your place is confirmed only after we approve the payment.'}</p>, pay(`Pay ${inr(reg.fee_expected)} now`));
};

/** Cancelling can't be done by one slip of the thumb: it first says what will happen. */
const Cancel: React.FC<{ waiting: boolean; onDone: () => void }> = ({ waiting, onDone }) => {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!ask) return <div className="text-center"><button className="min-h-11 px-3 text-sm text-[#a49fcf] underline hover:text-rose-300" onClick={() => setAsk(true)}>{waiting ? 'Leave the waiting list' : 'Cancel registration'}</button></div>;
  return (
    <section className={card} style={{ ['--pc' as string]: '#ff9aa8' }} role="alertdialog" aria-labelledby="cancel-h">
      <h2 id="cancel-h" className="text-xl">{waiting ? 'Leave the waiting list?' : 'Cancel your registration?'}</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-[#d6d1f5]">Your whole team gives up its {waiting ? 'position' : 'place'}. {waiting ? 'If you join again, you start at the end.' : 'Another team can take it, and you may not get it back.'} Already paid? Don't cancel. Upload your proof or contact us instead.</p>
      {err && <div className="mt-3"><ErrorBox>{err}</ErrorBox></div>}
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <button className="px-btn min-h-11 px-4 py-3 font-semibold" onClick={() => setAsk(false)} disabled={busy}>No, keep it</button>
        <button className={`${ghostBtn} min-h-11`} disabled={busy} onClick={async () => {
          setBusy(true); setErr('');
          try { await api('/student/cancel', { method: 'POST', body: {} }); loadSettings(); onDone(); } catch (e: any) { setErr(e.message); setBusy(false); }
        }}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Yes, {waiting ? 'leave the list' : 'cancel it'}</button>
      </div>
    </section>
  );
};

const Cancelled: React.FC<{ reg: any; canRestart: boolean; s: any }> = ({ reg, canRestart, s }) => {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const open = registration(s).can;
  return (
    <section className={card} style={{ ['--pc' as string]: '#ff9aa8' }}>
      <h2 className="text-xl">{reg.cancelled_by === 'expired' ? 'Your reserved place has ended' : 'This registration is cancelled'}</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-[#d6d1f5]">
        {reg.cancelled_by === 'expired' ? <>We didn't receive a payment in time, so the place was given back. <b className="text-white">Already paid?</b> Don't pay again. Send your proof below.</>
          : reg.cancelled_by === 'student' ? 'You cancelled it. Your details are kept, so you can register again without typing everything.'
            : <>An organiser cancelled it{reg.cancel_reason ? <>: <b className="text-white">{reg.cancel_reason}</b></> : ''}. Contact us if this is a mistake.</>}
      </p>
      {err && <div className="mt-3"><ErrorBox>{err}</ErrorBox></div>}
      {canRestart && (open
        ? <button disabled={busy} className="px-btn mt-5 inline-flex w-full items-center justify-center gap-2 px-6 py-3 font-semibold disabled:opacity-50" onClick={async () => {
            setBusy(true); setErr('');
            try { await api('/student/restart', { method: 'POST', body: {}, retry: true }); nav('/register'); } catch (e: any) { setErr(e.message); setBusy(false); }
          }}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} {s?.window?.waitlist ? 'Register again for the waiting list' : 'Register again'}</button>
        : <RegisterNote className="mt-4 text-sm font-semibold text-[#ffcb47]" />)}
    </section>
  );
};

export const HackDashboard: React.FC = () => {
  const auth = useApi('/auth/me');
  const me = useApi(auth.data?.user ? '/student/me' : null, [auth.data?.user?.id]);
  const expired = me.error?.status === 401; // signed out since this page opened
  const user = expired ? null : auth.data?.user;
  const settings = useSettings();
  const news = useApi('/public/announcements');
  const problem = useProblems().find((p) => p.id === me.data?.registration?.problem);
  // Back from the UPI app, or an organiser approved it meanwhile: show the current status without a manual refresh.
  useEffect(() => {
    let at = Date.now();
    const look = () => { if (document.visibilityState === 'visible' && Date.now() - at > 20_000) { at = Date.now(); me.reload(); } };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [me.reload]);
  useEffect(() => { document.title = 'My registration — HACK-INFI'; }, []);
  const s = settings.data;
  const authError = expired ? 'expired' : new URLSearchParams(location.search).get('auth_error');

  if (auth.error && !auth.data) return <Shell><ErrorBox>{auth.error.message} <button className="min-h-11 underline" onClick={auth.reload}>Try again</button></ErrorBox></Shell>;
  if ((auth.loading && !auth.data) || (user && !me.data && !me.error) || settings.loading) {
    return <Shell><div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-[#b57bff]" aria-label="Loading" /></div></Shell>;
  }
  if (!user) {
    return (
      <Shell>
        <div className={`${card} max-w-md mx-auto text-center`}>
          <h1 className="text-2xl">Your HACK-INFI dashboard</h1>
          <p className="mt-2 text-sm text-[#bdb8e0]">Sign in with the Google account you registered with to see your status and entry pass.</p>
          {authError && <div className="mt-4 text-left"><ErrorBox>{AUTH_ERRORS[authError] || 'Sign-in failed.'}</ErrorBox></div>}
          <div className="mt-6"><GoogleButton href={signInUrl('/hackathon/me')} /></div>
        </div>
      </Shell>
    );
  }
  if (!me.data) return <Shell user={user}><ErrorBox>{me.error?.message} <button className="min-h-11 underline" onClick={me.reload}>Try again</button></ErrorBox></Shell>;

  const { registration: reg, members = [], payments = [], passes = [], checkins = [], asMember, ownDraft, canRestart } = me.data;
  if (!reg || reg.status === 'draft') {
    const open = registration(s).can;
    return (
      <Shell user={user}>
        <div className={`${card} text-center`}>
          <h1 className="break-words text-2xl">Hi {user.name?.split(' ')[0] || 'there'}!</h1>
          <p className="mt-2 text-[15px] text-[#d6d1f5]">{reg ? <>Your form is saved, but your team is <b className="text-white">not registered yet</b>.</> : 'There is no registration for this Google account.'}</p>
          <RegisterNote className="mt-2 text-sm font-semibold text-[#5ff0e6]" />
          <div className="mt-6">{reg && open ? <Link to="/register" className="px-btn inline-flex px-6 py-3 font-semibold">Finish registration</Link> : <RegisterCta />}</div>
        </div>
        <section className={`${card} mt-6`}>
          <h2 className="text-lg">Did your team leader add you?</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#d6d1f5]">Then you don't need to register. You are signed in as <b className="break-all text-white">{user.email}</b>, and no registered team has this address yet.</p>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[#d6d1f5]">
            <li>Ask your leader which email they entered for you, and if they have submitted the form.</li>
            <li>If it's another Google account of yours, <button className="text-[#5ff0e6] underline" onClick={() => signOut('/hackathon/me')}>sign out</button> and sign in with that one.</li>
            <li>If they made a typing mistake, contact us with the team's registration ID. We can correct it, and your pass will appear here.</li>
          </ul>
        </section>
        <div className="mt-6"><Help regRef={reg?.ref} /></div>
      </Shell>
    );
  }

  const checkedIn = new Set(checkins.map((c: any) => c.member_id));
  const canCancel = !asMember && !['approved', 'pending', 'under_review', 'refunded'].includes(reg.payment_status) && reg.status !== 'cancelled';

  return (
    <Shell user={user}>
      <div className="flex flex-wrap items-center gap-4">
        {user.picture && <img src={user.picture} alt="" referrerPolicy="no-referrer" className="w-12 h-12 border-2 border-[#3d2f85]" />}
        <div>
          <h1 className="text-2xl">{reg.team_name || user.name}</h1>
          <p className="text-sm text-[#bdb8e0]">Registration <b className="font-mono text-white">{reg.ref}</b> · {REG_LABEL[reg.status]}{asMember && ' · you are a team member'}</p>
        </div>
        {['submitted', 'confirmed'].includes(reg.status) && <span className={`ml-auto border-2 px-3 py-1 text-sm ${TONE[reg.payment_status] || ''}`}>{PAY_LABEL[reg.payment_status]}</span>}
      </div>
      {s?.demoMode && <p className="mt-3 text-xs text-amber-300">Demo mode — this is test data.</p>}

      {reg.status !== 'cancelled' && <div className="mt-6"><Progress reg={reg} payments={payments} passes={passes} checkins={checkins} /></div>}

      <div className="mt-6 space-y-6">
        <NextStep data={me.data} />
        {reg.status === 'cancelled' && <Cancelled reg={reg} canRestart={canRestart} s={s} />}
        {reg.status === 'cancelled' && reg.cancelled_by === 'expired' && s && <PayStep s={s} reg={reg} lastPayment={null} onDone={() => { me.reload(); window.scrollTo(0, 0); }} />}
        {ownDraft && <p className="border-2 border-[#3d2f85] px-4 py-3 text-sm text-[#d6d1f5]">You also started a registration of your own. It is kept, but one person can only be in one team, so you can't submit it while you are in this team.</p>}
        {reg.idea_status && reg.status !== 'cancelled' && <IdeaCard reg={reg} s={s} canEdit={!asMember} onChange={me.reload} />}

        {passes.length > 0 && (
          <section className={card} aria-labelledby="passes-h">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="passes-h" className="text-xl flex items-center gap-2"><Ticket className="w-5 h-5 text-[#5ff0e6]" /> Entry {passes.length > 1 ? 'passes' : 'pass'}</h2>
              <a href="/api/student/passes.pdf" className={ghostBtn}><Download className="w-4 h-4" /> Download PDF</a>
            </div>
            <p className="mt-1 text-sm text-[#bdb8e0]">One pass per person. Show the QR at the gate (turn your brightness up). If it won't scan, read out the backup code. Bring your college ID.</p>
            <div className="mt-5 grid sm:grid-cols-2 gap-5">
              {passes.map((p: any) => (
                <div key={p.id} className={`border-2 p-4 text-center ${p.status === 'active' ? 'border-[#3d2f85]' : 'border-rose-400/60 opacity-70'}`}>
                  <div className="font-semibold">{p.name}</div>
                  <div className="mt-3 inline-block bg-white p-2.5"><QrImage data={`HKPASS:${p.token}`} size={190} alt={`Entry QR for ${p.name}`} /></div>
                  <div className="mt-3 text-[11px] tracking-widest text-[#8f89bf]">BACKUP CODE</div>
                  <div className="font-mono text-2xl font-bold tracking-[0.25em]">{p.code}</div>
                  <div className="mt-2 text-xs">
                    {p.status !== 'active' ? <span className="text-rose-300">Revoked — not valid</span>
                      : checkedIn.has(p.member_id) ? <span className="text-[#5ff0e6]">Checked in ✓</span> : <span className="text-[#8f89bf]">Not checked in yet</span>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className={card} aria-labelledby="team-h">
          <h2 id="team-h" className="text-xl">Team</h2>
          <ul className="mt-4 grid sm:grid-cols-2 gap-3">
            {members.map((m: any) => (
              <li key={m.id} className="border-2 border-[#2b2160] p-3.5 text-sm space-y-1 min-w-0">
                <p className="font-semibold text-white">{m.name}{m.position === 0 && <span className="ml-1.5 text-[10px] text-[#5ff0e6]">LEADER</span>}</p>
                <p className="text-[#d6d1f5] break-all">{m.email}</p>
                <p className="text-[#bdb8e0]">{m.college}</p>
                <p className="text-[#bdb8e0]">{[m.branch, m.roll_no, m.year && `Year ${m.year}`].filter(Boolean).join(' · ')}</p>
              </li>
            ))}
          </ul>
          {reg.problem && (
            <p className="mt-3 text-sm text-[#bdb8e0]">Problem statement: <b className="text-white">{reg.problem}</b>
              {problem && <> · {problem.title}</>}
            </p>
          )}
        </section>

        {payments.length > 0 && (
          <section className={card} aria-labelledby="pay-h">
            <h2 id="pay-h" className="text-xl">Payments</h2>
            <ul className="mt-3 divide-y divide-white/10 text-sm">
              {payments.map((p: any) => (
                <li key={p.id} className="py-3 flex flex-wrap items-center gap-x-5 gap-y-1">
                  <span className={`border px-2 py-0.5 text-xs ${TONE[p.status] || 'border-white/20'}`}>{PAY_LABEL[p.status]}</span>
                  <span>{inr(p.claimed_amount)}{p.stage === 'ideathon' && <span className="text-[#8f89bf]"> · ideathon fee</span>}</span>
                  <span className="font-mono text-[#bdb8e0]">UTR {p.utr}</span>
                  <span className="text-[#8f89bf]">{when(p.created_at)}</span>
                  <a href={`/api/files/${p.file_id}`} target="_blank" rel="noreferrer" className="text-[#5ff0e6] hover:underline inline-flex items-center gap-1"><FileText className="w-3.5 h-3.5" /> Receipt</a>
                  {p.reason && <span className="w-full text-rose-200 text-xs">Reason: {p.reason}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {['submitted', 'confirmed'].includes(reg.status) && (
          <section className={`${card} flex flex-wrap items-center justify-between gap-4`}>
            <div><h2 className="text-xl">Need a place to stay?</h2><p className="mt-1 text-sm text-[#bdb8e0]">Hostel booking for students travelling 30 km or more.</p></div>
            <Link to="/hackathon/accommodation" className={ghostBtn}>Accommodation</Link>
          </section>
        )}
        {['submitted', 'confirmed'].includes(reg.status) && <BusCard card={card} regRef={reg.ref} />}

        {(news.data || []).length > 0 && (
          <section className={card} aria-labelledby="news-h">
            <h2 id="news-h" className="text-xl flex items-center gap-2"><Megaphone className="w-5 h-5 text-[#b57bff]" /> Announcements</h2>
            <ul className="mt-3 space-y-4">
              {news.data.map((a: any) => (
                <li key={a.id} className={a.urgent ? 'border-l-4 border-rose-400 pl-3' : 'border-l-4 border-[#3d2f85] pl-3'}>
                  <div className="font-semibold flex items-center gap-2">{a.urgent && <AlertTriangle className="w-4 h-4 text-rose-300" />}{a.title}</div>
                  <p className="text-sm text-[#d6d1f5] whitespace-pre-line mt-1">{a.body}</p>
                  <div className="text-xs text-[#8f89bf] mt-1">{when(a.created_at)}</div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {s && (
          <section className={`${card} grid sm:grid-cols-3 gap-4 text-sm`} aria-label="Event details">
            <div className="flex gap-2.5"><CalendarDays className="w-5 h-5 text-[#5ff0e6] shrink-0" /><div><div className="font-semibold">{s.dateLabel === 'January 9–10, 2027' ? 'January 19–20, 2027' : s.dateLabel}</div><div className="text-[#bdb8e0]">{['Reporting 8:00 AM · Opening ceremony 9:00 AM', 'Day 1 opening 09:00 · Day 2 closing 09:00 IST'].includes(s.timeLabel) ? 'Day 1 09:00–18:00 · Day 2 09:00–16:30 IST' : s.timeLabel}</div></div></div>
            <div className="flex gap-2.5"><MapPin className="w-5 h-5 text-[#5ff0e6] shrink-0" /><div className="font-semibold">{s.venue}</div></div>
            <div className="flex gap-2.5"><Mail className="w-5 h-5 text-[#5ff0e6] shrink-0" /><div><a className="-my-3 inline-flex min-h-11 items-center break-all font-semibold hover:underline" href={`mailto:${s.contactEmail}`}>{s.contactEmail}</a>{s.contactPhone && <div className="text-[#bdb8e0]">{s.contactPhone}</div>}</div></div>
          </section>
        )}

        <Help regRef={reg.ref} text="Wrong name, email or phone number in your team? Payment problem? Tell us and we will correct it." />
        {canCancel && <Cancel waiting={reg.status === 'waitlisted'} onDone={() => { me.reload(); window.scrollTo(0, 0); }} />}
      </div>
    </Shell>
  );
};
