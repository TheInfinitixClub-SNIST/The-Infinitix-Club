// College bus, on the dashboard: the team leader picks a morning and an evening stop for each person; bus numbers appear once organisers add them.
import React, { useEffect, useState } from 'react';
import { Bus, Loader2 } from 'lucide-react';
import { ErrorBox } from './Register.tsx';
import { api, useApi, useTabState, clearTabState } from '../lib/hk.ts';

type Stop = { id: string; name: string; time: string; bus: string };
type Picks = Record<string, { am: string; pm: string }>;
const NONE = 'none';
const select = 'w-full border-2 border-[#3d2f85] bg-[#0c0a1f] px-3 py-3 text-base text-white focus:border-[#9b6cff] focus:outline-none';
const muted = 'text-[#bdb8e0]';

export const BusCard: React.FC<{ card: string; regRef: string }> = ({ card, regRef }) => {
  const d = useApi('/student/bus');
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (d.data && window.location.hash === '#bus') document.getElementById('bus')?.scrollIntoView(); }, [!!d.data]);
  if (!d.data || (!d.data.open && !d.data.people)) return null; // nothing to choose yet
  const { open, asMember, people, note, morning, evening } = d.data;
  const form = open && !asMember && (!people || editing);
  const shown = (stops: Stop[], id: string) => {
    if (id === NONE) return <span className={muted}>Not using the college bus</span>;
    const s = stops.find((x) => x.id === id);
    if (!s) return <span className="text-amber-200">This stop was removed. Please choose again.</span>;
    return <><b className="text-white">{s.name}</b>{s.time && ` · ${s.time}`}<span className="block text-[#5ff0e6]">{s.bus ? `Bus: ${s.bus}` : 'Bus number coming soon'}</span></>;
  };
  return (
    <section id="bus" className={card} aria-labelledby="bus-h">
      <h2 id="bus-h" className="flex items-center gap-2 text-xl"><Bus className="h-5 w-5 text-[#5ff0e6]" /> College bus</h2>
      {form ? <Form key={String(!!people)} data={d.data} regRef={regRef} onCancel={people ? () => setEditing(false) : undefined} onSaved={() => { setEditing(false); d.reload(); }} /> : people ? (
        <>
          <p className={`mt-1 text-sm ${muted}`}>The same stops apply on both days. We'll email the team leader the final bus details before the event.</p>
          <ul className="mt-4 space-y-3">
            {people.map((p: any) => (
              <li key={p.id} className="border-2 border-[#2b2160] p-3.5 text-sm">
                <p className="font-semibold text-white">{p.name}</p>
                <dl className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div><dt className="text-xs text-[#a49fcf]">Morning, to college</dt><dd className="mt-0.5">{shown(morning, p.am)}</dd></div>
                  <div><dt className="text-xs text-[#a49fcf]">Evening, going home</dt><dd className="mt-0.5">{shown(evening, p.pm)}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
          {note && <p className="mt-4 whitespace-pre-line text-sm text-[#d6d1f5]">{note}</p>}
          {open && !asMember && <button onClick={() => setEditing(true)} className="px-ghost mt-5 min-h-11 px-5 text-sm font-semibold">Change stops</button>}
        </>
      ) : <p className={`mt-1 text-sm ${muted}`}>Your team leader can choose the bus stops for the team.</p>}
    </section>
  );
};

const Form: React.FC<{ data: any; regRef: string; onSaved: () => void; onCancel?: () => void }> = ({ data, regRef, onSaved, onCancel }) => {
  const { members, morning, evening } = data as { members: { id: string; name: string }[]; morning: Stop[]; evening: Stop[] };
  const key = `bus:${regRef}`;
  const [picks, setPicks] = useTabState<Picks>(key, () => Object.fromEntries((data.people || []).map((p: any) => [p.id, { am: p.am, pm: p.pm }])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const known = (stops: Stop[], id?: string) => (id === NONE || stops.some((s) => s.id === id) ? id! : '');
  const of = (id: string) => ({ am: known(morning, picks[id]?.am), pm: known(evening, picks[id]?.pm) });
  const set = (id: string, change: Partial<Picks[string]>) => {
    const next = { ...of(id), ...change };
    // Most people go home to the stop they came from, so suggest it.
    if (change.am && !next.pm) next.pm = change.am === NONE ? NONE : evening.find((e) => e.name === morning.find((m) => m.id === change.am)?.name)?.id || '';
    setPicks({ ...picks, [id]: next });
  };
  const first = of(members[0].id);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    const missing = members.find((m) => !of(m.id).am || !of(m.id).pm);
    if (missing) return setErr(`Choose the morning and evening stop for ${missing.name}.`);
    setBusy(true);
    try {
      await api('/student/bus', { method: 'POST', body: { people: members.map((m) => ({ id: m.id, ...of(m.id) })) } });
      clearTabState(key);
      onSaved();
    } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  const pick = (m: { id: string; name: string }, k: 'am' | 'pm', title: string, stops: Stop[]) => (
    <label className="block">
      <span className="mb-1.5 block text-sm text-[#d6d1f5]">{title}</span>
      <select className={select} value={of(m.id)[k]} onChange={(e) => set(m.id, { [k]: e.target.value })} aria-label={`${title}, ${m.name}`}>
        <option value="">Choose a stop…</option>
        {stops.map((s) => <option key={s.id} value={s.id}>{s.name}{s.time && ` · ${s.time}`}</option>)}
        <option value={NONE}>Not using the college bus</option>
      </select>
    </label>
  );
  return (
    <form onSubmit={save} className="mt-1">
      <p className={`text-sm ${muted}`}>Choose the nearest stop for each person. The same stops apply on both days. Staying in our hostel? Choose the stop for the days you travel.</p>
      <div className="mt-5 space-y-4">
        {members.map((m, i) => (
          <fieldset key={m.id} className="min-w-0 border-2 border-[#2b2160] p-4">
            <legend className="px-2 text-sm text-[#b57bff]">{m.name}</legend>
            <div className="grid gap-4 sm:grid-cols-2">{pick(m, 'am', 'Morning, to college', morning)}{pick(m, 'pm', 'Evening, going home', evening)}</div>
            {i === 0 && members.length > 1 && first.am && first.pm && (
              <button type="button" onClick={() => setPicks(Object.fromEntries(members.map((x) => [x.id, first])))} className="mt-3 min-h-11 text-sm text-[#5ff0e6] underline">Use these stops for the whole team</button>
            )}
          </fieldset>
        ))}
      </div>
      {err && <div className="mt-4"><ErrorBox>{err}</ErrorBox></div>}
      <div className="mt-5 flex flex-col gap-3 sm:flex-row-reverse">
        <button disabled={busy} className="px-btn inline-flex flex-1 items-center justify-center gap-2 px-6 py-3 font-semibold disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save bus stops</button>
        {onCancel && <button type="button" onClick={() => { clearTabState(key); onCancel(); }} className="px-ghost px-6 py-3 font-semibold">Back</button>}
      </div>
    </form>
  );
};
