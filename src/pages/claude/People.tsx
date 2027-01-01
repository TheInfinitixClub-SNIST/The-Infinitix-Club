// Participants table, teams list, and the full registration profile (edit, passes, check-in, emails, audit).
import React, { useEffect, useState } from 'react';
import { Search, Download, Mail, ChevronUp, ChevronDown, FileDown, Ban, RotateCcw, LogIn, Undo2, Pencil, Send, RefreshCw } from 'lucide-react';
import { api, useApi, useSettings, inr, when } from '../../lib/hk.ts';
import { AddPayment } from './Manual.tsx';
import { Card, Badge, PayBadge, RegBadge, JobBadge, Btn, Modal, Empty, Skeleton, ErrorLine, input, Field, useToast, cx, downloadUrl } from './ui.tsx';
import { ReceiptViewer } from './Payments.tsx';

const can = (perms: string[], p: string) => perms.includes(p);

/* ---------------- Profile ---------------- */
const EditMember: React.FC<{ m: any; onSaved: () => void; onClose: () => void }> = ({ m, onSaved, onClose }) => {
  const toast = useToast();
  const [f, setF] = useState({ name: m.name, email: m.email, phone: m.phone, college: m.college, branch: m.branch, roll_no: m.roll_no || '', year: String(m.year) });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      try { await api(`/admin/members/${m.id}`, { method: 'PATCH', body: { ...f, year: Number(f.year) } }); toast('Saved'); onSaved(); onClose(); } catch (err: any) { toast(err.message, 'err'); } finally { setBusy(false); }
    }}>
      <Field label="Name"><input className={input} value={f.name} onChange={set('name')} /></Field>
      <Field label="Email" hint={m.position === 0 ? 'Leader email = their Google sign-in. Locked.' : undefined}><input className={input} value={f.email} onChange={set('email')} disabled={m.position === 0} /></Field>
      <Field label="Phone"><input className={input} value={f.phone} onChange={set('phone')} /></Field>
      <Field label="College"><input className={input} value={f.college} onChange={set('college')} /></Field>
      <Field label="Branch"><input className={input} value={f.branch} onChange={set('branch')} /></Field>
      <Field label="Roll number"><input className={input} value={f.roll_no} onChange={set('roll_no')} /></Field>
      <Field label="Year"><input className={input} value={f.year} onChange={set('year')} inputMode="numeric" /></Field>
      <div className="sm:col-span-2 flex justify-end gap-2"><Btn type="button" variant="subtle" onClick={onClose}>Cancel</Btn><Btn variant="primary" busy={busy}>Save</Btn></div>
    </form>
  );
};

