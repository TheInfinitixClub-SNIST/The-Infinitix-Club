// Manual entry: an organiser registers a team that called or sent a WhatsApp message because the website didn't work for them.
// The server checks it exactly like the website's own form, and the team gets the same ID, emails and passes.
import React, { useState } from 'react';
import { CheckCircle2, Plus, Trash2, Upload } from 'lucide-react';
import { api, upload, useProblems, useSettings, useTabState, clearTabState, inr } from '../../lib/hk.ts';
import { Btn, Card, ErrorLine, Field, JobBadge, Modal, cx, input, useToast } from './ui.tsx';

const KEY = 'manual:';
const blank = () => ({ name: '', email: '', phone: '', college: '', branch: '', roll: '', year: '' });
type Member = ReturnType<typeof blank>;
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

/** Transaction ID, amount, date and screenshot. Used here and on a registered team's page. */
type Pay = { utr: string; amount: string; paidOn: string; fileId: string; fileName: string };
const PaymentFields: React.FC<{ p: Pay; fee: number; onChange: (p: Pay) => void }> = ({ p, fee, onChange }) => {
  const toast = useToast();
  const [pct, setPct] = useState<number | null>(null);
  const pick = async (f?: File) => {
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) return toast('That file is over 10 MB.', 'err');
    setPct(0);
    try { const out = await upload<{ fileId: string }>('/admin/manual/receipt', f, setPct); onChange({ ...p, fileId: out.fileId, fileName: f.name }); } catch (e: any) { toast(e.message, 'err'); } finally { setPct(null); }
  };
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="UPI transaction ID / UTR"><input className={cx(input, 'font-mono uppercase')} value={p.utr} onChange={(e) => onChange({ ...p, utr: e.target.value })} autoComplete="off" autoCapitalize="characters" spellCheck={false} /></Field>
      <Field label="Amount paid (₹)" hint={p.amount && Number(p.amount) !== fee ? `The fee is ${inr(fee)}` : undefined}><input className={input} inputMode="numeric" value={p.amount} onChange={(e) => onChange({ ...p, amount: e.target.value.replace(/\D/g, '') })} /></Field>
      <Field label="Payment date"><input type="date" className={input} value={p.paidOn} max={today()} onChange={(e) => onChange({ ...p, paidOn: e.target.value })} /></Field>
      <div>
        <span className="mb-1 block text-xs font-medium text-slate-400">Payment screenshot</span>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-white/25 px-3 py-2 text-sm text-slate-200 hover:bg-white/5 sm:min-h-0">
          {p.fileId ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" /> : <Upload className="h-4 w-4 shrink-0" />}
          <span className="truncate">{pct !== null ? `Uploading ${pct}%` : p.fileId ? p.fileName : 'Choose a file'}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="sr-only" disabled={pct !== null} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </div>
    </div>
  );
};
const emptyPay = (fee: number): Pay => ({ utr: '', amount: String(fee || ''), paidOn: today(), fileId: '', fileName: '' });
const payBody = (p: Pay) => ({ utr: p.utr, amount: Number(p.amount), paidOn: p.paidOn, fileId: p.fileId });

/** For a team that is registered but whose payment proof won't go through on their phone. */
export const AddPayment: React.FC<{ id: string; fee: number; onClose: () => void; onSaved: () => void }> = ({ id, fee, onClose, onSaved }) => {
  const toast = useToast();
  const [p, setP] = useState(() => emptyPay(fee));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<any>(null);
  return (
    <Modal open wide onClose={onClose} title="Add the team's payment">
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        try { await api(`/admin/registrations/${id}/payment`, { method: 'POST', body: { ...payBody(p), reason } }); toast('Payment added. It is waiting under Payment verification.'); onSaved(); onClose(); } catch (x: any) { setErr(x); } finally { setBusy(false); }
      }}>
        <PaymentFields p={p} fee={fee} onChange={setP} />
        <Field label="Why by hand? (kept in the audit log)"><input className={input} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Upload failed on their phone, sent on WhatsApp" /></Field>
        <ErrorLine error={err} />
        <div className="flex justify-end gap-2"><Btn type="button" variant="subtle" onClick={onClose}>Cancel</Btn><Btn variant="primary" busy={busy} disabled={!p.utr || !p.amount || !p.fileId || reason.trim().length < 3}>Add payment</Btn></div>
      </form>
    </Modal>
  );
};

