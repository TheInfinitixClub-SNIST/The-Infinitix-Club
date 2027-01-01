// College buses: edit the stops, see how many people picked each one, add bus numbers, then email every team leader.
import React, { useEffect, useState } from 'react';
import { Copy, Download, Mail, Plus, Trash2 } from 'lucide-react';
import { api, useApi, when } from '../../lib/hk.ts';
import { Card, Btn, Badge, Empty, Skeleton, ErrorLine, input, Field, useToast, cx, downloadUrl } from './ui.tsx';

type Stop = { id: string; name: string; time: string; bus: string };
type Person = { id: string; name: string; phone: string; am: string; pm: string };
type Row = { registration_id: string; ref: string; team_name: string | null; leader: string; email: string; phone: string; reg_status: string; people: Person[]; sent_at: string | null; changed: boolean };
type Config = { open: boolean; note: string; morning: Stop[]; evening: Stop[] };
const NONE = 'none';
const live = (x: Row) => x.reg_status !== 'cancelled';
const rides = (x: Row) => x.people.some((p) => p.am !== NONE || p.pm !== NONE);
/** Paid, travelling by bus, and not yet told (or told something that has since changed). */
const due = (x: Row) => x.reg_status === 'confirmed' && rides(x) && (!x.sent_at || x.changed);