export const Profile: React.FC<{ id: string; perms: string[]; onChanged?: () => void }> = ({ id, perms, onChanged }) => {
  const toast = useToast();
  const d = useApi(`/admin/registrations/${id}`, [id]);
  const [editing, setEditing] = useState<any>(null);
  const [mail, setMail] = useState({ subject: '', body: '' });
  const [busy, setBusy] = useState('');
  const [receipt, setReceipt] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const refresh = () => { d.reload(); onChanged?.(); };
  const act = async (key: string, fn: () => Promise<any>, ok: string) => {
    setBusy(key);
    try { const out = await fn(); toast(typeof ok === 'string' ? ok : out); refresh(); return out; } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  };
  if (d.loading && !d.data) return <Skeleton rows={8} />;
  if (d.error) return <ErrorLine error={d.error} retry={d.reload} />;
  const { registration: r, members, payments, jobs, emails, audit } = d.data;
  const job = (k: string) => jobs.find((j: any) => j.kind === k);

  return (
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        {r.picture && <img src={r.picture} alt="" referrerPolicy="no-referrer" className="h-11 w-11 rounded-full" />}
        <div>
          <div className="text-base font-semibold text-white">{r.team_name || r.account_name} <span className="ml-1 font-mono text-sm text-slate-400">{r.ref}</span></div>
          <div className="text-xs text-slate-400">Google account {r.account_email} · registered {when(r.submitted_at || r.created_at)}{r.is_demo && ' · DEMO'}</div>
        </div>
        <div className="ml-auto flex flex-wrap gap-1.5"><RegBadge s={r.status} /><PayBadge s={r.payment_status} /></div>
      </div>
      {r.status === 'cancelled' && <p className="text-xs text-rose-300">Cancelled {r.cancelled_by === 'student' ? 'by the team' : r.cancelled_by === 'expired' ? 'automatically (not paid in time)' : 'by an organiser'}{r.cancelled_at && ` · ${when(r.cancelled_at)}`}{r.cancel_reason && ` · ${r.cancel_reason}`}</p>}
      {r.source === 'manual' && <p className="text-xs text-violet-200">Entered by an organiser. See History for who and why.</p>}
      {r.pay_by && r.status === 'submitted' && <p className="text-xs text-amber-200">Has to pay by {when(r.pay_by)}, or the place is given back.</p>}

      <div className="flex flex-wrap gap-2">
        {can(perms, 'regs.manual') && r.status === 'submitted' && ['not_paid', 'rejected', 'resubmit'].includes(r.payment_status) && <Btn size="sm" onClick={() => setAdding(true)}>Add their payment</Btn>}
        {r.payment_status === 'approved' && <Btn size="sm" onClick={() => downloadUrl(`/api/admin/registrations/${r.id}/passes.pdf`)}><FileDown className="h-3.5 w-3.5" /> Entry passes PDF</Btn>}
        {r.payment_status === 'approved' && can(perms, 'mail.send') && <Btn size="sm" busy={busy === 'resend'} onClick={() => act('resend', () => api(`/admin/registrations/${r.id}/retry`, { method: 'POST', body: { job: 'email', force: true } }), 'Confirmation email re-sent (see email log for status)')}><RefreshCw className="h-3.5 w-3.5" /> Resend confirmation</Btn>}
        {can(perms, 'regs.edit') && r.status === 'waitlisted' && <Btn size="sm" busy={busy === 'promote'} onClick={() => act('promote', () => api(`/admin/registrations/${r.id}/action`, { method: 'POST', body: { action: 'promote' } }), 'Promoted from waiting list')}>Promote from waitlist</Btn>}
        {can(perms, 'regs.edit') && r.status === 'cancelled' && <Btn size="sm" busy={busy === 'restore'} onClick={() => act('restore', () => api(`/admin/registrations/${r.id}/action`, { method: 'POST', body: { action: 'restore' } }), 'Restored')}>Restore registration</Btn>}
        {can(perms, 'regs.edit') && !['cancelled', 'draft'].includes(r.status) && <Btn size="sm" variant="subtle" className="text-rose-300" onClick={() => { const reason = window.prompt('Reason for cancelling this registration (passes will be revoked):'); if (reason) act('cancel', () => api(`/admin/registrations/${r.id}/action`, { method: 'POST', body: { action: 'cancel', reason } }), 'Registration cancelled'); }}><Ban className="h-3.5 w-3.5" /> Cancel registration</Btn>}
      </div>

      <Card title={`Members (${members.length})`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500"><tr><th className="py-1.5 pr-3 font-medium">Name</th><th className="pr-3 font-medium">Contact</th><th className="pr-3 font-medium">College · Branch · Year</th><th className="pr-3 font-medium">Pass</th><th className="pr-3 font-medium">Attendance</th><th /></tr></thead>
            <tbody className="divide-y divide-white/[0.06]">
              {members.map((m: any) => (
                <tr key={m.id}>
                  <td className="py-2 pr-3 text-white">{m.name}{m.position === 0 && <Badge tone="cyan" className="ml-1.5">Leader</Badge>}</td>
                  <td className="pr-3 text-xs text-slate-300"><div className="break-all">{m.email}</div><div>{m.phone}</div></td>
                  <td className="pr-3 text-xs text-slate-300">{[m.college, m.branch, m.roll_no, `Y${m.year}`].filter(Boolean).join(' · ')}</td>
                  <td className="pr-3">{m.pass_status ? <Badge tone={m.pass_status === 'active' ? 'emerald' : 'rose'}>{m.pass_status}</Badge> : <span className="text-xs text-slate-500">—</span>}{m.revoked_reason && <div className="text-[11px] text-rose-300">{m.revoked_reason}</div>}</td>
                  <td className="pr-3 text-xs">{m.checked_in_at ? <span className="text-emerald-300">In · {when(m.checked_in_at)}<br /><span className="text-slate-500">{m.gate} · {m.by_email}</span></span> : <span className="text-slate-500">Not arrived</span>}</td>
                  <td className="whitespace-nowrap py-2 text-right">
                    <div className="flex flex-wrap justify-end gap-1">
                      {can(perms, 'regs.edit') && <Btn size="sm" variant="subtle" onClick={() => setEditing(m)} aria-label={`Edit ${m.name}`}><Pencil className="h-3.5 w-3.5" /></Btn>}
                      {m.pass_id && <Btn size="sm" variant="subtle" onClick={() => downloadUrl(`/api/admin/registrations/${r.id}/passes.pdf?member=${m.id}`)} aria-label="Download this pass"><FileDown className="h-3.5 w-3.5" /></Btn>}
                      {m.pass_id && m.pass_status === 'active' && !m.checkin_id && can(perms, 'gate.scan') && <Btn size="sm" busy={busy === `in${m.id}`} onClick={() => window.confirm(`Manually check in ${m.name}? Confirm you've seen their ID.`) && act(`in${m.id}`, () => api('/admin/gate/checkin', { method: 'POST', body: { passId: m.pass_id, method: 'search', gate: 'Admin dashboard' } }), `${m.name} checked in`)}><LogIn className="h-3.5 w-3.5" /> Check in</Btn>}
                      {m.checkin_id && can(perms, 'checkin.reverse') && <Btn size="sm" variant="subtle" onClick={() => { const reason = window.prompt('Reason for reversing this check-in:'); if (reason) act(`rev${m.id}`, () => api(`/admin/checkins/${m.checkin_id}/reverse`, { method: 'POST', body: { reason } }), 'Check-in reversed'); }}><Undo2 className="h-3.5 w-3.5" /> Undo</Btn>}
                      {m.pass_id && can(perms, 'passes.manage') && (m.pass_status === 'active'
                        ? <Btn size="sm" variant="subtle" className="text-rose-300" onClick={() => { const reason = window.prompt(`Revoke ${m.name}'s entry pass? Reason:`); if (reason) act(`rv${m.id}`, () => api(`/admin/passes/${m.pass_id}/revoke`, { method: 'POST', body: { reason } }), 'Pass revoked'); }}><Ban className="h-3.5 w-3.5" /> Revoke</Btn>
                        : <Btn size="sm" variant="subtle" onClick={() => act(`rs${m.id}`, () => api(`/admin/passes/${m.pass_id}/restore`, { method: 'POST', body: {} }), 'Pass restored')}><RotateCcw className="h-3.5 w-3.5" /> Restore</Btn>)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {can(perms, 'pay.view') && (
        <Card title="Payments">
          {payments.length === 0 ? <p className="text-xs text-slate-500">No payment submitted yet. Expected {inr(r.fee_expected)}.</p> : (
            <ul className="divide-y divide-white/[0.06]">
              {payments.map((p: any) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                  <PayBadge s={p.status} />
                  <span className="text-slate-100">claimed {inr(p.claimed_amount)} / expected {inr(p.expected_amount)}{p.verified_amount != null && <> · verified <b className="text-emerald-300">{inr(p.verified_amount)}</b></>}</span>
                  <span className="font-mono text-xs text-slate-400">UTR {p.utr}</span>
                  <span className="text-xs text-slate-500">{when(p.created_at)}</span>
                  <button className="text-xs text-cyan-300 hover:underline" onClick={() => setReceipt(p)}>View receipt</button>
                  {p.decided_by && <span className="w-full text-xs text-slate-500">{p.status} by {p.decided_by} · {when(p.decided_at)}{p.reason && ` · “${p.reason}”`}{p.notes && ` · note: ${p.notes}`}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Automation">
          <ul className="space-y-2 text-xs">
            <li className="flex items-center justify-between">Confirmation email <span className="flex items-center gap-2"><JobBadge s={job('approval_email')?.status || 'none'} />{job('approval_email')?.status === 'failed' && <Btn size="sm" busy={busy === 're'} onClick={() => act('re', () => api(`/admin/registrations/${r.id}/retry`, { method: 'POST', body: { job: 'email' } }), 'Retried')}>Retry</Btn>}</span></li>
            {job('approval_email')?.last_error && <li className="text-rose-300">{job('approval_email').last_error}</li>}
            <li className="flex items-center justify-between">Google Sheets <span className="flex items-center gap-2"><JobBadge s={job('sheets')?.status || 'none'} okLabel="Synced" />{job('sheets')?.status === 'failed' && <Btn size="sm" busy={busy === 'rs'} onClick={() => act('rs', () => api(`/admin/registrations/${r.id}/retry`, { method: 'POST', body: { job: 'sheets' } }), 'Retried')}>Retry</Btn>}</span></li>
          </ul>
          <h3 className="mb-2 mt-4 text-xs font-medium text-slate-400">Email log</h3>
          {emails.length === 0 ? <p className="text-xs text-slate-500">No emails yet.</p> : (
            <ul className="space-y-1.5 text-xs">{emails.map((e: any) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2"><JobBadge s={e.status} /><a className="text-slate-200 hover:underline" href={`/api/admin/emails/${e.id}/html`} target="_blank" rel="noreferrer">{e.subject}</a><span className="text-slate-500">→ {e.to_email} · {when(e.created_at)}</span>{e.error && <span className="w-full text-rose-300">{e.error}</span>}</li>
            ))}</ul>
          )}
        </Card>
        {can(perms, 'mail.send') && (
          <Card title="Send a custom email">
            <form className="space-y-3" onSubmit={async (e) => {
              e.preventDefault();
              const out = await act('mail', () => api(`/admin/registrations/${r.id}/email`, { method: 'POST', body: mail }), 'Email processed');
              if (out) setMail({ subject: '', body: '' });
            }}>
              <input className={input} placeholder="Subject" value={mail.subject} onChange={(e) => setMail({ ...mail, subject: e.target.value })} />
              <textarea className={input} rows={4} placeholder="Message" value={mail.body} onChange={(e) => setMail({ ...mail, body: e.target.value })} />
              <p className="text-xs text-slate-500">Goes to the team leader only.</p>
              <Btn variant="primary" busy={busy === 'mail'} disabled={!mail.subject || !mail.body}><Send className="h-3.5 w-3.5" /> Send</Btn>
            </form>
          </Card>
        )}
      </div>

      <Card title="History">
        <ul className="max-h-56 space-y-1 overflow-y-auto text-xs">
          {audit.map((a: any, i: number) => <li key={i} className="text-slate-400"><span className="text-slate-500">{when(a.at)}</span> · <span className="text-slate-200">{a.action}</span> by {a.actor}{a.detail?.reason ? ` — ${a.detail.reason}` : ''}</li>)}
        </ul>
      </Card>

      {adding && <AddPayment id={r.id} fee={r.fee_expected} onClose={() => setAdding(false)} onSaved={refresh} />}
      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Edit ${editing?.name || ''}`}>{editing && <EditMember m={editing} onSaved={refresh} onClose={() => setEditing(null)} />}</Modal>
      <Modal open={!!receipt} wide onClose={() => setReceipt(null)} title="Payment receipt">{receipt && <ReceiptViewer fileId={receipt.file_id} mime={receipt.mime} />}</Modal>
    </div>
  );
};

/* ---------------- Participants ---------------- */
const COLS: { key: string; label: string; sort?: string }[] = [
  { key: 'ref', label: 'ID', sort: 'ref' }, { key: 'name', label: 'Participant', sort: 'name' }, { key: 'contact', label: 'Contact' },
  { key: 'college', label: 'College', sort: 'college' }, { key: 'team', label: 'Team', sort: 'team' }, { key: 'date', label: 'Registered', sort: 'date' },
  { key: 'payment', label: 'Payment', sort: 'payment' }, { key: 'email', label: 'Email' }, { key: 'pass', label: 'Pass' }, { key: 'att', label: 'Attendance' },
];

export const Participants: React.FC<{ demo: string; perms: string[]; preset?: Record<string, string> }> = ({ demo, perms, preset = {} }) => {
  const toast = useToast();
  const [f, setF] = useState<Record<string, string>>({ q: '', payment: '', status: '', attendance: '', pass: '', sort: 'date', dir: 'desc', page: '1', ...preset });
  const [qText, setQText] = useState('');
  useEffect(() => { const t = setTimeout(() => setF((x) => ({ ...x, q: qText, page: '1' })), 300); return () => clearTimeout(t); }, [qText]);
  useEffect(() => setF((x) => ({ ...x, ...preset, page: '1' })), [JSON.stringify(preset)]); // eslint-disable-line react-hooks/exhaustive-deps
  const qs = new URLSearchParams({ ...f, demo, size: '25' }).toString();
  const list = useApi(`/admin/participants?${qs}`, []);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [bulk, setBulk] = useState(false);
  const rows: any[] = list.data?.rows || [];
  const pages = Math.max(1, Math.ceil((list.data?.total || 0) / 25));
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v, page: k === 'page' ? v : '1' }));
  const sortBy = (s: string) => setF((x) => ({ ...x, sort: s, dir: x.sort === s && x.dir === 'desc' ? 'asc' : 'desc', page: '1' }));

  const exportSelected = () => {
    const pick = rows.filter((r) => sel.has(r.member_id));
    const head = ['Registration ID', 'Name', 'Email', 'Phone', 'College', 'Branch', 'Roll number', 'Year', 'Team', 'Payment', 'Pass', 'Checked in'];
    const esc = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const csv = '﻿' + [head, ...pick.map((r) => [r.ref, r.name, r.email, r.phone, r.college, r.branch, r.roll_no, r.year, r.team_name, r.payment_status, r.pass_status, r.checked_in_at || ''])].map((l) => l.map(esc).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = 'selected-participants.csv'; a.click(); URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
          <input className={cx(input, 'pl-8')} placeholder="Name, email, phone, ID, team, college" value={qText} onChange={(e) => setQText(e.target.value)} aria-label="Search participants" />
        </div>
        <select className={cx(input, 'w-auto')} value={f.payment} onChange={(e) => set('payment', e.target.value)} aria-label="Payment status">
          <option value="">Any payment</option><option value="not_paid">Not paid</option><option value="pending">Verification pending</option><option value="under_review">Under review</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="resubmit">Resubmission</option><option value="refunded">Refunded</option>
        </select>
        <select className={cx(input, 'w-auto')} value={f.status} onChange={(e) => set('status', e.target.value)} aria-label="Registration status">
          <option value="">Any status</option><option value="submitted">Submitted</option><option value="waitlisted">Waiting list</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option>
        </select>
        <select className={cx(input, 'w-auto')} value={f.pass} onChange={(e) => set('pass', e.target.value)} aria-label="Pass status">
          <option value="">Any pass</option><option value="active">Pass active</option><option value="revoked">Pass revoked</option><option value="none">No pass</option>
        </select>
        <select className={cx(input, 'w-auto')} value={f.attendance} onChange={(e) => set('attendance', e.target.value)} aria-label="Attendance">
          <option value="">Any attendance</option><option value="in">Checked in</option><option value="out">Not arrived</option>
        </select>
        <span className="ml-auto text-xs text-slate-500">{list.data?.total ?? '…'} participants</span>
      </div>
      {sel.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-cyan-400/20 bg-cyan-400/5 px-3 py-2 text-xs text-cyan-100">
          {sel.size} selected
          <Btn size="sm" onClick={exportSelected}><Download className="h-3.5 w-3.5" /> Export CSV</Btn>
          {can(perms, 'mail.send') && <Btn size="sm" onClick={() => setBulk(true)}><Mail className="h-3.5 w-3.5" /> Email their teams</Btn>}
          <button className="ml-auto underline" onClick={() => setSel(new Set())}>Clear</button>
        </div>
      )}
      <ErrorLine error={list.error} retry={list.reload} />
      {list.loading && !list.data ? <Skeleton rows={8} /> : rows.length === 0 ? <Empty title="No participants match" text="Try clearing a filter." /> : (
        <div className="overflow-x-auto rounded-xl border border-white/[0.08]">
          <table className="w-full text-sm">
            <thead className="bg-white/[0.03] text-left text-xs text-slate-400">
              <tr>
                <th className="w-8 px-3"><input type="checkbox" aria-label="Select page" checked={rows.length > 0 && rows.every((r) => sel.has(r.member_id))} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.member_id)) : new Set())} /></th>
                {COLS.map((c) => (
                  <th key={c.key} className="whitespace-nowrap px-3 py-2.5 font-medium">
                    {c.sort ? <button className="inline-flex items-center gap-0.5 hover:text-white max-sm:min-h-11" onClick={() => sortBy(c.sort!)}>{c.label}{f.sort === c.sort && (f.dir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />)}</button> : c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {rows.map((r) => (
                <tr key={r.member_id} className="cursor-pointer hover:bg-white/[0.03]" onClick={() => setOpen(r.registration_id)}>
                  <td className="px-3" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${r.name}`} checked={sel.has(r.member_id)} onChange={(e) => { const s = new Set(sel); e.target.checked ? s.add(r.member_id) : s.delete(r.member_id); setSel(s); }} /></td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-300">{r.ref}</td>
                  <td className="px-3"><div className="flex items-center gap-2">{r.picture ? <img src={r.picture} alt="" referrerPolicy="no-referrer" className="h-6 w-6 rounded-full" /> : <span className="h-6 w-6 rounded-full bg-white/10" />}<span className="whitespace-nowrap text-slate-100">{r.name}</span>{r.position === 0 && <Badge tone="cyan">Lead</Badge>}</div></td>
                  <td className="px-3 text-xs text-slate-400"><div>{r.email}</div><div>{r.phone}</div></td>
                  <td className="px-3 text-xs text-slate-300">{r.college}<div className="text-slate-500">{[r.branch, r.roll_no, `Y${r.year}`].filter(Boolean).join(' · ')}</div></td>
                  <td className="px-3 text-xs text-slate-300">{r.team_name}<div className="text-slate-500">{r.leader}</div></td>
                  <td className="whitespace-nowrap px-3 text-xs text-slate-400">{when(r.submitted_at)}</td>
                  <td className="px-3"><PayBadge s={r.payment_status} /></td>
                  <td className="px-3"><JobBadge s={r.email_status} /></td>
                  <td className="px-3">{r.pass_status === 'none' ? <span className="text-xs text-slate-500">—</span> : <Badge tone={r.pass_status === 'active' ? 'emerald' : 'rose'}>{r.pass_status}</Badge>}</td>
                  <td className="whitespace-nowrap px-3 text-xs">{r.checked_in_at ? <span className="text-emerald-300">In {when(r.checked_in_at)}</span> : <span className="text-slate-500">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex items-center justify-end gap-2 text-xs text-slate-400">
        <Btn size="sm" disabled={Number(f.page) <= 1} onClick={() => set('page', String(Number(f.page) - 1))}>Previous</Btn>
        Page {f.page} of {pages}
        <Btn size="sm" disabled={Number(f.page) >= pages} onClick={() => set('page', String(Number(f.page) + 1))}>Next</Btn>
      </div>
      <Modal open={!!open} wide onClose={() => setOpen(null)} title="Registration">{open && <Profile id={open} perms={perms} onChanged={list.reload} />}</Modal>
      <BulkEmail open={bulk} onClose={() => setBulk(false)} registrationIds={[...new Set(rows.filter((r) => sel.has(r.member_id)).map((r) => r.registration_id))]} onSent={() => toast('Emails processed — see Email management for delivery status')} />
    </div>
  );
};

const BulkEmail: React.FC<{ open: boolean; onClose: () => void; registrationIds: string[]; onSent: () => void }> = ({ open, onClose, registrationIds, onSent }) => {
  const toast = useToast();
  const [m, setM] = useState({ subject: '', body: '' });
  const [busy, setBusy] = useState(0);
  return (
    <Modal open={open} onClose={onClose} title={`Email ${registrationIds.length} team(s)`}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        if (!window.confirm(`Send this email to the leaders of ${registrationIds.length} team(s)?`)) return;
        let done = 0;
        for (const id of registrationIds) {
          try { await api(`/admin/registrations/${id}/email`, { method: 'POST', body: m }); } catch (err: any) { toast(err.message, 'err'); }
          setBusy(++done);
        }
        setBusy(0); onSent(); onClose();
      }}>
        <input className={input} placeholder="Subject" value={m.subject} onChange={(e) => setM({ ...m, subject: e.target.value })} />
        <textarea className={input} rows={6} placeholder="Message" value={m.body} onChange={(e) => setM({ ...m, body: e.target.value })} />
        <Btn variant="primary" busy={busy > 0} disabled={!m.subject || !m.body}>{busy ? `Sending ${busy}/${registrationIds.length}…` : 'Send'}</Btn>
      </form>
    </Modal>
  );
};

/* ---------------- Teams ---------------- */
const PAGE = 60; // the server sends this many
export const Teams: React.FC<{ demo: string; perms: string[]; status?: string }> = ({ demo, perms, status: first = '' }) => {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [deb, setDeb] = useState('');
  const [status, setStatus] = useState(first);
  const [page, setPage] = useState(0);
  useEffect(() => { const t = setTimeout(() => { setDeb(q); setPage(0); }, 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setStatus(first); setPage(0); }, [first]);
  const list = useApi<any[]>(`/admin/teams?demo=${demo}&q=${encodeURIComponent(deb)}&status=${status}&page=${page}`, []);
  const event = useSettings();
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const waiting = status === 'waitlisted';
  const next = waiting && page === 0 && !deb ? list.data?.[0] : null;
  const free = event.data?.spotsLeft; // null = no limit
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-3.5 h-4 w-4 text-slate-500 sm:top-2.5" />
          <input className={cx(input, 'pl-8')} placeholder="Team name or ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search teams" />
        </div>
        <select className={cx(input, '!w-auto')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }} aria-label="Status">
          <option value="">All teams</option><option value="submitted">Registered, not confirmed</option><option value="confirmed">Confirmed</option><option value="waitlisted">Waiting list</option><option value="cancelled">Cancelled</option>
        </select>
      </div>
      {next && can(perms, 'regs.edit') && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-cyan-400/20 bg-cyan-400/5 px-4 py-3 text-sm text-cyan-100">
          <span className="min-w-0 flex-1">{free === 0 ? 'No place is free. Cancel a team or raise "Max teams" in Settings first.' : <>{free == null ? 'There is no limit on teams.' : `${free} ${free === 1 ? 'place is' : 'places are'} free.`} Next in line: <b className="text-white">{next.team_name || next.ref}</b></>}</span>
          <Btn size="sm" variant="primary" busy={busy} disabled={free === 0} onClick={async () => {
            if (!window.confirm(`Give a place to ${next.team_name || next.ref}? Their leader gets an email asking them to pay.`)) return;
            setBusy(true);
            try { await api(`/admin/registrations/${next.id}/action`, { method: 'POST', body: { action: 'promote' } }); toast(`${next.team_name || next.ref} has a place now`); list.reload(); event.reload(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
          }}>Give them the place</Btn>
        </div>
      )}
      <ErrorLine error={list.error} retry={list.reload} />
      {list.loading && !list.data ? <Skeleton /> : !list.data?.length ? <Empty title={deb || status || page ? 'No team matches' : 'No teams yet'} /> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.data.map((t, i) => (
            <button key={t.id} onClick={() => setOpen(t.id)} className="rounded-xl border border-white/[0.08] bg-[#11142a] p-4 text-left hover:border-cyan-400/30">
              <div className="flex items-center justify-between gap-2"><span className="font-semibold text-white">{t.team_name || '—'}</span><span className="font-mono text-xs text-slate-500">{t.ref}</span></div>
              <div className="mt-2 flex flex-wrap gap-1.5">{waiting && !deb && <Badge tone="cyan">No. {page * PAGE + i + 1}</Badge>}<RegBadge s={t.status} /><PayBadge s={t.payment_status} /><Badge>{inr(t.fee_expected)}</Badge>{t.source === 'manual' && <Badge tone="violet">Manual entry</Badge>}{t.pay_by && t.status === 'submitted' && <Badge tone="amber">Pay by {when(t.pay_by)}</Badge>}</div>
              <ul className="mt-3 space-y-1 text-xs">
                {t.members.map((m: any) => (
                  <li key={m.id} className="flex items-center justify-between gap-2 text-slate-300">
                    <span>{m.name}{m.position === 0 && <span className="ml-1 text-cyan-300">★</span>}</span>
                    <span className={m.in ? 'text-emerald-300' : 'text-slate-500'}>{m.in ? 'In' : m.pass === 'active' ? 'Pass ready' : m.pass === 'revoked' ? 'Revoked' : '—'}</span>
                  </li>
                ))}
              </ul>
            </button>
          ))}
        </div>
      )}
      {(page > 0 || list.data?.length === PAGE) && (
        <div className="flex items-center justify-end gap-2 text-xs text-slate-400">
          <Btn size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Btn> Page {page + 1} <Btn size="sm" disabled={(list.data?.length || 0) < PAGE} onClick={() => setPage(page + 1)}>Next</Btn>
        </div>
      )}
      <Modal open={!!open} wide onClose={() => setOpen(null)} title="Team">{open && <Profile id={open} perms={perms} onChanged={list.reload} />}</Modal>
    </div>
  );
};