export const Manual: React.FC<{ perms: string[]; go: (s: string, p?: Record<string, string>) => void }> = ({ perms, go }) => {
  const s = useSettings().data;
  const problems = useProblems();
  // Kept through a refresh: nobody should have to ask a student on the phone for everything twice.
  const [members, setMembers] = useTabState<Member[]>(`${KEY}members`, () => [blank(), blank(), blank()]);
  const [team, setTeam] = useTabState(`${KEY}team`, () => ({ name: '', problem: '', via: 'WhatsApp', reason: '' }));
  const [hasPay, setHasPay] = useTabState(`${KEY}haspay`, () => false);
  const [pay, setPay] = useTabState<Pay>(`${KEY}pay`, () => emptyPay(0));
  const [approve, setApprove] = useState(false);
  const [queue, setQueue] = useState<'' | 'wait' | 'first'>('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<any>(null);
  const [done, setDone] = useState<any>(null);
  if (!s) return null;
  const fee = s.feeMode === 'per_team' ? s.fee : s.fee * members.length;
  const payNow = hasPay && queue !== 'wait';
  const canApprove = perms.includes('pay.decide');
  const set = (i: number, k: keyof Member, v: string) => setMembers(members.map((m, j) => (j === i ? { ...m, [k]: v } : m)));
  const clear = () => { clearTabState(KEY); setMembers([blank(), blank(), blank()]); setTeam({ name: '', problem: '', via: 'WhatsApp', reason: '' }); setHasPay(false); setPay(emptyPay(0)); setApprove(false); setQueue(''); setErr(null); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (payNow && !pay.fileId) return setErr('Upload the payment screenshot, or untick "They have already paid".');
    if (payNow && approve && !window.confirm(`Did you find ${inr(Number(pay.amount))} with transaction ID ${pay.utr.toUpperCase()} in the club's bank account? This confirms the team and sends their entry passes.`)) return;
    setBusy(true); setErr(null);
    try {
      const out = await api('/admin/manual', { method: 'POST', body: {
        members, team_name: team.name, problem: team.problem, via: team.via, reason: team.reason, waitlist: queue === 'wait', aheadOfQueue: queue === 'first',
        payment: payNow ? payBody(pay) : null, approve: payNow && approve,
      } });
      clear(); setDone({ ...out, team: team.name, email: members[0].email }); window.scrollTo(0, 0);
    } catch (x: any) { setErr(x); } finally { setBusy(false); }
  };

  if (done) {
    return (
      <Card className="max-w-2xl">
        <div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-300" />
          <div className="min-w-0 text-sm">
            <h2 className="text-lg font-semibold text-white">{done.team || done.email} is {done.status === 'waitlisted' ? 'on the waiting list' : done.status === 'confirmed' ? 'registered and confirmed' : 'registered'}</h2>
            <p className="mt-1 text-slate-300">Registration ID <b className="font-mono text-white">{done.ref}</b>. Tell them to sign in on the website with <b className="break-all text-white">{done.email}</b> to see it.</p>
            <p className="mt-2 text-slate-300">{done.status === 'confirmed' ? 'The entry passes are being emailed to the team leader.' : done.paymentId ? 'The payment is waiting under Payment verification.' : done.status === 'waitlisted' ? 'They must not pay yet.' : `They got an email with the payment steps, and pay ${inr(fee)} from their dashboard.`}</p>
            {done.approveError && <p className="mt-2 rounded-lg bg-amber-400/10 px-3 py-2 text-amber-100">The team is saved, but the payment wasn't approved: {done.approveError}</p>}
            {done.steps && <ul className="mt-3 space-y-1 text-xs text-slate-400">{done.steps.map((x: any) => <li key={x.step} className="flex items-center gap-2"><JobBadge s={x.status} okLabel="Done" /> {x.step}</li>)}</ul>}
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-2"><Btn variant="primary" onClick={() => setDone(null)}>Enter another team</Btn><Btn onClick={() => go('teams')}>Open Teams</Btn>{done.paymentId && done.status !== 'confirmed' && canApprove && <Btn onClick={() => go('payments')}>Verify the payment</Btn>}</div>
      </Card>
    );
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <p className="max-w-3xl text-sm text-slate-400">For teams that couldn't register on the website. It works even when registration is closed or paused. Ask for every member's details, and check the emails: each member signs in with theirs to open their entry pass.</p>
      <Card title="Team">
        <div className="grid gap-4 sm:grid-cols-2">
          {s.teamMode === 'team' && <Field label="Team name"><input className={input} value={team.name} maxLength={40} onChange={(e) => setTeam({ ...team, name: e.target.value })} required /></Field>}
          <Field label="Problem statement (optional)">
            <select className={input} value={team.problem} onChange={(e) => setTeam({ ...team, problem: e.target.value })}><option value="">Decide later</option>{problems.map((p) => <option key={p.id} value={p.id}>{p.id} · {p.title}</option>)}</select>
          </Field>
          <Field label="They contacted us by"><select className={input} value={team.via} onChange={(e) => setTeam({ ...team, via: e.target.value })}>{['WhatsApp', 'Phone call', 'Email', 'In person'].map((v) => <option key={v}>{v}</option>)}</select></Field>
          <Field label="Why by hand? (kept in the audit log)"><input className={input} value={team.reason} maxLength={500} onChange={(e) => setTeam({ ...team, reason: e.target.value })} placeholder="The website didn't open on her phone" required /></Field>
        </div>
      </Card>
      {members.map((m, i) => (
        <Card key={i} title={i === 0 ? 'Team leader' : `Member ${i + 1}`} action={members.length > s.teamMin && i > 0 ? <Btn type="button" size="sm" variant="subtle" onClick={() => setMembers(members.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /> Remove</Btn> : undefined}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Full name"><input className={input} value={m.name} maxLength={80} onChange={(e) => set(i, 'name', e.target.value)} required /></Field>
            <Field label="Google email" hint={i === 0 ? 'Our emails and the passes go here' : undefined}><input className={input} type="email" value={m.email} maxLength={120} onChange={(e) => set(i, 'email', e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} required /></Field>
            <Field label="Mobile number"><input className={input} type="tel" inputMode="numeric" value={m.phone} maxLength={18} onChange={(e) => set(i, 'phone', e.target.value)} required /></Field>
            <Field label="Year"><select className={input} value={m.year} onChange={(e) => set(i, 'year', e.target.value)} required><option value="">Select…</option>{['1st', '2nd', '3rd', '4th'].map((y, n) => <option key={y} value={n + 1}>{y} year</option>)}</select></Field>
            <Field label="College" className="sm:col-span-2"><input className={input} value={m.college} maxLength={120} onChange={(e) => set(i, 'college', e.target.value)} required />{i > 0 && !m.college && members[0].college && <button type="button" className="mt-1 min-h-8 text-xs text-cyan-300 underline" onClick={() => set(i, 'college', members[0].college)}>Same as the leader</button>}</Field>
            <Field label="Branch (optional)"><input className={input} value={m.branch} maxLength={60} onChange={(e) => set(i, 'branch', e.target.value)} /></Field>
            <Field label="Roll number (optional)"><input className={input} value={m.roll} maxLength={30} onChange={(e) => set(i, 'roll', e.target.value)} /></Field>
          </div>
        </Card>
      ))}
      {members.length < s.teamMax && <Btn type="button" onClick={() => setMembers([...members, blank()])}><Plus className="h-4 w-4" /> Add member {members.length + 1}</Btn>}

      <Card title="Place">
        <Field label={s.maxTeams ? `${s.spotsLeft} of ${s.maxTeams} places are free` : 'No limit on teams'}>
          <select className={input} value={queue} onChange={(e) => setQueue(e.target.value as any)}><option value="">Give the team a place</option><option value="first">Give a place, ahead of the teams already waiting</option><option value="wait">Add to the waiting list</option></select>
        </Field>
      </Card>
      {queue !== 'wait' && (
        <Card title={`Payment · ${inr(fee)}`}>
          <label className="flex min-h-11 items-center gap-3 text-sm text-white"><input type="checkbox" className="h-5 w-5" checked={hasPay} onChange={(e) => { setHasPay(e.target.checked); if (e.target.checked && !pay.amount) setPay({ ...pay, amount: String(fee) }); }} /> They have already paid and sent the screenshot</label>
          {hasPay && (
            <div className="mt-4 space-y-4">
              <PaymentFields p={pay} fee={fee} onChange={setPay} />
              {canApprove && <label className="flex min-h-11 items-start gap-3 rounded-lg border border-white/10 p-3 text-sm text-white"><input type="checkbox" className="mt-0.5 h-5 w-5" checked={approve} onChange={(e) => setApprove(e.target.checked)} /><span>I found this payment in the club's bank account. Approve it now<span className="mt-0.5 block text-xs text-slate-400">Sends the entry passes straight away. Leave it unticked to check it later under Payment verification.</span></span></label>}
            </div>
          )}
        </Card>
      )}
      <ErrorLine error={err} />
      <div className="flex flex-wrap justify-end gap-2"><Btn type="button" variant="subtle" onClick={() => window.confirm('Clear everything typed here?') && clear()}>Clear</Btn><Btn variant="primary" busy={busy}>{payNow && approve ? 'Register and approve' : queue === 'wait' ? 'Add to the waiting list' : 'Register the team'}</Btn></div>
    </form>
  );
};
