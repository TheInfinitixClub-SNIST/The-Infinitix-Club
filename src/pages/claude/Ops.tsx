// Attendance, email, announcements, Google Sheets, reports, settings, admins, audit log.
import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Trash2, Upload, Undo2, ExternalLink, AlertTriangle } from 'lucide-react';
import { api, upload, useApi, when, inr } from '../../lib/hk.ts';
import { Card, Badge, JobBadge, Btn, Modal, Empty, Skeleton, ErrorLine, input, Field, useToast, cx, HBars, downloadUrl } from './ui.tsx';

/* ---------------- Attendance ---------------- */
export const Attendance: React.FC<{ demo: string; perms: string[] }> = ({ demo, perms }) => {
  const toast = useToast();
  const d = useApi(`/admin/attendance?demo=${demo}`, []);
  const [tab, setTab] = useState<'out' | 'in'>('out');
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) d.reload(); }, 15000); return () => clearInterval(t); }, [d.reload]);
  if (d.loading && !d.data) return <Skeleton rows={8} />;
  if (d.error) return <ErrorLine error={d.error} retry={d.reload} />;
  const people = d.data.people.filter((p: any) => (tab === 'in' ? p.checkin_id : !p.checkin_id));
  const pct = d.data.total ? Math.round((d.data.checkedIn / d.data.total) * 100) : 0;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card><div className="text-xs text-slate-400">Checked in</div><div className="text-3xl font-semibold text-emerald-300">{d.data.checkedIn}</div></Card>
        <Card><div className="text-xs text-slate-400">Yet to arrive</div><div className="text-3xl font-semibold text-white">{d.data.total - d.data.checkedIn}</div></Card>
        <Card><div className="text-xs text-slate-400">Turnout</div><div className="text-3xl font-semibold text-cyan-300">{pct}%</div><div className="mt-2 h-1.5 rounded bg-white/5"><div className="h-1.5 rounded bg-cyan-400" style={{ width: `${pct}%` }} /></div></Card>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card title={<span className="flex gap-3">{(['out', 'in'] as const).map((t) => <button key={t} onClick={() => setTab(t)} aria-pressed={tab === t} className={cx('max-sm:min-h-11', tab === t ? 'text-white underline underline-offset-4' : 'text-slate-400')}>{t === 'out' ? 'Not arrived' : 'Checked in'}</button>)}</span>}
          action={<Btn size="sm" onClick={() => downloadUrl(`/api/admin/export/Attendance?demo=${demo === '1' ? '1' : '0'}`)}><Download className="h-3.5 w-3.5" /> CSV</Btn>}>
          {people.length === 0 ? <Empty title={tab === 'out' ? 'Everyone is in 🎉' : 'Nobody checked in yet'} /> : (
            <ul className="max-h-[60vh] divide-y divide-white/[0.06] overflow-y-auto text-sm">
              {people.map((p: any) => <li key={p.pass_id} className="flex justify-between gap-3 py-2"><span className="text-slate-100">{p.name} <span className="text-xs text-slate-500">{p.team_name} · {p.ref}</span></span><span className="text-xs text-slate-400">{p.checked_in_at ? `${when(p.checked_in_at)} · ${p.checked_in_gate}` : p.college}</span></li>)}
            </ul>
          )}
        </Card>
        <Card title="Recent gate activity">
          <ul className="max-h-[60vh] space-y-2 overflow-y-auto text-xs">
            {d.data.recent.map((c: any) => (
              <li key={c.id} className={cx('flex items-start justify-between gap-2', c.reversed_at && 'opacity-60')}>
                <div><span className="text-slate-100">{c.name}</span> <span className="text-slate-500">· {c.gate} · {c.method} · {c.by_email}</span>{c.reversed_at && <div className="text-rose-300">Reversed: {c.reverse_reason}</div>}</div>
                <div className="flex items-center gap-2 whitespace-nowrap text-slate-400">{when(c.created_at)}
                  {!c.reversed_at && perms.includes('checkin.reverse') && <button className="text-rose-300 hover:underline" onClick={async () => {
                    const reason = window.prompt(`Reverse ${c.name}'s check-in? Reason:`);
                    if (!reason) return;
                    try { await api(`/admin/checkins/${c.id}/reverse`, { method: 'POST', body: { reason } }); toast('Check-in reversed'); d.reload(); } catch (e: any) { toast(e.message, 'err'); }
                  }}><Undo2 className="inline h-3 w-3" /> Undo</button>}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
};

/* ---------------- Email ---------------- */
const TEMPLATES = ['registration_received', 'payment_approved', 'payment_rejected', 'payment_resubmit', 'waitlist_promoted', 'reservation_expired', 'stay_allotted', 'bus_details', 'custom'];
export const Emails: React.FC = () => {
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [deb, setDeb] = useState('');
  useEffect(() => { const t = setTimeout(() => setDeb(q), 300); return () => clearTimeout(t); }, [q]);
  const d = useApi(`/admin/emails?status=${status}&q=${encodeURIComponent(deb)}`, []);
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) d.reload(); }, 15_000); return () => clearInterval(t); }, [d.reload]);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | 'all' | null>(null);
  const resend = async (e: any) => {
    if (['sent', 'delivered'].includes(e.status) && !window.confirm(`This email was already sent to ${e.to_email}. Send another copy?`)) return;
    setBusy(e.id);
    try {
      const out = await api(`/admin/emails/${e.id}/resend`, { method: 'POST', body: {} });
      toast(out.status === 'sent' ? 'Sent' : out.error || (out.status === 'mock' ? 'Email is not set up, so it was not sent' : 'In the queue. It goes out automatically.'), out.status === 'sent' ? 'ok' : out.status === 'failed' ? 'err' : 'info');
      d.reload();
    } catch (x: any) { toast(x.message, 'err'); } finally { setBusy(null); }
  };
  return (
    <div className="space-y-5">
      {d.data && !d.data.ready && (
        <div className="flex gap-2 rounded-lg border border-violet-400/30 bg-violet-500/10 px-4 py-3 text-sm text-violet-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Email is in <b>mock mode</b>: no SMTP app password is configured, so emails are rendered and logged here but <b>not delivered</b>. Add <code>SMTP_APP_PASSWORD</code> for {d.data.from} on Render to send for real.</span>
        </div>
      )}
      <Card title="Templates" action={<span className="text-xs text-slate-500">Preview with sample data</span>}>
        <div className="flex flex-wrap gap-2">{TEMPLATES.map((t) => <Btn key={t} size="sm" onClick={() => setPreview(t)}>{t.replace(/_/g, ' ')}</Btn>)}</div>
      </Card>
      {d.data && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-white/[0.08] bg-[#11142a] px-4 py-3 text-sm text-slate-300">
          <span><b className="text-white">{d.data.sentToday}</b>{d.data.dailyLimit ? ` of ${d.data.dailyLimit}` : ''} sent in 24 hours</span>
          <span><b className={d.data.waiting ? 'text-amber-200' : 'text-white'}>{d.data.waiting}</b> waiting</span>
          <span><b className={d.data.failed ? 'text-rose-300' : 'text-white'}>{d.data.failed}</b> failed</span>
          {d.data.failed > 0 && <Btn size="sm" busy={busy === 'all'} onClick={async () => { setBusy('all'); try { const r = await api('/admin/emails/retry-failed', { method: 'POST', body: {} }); toast(`${r.queued} emails are back in the queue`); d.reload(); } catch (x: any) { toast(x.message, 'err'); } finally { setBusy(null); } }}>Send all failed again</Btn>}
          <span className="text-xs text-slate-500">Waiting emails go out by themselves, also after a restart.</span>
        </div>
      )}
      <Card title="Emails" action={
        <div className="flex flex-1 flex-wrap justify-end gap-2">
          <input className={cx(input, 'max-w-60 py-1')} placeholder="Email, subject or ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search emails" />
          <select className={cx(input, '!w-auto py-1')} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter">
            <option value="">All</option><option value="waiting">Waiting</option><option value="sent">Sent</option><option value="delivered">Delivered</option><option value="failed">Failed</option><option value="mock">Mock</option>
          </select>
        </div>}>
        <ErrorLine error={d.error} retry={d.reload} />
        {d.loading && !d.data ? <Skeleton /> : !d.data?.log.length ? <Empty title="No emails yet" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500"><tr><th className="py-1.5 pr-3 font-medium">Status</th><th className="pr-3 font-medium">Subject</th><th className="pr-3 font-medium">To</th><th className="pr-3 font-medium">Reg</th><th className="pr-3 font-medium">When</th><th className="pr-3 font-medium">By</th><th /></tr></thead>
              <tbody className="divide-y divide-white/[0.06]">
                {d.data.log.map((e: any) => (
                  <tr key={e.id}>
                    <td className="py-2 pr-3"><JobBadge s={e.status} /></td>
                    <td className="pr-3"><a href={`/api/admin/emails/${e.id}/html`} target="_blank" rel="noreferrer" className="text-slate-100 hover:underline">{e.subject}</a>{e.error && <div className="text-xs text-rose-300">{e.error}</div>}</td>
                    <td className="pr-3 text-xs text-slate-400">{e.to_email}</td>
                    <td className="pr-3 font-mono text-xs text-slate-400">{e.ref || '—'}</td>
                    <td className="whitespace-nowrap pr-3 text-xs text-slate-400">{when(e.sent_at || e.created_at)}{e.status === 'pending' && e.attempts > 0 && <div className="text-amber-200">try {e.attempts + 1} at {when(e.next_attempt_at)}</div>}</td>
                    <td className="pr-3 text-xs text-slate-500">{e.sent_by}</td>
                    <td className="py-1 text-right"><Btn size="sm" busy={busy === e.id} disabled={e.status === 'processing'} onClick={() => resend(e)}>{['failed', 'pending'].includes(e.status) ? 'Send now' : 'Send again'}</Btn></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Modal open={!!preview} wide onClose={() => setPreview(null)} title={`Preview · ${preview?.replace(/_/g, ' ')}`}>
        {preview && <iframe title="Email preview" src={`/api/admin/email-preview/${preview}`} className="h-[70vh] w-full rounded-lg bg-white" sandbox="" />}
      </Modal>
    </div>
  );
};

/* ---------------- Announcements ---------------- */
export const Announcements: React.FC<{ perms: string[] }> = ({ perms }) => {
  const toast = useToast();
  const d = useApi<any[]>('/admin/announcements', []);
  const [f, setF] = useState({ title: '', body: '', urgent: false, email: false });
  const [busy, setBusy] = useState(false);
  const canPost = perms.includes('announce');
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
      {canPost && (
        <Card title="New announcement">
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            if (f.email && !window.confirm('Also email this to the leader of every confirmed team? The free email plan allows about 300 a day.')) return;
            setBusy(true);
            try {
              const out = await api('/admin/announcements', { method: 'POST', body: f });
              toast(f.email ? `Posted · emailing ${out.emailing} team leader(s). See the Email page for results.` : 'Posted to student dashboards');
              setF({ title: '', body: '', urgent: false, email: false });
              d.reload();
            } catch (err: any) { toast(err.message, 'err'); } finally { setBusy(false); }
          }}>
            <Field label="Title"><input className={input} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <Field label="Message"><textarea className={input} rows={6} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
            <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={f.urgent} onChange={(e) => setF({ ...f, urgent: e.target.checked })} /> Emergency / urgent (highlighted in red)</label>
            <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={f.email} onChange={(e) => setF({ ...f, email: e.target.checked })} /> Also email the leaders of confirmed teams</label>
            <Btn variant="primary" busy={busy} disabled={!f.title || !f.body}>Publish</Btn>
          </form>
        </Card>
      )}
      <Card title="Published">
        {!d.data?.length ? <Empty title="No announcements yet" text="They appear on every student's dashboard." /> : (
          <ul className="space-y-4">
            {d.data.map((a) => (
              <li key={a.id} className={cx('border-l-4 pl-3', a.urgent ? 'border-rose-400' : 'border-cyan-400/50')}>
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium text-white">{a.title}</div>
                  {canPost && <button aria-label="Delete" className="text-slate-500 hover:text-rose-300" onClick={async () => { if (window.confirm('Delete this announcement?')) { await api(`/admin/announcements/${a.id}`, { method: 'DELETE' }); d.reload(); } }}><Trash2 className="h-4 w-4" /></button>}
                </div>
                <p className="mt-1 whitespace-pre-line text-sm text-slate-300">{a.body}</p>
                <div className="mt-1 text-xs text-slate-500">{when(a.created_at)} · {a.created_by}{a.emailed_at && ' · emailed'}</div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
};

/* ---------------- Google Sheets ---------------- */
export const Sheets: React.FC = () => {
  const toast = useToast();
  const d = useApi('/admin/sheets', []);
  const [busy, setBusy] = useState(false);
  if (d.loading && !d.data) return <Skeleton />;
  if (d.error) return <ErrorLine error={d.error} retry={d.reload} />;
  const m = d.data.meta;
  return (
    <div className="space-y-5">
      {!d.data.ready && (
        <div className="flex gap-2 rounded-lg border border-violet-400/30 bg-violet-500/10 px-4 py-3 text-sm text-violet-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Not connected yet. Syncs run in <b>mock mode</b>: the rows are built from the database but <b>nothing is written</b> to Google. Set <code>GOOGLE_SHEET_ID</code> and <code>GOOGLE_SERVICE_ACCOUNT_CREDENTIALS</code> on Render, and share the sheet with the service account (Editor).</span>
        </div>
      )}
      <Card title="Sync" action={<Btn variant="primary" busy={busy} onClick={async () => {
        setBusy(true);
        try { const out = await api('/admin/sheets/sync', { method: 'POST' }); toast(out.status === 'ok' ? 'Sheet updated' : out.status === 'mock' ? 'Mock sync: nothing written (not configured)' : `Failed: ${out.error}`, out.status === 'failed' ? 'err' : 'ok'); d.reload(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
      }}><RefreshCw className="h-4 w-4" /> Sync Google Sheets</Btn>}>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-slate-500">Spreadsheet</dt><dd className="text-slate-100">{d.data.sheetId ? <a className="inline-flex items-center gap-1 hover:underline" href={`https://docs.google.com/spreadsheets/d/${d.data.sheetId}`} target="_blank" rel="noreferrer">Open sheet <ExternalLink className="h-3 w-3" /></a> : 'Not set'}</dd>
          <dt className="text-slate-500">Service account</dt><dd className="break-all text-slate-100">{d.data.serviceAccount || 'Not set'}</dd>
          <dt className="text-slate-500">Automatic sync</dt><dd className="text-slate-100">After every payment approval</dd>
          <dt className="text-slate-500">Last attempt</dt><dd className="text-slate-100">{m ? <>{when(m.lastAttemptAt)} <JobBadge s={m.lastStatus} okLabel="OK" /> by {m.lastBy}</> : 'Never'}</dd>
          <dt className="text-slate-500">Last success</dt><dd className="text-slate-100">{m?.lastSuccessAt ? when(m.lastSuccessAt) : '—'}</dd>
          {m?.lastError && <><dt className="text-slate-500">Last error</dt><dd className="text-rose-300">{m.lastError}</dd></>}
        </dl>
        <p className="mt-3 text-xs text-slate-500">Each sync rewrites every tab from the database (the source of truth), so rows are never duplicated. Entry tokens, backup codes and receipts are never written to the sheet.</p>
      </Card>
      {m?.counts && <Card title="Tabs (rows)"><HBars data={Object.entries(m.counts).map(([k, v]) => ({ label: k, value: Number(v) }))} /></Card>}
      {d.data.failed.length > 0 && (
        <Card title="Failed syncs">
          <ul className="space-y-1 text-xs">{d.data.failed.map((f: any) => <li key={f.registration_id} className="text-rose-200">{f.ref} · {when(f.updated_at)} · {f.last_error}</li>)}</ul>
          <p className="mt-2 text-xs text-slate-500">A successful "Sync Google Sheets" clears these (it rewrites everything).</p>
        </Card>
      )}
    </div>
  );
};

/* ---------------- Reports ---------------- */
const TABS = ['All Registrations', 'Teams', 'Approved Payments', 'Pending Payments', 'Rejected Payments', 'Entry Passes', 'Attendance', 'Accommodation', 'Buses', 'Revenue Summary'];
const MONEY = new Set(['Approved Payments', 'Pending Payments', 'Rejected Payments', 'Revenue Summary']);
export const Reports: React.FC<{ demo: string; perms: string[] }> = ({ demo, perms }) => (
  <Card title="Exports (CSV, opens in Excel / Google Sheets)">
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {TABS.filter((t) => !MONEY.has(t) || perms.includes('pay.view')).map((t) => (
        <Btn key={t} onClick={() => downloadUrl(`/api/admin/export/${encodeURIComponent(t)}?demo=${demo}`)}><Download className="h-4 w-4" /> {t}</Btn>
      ))}
    </div>
    <p className="mt-3 text-xs text-slate-500">Exports follow the demo/real switch at the top. Every export is written to the audit log.</p>
  </Card>
);

/* ---------------- Settings ---------------- */
const toLocal = (iso: string) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 16) : '');
const fromLocal = (v: string) => (v ? `${v}:00+05:30` : '');
export const Settings: React.FC<{ onSaved: () => void }> = ({ onSaved }) => {
  const toast = useToast();
  const d = useApi('/admin/settings', []);
  const [f, setF] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);
  const [purge, setPurge] = useState(false);
  const [purgeText, setPurgeText] = useState('');
  useEffect(() => { if (d.data) setF({ ...d.data, rulesText: (d.data.rules || []).join('\n'), criteriaText: (d.data.evalCriteria || []).join('\n') }); }, [d.data]);
  if (!f) return d.error ? <ErrorLine error={d.error} retry={d.reload} /> : <Skeleton rows={10} />;
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const text = (k: string, labelText: string, hint?: string) => <Field label={labelText} hint={hint}><input className={input} value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} /></Field>;
  const num = (k: string, labelText: string, hint?: string) => <Field label={labelText} hint={hint}><input className={input} inputMode="numeric" value={f[k] ?? ''} onChange={(e) => set(k, e.target.value.replace(/\D/g, ''))} /></Field>;
  const date = (k: string, labelText: string, hint?: string) => <Field label={labelText} hint={hint}><input type="datetime-local" className={input} value={toLocal(f[k])} onChange={(e) => set(k, fromLocal(e.target.value))} /></Field>;
  const toggle = (k: string, labelText: string, hint: string) => (
    <label className="flex items-start gap-3 rounded-lg border border-white/10 p-3">
      <input type="checkbox" className="mt-1" checked={!!f[k]} onChange={(e) => set(k, e.target.checked)} />
      <span><span className="block text-sm text-white">{labelText}</span><span className="text-xs text-slate-500">{hint}</span></span>
    </label>
  );
  const save = async () => {
    if (d.data.demoMode && !f.demoMode && !window.confirm('Switch OFF demo mode? From now on new registrations are REAL. Demo data stays separate and can be purged.')) return;
    if (f.maintenance && !d.data.maintenance && !window.confirm('Switch on maintenance? Students can\'t register, edit or pay until you empty the message again.')) return;
    if (Number(f.payHours) > 0 && !Number(d.data.payHours) && !window.confirm(`From now on, teams that register have ${f.payHours} hours to pay, or they lose their place. Teams already registered are not affected. Continue?`)) return;
    setBusy(true);
    try {
      const { rulesText, criteriaText, ...rest } = f;
      const lines = (t: string) => t.split('\n').map((s: string) => s.trim()).filter(Boolean);
      await api('/admin/settings', { method: 'PUT', body: { ...rest, rules: lines(rulesText), evalCriteria: lines(criteriaText) } });
      toast('Settings saved — the public page updates immediately');
      d.reload();
      onSaved();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-5">
      <Card title="Switches">
        <div className="grid gap-3 md:grid-cols-2">
          {toggle('registrationsOpen', 'Registrations open', 'Pause to stop new registrations.')}
          {toggle('paymentsOpen', 'Payments open', 'Close to stop new receipt uploads.')}
          {toggle('checkinOpen', 'Check-in enabled', 'Disable to block the gate scanner.')}
          {toggle('demoMode', 'Demo mode', 'New registrations are marked as demo and kept apart from real ones. Only you can switch this off.')}
        </div>
      </Card>
      <Card title="Event">
        <div className="grid gap-4 md:grid-cols-3">
          {text('name', 'Hackathon name')}{text('edition', 'Edition')}{text('venue', 'Venue')}
          {text('dateLabel', 'Date (as shown)', 'e.g. January 19–20, 2027')}{text('timeLabel', 'Time (as shown)')}{date('startsAt', 'Opening ceremony (countdown)')}
          {date('endsAt', 'Event ends')}{date('regOpensAt', 'Registration opens', 'Empty = open now')}{date('regClosesAt', 'Registration closes')}
          <Field label="Tagline" className="md:col-span-3"><textarea className={input} rows={2} value={f.tagline} onChange={(e) => set('tagline', e.target.value)} /></Field>
          <Field label="Rules (one per line; empty = keep the page's built-in rules)" className="md:col-span-3"><textarea className={input} rows={5} value={f.rulesText} onChange={(e) => set('rulesText', e.target.value)} /></Field>
          <Field label="Judging criteria (one per line, 10 marks each — match the judges' paper sheet)" className="md:col-span-3"><textarea className={input} rows={5} value={f.criteriaText} onChange={(e) => set('criteriaText', e.target.value)} /></Field>
        </div>
      </Card>
      <Card title="Teams & capacity">
        <div className="grid gap-4 md:grid-cols-4">
          <Field label="Registration type"><select className={input} value={f.teamMode} onChange={(e) => set('teamMode', e.target.value)}><option value="team">Team-based</option><option value="individual">Individual</option></select></Field>
          {num('teamMin', 'Min team size')}{num('teamMax', 'Max team size')}{num('maxTeams', 'Max teams', '0 = unlimited. Extra teams go to the waiting list.')}
          {num('limitedSpots', 'Show "Only … places left" from', 'Shown on the website when this many places or fewer are left')}
        </div>
      </Card>
      <Card title="Unpaid places & waiting list">
        <div className="grid gap-4 md:grid-cols-3">
          {num('payHours', 'Hours to pay', '0 = no deadline. After this, an unpaid team loses its place and is told by email. Only for teams that register after you set it. Teams with an uploaded payment are never removed.')}
          {num('claimHours', 'Hours to pay after the waiting list', '0 = no deadline. Counts from the email that says a place has opened.')}
          {toggle('autoPromote', 'Fill free places automatically', 'The next waiting team gets a free place and an email by itself. Off: you choose under Teams.')}
        </div>
      </Card>
      <Card title="Help for students">
        <div className="grid gap-4 md:grid-cols-3">
          <p className="text-xs text-slate-400 md:col-span-3">Everything here is public. Empty = not shown.</p>
          {text('contactPhone', 'Payment & website problems: phone')}{text('supportWhatsapp', 'Payment & website problems: WhatsApp', 'Opens a chat with their registration ID filled in')}{text('helpEmail', 'Payment & website problems: email')}
          {text('eventPhone', 'Event questions: phone and WhatsApp')}{text('contactEmail', 'Event questions: email')}
          <Field label="Maintenance message" className="md:col-span-3" hint="While there is text here, students can read everything and open their passes, but can't register, edit or pay. Empty = normal."><input className={input} value={f.maintenance ?? ''} maxLength={300} onChange={(e) => set('maintenance', e.target.value)} placeholder="We are fixing something. Registration is back at 6 PM." /></Field>
        </div>
      </Card>
      <Card title="Accommodation">
        <div className="grid gap-4 md:grid-cols-3">
          {toggle('staysOpen', 'Bookings open', 'Close when the hostels are full.')}
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-4">
          {num('stayAcPrice', 'Boys: AC price', '₹ per person, per night. 0 = not announced: students can book but not pay')}
          {num('stayNonAcPrice', 'Boys: non-AC price', '₹ per person, per night. 0 = not announced')}
          {num('stayGirlsAcPrice', 'Girls: AC price', '₹ per person, per night. 0 = same as boys')}
          {num('stayGirlsNonAcPrice', 'Girls: non-AC price', '₹ per person, per night. 0 = same as boys')}
        </div>
        <p className="mt-3 text-xs text-slate-500">Bookings, payments and hostel addresses are under Accommodation in the menu.</p>
      </Card>
      <Card title="Payment">
        <div className="grid gap-4 md:grid-cols-4">
          {num('fee', 'Fee (₹)')}
          <Field label="Fee is"><select className={input} value={f.feeMode} onChange={(e) => set('feeMode', e.target.value)}><option value="per_member">Per member</option><option value="per_team">Per team</option></select></Field>
          {text('upiId', 'UPI ID', 'Enables the exact-amount QR')}{text('upiName', 'Receiver name')}
          {text('upiAccountName', 'Bank account holder name', 'As payers see it on their receipt. Used only by the automatic screenshot check; not shown publicly.')}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-4 rounded-lg border border-white/10 p-3">
          {f.qrFileId ? <img src={`/api/files/${f.qrFileId}`} alt="Current payment QR" className="h-28 w-28 rounded bg-white object-contain p-1" /> : <div className="flex h-28 w-28 items-center justify-center rounded bg-white/5 text-xs text-slate-500">No QR</div>}
          <div className="text-sm">
            <div className="text-white">Official payment QR image</div>
            <div className="text-xs text-slate-500">The only QR students see for the team fee. If the fee changes, upload a new QR.</div>
            <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/5">
              {qrBusy ? 'Uploading…' : <><Upload className="h-3.5 w-3.5" /> Replace QR</>}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setQrBusy(true);
                try { await upload('/admin/settings/qr', file); toast('Payment QR replaced'); d.reload(); onSaved(); } catch (err: any) { toast(err.message, 'err'); } finally { setQrBusy(false); e.target.value = ''; }
              }} />
            </label>
          </div>
        </div>
      </Card>
      <div className="sticky bottom-3 flex justify-end gap-2">
        <Btn variant="subtle" className="text-rose-300" onClick={() => setPurge(true)}>Delete demo data…</Btn>
        <Btn variant="primary" busy={busy} onClick={save}>Save settings</Btn>
      </div>
      <Modal open={purge} onClose={() => setPurge(false)} title="Delete all demo data">
        <p className="text-sm text-slate-300">Permanently deletes every registration, payment, pass and check-in marked as <b>demo</b>, plus demo announcements. Real registrations are not touched. This can't be undone.</p>
        <Field label='Type "DELETE DEMO DATA" to confirm' className="mt-4"><input className={input} value={purgeText} onChange={(e) => setPurgeText(e.target.value)} /></Field>
        <div className="mt-4 flex justify-end gap-2">
          <Btn variant="subtle" onClick={() => setPurge(false)}>Cancel</Btn>
          <Btn variant="danger" disabled={purgeText !== 'DELETE DEMO DATA'} onClick={async () => {
            try { const out = await api('/admin/demo/purge', { method: 'POST', body: { confirm: purgeText } }); toast(`Deleted ${out.deleted} demo registrations`); setPurge(false); setPurgeText(''); onSaved(); } catch (e: any) { toast(e.message, 'err'); }
          }}>Delete demo data</Btn>
        </div>
      </Modal>
    </div>
  );
};

/* ---------------- Admins ---------------- */
const ROLE_INFO: Record<string, string> = {
  super: 'Everything, incl. settings, admins, integrations, audit log',
  payment: 'Registrations, receipts, approve/reject, resend emails',
  coordinator: 'Teams, registrations, announcements, attendance, accommodation, reports (no team fee receipts)',
  gate: 'QR scanner and check-in only',
};
export const Admins: React.FC<{ me: string }> = ({ me }) => {
  const toast = useToast();
  const d = useApi<any[]>('/admin/admins', []);
  const [f, setF] = useState({ email: '', role: 'gate' });
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
      <Card title="Add an organiser">
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          try { await api('/admin/admins', { method: 'POST', body: f }); toast(`${f.email} can now sign in as ${f.role}`); setF({ email: '', role: f.role }); d.reload(); } catch (err: any) { toast(err.message, 'err'); }
        }}>
          <Field label="Their Google email" hint="They sign in at this page with that Google account. No email is sent, so share this page's link with them. Adding the same email again changes the role."><input className={input} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Role"><select className={input} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{Object.keys(ROLE_INFO).map((r) => <option key={r} value={r}>{r}</option>)}</select></Field>
          <p className="text-xs text-slate-500">{ROLE_INFO[f.role]}</p>
          <Btn variant="primary" disabled={!f.email}>Add / update</Btn>
        </form>
      </Card>
      <Card title="Organisers">
        {d.loading && !d.data ? <Skeleton /> : (
          <ul className="divide-y divide-white/[0.06] text-sm">
            {(d.data || []).map((a) => (
              <li key={a.email} className="flex items-center gap-3 py-2.5">
                {a.picture ? <img src={a.picture} alt="" referrerPolicy="no-referrer" className="h-8 w-8 rounded-full" /> : <span className="h-8 w-8 rounded-full bg-white/10" />}
                <div className="min-w-0 flex-1"><div className="truncate text-slate-100">{a.name || a.email}</div><div className="truncate text-xs text-slate-500">{a.email} · {a.last_login_at ? `last in ${when(a.last_login_at)}` : 'never signed in'}</div></div>
                <Badge tone={a.role === 'super' ? 'violet' : a.role === 'payment' ? 'emerald' : a.role === 'gate' ? 'amber' : 'sky'}>{a.role}</Badge>
                {a.email !== me && <button aria-label={`Remove ${a.email}`} className="text-slate-500 hover:text-rose-300" onClick={async () => { if (window.confirm(`Remove ${a.email}'s access?`)) { await api(`/admin/admins/${encodeURIComponent(a.email)}`, { method: 'DELETE' }); d.reload(); } }}><Trash2 className="h-4 w-4" /></button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
};

/* ---------------- Audit ---------------- */
export const Audit: React.FC = () => {
  const [q, setQ] = useState('');
  const [deb, setDeb] = useState('');
  useEffect(() => { const t = setTimeout(() => setDeb(q), 300); return () => clearTimeout(t); }, [q]);
  const d = useApi<any[]>(`/admin/audit?q=${encodeURIComponent(deb)}`, []);
  return (
    <Card title="Audit log" action={<input className={cx(input, 'w-56 py-1.5')} placeholder="Filter action, person, ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter audit log" />}>
      {d.loading && !d.data ? <Skeleton rows={10} /> : !d.data?.length ? <Empty title="Nothing logged yet" /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-slate-500"><tr><th className="py-1.5 pr-3 font-medium">When</th><th className="pr-3 font-medium">Who</th><th className="pr-3 font-medium">Action</th><th className="pr-3 font-medium">Reg</th><th className="font-medium">Details</th></tr></thead>
            <tbody className="divide-y divide-white/[0.06]">
              {d.data.map((a) => (
                <tr key={a.id}><td className="whitespace-nowrap py-1.5 pr-3 text-slate-400">{when(a.at)}</td><td className="pr-3 text-slate-300">{a.actor}</td><td className="pr-3 text-white">{a.action}</td><td className="pr-3 font-mono text-slate-400">{a.ref || ''}</td><td className="max-w-md truncate text-slate-500" title={JSON.stringify(a.detail)}>{JSON.stringify(a.detail)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};

export { inr };
