// Evaluation: judges score on paper during the hackathon; organisers type each judge's sheet in here.
// Leaderboard = average of the judges' totals per team. Only organisers (super / coordinator) see it.
import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Trash2, Trophy, Printer } from 'lucide-react';
import { api, useApi } from '../../lib/hk.ts';
import { Card, Btn, Modal, Empty, Skeleton, ErrorLine, input, Field, useToast, cx } from './ui.tsx';

type Sheet = { id: string; judge: string; scores: Record<string, number>; total: number; comment: string | null };
type Team = { id: string; ref: string; team_name: string; problem: string | null; checked_in: number; sheets: Sheet[] };

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export const Evaluation: React.FC<{ demo: string }> = ({ demo }) => {
  const d = useApi(`/admin/eval?demo=${demo}`, [demo]);
  const [edit, setEdit] = useState<{ team: Team; sheet?: Sheet } | null>(null);
  const [find, setFind] = useState('');
  const toast = useToast();

  const data = d.data as { criteria: string[]; max: number; teams: Team[] } | undefined;
  const board = useMemo(() => {
    const scored = (data?.teams || []).filter((t) => t.sheets.length)
      .map((t) => ({ t, score: avg(t.sheets.map((s) => Number(s.total))), per: Object.fromEntries((data?.criteria || []).map((c) => [c, avg(t.sheets.map((s) => Number(s.scores[c] ?? 0)))])) }))
      .sort((a, b) => b.score - a.score);
    return scored.map((x) => ({ ...x, rank: 1 + scored.filter((y) => y.score > x.score).length })); // ties share a rank
  }, [data]);
  const judges = useMemo(() => [...new Set((data?.teams || []).flatMap((t) => t.sheets.map((s) => s.judge)))].sort(), [data]);

  if (d.loading && !data) return <Skeleton rows={8} />;
  if (d.error) return <ErrorLine error={d.error} retry={d.reload} />;
  const { criteria, max, teams } = data!;
  const outOf = criteria.length * max;
  const shown = teams.filter((t) => !find || `${t.team_name} ${t.ref}`.toLowerCase().includes(find.toLowerCase()));

  return (
    <div className="space-y-5">
      <Card title={<span className="flex items-center gap-2"><Trophy className="h-4 w-4 text-amber-300" /> Leaderboard</span>}
        action={board.length > 0 && <Btn size="sm" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" /> Print</Btn>}>
        {board.length === 0 ? <Empty title="No scores yet" text="Type in the judges' paper sheets below; the ranking appears here." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-400">
                <tr><th className="py-2 pr-3 font-medium">#</th><th className="pr-3 font-medium">Team</th>{criteria.map((c) => <th key={c} className="pr-3 text-right font-medium">{c}</th>)}<th className="pr-3 text-right font-medium">Judges</th><th className="text-right font-medium">Average / {outOf}</th></tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {board.map(({ t, score, per, rank }) => (
                  <tr key={t.id} className={cx(rank <= 3 && 'bg-amber-300/[0.04]')}>
                    <td className={cx('py-2 pr-3 font-semibold tabular-nums', rank === 1 ? 'text-amber-300' : rank <= 3 ? 'text-amber-100' : 'text-slate-400')}>{rank}</td>
                    <td className="pr-3"><div className="text-white">{t.team_name}</div><div className="font-mono text-[11px] text-slate-500">{t.ref}</div></td>
                    {criteria.map((c) => <td key={c} className="pr-3 text-right tabular-nums text-slate-300">{fmt(per[c])}</td>)}
                    <td className="pr-3 text-right tabular-nums text-slate-400">{t.sheets.length}</td>
                    <td className="text-right text-base font-semibold tabular-nums text-white">{fmt(score)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={`Enter paper sheets · ${teams.length} confirmed teams`} action={<input className={cx(input, 'w-48 py-1.5')} placeholder="Find team…" value={find} onChange={(e) => setFind(e.target.value)} />}>
        {teams.length === 0 ? <Empty title="No confirmed teams yet" text="Teams appear here once their payment is approved." /> : (
          <ul className="divide-y divide-white/[0.06]">
            {shown.map((t) => (
              <li key={t.id} className="py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-white">{t.team_name}</span><span className="font-mono text-xs text-slate-500">{t.ref}</span>
                  {Number(t.checked_in) === 0 && <span className="text-[11px] text-slate-500">· not checked in</span>}
                  <Btn size="sm" className="ml-auto" onClick={() => setEdit({ team: t })}><Plus className="h-3.5 w-3.5" /> Add judge sheet</Btn>
                </div>
                {t.sheets.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {t.sheets.map((s) => (
                      <span key={s.id} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2 py-1 text-xs">
                        <span className="text-slate-300">{s.judge}</span><b className="tabular-nums text-white">{fmt(Number(s.total))}/{outOf}</b>
                        <button className="rounded p-0.5 text-slate-400 hover:text-white" aria-label={`Edit ${s.judge}'s sheet`} onClick={() => setEdit({ team: t, sheet: s })}><Pencil className="h-3 w-3" /></button>
                        <button className="rounded p-0.5 text-slate-400 hover:text-rose-300" aria-label={`Delete ${s.judge}'s sheet`} onClick={async () => {
                          if (!window.confirm(`Delete ${s.judge}'s sheet for ${t.team_name}?`)) return;
                          try { await api(`/admin/eval/score/${s.id}`, { method: 'DELETE' }); d.reload(); } catch (e: any) { toast(e.message, 'err'); }
                        }}><Trash2 className="h-3 w-3" /></button>
                      </span>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {edit && <SheetForm key={edit.team.id + (edit.sheet?.id || '')} team={edit.team} sheet={edit.sheet} criteria={criteria} max={max} judges={judges}
        onClose={() => setEdit(null)} onSaved={() => { setEdit(null); d.reload(); }} />}
    </div>
  );
};

const SheetForm: React.FC<{ team: Team; sheet?: Sheet; criteria: string[]; max: number; judges: string[]; onClose: () => void; onSaved: () => void }> = ({ team, sheet, criteria, max, judges, onClose, onSaved }) => {
  const toast = useToast();
  const [judge, setJudge] = useState(sheet?.judge || '');
  const [marks, setMarks] = useState<Record<string, string>>(Object.fromEntries(criteria.map((c) => [c, sheet?.scores[c] != null ? String(sheet.scores[c]) : ''])));
  const [comment, setComment] = useState(sheet?.comment || '');
  const [busy, setBusy] = useState(false);
  const total = criteria.reduce((a, c) => a + (Number(marks[c]) || 0), 0);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/admin/eval/${team.id}`, { method: 'PUT', body: { judge, comment, scores: Object.fromEntries(criteria.map((c) => [c, marks[c] === '' ? NaN : Number(marks[c])])) } });
      toast(`${team.team_name}: ${judge}'s sheet saved`);
      onSaved();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={`${sheet ? 'Edit' : 'Add'} judge sheet · ${team.team_name}`}>
      <div className="space-y-4">
        <Field label="Judge name (as written on the paper sheet)">
          <input className={input} list="judge-names" value={judge} onChange={(e) => setJudge(e.target.value)} disabled={!!sheet} autoFocus={!sheet} />
          <datalist id="judge-names">{judges.map((j) => <option key={j} value={j} />)}</datalist>
        </Field>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {criteria.map((c, i) => (
            <Field key={c} label={`${c} (0–${max})`}>
              <input className={input} type="number" inputMode="decimal" min={0} max={max} step={0.5} value={marks[c]} autoFocus={!!sheet && i === 0}
                onChange={(e) => setMarks({ ...marks, [c]: e.target.value })} />
            </Field>
          ))}
        </div>
        <Field label="Judge's remarks (optional)"><textarea className={input} rows={2} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        <div className="flex items-center justify-between">
          <span className="text-sm text-slate-400">Total <b className="tabular-nums text-white">{fmt(total)}</b> / {criteria.length * max}</span>
          <div className="flex gap-2"><Btn variant="subtle" onClick={onClose}>Cancel</Btn><Btn variant="primary" busy={busy} onClick={save}>Save sheet</Btn></div>
        </div>
      </div>
    </Modal>
  );
};