export const Buses: React.FC<{ demo: string; perms: string[] }> = ({ demo, perms }) => {
  const d = useApi(`/admin/buses?demo=${demo}`, [demo]);
  const toast = useToast();
  const [c, setC] = useState<Config | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [find, setFind] = useState('');
  const saved: Config | null = d.data && { open: d.data.open, note: d.data.note, morning: d.data.morning, evening: d.data.evening };
  useEffect(() => { if (saved) setC(saved); }, [d.data]);
  if (!c || !saved) return d.error ? <ErrorLine error={d.error} retry={d.reload} /> : <Skeleton rows={8} />;

  const rows: Row[] = d.data.rows;
  const people = rows.filter(live).flatMap((x) => x.people);
  const count = (k: 'am' | 'pm', id: string) => people.filter((p) => p[k] === id).length;
  const dirty = JSON.stringify(c) !== JSON.stringify(saved);
  const toSend = rows.filter(due);
  const shown = rows.filter((x) => !find || `${x.ref} ${x.team_name} ${x.leader} ${x.people.map((p) => p.name).join(' ')}`.toLowerCase().includes(find.toLowerCase()));

  const save = async (next: Config = c) => {
    const lost = (['morning', 'evening'] as const).flatMap((k) => saved[k].filter((s) => !next[k].some((n) => n.id === s.id)).map((s) => count(k === 'morning' ? 'am' : 'pm', s.id))).reduce((a, n) => a + n, 0);
    if (lost && !window.confirm(`${lost} ${lost === 1 ? 'person has' : 'people have'} picked a stop you removed. Their team will have to choose again. Save anyway?`)) return;
    setBusy(true);
    try { await api('/admin/buses', { method: 'PUT', body: next }); toast('Bus stops saved. Nothing has been emailed yet.'); await d.reload(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const send = (x: Row) => api(`/admin/buses/${x.registration_id}/send`, { method: 'POST' });
  const sendAll = async () => {
    if (!window.confirm(`Email the bus details to ${toSend.length} team leader${toSend.length === 1 ? '' : 's'} now?`)) return;
    let ok = 0;
    for (const [i, x] of toSend.entries()) {
      setProgress(`Sending ${i + 1} of ${toSend.length}…`);
      try { await send(x); ok++; } catch (e: any) { toast(`${x.ref}: ${e.message}`, 'err'); break; }
    }
    setProgress('');
    toast(`Bus details sent to ${ok} of ${toSend.length}`, ok === toSend.length ? undefined : 'err');
    d.reload();
  };

  return (
    <div className="space-y-5">
      <Card title="Bus choices">
        <label className="flex items-start gap-3 rounded-lg border border-white/10 p-3">
          <input type="checkbox" className="mt-1" checked={c.open} onChange={(e) => setC({ ...c, open: e.target.checked })} />
          <span><span className="block text-sm text-white">Students can choose their bus stops</span><span className="text-xs text-slate-500">Shown on each registered team's dashboard. Turn it off once the routes are fixed; teams still see what they chose.</span></span>
        </label>
        <p className="mt-3 text-sm text-slate-300">{people.length} {people.length === 1 ? 'person has' : 'people have'} answered · {d.data.notChosen} registered team{d.data.notChosen === 1 ? " hasn't" : "s haven't"} chosen yet</p>
      </Card>

      <Stops title="Morning stops (to college)" stops={c.morning} count={(id) => count('am', id)} none={count('am', NONE)} onChange={(morning) => setC({ ...c, morning })} />
      <Stops title="Evening stops (going home)" stops={c.evening} count={(id) => count('pm', id)} none={count('pm', NONE)} onChange={(evening) => setC({ ...c, evening })}
        action={!c.evening.length && c.morning.length > 0 && <Btn size="sm" onClick={() => setC({ ...c, evening: c.morning.map((s) => ({ id: '', name: s.name, time: '', bus: '' })) })}><Copy className="h-3.5 w-3.5" /> Copy morning stops</Btn>} />

      <Card title="Note in the email (optional)">
        <Field label="Bus coordinator's name and phone, or anything else students should know"><textarea className={input} rows={2} maxLength={500} value={c.note} onChange={(e) => setC({ ...c, note: e.target.value })} /></Field>
      </Card>
      {dirty && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-3 rounded-lg border border-amber-300/40 bg-[#141829] p-3">
          <span className="mr-auto text-sm text-amber-100">You have changes that aren't saved.</span>
          <Btn variant="subtle" onClick={() => setC(saved)}>Undo</Btn>
          <Btn variant="primary" busy={busy} onClick={() => save()}>Save bus stops</Btn>
        </div>
      )}

      <Card title={`Teams · ${rows.length}`} action={<div className="flex flex-wrap gap-2">
        {perms.includes('export') && <Btn size="sm" onClick={() => downloadUrl(`/api/admin/export/Buses.csv?demo=${demo}`)}><Download className="h-3.5 w-3.5" /> Export</Btn>}
        <Btn size="sm" variant="primary" disabled={!toSend.length || dirty || !!progress} busy={!!progress} onClick={sendAll}><Mail className="h-3.5 w-3.5" /> {progress || `Email ${toSend.length} team${toSend.length === 1 ? '' : 's'}`}</Btn>
      </div>}>
        <p className="mb-3 text-xs text-slate-500">One email per team, to the leader only, with everyone's stop, time and bus number. Only paid teams get it. If a bus or stop changes later, the team appears here again to be emailed.</p>
        <input className={cx(input, 'mb-3 sm:max-w-xs')} aria-label="Find team or name" placeholder="Find team or name…" value={find} onChange={(e) => setFind(e.target.value)} />
        {shown.length === 0 ? <Empty title={rows.length ? 'Nothing here' : 'No choices yet'} text={rows.length ? 'Try another name.' : 'They appear here when teams choose their stops.'} /> : (
          <ul className="divide-y divide-white/[0.06]">
            {shown.map((x) => <TeamRow key={x.registration_id} x={x} c={saved} blocked={dirty} send={async () => { try { const o = await send(x); toast(`${x.ref}: email ${o.email}`); d.reload(); } catch (e: any) { toast(e.message, 'err'); } }} />)}
          </ul>
        )}
      </Card>
    </div>
  );
};

const Stops: React.FC<{ title: string; stops: Stop[]; count: (id: string) => number; none: number; onChange: (s: Stop[]) => void; action?: React.ReactNode }> = ({ title, stops, count, none, onChange, action }) => {
  const set = (i: number, k: keyof Stop, v: string) => onChange(stops.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
  const perBus = [...new Set(stops.map((s) => s.bus.trim()).filter(Boolean))].map((b) => `${b}: ${stops.filter((s) => s.bus.trim() === b).reduce((n, s) => n + (s.id ? count(s.id) : 0), 0)}`);
  return (
    <Card title={title} action={action}>
      {stops.length === 0 && <p className="mb-3 text-sm text-slate-400">No stops yet.</p>}
      <ul className="space-y-3">
        {stops.map((s, i) => (
          <li key={s.id || `new${i}`} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2 rounded-lg border border-white/10 p-3 md:grid-cols-[2fr_1.3fr_1fr_auto_auto] md:border-0 md:p-0">
            <input className={cx(input, 'col-span-3 md:col-span-1')} aria-label={`Stop ${i + 1} name`} placeholder="Stop, e.g. Uppal X Roads" maxLength={80} value={s.name} onChange={(e) => set(i, 'name', e.target.value)} />
            <input className={input} aria-label={`Stop ${i + 1} time`} placeholder={`Time, e.g. ${title.startsWith('Morning') ? '7:40 AM' : '6:15 PM'}`} maxLength={60} value={s.time} onChange={(e) => set(i, 'time', e.target.value)} />
            <input className={input} aria-label={`Stop ${i + 1} bus number`} placeholder="Bus no. (later)" maxLength={40} value={s.bus} onChange={(e) => set(i, 'bus', e.target.value)} />
            <button type="button" aria-label={`Remove stop ${s.name || i + 1}`} className="flex h-10 w-10 items-center justify-center text-slate-500 hover:text-rose-300 md:order-last" onClick={() => onChange(stops.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
            <span className="col-span-3 whitespace-nowrap text-xs text-slate-400 md:col-span-1">{s.id ? `${count(s.id)} ${count(s.id) === 1 ? 'person' : 'people'}` : 'New'}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Btn size="sm" onClick={() => onChange([...stops, { id: '', name: '', time: '', bus: '' }])}><Plus className="h-3.5 w-3.5" /> Add stop</Btn>
        <span className="text-xs text-slate-500">{none} not using the bus{perBus.length > 0 && ` · People per bus: ${perBus.join(' · ')}`}</span>
      </div>
    </Card>
  );
};

const TeamRow: React.FC<{ x: Row; c: Config; blocked: boolean; send: () => Promise<void> }> = ({ x, c, blocked, send }) => {
  const [busy, setBusy] = useState(false);
  const at = (stops: Stop[], id: string) => {
    if (id === NONE) return 'own transport';
    const s = stops.find((y) => y.id === id);
    return s ? `${s.name}${s.bus ? ` (${s.bus})` : ''}` : 'STOP REMOVED';
  };
  return (
    <li className="space-y-2 py-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-white">{x.team_name || x.leader}</span><span className="font-mono text-xs text-slate-500">{x.ref}</span>
        {!live(x) ? <Badge tone="rose">Registration cancelled</Badge> : x.reg_status !== 'confirmed' && <Badge tone="amber">Fee not approved yet</Badge>}
        {x.sent_at && (x.changed ? <Badge tone="amber">Changed since the email</Badge> : <Badge tone="emerald">Emailed {when(x.sent_at)}</Badge>)}
        {x.reg_status === 'confirmed' && rides(x) && <Btn size="sm" className="ml-auto" disabled={blocked} busy={busy} onClick={async () => { if (!window.confirm(`Email the bus details to ${x.leader} (${x.email})?`)) return; setBusy(true); await send(); setBusy(false); }}><Mail className="h-3.5 w-3.5" /> {x.sent_at ? 'Send again' : 'Send'}</Btn>}
      </div>
      <ul className="space-y-1 text-xs text-slate-300">
        {x.people.map((p) => <li key={p.id}><b className="text-white">{p.name}</b> <span className="text-slate-500">{p.phone}</span> · Morning: {at(c.morning, p.am)} · Evening: {at(c.evening, p.pm)}</li>)}
      </ul>
    </li>
  );
};
