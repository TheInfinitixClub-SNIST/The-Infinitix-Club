// Ideathon review: open each team's deck, score it, then shortlist (emails them to pay the hackathon fee) or reject.
import React, { useMemo, useState } from 'react';
import { ExternalLink, Lightbulb } from 'lucide-react';
import { api, useApi, when } from '../../lib/hk.ts';
import { Card, Btn, Badge, PayBadge, Empty, Skeleton, ErrorLine, input, useToast, cx } from './ui.tsx';

type Idea = {
  id: string; ref: string; team_name: string; problem: string | null; stage: string; payment_status: string;
  idea_status: 'pending' | 'shortlisted' | 'rejected'; idea_file: { name: string; size: number; mime: string; at: string } | null;
  idea_score: string | null; idea_notes: string | null; idea_decided_by: string | null; idea_decided_at: string | null;
  leader: string; email: string; phone: string; college: string; members: number;
};
const STATUS: Record<string, [string, string]> = { pending: ['Under review', 'amber'], shortlisted: ['Shortlisted', 'emerald'], rejected: ['Not selected', 'rose'] };
const FILTERS = [
  ['ready', 'Ready to review'], ['pending', 'All under review'], ['nofile', 'No file yet'], ['unpaid', 'Fee not verified'],
  ['shortlisted', 'Shortlisted'], ['rejected', 'Not selected'], ['all', 'All'],
] as const;

