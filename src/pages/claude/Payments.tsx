// Payment verification: receipt on the left, everything needed to decide on the right, one-click approval.
import React, { useEffect, useMemo, useState } from 'react';
import { Search, ZoomIn, ZoomOut, Download, AlertTriangle, CheckCircle2, XCircle, RotateCcw, Eye, ChevronRight, RefreshCw } from 'lucide-react';
import { api, useApi, inr, when } from '../../lib/hk.ts';
import { Card, Badge, PayBadge, Btn, Modal, Empty, Skeleton, ErrorLine, FLAG_LABEL, input, Field, useToast, cx, JobBadge, AutoBadge } from './ui.tsx';

type Step = { step: string; status: string; detail?: string };
const FILTERS = [
  { key: 'open', label: 'To verify' },
  { key: 'under_review', label: 'Under review' },
  { key: 'approved', label: 'Approved' },
  { key: 'resubmit', label: 'Resubmission' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'refunded', label: 'Refunded' },
  { key: '', label: 'All' },
];

export const ReceiptViewer: React.FC<{ fileId: string; mime: string }> = ({ fileId, mime }) => {
  const [zoom, setZoom] = useState(1);
  const src = `/api/files/${fileId}`;
  return (
    <div className="flex h-full flex-col">
      <div className="mb-2 flex items-center gap-1.5">
        {mime !== 'application/pdf' && (
          <>
            <Btn size="sm" variant="subtle" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label="Zoom out"><ZoomOut className="h-4 w-4" /></Btn>
            <span className="w-12 text-center text-xs tabular-nums text-slate-400">{Math.round(zoom * 100)}%</span>
            <Btn size="sm" variant="subtle" onClick={() => setZoom((z) => Math.min(4, z + 0.25))} aria-label="Zoom in"><ZoomIn className="h-4 w-4" /></Btn>
            <Btn size="sm" variant="subtle" onClick={() => setZoom(1)}>Fit</Btn>
          </>
        )}
        <a href={`${src}?download=1`} className="ml-auto inline-flex items-center gap-1 text-xs text-cyan-300 hover:underline"><Download className="h-3.5 w-3.5" /> Download</a>
        <a href={src} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-cyan-300 hover:underline"><Eye className="h-3.5 w-3.5" /> Open</a>
      </div>
      <div className="min-h-[420px] flex-1 overflow-auto rounded-lg border border-white/10 bg-black/40">
        {mime === 'application/pdf'
          ? <iframe src={src} title="Receipt PDF" className="h-[70vh] w-full bg-white" />
          : <img src={src} alt="Payment receipt" className="mx-auto origin-top transition-transform" style={{ width: `${zoom * 100}%`, maxWidth: 'none' }} onClick={() => setZoom((z) => (z === 1 ? 2 : 1))} />}
      </div>
    </div>
  );
};

