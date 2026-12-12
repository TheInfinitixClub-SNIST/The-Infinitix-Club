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
  QrCode,
  Smartphone,
  Upload,
  PartyPopper,
  Copy,
} from 'lucide-react';
import { InfinitixEmblem } from '../components/Logos.tsx';
import { HACKATHON } from './Hackathon.tsx';
import { supabase } from '../lib/supabase.ts';
import { saveLocalReg } from '../lib/localReg.ts';

/* ============================================================================
   In-site registration + UPI / PhonePe payment.
   Students pay via the QR, enter the UPI reference and upload the receipt; the
   row is stored unpaid/pending and the council verifies it + emails the team
   from /infinite. Nothing here auto-confirms a payment.
   ========================================================================== */

type Member = { name: string; roll: string; email: string };
type Step = 'details' | 'pay' | 'done';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];

const field =
  'w-full bg-[#0c0a1f] border-2 border-[#3d2f85] px-3.5 py-2.5 text-[15px] text-white placeholder:text-[#6f69a0] focus:outline-none focus:border-[#9b6cff] transition-colors';
const label = 'block text-sm text-[#d6d1f5] mb-1.5';
const card = 'px p-5 sm:p-7';
const primaryBtn = 'px-btn w-full inline-flex items-center justify-center gap-2 px-6 py-3 font-semibold text-base';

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
                className={`w-7 h-7 flex items-center justify-center text-xs font-bold border-2 transition-colors ${
                  done
                    ? 'bg-[#0f2430] border-[#5ff0e6] text-[#5ff0e6]'
                    : active
                    ? 'bg-[#8b4dff] border-[#d2b4ff] text-white'
                    : 'bg-[#131034] border-[#3d2f85] text-[#6f69a0]'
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

// Compress an image file to a small JPEG data URL. Receipts are screenshots, so
// hard compression keeps the stored row tiny.
// ponytail: data-URL-in-DB is fine for a few hundred teams (~100 KB each). If
// you ever expect thousands, move receipts to a Supabase Storage bucket.
async function fileToCompressedDataUrl(file: File, maxDim = 1100, quality = 0.6): Promise<string> {
  const dataUrl = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(new Error('read failed'));
    r.readAsDataURL(file);
  });
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('decode failed'));
      i.src = dataUrl;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return dataUrl; // odd formats (e.g. a PDF): keep the original data URL
  }
}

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
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [regId, setRegId] = useState('');
  const [copied, setCopied] = useState(false);
  const [upiRef, setUpiRef] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string>('');

  const selectedPs = useMemo(() => HACKATHON.problemStatements.find((p) => p.id === psId) || null, [psId]);
  const isWildcard = selectedPs?.track === 'Open Innovation';

  // Fee is per head (leader + teammates), so a 2-person team pays 2 × ₹199.
  const teamCount = members.length + 1;
  const totalFee = teamCount * HACKATHON.fee;
  // Don't take money until the real UPI ID is set in HACKATHON.payment.
  const paymentReady = !HACKATHON.payment.upiId.startsWith('REPLACE') || import.meta.env.DEV;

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
    // Reject a team name that's already registered (case-insensitive) BEFORE
    // the team pays. Anon can't read the table (RLS), so this goes through the
    // team_name_taken() RPC; the unique index on lower(team_name) is the real
    // guarantee and is handled again at insert time.
    setChecking(true);
    try {
      const { data, error } = await supabase.rpc('team_name_taken', { n: teamName.trim() });
      if (!error && data === true) {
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

  const onReceiptChange = async (file: File | null) => {
    setReceiptFile(file);
    setErrors((prev) => ({ ...prev, receipt: '' }));
    if (!file) {
      setReceiptPreview('');
      return;
    }
    try {
      setReceiptPreview(await fileToCompressedDataUrl(file, 600, 0.6));
    } catch {
      setReceiptPreview('');
    }
  };

  // Record the team + their payment receipt. The council verifies the amount in
  // /infinite and emails the team — so the row is stored unpaid/pending and is
  // never auto-confirmed. If the insert fails we surface it instead of faking
  // success, so a student who paid never thinks they registered when nothing
  // was saved.
  const handleSubmit = async () => {
    const e: Record<string, string> = {};
    if (!upiRef.trim()) e.upiRef = 'Enter the UPI reference / UTR number from your payment.';
    if (!receiptFile) e.receipt = 'Upload a screenshot of your payment.';
    setErrors(e);
    if (Object.keys(e).length) return;

    setSubmitting(true);
    const id = `INF27-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    let receipt = '';
    try {
      receipt = receiptFile ? await fileToCompressedDataUrl(receiptFile) : '';
    } catch {
      /* keep an empty receipt rather than blocking the demo */
    }
    const row = {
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
      fee: totalFee,
      upi_ref: upiRef.trim(),
      receipt,
      paid: false,
      status: 'pending',
    };
    let insertError: { code?: string } | null = null;
    try {
      ({ error: insertError } = await supabase.from('registrations').insert(row));
    } catch (err: any) {
      insertError = err ?? {};
    }
    if (insertError) {
      setSubmitting(false);
      if (insertError.code === '23505') {
        // unique index on lower(team_name): someone took the name meanwhile.
        setErrors({ teamName: 'That team name was just taken — pick another, then submit again (no need to pay twice).' });
        setStep('details');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      // Local dev only: no `registrations` table yet → keep the row in this
      // browser so the flow can be demoed. In production a failed save must
      // never look like success — the student has already paid.
      if (import.meta.env.DEV) {
        saveLocalReg({ ...row, created_at: new Date().toISOString() });
      } else {
        setErrors({
          submit: `We couldn't save your registration. Please try again, or email ${HACKATHON.contactEmail} with your payment screenshot and UPI reference.`,
        });
        return;
      }
    }
    setRegId(id);
    setSubmitting(false);
    setStep('done');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <main className="hk relative min-h-screen w-full overflow-x-hidden selection:bg-[#8b4dff]/40 selection:text-white">
      <div aria-hidden="true" className="px-stars pointer-events-none fixed inset-0 z-0 opacity-80" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[600px] z-0 bg-[radial-gradient(700px_400px_at_50%_0%,rgba(122,69,216,.22),transparent_70%)]" />

      {/* top bar */}
      <header className="fixed top-3 inset-x-0 mx-auto w-[94%] max-w-3xl z-50">
        <nav className="px flex items-center justify-between px-4 sm:px-5 py-2 backdrop-blur-md" style={{ backgroundColor: 'rgba(12,10,31,.85)' }}>
          <Link to="/hackathon" className="flex items-center gap-2 group">
            <ArrowLeft className="w-4 h-4 text-[#a49fcf] group-hover:text-[#5ff0e6] transition-colors" />
            <InfinitixEmblem className="w-10 h-6" />
          </Link>
          <span className="text-sm text-[#d6d1f5]">HACK-INFI {HACKATHON.edition} · Registration</span>
        </nav>
      </header>

      <div className="relative z-10 pt-28 sm:pt-32 pb-20 px-4 sm:px-6 max-w-2xl mx-auto">
        <div className="text-center mb-8">
          <h1 className="hk-title text-2xl sm:text-3xl leading-[1.4] text-white [text-shadow:3px_3px_0_#3a2477]">
            Register your <span className="text-[#b57bff]">team</span>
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
              className={card}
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
                  className={primaryBtn}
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
              <div className={card}>
                <h2 className="text-lg font-bold text-white mb-4">Order summary</h2>
                <dl className="space-y-2.5 text-sm">
                  <div className="flex justify-between"><dt className="text-slate-400">Team</dt><dd className="text-white font-medium">{teamName}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-400">Leader</dt><dd className="text-white font-medium">{leaderName}</dd></div>
                  <div className="flex justify-between gap-6"><dt className="text-slate-400 shrink-0">Problem</dt><dd className="text-white font-medium text-right">{selectedPs?.id} · {selectedPs?.title}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-400">Members</dt><dd className="text-white font-medium">{members.length + 1}</dd></div>
                </dl>
                <div className="mt-4 pt-4 border-t border-white/10 flex justify-between items-baseline">
                  <span className="text-sm text-slate-300">
                    Registration fee
                    <span className="block text-xs text-slate-500">₹{HACKATHON.fee} × {teamCount} {teamCount === 1 ? 'member' : 'members'}</span>
                  </span>
                  <span className="text-2xl font-extrabold text-white">₹{totalFee}</span>
                </div>
              </div>

              {/* UPI / PhonePe — pay then upload the receipt */}
              <div className={card}>
                <h2 className="text-lg font-bold text-white flex items-center gap-2 mb-1">
                  <Smartphone className="w-5 h-5 text-cyan-300" /> Pay ₹{totalFee} via UPI
                </h2>
                <p className="text-xs text-slate-400 mb-5 leading-relaxed">
                  Scan the QR with PhonePe, Google Pay, Paytm or any UPI app and pay{' '}
                  <span className="text-slate-200 font-semibold">₹{totalFee}</span> (₹{HACKATHON.fee} × {teamCount}). Then enter your UPI
                  reference number and upload the payment screenshot below — we verify it and email your confirmation.
                </p>

                {/* QR */}
                <div className="flex flex-col items-center gap-3 rounded-xl bg-white/[0.03] border border-white/10 p-5 mb-5">
                  <div className="w-44 h-44 rounded-xl bg-white p-2 flex items-center justify-center overflow-hidden">
                    <img
                      src={HACKATHON.payment.qrImage}
                      alt={`UPI QR to pay ₹${totalFee}`}
                      className="w-full h-full object-contain"
                      onError={(ev) => {
                        (ev.currentTarget as HTMLImageElement).style.display = 'none';
                        const fb = ev.currentTarget.nextElementSibling as HTMLElement | null;
                        if (fb) fb.style.display = 'flex';
                      }}
                    />
                    <div className="hidden w-full h-full flex-col items-center justify-center gap-1.5 text-center text-[10px] font-semibold text-slate-500">
                      <QrCode className="w-8 h-8 text-slate-400" />
                      Add your QR at
                      <br />
                      public/payment-qr.png
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-400">UPI ID</span>
                    <span className="font-mono text-cyan-200">{HACKATHON.payment.upiId}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(HACKATHON.payment.upiId);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      }}
                      className="text-slate-400 hover:text-white"
                      aria-label="Copy UPI ID"
                    >
                      {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-cyan-300" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-500">{HACKATHON.payment.payeeName}</span>
                </div>

                {/* UPI reference */}
                <div className="mb-4">
                  <label className={label}>UPI reference / UTR number *</label>
                  <input
                    className={field}
                    value={upiRef}
                    onChange={(e) => setUpiRef(e.target.value)}
                    placeholder="e.g. 431290875521 (from your payment app)"
                  />
                  {errors.upiRef && <p className="text-xs text-rose-400 mt-1">{errors.upiRef}</p>}
                </div>

                {/* receipt upload */}
                <div className="mb-5">
                  <label className={label}>Payment screenshot *</label>
                  <label className="flex items-center gap-3 cursor-pointer rounded-xl bg-white/[0.04] border border-dashed border-white/15 hover:border-cyan-400/40 px-4 py-3 transition-colors">
                    {receiptPreview ? (
                      <img
                        src={receiptPreview}
                        alt="Payment receipt preview"
                        className="w-12 h-12 rounded-lg object-cover border border-white/10 shrink-0"
                      />
                    ) : (
                      <span className="w-12 h-12 rounded-lg bg-white/[0.04] border border-white/10 flex items-center justify-center text-cyan-300 shrink-0">
                        <Upload className="w-5 h-5" />
                      </span>
                    )}
                    <span className="text-xs text-slate-300">
                      {receiptFile ? (
                        <span className="text-white font-medium">{receiptFile.name}</span>
                      ) : (
                        'Tap to upload your payment screenshot'
                      )}
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        PNG or JPG · the clearer the amount and reference, the faster we verify.
                      </span>
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => onReceiptChange(e.target.files?.[0] ?? null)}
                    />
                  </label>
                  {errors.receipt && <p className="text-xs text-rose-400 mt-1">{errors.receipt}</p>}
                </div>

                {!paymentReady && (
                  <p className="mb-4 rounded-xl bg-amber-500/10 border border-amber-400/30 px-4 py-3 text-xs text-amber-200 leading-relaxed">
                    Payments open shortly — please don’t pay yet. Check back soon or email {HACKATHON.contactEmail}.
                  </p>
                )}
                <button
                  onClick={handleSubmit}
                  disabled={submitting || !paymentReady}
                  className={primaryBtn}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Submitting…
                    </>
                  ) : (
                    <>
                      Submit registration <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
                {errors.submit && <p className="mt-3 text-xs text-rose-400 text-center">{errors.submit}</p>}
                <button
                  onClick={() => setStep('details')}
                  disabled={submitting}
                  className="w-full mt-3 text-xs text-slate-400 hover:text-white disabled:opacity-50"
                >
                  ← Back to details
                </button>
                <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
                  <ShieldCheck className="w-3.5 h-3.5" /> Your spot is confirmed only after we verify the payment.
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
              className="px p-7 sm:p-10 text-center"
              style={{ ['--pc' as string]: '#9b6cff', filter: 'drop-shadow(0 0 24px rgba(139,77,255,.3))' }}
            >
              <div className="w-14 h-14 rounded-full bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center mx-auto mb-5">
                <PartyPopper className="w-7 h-7 text-cyan-300" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white">Registration received 🎉</h2>
              <p className="mt-3 text-sm text-slate-300">
                We’ve got Team <span className="font-semibold text-white">{teamName}</span>’s details and payment screenshot. We’ll verify your ₹{totalFee} payment and email your confirmation.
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
                Once we confirm your payment, a confirmation email goes to <span className="text-slate-300">{email}</span> — usually within a day. Keep your Registration ID handy for check-in.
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
