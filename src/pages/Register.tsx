import React, { useState, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Plus,
  Trash2,
  ShieldCheck,
  CheckCircle2,
  Loader2,
  CreditCard,
  Lock,
  PartyPopper,
  Copy,
} from 'lucide-react';
import { VolumetricLightBeam } from '../components/VolumetricLightBeam.tsx';
import { SnistLogo } from '../components/Logos.tsx';
import { HACKATHON } from './Hackathon.tsx';
import { supabase } from '../lib/supabase.ts';

/* ============================================================================
   In-site registration + demo payment.
   No Google Forms. The payment step is a MOCK so you can demo the full flow;
   see `handlePay` for exactly where real Razorpay drops in.
   ========================================================================== */

type Member = { name: string; roll: string; email: string };
type Step = 'details' | 'pay' | 'done';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];

const field =
  'w-full rounded-xl bg-white/[0.04] border border-white/10 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50 focus:ring-1 focus:ring-cyan-400/40 transition-colors';
const label = 'block text-xs font-semibold text-slate-300 mb-1.5';

const Stepper: React.FC<{ step: Step }> = ({ step }) => {
  const steps: { key: Step; label: string }[] = [
    { key: 'details', label: 'Team details' },
    { key: 'pay', label: 'Payment' },
    { key: 'done', label: 'Done' },
  ];
  const idx = steps.findIndex((s) => s.key === step);
  return (
    <div className="flex items-center justify-center gap-2 sm:gap-3 mb-10">
      {steps.map((s, i) => {
        const active = i === idx;
        const done = i < idx;
        return (
          <React.Fragment key={s.key}>
            <div className="flex items-center gap-2">
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border transition-colors ${
                  done
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                    : active
                    ? 'bg-gradient-to-r from-[#00f2fe] to-[#8a2be2] border-transparent text-slate-950'
                    : 'bg-white/[0.04] border-white/10 text-slate-500'
                }`}
              >
                {done ? <CheckCircle2 className="w-4 h-4" /> : i + 1}
              </span>
              <span className={`hidden sm:block text-xs font-medium ${active || done ? 'text-white' : 'text-slate-500'}`}>
                {s.label}
              </span>
            </div>
            {i < steps.length - 1 && <span className="w-6 sm:w-10 h-px bg-white/15" />}
          </React.Fragment>
        );
      })}
    </div>
  );
};

export const Register: React.FC = () => {
  const [params] = useSearchParams();
  const presetPs = params.get('ps');

  const [step, setStep] = useState<Step>('details');
  const [teamName, setTeamName] = useState('');
  const [leaderName, setLeaderName] = useState('');
  const [leaderRoll, setLeaderRoll] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [branch, setBranch] = useState('');
  const [year, setYear] = useState('');
  const [psId, setPsId] = useState(presetPs && HACKATHON.problemStatements.some((p) => p.id === presetPs) ? presetPs : '');
  const [ideaTitle, setIdeaTitle] = useState('');
  const [ideaDesc, setIdeaDesc] = useState('');
  const [members, setMembers] = useState<Member[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [paying, setPaying] = useState(false);
  const [checking, setChecking] = useState(false);
  const [regId, setRegId] = useState('');
  const [copied, setCopied] = useState(false);

  const selectedPs = useMemo(() => HACKATHON.problemStatements.find((p) => p.id === psId) || null, [psId]);
  const isWildcard = selectedPs?.track === 'Open Innovation';

  const addMember = () => {
    if (members.length >= HACKATHON.teamSizeMax - 1) return;
    setMembers((m) => [...m, { name: '', roll: '', email: '' }]);
  };
  const updateMember = (i: number, key: keyof Member, val: string) =>
    setMembers((m) => m.map((mem, j) => (j === i ? { ...mem, [key]: val } : mem)));
  const removeMember = (i: number) => setMembers((m) => m.filter((_, j) => j !== i));

  const validate = () => {
    const e: Record<string, string> = {};
    if (!teamName.trim()) e.teamName = 'Team name is required';
    if (!leaderName.trim()) e.leaderName = 'Leader name is required';
    if (!leaderRoll.trim()) e.leaderRoll = 'Roll number is required';
    if (!EMAIL_RE.test(email)) e.email = 'Enter a valid email';
    if (!/^\d{10}$/.test(phone.replace(/\D/g, ''))) e.phone = 'Enter a 10-digit phone number';
    if (!branch.trim()) e.branch = 'Branch is required';
    if (!year) e.year = 'Select your year';
    if (!psId) e.psId = 'Pick a problem statement';
    if (members.length < 1) e.teamMin = 'HACK-INFI teams are 2 to 3 — add at least one teammate.';
    if (isWildcard) {
      if (!ideaTitle.trim()) e.ideaTitle = 'Give your idea a title';
      if (!ideaDesc.trim()) e.ideaDesc = 'Describe your idea';
    }
    members.forEach((m, i) => {
      if (!m.name.trim()) e[`m${i}`] = 'Member name is required';
      else if (!m.roll.trim()) e[`m${i}`] = 'Roll number is required';
      else if (!EMAIL_RE.test(m.email)) e[`m${i}`] = 'Enter a valid email';
    });
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const goToPay = async () => {
    if (!validate()) return;
    // Reject a team name that's already registered (case-insensitive).
    // ponytail: real guarantee is a unique index on lower(team_name); this
    // read-check is the client-side guard. If the table is absent/unreachable
    // the lookup is skipped so the demo still completes.
    setChecking(true);
    try {
      const { data, error } = await supabase
        .from('registrations')
        .select('id')
        .ilike('team_name', teamName.trim())
        .limit(1);
      if (!error && data && data.length > 0) {
        setErrors((prev) => ({ ...prev, teamName: 'That team name is already taken — pick another.' }));
        setChecking(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    } catch {
      /* table absent / unreachable — don't block registration */
    }
    setChecking(false);
    setStep('pay');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const persist = async (id: string) => {
    // ponytail: demo persistence. Create a `registrations` table in Supabase:
    //   id text pk, team_name text, leader_name text, email text, phone text,
    //   branch text, year text, ps_id text, idea_title text, idea_desc text,
    //   members jsonb, fee int,
    //   paid boolean, created_at timestamptz default now()
    // ...with an RLS policy allowing anon INSERT only. If the table is absent
    // this fails silently and the demo still completes.
    try {
      await supabase.from('registrations').insert({
        id,
        team_name: teamName,
        leader_name: leaderName,
        leader_roll: leaderRoll,
        email,
        phone,
        branch,
        year,
        ps_id: psId,
        idea_title: isWildcard ? ideaTitle : null,
        idea_desc: isWildcard ? ideaDesc : null,
        members,
        fee: HACKATHON.fee,
        paid: true,
      });
    } catch {
      /* demo mode — ignore */
    }
  };

  const handlePay = () => {
    // ponytail: MOCK gateway. Replace with real Razorpay:
    //   1. load https://checkout.razorpay.com/v1/checkout.js
    //   2. create an order server-side (needs a backend / edge function)
    //   3. const rzp = new window.Razorpay({ key, order_id, amount, handler })
    //   4. rzp.open(); call persist() + setStep('done') from the handler.
    setPaying(true);
    const id = `INF27-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    setTimeout(() => {
      void persist(id); // fire-and-forget: the demo never blocks on the DB
      setRegId(id);
      setPaying(false);
      setStep('done');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 1800);
  };

  return (
    <main className="relative min-h-screen w-full bg-[#0b0d19] text-slate-100 overflow-x-hidden selection:bg-cyan-500/30 selection:text-cyan-200">
      <VolumetricLightBeam
        isIlluminated={false}
        coreColor="#00f2fe"
        secondaryColor="#8a2be2"
        backgroundColor="#0b0d19"
        intensityMultiplier={0.55}
        spreadAngleDeg={42}
        customAngleDeg={135}
        cycleDurationSec={12}
        particleCount={55}
        twinkleRate={1}
        idleMotion
        showParticles
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[5] bg-[linear-gradient(to_bottom,rgba(11,13,25,0.85),rgba(11,13,25,0.55))]"
      />

      {/* top bar */}
      <header className="fixed top-4 inset-x-0 mx-auto w-[92%] max-w-3xl z-50">
        <nav className="flex items-center justify-between px-4 sm:px-6 py-2.5 rounded-full bg-[#0b0d19]/60 backdrop-blur-xl border border-white/15 shadow-[0_8px_32px_rgba(0,0,0,0.4)]">
          <Link to="/hackathon" className="flex items-center gap-2 group">
            <ArrowLeft className="w-4 h-4 text-slate-400 group-hover:text-cyan-300 transition-colors" />
            <SnistLogo showText={false} className="[&_img]:h-7" />
          </Link>
          <span className="text-xs font-semibold text-slate-300">HACK-INFI {HACKATHON.edition} · Registration</span>
        </nav>
      </header>

      <div className="relative z-10 pt-28 sm:pt-32 pb-20 px-4 sm:px-6 max-w-2xl mx-auto">
        <div className="text-center mb-8">
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Register your{' '}
            <span className="bg-gradient-to-r from-[#00f2fe] via-cyan-300 to-[#8a2be2] bg-clip-text text-transparent">team</span>
          </h1>
          <p className="mt-2 text-sm text-slate-400">{HACKATHON.name} {HACKATHON.edition} · {HACKATHON.dateLabel}</p>
        </div>

        <Stepper step={step} />

        <AnimatePresence mode="wait">
          {/* ===================== STEP 1 — DETAILS ===================== */}
          {step === 'details' && (
            <motion.div
              key="details"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              transition={{ duration: 0.3 }}
              className="rounded-2xl bg-white/[0.03] backdrop-blur-md border border-white/10 p-5 sm:p-7"
            >
              <div className="space-y-5">
                <div>
                  <label className={label}>Team name *</label>
                  <input className={field} value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="e.g. Neural Nomads" />
                  {errors.teamName && <p className="text-xs text-rose-400 mt-1">{errors.teamName}</p>}
                </div>

                <div className="pt-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-cyan-300 mb-3">Team leader</p>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className={label}>Full name *</label>
                      <input className={field} value={leaderName} onChange={(e) => setLeaderName(e.target.value)} placeholder="Your name" />
                      {errors.leaderName && <p className="text-xs text-rose-400 mt-1">{errors.leaderName}</p>}
                    </div>
                    <div>
                      <label className={label}>Roll number *</label>
                      <input className={field} value={leaderRoll} onChange={(e) => setLeaderRoll(e.target.value)} placeholder="e.g. 23311A05XX" />
                      {errors.leaderRoll && <p className="text-xs text-rose-400 mt-1">{errors.leaderRoll}</p>}
                    </div>
                    <div>
                      <label className={label}>Email *</label>
                      <input className={field} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@sreenidhi.edu.in" />
                      {errors.email && <p className="text-xs text-rose-400 mt-1">{errors.email}</p>}
                    </div>
                    <div>
                      <label className={label}>Phone *</label>
                      <input className={field} inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" />
                      {errors.phone && <p className="text-xs text-rose-400 mt-1">{errors.phone}</p>}
                    </div>
                    <div>
                      <label className={label}>Branch *</label>
                      <input className={field} value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="e.g. CSE (Data Science)" />
                      {errors.branch && <p className="text-xs text-rose-400 mt-1">{errors.branch}</p>}
                    </div>
                    <div>
                      <label className={label}>Year *</label>
                      <select className={field} value={year} onChange={(e) => setYear(e.target.value)}>
                        <option value="" className="bg-[#0b0d19]">Select year</option>
                        {YEARS.map((y) => (
                          <option key={y} value={y} className="bg-[#0b0d19]">{y}</option>
                        ))}
                      </select>
                      {errors.year && <p className="text-xs text-rose-400 mt-1">{errors.year}</p>}
                    </div>
                    <div>
                      <label className={label}>Problem statement *</label>
                      <select className={field} value={psId} onChange={(e) => setPsId(e.target.value)}>
                        <option value="" className="bg-[#0b0d19]">Select a problem</option>
                        {HACKATHON.problemStatements.map((p) => (
                          <option key={p.id} value={p.id} className="bg-[#0b0d19]">{p.id} · {p.title}</option>
                        ))}
                      </select>
                      {errors.psId && <p className="text-xs text-rose-400 mt-1">{errors.psId}</p>}
                    </div>
                  </div>

                  {isWildcard && (
                    <div className="mt-4 rounded-xl bg-cyan-500/[0.04] border border-cyan-400/20 p-4 space-y-3">
                      <p className="text-xs font-semibold text-cyan-200">Wildcard — tell us your idea</p>
                      <div>
                        <label className={label}>Idea title *</label>
                        <input className={field} value={ideaTitle} onChange={(e) => setIdeaTitle(e.target.value)} placeholder="e.g. Offline campus navigation for freshers" />
                        {errors.ideaTitle && <p className="text-xs text-rose-400 mt-1">{errors.ideaTitle}</p>}
                      </div>
                      <div>
                        <label className={label}>Describe your idea *</label>
                        <textarea className={`${field} min-h-[96px] resize-y`} value={ideaDesc} onChange={(e) => setIdeaDesc(e.target.value)} placeholder="What problem does it solve, and what will you build in 24 hours?" />
                        {errors.ideaDesc && <p className="text-xs text-rose-400 mt-1">{errors.ideaDesc}</p>}
                      </div>
                    </div>
                  )}
                </div>

                {/* members */}
                <div className="pt-1">
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-xs font-bold uppercase tracking-wider text-cyan-300">Team members</p>
                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/10 text-slate-300">
                      Team size {members.length + 1} / {HACKATHON.teamSizeMax}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mb-3">
                    2 to {HACKATHON.teamSizeMax} members including you. Add every teammate’s name, roll number, and email.
                  </p>
                  <div className="space-y-3">
                    {members.map((m, i) => (
                      <div key={i} className="rounded-xl bg-white/[0.02] border border-white/10 p-4">
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-xs font-semibold text-slate-300">Member {i + 2}</span>
                          <button
                            onClick={() => removeMember(i)}
                            aria-label={`Remove member ${i + 2}`}
                            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Remove
                          </button>
                        </div>
                        <div className="grid sm:grid-cols-3 gap-3">
                          <input className={field} value={m.name} onChange={(e) => updateMember(i, 'name', e.target.value)} placeholder="Full name *" />
                          <input className={field} value={m.roll} onChange={(e) => updateMember(i, 'roll', e.target.value)} placeholder="Roll number *" />
                          <input className={field} type="email" value={m.email} onChange={(e) => updateMember(i, 'email', e.target.value)} placeholder="Email *" />
                        </div>
                        {errors[`m${i}`] && <p className="text-xs text-rose-400 mt-2">{errors[`m${i}`]}</p>}
                      </div>
                    ))}
                    <button
                      onClick={addMember}
                      disabled={members.length >= HACKATHON.teamSizeMax - 1}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-dashed border-white/15 text-xs font-semibold text-cyan-300 hover:text-cyan-200 hover:border-cyan-400/40 disabled:text-slate-600 disabled:border-white/10 disabled:cursor-not-allowed transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {members.length >= HACKATHON.teamSizeMax - 1 ? `Max ${HACKATHON.teamSizeMax} members reached` : 'Add a teammate'}
                    </button>
                    {errors.teamMin ? (
                      <p className="text-xs text-rose-400">{errors.teamMin}</p>
                    ) : members.length === 0 ? (
                      <p className="text-xs text-slate-500">Teams are 2 to 3 — add at least one teammate.</p>
                    ) : null}
                  </div>
                </div>

                <button
                  onClick={goToPay}
                  disabled={checking}
                  className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-[#00f2fe] to-[#8a2be2] text-slate-950 font-bold text-sm hover:-translate-y-0.5 transition-transform duration-300 disabled:opacity-60 disabled:translate-y-0"
                >
                  {checking ? 'Checking team name…' : <>Continue to payment <ArrowRight className="w-4 h-4" /></>}
                </button>
              </div>
            </motion.div>
          )}

          {/* ===================== STEP 2 — PAYMENT ===================== */}
          {step === 'pay' && (
            <motion.div
              key="pay"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              transition={{ duration: 0.3 }}
              className="space-y-5"
            >
              {/* order summary */}
              <div className="rounded-2xl bg-white/[0.03] backdrop-blur-md border border-white/10 p-5 sm:p-7">
                <h2 className="text-lg font-bold text-white mb-4">Order summary</h2>
                <dl className="space-y-2.5 text-sm">
                  <div className="flex justify-between"><dt className="text-slate-400">Team</dt><dd className="text-white font-medium">{teamName}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-400">Leader</dt><dd className="text-white font-medium">{leaderName}</dd></div>
                  <div className="flex justify-between gap-6"><dt className="text-slate-400 shrink-0">Problem</dt><dd className="text-white font-medium text-right">{selectedPs?.id} · {selectedPs?.title}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-400">Members</dt><dd className="text-white font-medium">{members.length + 1}</dd></div>
                </dl>
                <div className="mt-4 pt-4 border-t border-white/10 flex justify-between items-baseline">
                  <span className="text-sm text-slate-300">Registration fee</span>
                  <span className="text-2xl font-extrabold text-white">₹{HACKATHON.fee}<span className="text-xs text-slate-500 font-medium"> / team</span></span>
                </div>
              </div>

              {/* mock gateway */}
              <div className="rounded-2xl bg-white/[0.03] backdrop-blur-md border border-white/10 p-5 sm:p-7">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-bold text-white flex items-center gap-2"><CreditCard className="w-5 h-5 text-cyan-300" /> Payment</h2>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-full bg-amber-500/10 text-amber-300 border border-amber-400/25">Demo mode</span>
                </div>
                <p className="text-xs text-slate-400 mb-5 leading-relaxed">
                  This is a demo gateway — <span className="text-slate-300">no real payment is taken.</span> It mirrors the Razorpay flow so you can wire in live keys and a backend later without changing this screen.
                </p>

                {/* fake method tabs, visual only */}
                <div className="grid grid-cols-3 gap-2 mb-5">
                  {['UPI', 'Card', 'Netbanking'].map((m, i) => (
                    <div key={m} className={`py-2.5 rounded-xl text-center text-xs font-semibold border ${i === 0 ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200' : 'bg-white/[0.03] border-white/10 text-slate-400'}`}>{m}</div>
                  ))}
                </div>

                <button
                  onClick={handlePay}
                  disabled={paying}
                  className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-gradient-to-r from-[#00f2fe] to-[#8a2be2] text-slate-950 font-bold text-sm hover:-translate-y-0.5 transition-transform duration-300 disabled:opacity-70 disabled:translate-y-0"
                >
                  {paying ? (<><Loader2 className="w-4 h-4 animate-spin" /> Processing…</>) : (<><Lock className="w-4 h-4" /> Pay ₹{HACKATHON.fee} (Demo)</>)}
                </button>
                <button onClick={() => setStep('details')} disabled={paying} className="w-full mt-3 text-xs text-slate-400 hover:text-white disabled:opacity-50">
                  ← Back to details
                </button>
                <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
                  <ShieldCheck className="w-3.5 h-3.5" /> Secured checkout · you won’t be charged in demo mode
                </p>
              </div>
            </motion.div>
          )}

          {/* ===================== STEP 3 — DONE ===================== */}
          {step === 'done' && (
            <motion.div
              key="done"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              className="rounded-2xl bg-gradient-to-b from-cyan-500/[0.1] to-purple-500/[0.06] border border-cyan-400/30 p-7 sm:p-10 text-center"
            >
              <div className="w-14 h-14 rounded-full bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center mx-auto mb-5">
                <PartyPopper className="w-7 h-7 text-cyan-300" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white">You’re in! 🎉</h2>
              <p className="mt-3 text-sm text-slate-300">
                Team <span className="font-semibold text-white">{teamName}</span> is registered for {HACKATHON.name} {HACKATHON.edition}.
              </p>
              <div className="mt-6 inline-flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white/[0.04] border border-white/10">
                <span className="text-xs text-slate-400">Registration ID</span>
                <span className="font-mono font-bold text-cyan-200">{regId}</span>
                <button
                  onClick={() => { navigator.clipboard?.writeText(regId); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
                  className="text-slate-400 hover:text-white"
                  aria-label="Copy registration ID"
                >
                  {copied ? <CheckCircle2 className="w-4 h-4 text-cyan-300" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              <p className="mt-6 text-xs text-slate-400 leading-relaxed max-w-sm mx-auto">
                A confirmation will go to <span className="text-slate-300">{email}</span>. Keep your Registration ID handy for check-in.
              </p>
              <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
                <Link to="/hackathon" className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-white/[0.04] border border-white/10 text-sm font-semibold text-slate-200 hover:text-white hover:border-white/25 transition-all">
                  <ArrowLeft className="w-4 h-4" /> Back to HACK-INFI
                </Link>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </main>
  );
};

export default Register;