export const StepList: React.FC<{ steps: Step[]; registrationId: string; onRetried?: () => void }> = ({ steps, registrationId, onRetried }) => {
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const retry = async (job: 'email' | 'sheets') => {
    setBusy(job);
    try {
      const out = await api<Step>(`/admin/registrations/${registrationId}/retry`, { method: 'POST', body: { job } });
      toast(`${out.step}: ${out.status}${out.detail ? ` — ${out.detail}` : ''}`, out.status === 'failed' ? 'err' : 'ok');
      onRetried?.();
    } catch (e: any) {
      toast(e.message, 'err');
    } finally {
      setBusy('');
    }
  };
  return (
    <ul className="space-y-1.5">
      {steps.map((s) => (
        <li key={s.step} className="flex items-start gap-2 text-sm">
          {s.status === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-400" /> : s.status === 'failed' ? <XCircle className="mt-0.5 h-4 w-4 text-rose-400" /> : <AlertTriangle className="mt-0.5 h-4 w-4 text-violet-300" />}
          <div className="flex-1">
            <span className="text-slate-100">{s.step}</span> <JobBadge s={s.status} okLabel="Done" />
            {s.detail && <div className="text-xs text-slate-400">{s.detail}</div>}
          </div>
          {s.status === 'failed' && s.step.includes('email') && <Btn size="sm" busy={busy === 'email'} onClick={() => retry('email')}><RefreshCw className="h-3 w-3" /> Retry</Btn>}
          {s.status === 'failed' && s.step.includes('Sheets') && <Btn size="sm" busy={busy === 'sheets'} onClick={() => retry('sheets')}><RefreshCw className="h-3 w-3" /> Retry</Btn>}
        </li>
      ))}
    </ul>
  );
};

const Review: React.FC<{ p: any; onDone: (next?: boolean) => void }> = ({ p, onDone }) => {
  const toast = useToast();
  const [verified, setVerified] = useState(String(p.verified_amount ?? (p.claimed_amount === p.expected_amount ? p.claimed_amount : '')));
  const [notes, setNotes] = useState(p.notes || '');
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState('');
  const [steps, setSteps] = useState<Step[] | null>(null);
  const open = ['pending', 'under_review'].includes(p.status);
  const reopenable = ['rejected', 'resubmit'].includes(p.status);

  const decide = async (decision: string) => {
    if ((decision === 'reject' || decision === 'resubmit' || decision === 'refund') && !reason.trim()) return toast('Write the reason the student will see.', 'err');
    setBusy(decision);
    try {
      const out = await api(`/admin/payments/${p.id}/decision`, { method: 'POST', body: { decision, verifiedAmount: Number(verified), notes, reason } });
      if (decision === 'approve') {
        setSteps(out.steps);
        toast(out.already ? 'Already approved — nothing duplicated.' : `Approved ${p.ref}`);
      } else {
        toast(`${p.ref}: ${decision === 'review' ? 'marked under review' : decision === 'reject' ? 'rejected' : decision === 'refund' ? 'refunded' : 'resubmission requested'}${out.email ? ` · email ${out.email}` : ''}`);
        onDone(decision !== 'review');
      }
    } catch (e: any) {
      toast(e.message, 'err');
    } finally {
      setBusy('');
      setConfirm(false);
    }
  };

  const mismatch = p.claimed_amount !== p.expected_amount;
  return (
    <div className="grid gap-5 lg:grid-cols-[1.15fr_1fr]">
      <ReceiptViewer fileId={p.file_id} mime={p.mime} />
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-base text-white">{p.ref}</span> <PayBadge s={p.status} />
          {p.flags.map((f: string) => <Badge key={f} tone="rose"><AlertTriangle className="h-3 w-3" />{FLAG_LABEL[f] || f}</Badge>)}
          {(open || p.auto_check) && <AutoBadge a={p.auto_check} />}
        </div>
        {p.auto_check && (
          <div className="rounded-lg border border-white/10 p-3 text-xs">
            <div className="mb-1.5 text-slate-500">Automatic screenshot check (advisory — still confirm in the bank account)</div>
            <ul className="grid grid-cols-2 gap-1">
              {([['utr', 'UTR on screenshot'], ['amount', 'Exact amount'], ['success', '"Successful" status'], ['payee', 'Our UPI ID / name']] as const).map(([k, l]) => (
                <li key={k} className={p.auto_check.checks[k] ? 'text-emerald-300' : 'text-rose-300'}>{p.auto_check.checks[k] ? '✓' : '✗'} {l}</li>
              ))}
            </ul>
          </div>
        )}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          <dt className="text-slate-500">Team</dt><dd className="text-slate-100">{p.team_name || '—'}</dd>
          <dt className="text-slate-500">Leader</dt><dd className="text-slate-100">{p.leader}</dd>
          <dt className="text-slate-500">Google email</dt><dd className="break-all text-slate-100">{p.email}</dd>
          <dt className="text-slate-500">Phone</dt><dd className="text-slate-100">{p.phone}</dd>
          <dt className="text-slate-500">College</dt><dd className="text-slate-100">{p.college}</dd>
          <dt className="text-slate-500">Submitted</dt><dd className="text-slate-100">{when(p.created_at)} · paid on {String(p.paid_on).slice(0, 10)}</dd>
        </dl>
        <div className="grid grid-cols-3 gap-2 rounded-lg border border-white/10 p-3 text-center">
          <div><div className="text-[11px] text-slate-500">Expected{p.stage === 'ideathon' ? ' · ideathon fee' : ''}</div><div className="text-lg font-semibold text-white">{inr(p.expected_amount)}</div></div>
          <div><div className="text-[11px] text-slate-500">Student says</div><div className={cx('text-lg font-semibold', mismatch ? 'text-rose-300' : 'text-white')}>{inr(p.claimed_amount)}</div></div>
          <div><div className="text-[11px] text-slate-500">Verified</div><div className="text-lg font-semibold text-emerald-300">{p.verified_amount != null ? inr(p.verified_amount) : '—'}</div></div>
        </div>
        <div className="rounded-lg border border-white/10 p-3">
          <div className="text-[11px] text-slate-500">UPI transaction ID / UTR — search this in the bank/UPI app</div>
          <div className="mt-0.5 flex items-center gap-2">
            <span className="select-all font-mono text-base text-white">{p.utr}</span>
            <button className="text-xs text-cyan-300 hover:underline" onClick={() => navigator.clipboard.writeText(p.utr)}>Copy</button>
          </div>
          {Number(p.utr_dupes) > 0 && <p className="mt-1 text-xs text-rose-300">This UTR appears in {p.utr_dupes} other submission(s).</p>}
        </div>

        {steps ? (
          <Card title="Approval steps"><StepList steps={steps} registrationId={p.registration_id} /><Btn className="mt-4 w-full" variant="primary" onClick={() => onDone(true)}>Next payment <ChevronRight className="h-4 w-4" /></Btn></Card>
        ) : (
          <>
            {(open || reopenable) && (
              <Field label="Amount actually received (₹)" hint="Check your bank / UPI app. Approval needs this.">
                <input className={input} inputMode="numeric" value={verified} onChange={(e) => setVerified(e.target.value.replace(/\D/g, ''))} />
              </Field>
            )}
            <Field label="Internal notes (organisers only)">
              <textarea className={input} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            {(open || p.status === 'approved') && (
              <Field label={p.status === 'approved' ? 'Refund reason' : 'Reason shown to the student (for reject / resubmit)'}>
                <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={p.status === 'approved' ? 'e.g. Team withdrew' : 'e.g. UTR not found in our account'} />
              </Field>
            )}
            {p.decided_by && <p className="text-xs text-slate-500">Last decision by {p.decided_by} on {when(p.decided_at)}{p.reason ? ` — “${p.reason}”` : ''}</p>}
            <div className="grid grid-cols-2 gap-2">
              {(open || reopenable) && <Btn variant="success" className="col-span-2 py-2.5" disabled={!Number(verified)} onClick={() => setConfirm(true)}><CheckCircle2 className="h-4 w-4" /> Approve payment</Btn>}
              {open && <Btn variant="danger" busy={busy === 'reject'} onClick={() => decide('reject')}><XCircle className="h-4 w-4" /> Reject</Btn>}
              {open && <Btn busy={busy === 'resubmit'} onClick={() => decide('resubmit')}><RotateCcw className="h-4 w-4" /> Request resubmission</Btn>}
              {p.status === 'pending' && <Btn variant="subtle" className="col-span-2" busy={busy === 'review'} onClick={() => decide('review')}><Eye className="h-4 w-4" /> Mark under review</Btn>}
              {p.status === 'approved' && <Btn variant="danger" className="col-span-2" busy={busy === 'refund'} onClick={() => window.confirm(`Mark ${p.ref} as refunded? Their entry passes will be revoked.`) && decide('refund')}>Mark refunded</Btn>}
            </div>
          </>
        )}
      </div>

      <Modal open={confirm} onClose={() => setConfirm(false)} title="Approve this payment?">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-slate-500">Participant</dt><dd className="text-white">{p.leader}</dd>
          <dt className="text-slate-500">Email</dt><dd className="break-all text-white">{p.email}</dd>
          <dt className="text-slate-500">Expected</dt><dd className="text-white">{inr(p.expected_amount)}</dd>
          <dt className="text-slate-500">Verified received</dt><dd className={cx('font-semibold', Number(verified) === p.expected_amount ? 'text-emerald-300' : 'text-amber-300')}>{inr(Number(verified))}</dd>
          <dt className="text-slate-500">Transaction ID</dt><dd className="font-mono text-white">{p.utr}</dd>
        </dl>
        {Number(verified) !== p.expected_amount && <p className="mt-3 text-xs text-amber-300">The verified amount differs from the expected fee.</p>}
        <p className="mt-3 text-xs text-slate-400">{p.stage === 'ideathon'
          ? 'This records the ideathon entry fee and emails the leader. The idea then waits in Ideathon review; no entry passes yet.'
          : 'This confirms the registration, creates entry passes with QR + backup codes, emails the leader the PDF pass, and syncs Google Sheets.'}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Btn variant="subtle" onClick={() => setConfirm(false)}>Cancel</Btn>
          <Btn variant="success" busy={busy === 'approve'} onClick={() => decide('approve')}>Yes, approve</Btn>
        </div>
      </Modal>
    </div>
  );
};

export const Payments: React.FC<{ demo: string; preset?: string }> = ({ demo, preset = 'open' }) => {
  const [filter, setFilter] = useState(preset);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => { const t = setTimeout(() => setDebounced(q), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => setFilter(preset), [preset]);
  const list = useApi<any[]>(`/admin/payments?demo=${demo}&status=${filter}&q=${encodeURIComponent(debounced)}`, []);
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = list.data || [];
  const current = useMemo(() => rows.find((r) => r.id === openId), [rows, openId]);

  const nextAfter = (id: string) => {
    const pending = rows.filter((r) => ['pending', 'under_review'].includes(r.status) && r.id !== id);
    return pending[0]?.id || null;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button key={f.key} onClick={() => setFilter(f.key)} className={cx('rounded-lg px-3 py-1.5 text-xs font-medium max-sm:min-h-11', filter === f.key ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white')}>{f.label}</button>
        ))}
        <div className="relative ml-auto w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
          <input className={cx(input, 'pl-8')} placeholder="Search ID, name, team, UTR" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search payments" />
        </div>
      </div>
      <ErrorLine error={list.error} retry={list.reload} />
      {list.loading && !list.data ? <Skeleton /> : rows.length === 0 ? <Empty title="Nothing here" text={filter === 'open' ? 'No payments waiting for verification.' : undefined} /> : (
        <div className="overflow-x-auto rounded-xl border border-white/[0.08]">
          <table className="w-full text-sm">
            <thead className="bg-white/[0.03] text-left text-xs text-slate-400">
              <tr><th className="px-3 py-2.5 font-medium">Registration</th><th className="px-3 font-medium">Leader</th><th className="px-3 font-medium">Expected</th><th className="px-3 font-medium">Claimed</th><th className="px-3 font-medium">UTR</th><th className="px-3 font-medium">Flags</th><th className="px-3 font-medium">Status</th><th className="px-3 font-medium">Submitted</th></tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {rows.map((p) => (
                <tr key={p.id} className="cursor-pointer hover:bg-white/[0.03]" onClick={() => setOpenId(p.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpenId(p.id)}>
                  <td className="px-3 py-2.5"><div className="font-mono text-white">{p.ref}</div><div className="text-xs text-slate-500">{p.team_name}</div></td>
                  <td className="px-3"><div className="text-slate-100">{p.leader}</div><div className="text-xs text-slate-500">{p.college}</div></td>
                  <td className="px-3 tabular-nums text-slate-300">{inr(p.expected_amount)}{p.stage === 'ideathon' && <div className="text-[10px] text-amber-300">ideathon</div>}</td>
                  <td className={cx('px-3 tabular-nums', p.claimed_amount !== p.expected_amount ? 'text-rose-300' : 'text-slate-100')}>{inr(p.claimed_amount)}</td>
                  <td className="px-3 font-mono text-xs text-slate-300">{p.utr}</td>
                  <td className="px-3"><div className="flex flex-wrap gap-1">{p.flags.map((f: string) => <Badge key={f} tone="rose">{FLAG_LABEL[f] || f}</Badge>)}</div></td>
                  <td className="px-3"><div className="flex flex-wrap gap-1"><PayBadge s={p.status} />{['pending', 'under_review'].includes(p.status) && <AutoBadge a={p.auto_check} />}</div></td>
                  <td className="px-3 text-xs text-slate-400">{when(p.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={!!current} wide onClose={() => { setOpenId(null); list.reload(); }} title={current ? `Verify payment · ${current.ref}` : ''}>
        {current && <Review key={current.id} p={current} onDone={(goNext) => { const n = goNext ? nextAfter(current.id) : current.id; list.reload(); setOpenId(n); }} />}
      </Modal>
    </div>
  );
};
