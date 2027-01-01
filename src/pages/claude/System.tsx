// Is everything working? One page for the person on duty: services, emails, backups, people who got stuck, and recent errors.
import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, RefreshCw } from 'lucide-react';
import { api, useApi, when } from '../../lib/hk.ts';
import { Badge, Btn, Card, Empty, ErrorLine, Field, Modal, Skeleton, cx, downloadUrl, input, useToast } from './ui.tsx';

const ago = (v: string) => { const m = Math.round((Date.now() - Date.parse(v)) / 60000); return m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`; };

const Light: React.FC<{ ok: boolean | null; title: string; children: React.ReactNode }> = ({ ok, title, children }) => (
  <div className={cx('rounded-xl border p-4', ok === false ? 'border-rose-400/40 bg-rose-500/10' : ok === null ? 'border-amber-300/30 bg-amber-400/5' : 'border-white/[0.08] bg-[#11142a]')}>
    <div className="flex items-center gap-2 text-sm font-semibold text-white">{ok ? <CheckCircle2 className="h-4 w-4 text-emerald-300" aria-label="Working" /> : <AlertTriangle className={cx('h-4 w-4', ok === false ? 'text-rose-300' : 'text-amber-300')} aria-label={ok === false ? 'Problem' : 'Needs attention'} />}{title}</div>
    <div className="mt-1 text-xs leading-relaxed text-slate-400">{children}</div>
  </div>
);

export const System: React.FC<{ perms: string[]; go: (s: string) => void }> = ({ perms, go }) => {
  const toast = useToast();
  const d = useApi('/admin/system', []);
  const [busy, setBusy] = useState('');
  const [level, setLevel] = useState('');
  const owner = perms.includes('settings');
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) d.reload(); }, 30_000); return () => clearInterval(t); }, [d.reload]);
  const act = async (key: string, path: string, ok: (r: any) => string) => {
    setBusy(key);
    try { toast(ok(await api(path, { method: 'POST', body: {} }))); d.reload(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  };
  if (!d.data) return d.error ? <ErrorLine error={d.error} retry={d.reload} /> : <Skeleton rows={8} />;
  const x = d.data;
  const backupAge = x.backup.last ? (Date.now() - Date.parse(x.backup.last.at)) / 3600e3 : Infinity;
  const events = x.events.filter((e: any) => !level || e.level === level);
  return (
    <div className="space-y-5">
      {d.error && <ErrorLine error={d.error} retry={d.reload} />}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Light ok={x.health.db.ok} title="Database">{x.health.db.ok ? `Answers in ${x.health.db.ms} ms. ${x.pool.open} connections open${x.pool.waiting ? `, ${x.pool.waiting} requests waiting` : ''}.` : `Not answering: ${x.health.db.error}`}</Light>
        <Light ok={x.health.redis.ok} title="Sign-in sessions">{x.health.redis.ok ? `Answers in ${x.health.redis.ms} ms.` : `Not answering: ${x.health.redis.error}. Nobody can sign in.`}</Light>
        <Light ok={x.memoryMb < 430 ? true : null} title="Server">Running for {ago(x.startedAt)}, version {x.version}. Using {x.memoryMb} of 512 MB. {x.queues.submits} registrations and {x.queues.screenshots} screenshots waiting.</Light>
        <Light ok={!x.mail.ready || x.email?.failed ? false : x.email?.waiting > 20 ? null : true} title="Emails">
          {!x.mail.ready ? 'Email is not set up, so nothing is sent.' : x.email && <>{x.email.sentToday}{x.mail.dailyLimit ? ` of ${x.mail.dailyLimit}` : ''} sent in 24 hours. {x.email.waiting} waiting, {x.email.failed} failed.{x.email.why && <span className="block text-amber-200">{x.email.why}</span>}</>}
          {perms.includes('mail.send') && <button className="mt-1 block text-cyan-300 underline max-sm:min-h-11" onClick={() => go('emails')}>Open the email list</button>}
        </Light>
        <Light ok={x.backup.ready ? backupAge < 30 : null} title="Backups">
          {x.backup.ready ? (x.backup.last ? `Last one ${ago(x.backup.last.at)} ago (${x.backup.last.rows.hk_registrations} registrations).` : 'The first one is made tonight at 2:30 AM.') : 'Nightly backups are not set up. Download a copy every day until they are.'}
          {owner && <span className="mt-2 flex flex-wrap gap-2">{x.backup.ready && <Btn size="sm" busy={busy === 'backup'} onClick={() => act('backup', '/admin/system/backup', (r) => `Backup saved (${r.kb} KB)`)}>Back up now</Btn>}<Btn size="sm" onClick={() => downloadUrl('/api/admin/system/backup.json.gz')}><Download className="h-3.5 w-3.5" /> Download a copy</Btn></span>}
        </Light>
        <Light ok={x.alerts ? true : null} title="Alerts to your phone">{x.alerts ? 'On. Serious problems are sent straight away.' : 'Not set up. Problems are shown only on this page.'}{owner && x.alerts && <span className="mt-2 block"><Btn size="sm" busy={busy === 'alert'} onClick={() => act('alert', '/admin/system/test-alert', () => 'Test alert sent')}>Send a test</Btn></span>}</Light>
      </div>

      <Card title={`People who filled the form but didn't register (${x.stuck.length})`}>
        <p className="mb-3 text-xs text-slate-400">At least two members typed in, and no change for 15 minutes. They may need help.</p>
        {!x.stuck.length ? <Empty title="Nobody is stuck" /> : (
          <ul className="divide-y divide-white/[0.06] text-sm">
            {x.stuck.map((r: any) => (
              <li key={r.ref} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5">
                <b className="text-white">{r.team || 'No team name'}</b><span className="break-all text-slate-300">{r.email}</span>{r.phone && <a className="text-cyan-300 underline" href={`tel:${r.phone.replace(/[^\d+]/g, '')}`}>{r.phone}</a>}
                <span className="text-xs text-slate-500">{r.ref} · last change {when(r.updated_at)}</span>
                {r.last_problem && <span className="w-full text-xs text-amber-200">Last message they saw: {r.last_problem}</span>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="What happened" action={<div className="flex items-center gap-2"><select className={cx(input, '!w-auto py-1')} value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Show"><option value="">Everything</option><option value="error">Errors</option><option value="warn">Warnings</option></select><Btn size="sm" onClick={d.reload} aria-label="Refresh"><RefreshCw className="h-3.5 w-3.5" /></Btn></div>}>
        {!events.length ? <Empty title="Nothing to report" /> : (
          <ul className="max-h-[32rem] divide-y divide-white/[0.06] overflow-y-auto text-sm">
            {events.map((e: any) => (
              <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2">
                <Badge tone={e.level === 'error' ? 'rose' : e.level === 'warn' ? 'amber' : 'slate'}>{e.source}</Badge>
                <span className="text-xs text-slate-500">{when(e.at)}</span>{e.email && <span className="break-all text-xs text-slate-400">{e.email}</span>}
                <span className="w-full whitespace-pre-wrap break-words text-slate-200">{e.message}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {owner && <Retention />}
    </div>
  );
};

/** The privacy page promises this by 20 April 2027. The server refuses before the event is over. */
const Retention: React.FC = () => {
  const toast = useToast();
  const d = useApi('/admin/system/retention', []);
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  if (!d.data) return null;
  const { counts: n, words: need, allowedFrom } = d.data;
  const early = Date.now() < Date.parse(allowedFrom);
  return (
    <Card title="Delete student data after the event">
      <p className="text-sm text-slate-300">Our privacy page promises this by <b className="text-white">20 April 2027</b>. Right now we hold {n.registrations} registrations, {n.people} people, {n.receipts} payment screenshots and {n.emails} emails.</p>
      <p className="mt-1 text-xs text-slate-400">{early ? `Possible from ${when(allowedFrom)}.` : 'First download the reports you need. Also delete the files and sheets on your own laptops and phones.'}</p>
      <Btn className="mt-3" variant="danger" disabled={early} onClick={() => setOpen(true)}>Delete student data…</Btn>
      <Modal open={open} onClose={() => setOpen(false)} title="Delete all student data">
        <p className="text-sm text-slate-300">This deletes every registration, payment, screenshot, entry pass, check-in, email and student account{d.data.backups && ', and the nightly backups'}. <b className="text-white">It can't be undone.</b> Organiser accounts and settings stay.</p>
        <Field label={`Type ${need} to confirm`} className="mt-4"><input className={input} value={words} onChange={(e) => setWords(e.target.value)} /></Field>
        <div className="mt-4 flex justify-end gap-2"><Btn variant="subtle" onClick={() => setOpen(false)}>Cancel</Btn><Btn variant="danger" busy={busy} disabled={words !== need} onClick={async () => {
          setBusy(true);
          try { await api('/admin/system/retention/delete', { method: 'POST', body: { confirm: words } }); toast('All student data is deleted'); setOpen(false); d.reload(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
        }}>Delete everything</Btn></div>
      </Modal>
    </Card>
  );
};