export const Ideas: React.FC<{ demo: string }> = ({ demo }) => {
  const d = useApi(`/admin/ideas?demo=${demo}`, [demo]);
  const [filter, setFilter] = useState<string>('ready');
  const [find, setFind] = useState('');
  const rows = (d.data || []) as Idea[];
  const paidInReview = (x: Idea) => x.idea_status === 'pending' && x.payment_status === 'approved';
  const match: Record<string, (x: Idea) => boolean> = {
    ready: (x) => paidInReview(x) && !!x.idea_file,
    pending: (x) => x.idea_status === 'pending',
    nofile: (x) => x.idea_status === 'pending' && !x.idea_file,
    unpaid: (x) => x.idea_status === 'pending' && x.payment_status !== 'approved',
    shortlisted: (x) => x.idea_status === 'shortlisted',
    rejected: (x) => x.idea_status === 'rejected',
    all: () => true,
  };
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(([k]) => [k, rows.filter(match[k]).length])), [rows]);
  const shown = rows.filter(match[filter]).filter((x) => !find || `${x.team_name} ${x.ref} ${x.leader} ${x.college} ${x.problem}`.toLowerCase().includes(find.toLowerCase()));

  if (d.loading && !d.data) return <Skeleton rows={8} />;
  if (d.error) return <ErrorLine error={d.error} retry={d.reload} />;
  return (
    <div className="space-y-5">
      <Card title={<span className="flex items-center gap-2"><Lightbulb className="h-4 w-4 text-amber-300" /> {rows.length} {rows.length === 1 ? 'team' : 'teams'} in the ideathon</span>}>
        <input className={cx(input, 'mb-3 py-1.5 sm:w-64')} placeholder="Find team, college, problem…" value={find} onChange={(e) => setFind(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          {FILTERS.map(([k, label]) => (
            <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k}
              className={cx('rounded-full border px-3 py-1 text-xs', filter === k ? 'border-cyan-400/60 bg-cyan-400/10 text-white' : 'border-white/10 text-slate-400 hover:text-slate-200')}>
              {label} <span className="tabular-nums text-slate-500">{counts[k]}</span>
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Shortlisting needs the team's ideathon fee approved (Payment verification) and a file. It emails the leader to pay the hackathon fee. "Not selected" sends no email — the team sees it on its dashboard.
        </p>
      </Card>
      {shown.length === 0 ? <Empty title="Nothing here" text="Try another filter." /> : (
        <ul className="space-y-3">{shown.map((x) => <IdeaRow key={x.id} x={x} onDone={d.reload} />)}</ul>
      )}
    </div>
  );
};

const IdeaRow: React.FC<{ x: Idea; onDone: () => void }> = ({ x, onDone }) => {
  const toast = useToast();
  const [score, setScore] = useState(x.idea_score ?? '');
  const [notes, setNotes] = useState(x.idea_notes ?? '');
  const [busy, setBusy] = useState('');
  const decide = async (decision: string) => {
    if (decision === 'shortlist' && !window.confirm(`Shortlist ${x.team_name}? The leader gets an email asking them to pay the hackathon fee.`)) return;
    setBusy(decision);
    try {
      const out = await api(`/admin/ideas/${x.id}/decision`, { method: 'POST', body: { decision, score, notes } });
      toast(decision === 'save' ? 'Saved' : decision === 'shortlist' ? `Shortlisted · email ${out.email || 'queued'}` : decision === 'reject' ? 'Marked not selected' : 'Moved back to review');
      onDone();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  };
  const [label, tone] = STATUS[x.idea_status];
  return (
    <li className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-white">{x.team_name}</span>
        <span className="font-mono text-xs text-slate-500">{x.ref}</span>
        <Badge tone={tone}>{label}</Badge>
        {x.stage === 'ideathon' && <span className="flex items-center gap-1 text-[11px] text-slate-500">Fee <PayBadge s={x.payment_status} /></span>}
        {x.stage === 'hackathon' && <span className="flex items-center gap-1 text-[11px] text-slate-500">Hackathon fee <PayBadge s={x.payment_status} /></span>}
      </div>
      <div className="mt-1 text-xs text-slate-400">
        {x.leader} · {x.college} · {x.members} members{x.problem && <> · <b className="text-slate-300">{x.problem}</b></>}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {x.idea_file ? (
          <a href={`/api/admin/ideas/${x.id}/file`} target="_blank" rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-cyan-400/30 px-2.5 py-1.5 text-xs text-cyan-200 hover:bg-cyan-400/10">
            <ExternalLink className="h-3.5 w-3.5 shrink-0" /><span className="truncate max-w-[16rem]">{x.idea_file.name}</span>
            <span className="text-slate-500">{x.idea_file.size < 1048576 ? `${Math.max(1, Math.round(x.idea_file.size / 1024))} KB` : `${(x.idea_file.size / 1048576).toFixed(1)} MB`} · {x.idea_file.mime.includes('pdf') ? 'PDF' : 'PPTX'} · {when(x.idea_file.at)}</span>
          </a>
        ) : <span className="text-xs text-amber-300">No file uploaded yet</span>}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-[6rem_1fr]">
        <input className={input} type="number" inputMode="decimal" min={0} max={10} step={0.5} placeholder="Score /10" aria-label="Score out of 10" value={score} onChange={(e) => setScore(e.target.value)} />
        <input className={input} placeholder="Reviewer notes (only organisers see these)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn size="sm" busy={busy === 'save'} onClick={() => decide('save')}>Save score</Btn>
        {x.idea_status === 'pending' && <>
          <Btn size="sm" variant="primary" busy={busy === 'shortlist'} disabled={x.payment_status !== 'approved' || !x.idea_file} onClick={() => decide('shortlist')}>Shortlist</Btn>
          <Btn size="sm" busy={busy === 'reject'} onClick={() => decide('reject')}>Not selected</Btn>
        </>}
        {x.idea_status !== 'pending' && <Btn size="sm" variant="subtle" busy={busy === 'pending'} onClick={() => decide('pending')}>Move back to review</Btn>}
        {x.idea_decided_by && <span className="ml-auto self-center text-[11px] text-slate-500">{x.idea_decided_by} · {when(x.idea_decided_at)}</span>}
      </div>
      {x.idea_status === 'shortlisted' && x.stage === 'hackathon' && x.payment_status === 'not_paid' && (
        <p className="mt-2 text-[11px] text-slate-500">Waiting for the team to pay the hackathon fee.</p>
      )}
    </li>
  );
};
