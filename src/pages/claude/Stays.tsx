// Accommodation bookings: who needs a bed, their payment, and (on the event day) the email with the hostel's location.
import React, { useMemo, useState } from 'react';
import { Download, Mail, Receipt } from 'lucide-react';
import { api, useApi, inr, when } from '../../lib/hk.ts';
import { Card, Btn, Badge, PayBadge, Empty, Skeleton, ErrorLine, input, Field, useToast, cx, FLAG_LABEL, downloadUrl } from './ui.tsx';

type Person = { id: string; name: string; phone: string; gender: 'male' | 'female'; food: 'veg' | 'non_veg' };
type Stay = {
  registration_id: string; ref: string; team_name: string | null; leader: string; email: string; phone: string; college: string; reg_status: string; fee_status: string;
  room: 'ac' | 'non_ac'; nights: string[]; people: Person[]; note: string | null; pay_status: string; due: number; claimed_amount: number | null; utr: string | null;
  file_id: string | null; pay_flags: string[]; pay_reason: string | null; allotment: string | null; allotted_at: string | null;
};
const night = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const live = (x: Stay) => x.reg_status !== 'cancelled';
/** Paid (or nothing to pay), so the hostel email may go out. */
const cleared = (x: Stay) => live(x) && (x.pay_status === 'approved' || x.due === 0);
const FILTERS: [string, string, (x: Stay) => boolean][] = [
  ['all', 'All', () => true],
  ['verify', 'Payment to check', (x) => x.pay_status === 'pending'],
  ['unpaid', 'Not paid', (x) => live(x) && x.due > 0 && ['not_paid', 'rejected'].includes(x.pay_status)],
  ['send', 'Hostel email to send', (x) => cleared(x) && !x.allotted_at],
  ['sent', 'Hostel email sent', (x) => !!x.allotted_at],
];

export const Stays: React.FC<{ demo: string; perms: string[] }> = ({ demo, perms }) => {
  const d = useApi(`/admin/stays?demo=${demo}`, [demo]);
  const toast = useToast();
  const [filter, setFilter] = useState('all');
  const [find, setFind] = useState('');
  const [progress, setProgress] = useState('');
  const rows: Stay[] = d.data?.rows || [];
  const beds = useMemo(() => {
    const people = rows.filter(live).flatMap((x) => x.people.map((p) => ({ ...p, room: x.room, nights: x.nights })));
    const n = (f: (p: (typeof people)[number]) => boolean) => people.filter(f).length;
    return { total: people.length, male: n((p) => p.gender === 'male'), female: n((p) => p.gender === 'female'), ac: n((p) => p.room === 'ac'), nonAc: n((p) => p.room === 'non_ac'), veg: n((p) => p.food === 'veg'), nonVeg: n((p) => p.food === 'non_veg'),
      nights: (d.data?.nights || []).map((x: string) => ({ x, male: n((p) => p.gender === 'male' && p.nights.includes(x)), female: n((p) => p.gender === 'female' && p.nights.includes(x)) })) };
  }, [d.data]);

  if (d.loading && !d.data) return <Skeleton rows={8} />;
  if (d.error) return <ErrorLine error={d.error} retry={d.reload} />;
  const toSend = rows.filter(FILTERS[3][2]);
  const match = FILTERS.find(([k]) => k === filter)![2];
  const shown = rows.filter(match).filter((x) => !find || `${x.ref} ${x.team_name} ${x.leader} ${x.college} ${x.people.map((p) => p.name).join(' ')}`.toLowerCase().includes(find.toLowerCase()));

  const sendAll = async () => {
    if (!window.confirm(`Email the hostel details to ${toSend.length} team leader${toSend.length === 1 ? '' : 's'} now?`)) return;
    let ok = 0;
    for (const [i, x] of toSend.entries()) {
      setProgress(`Sending ${i + 1} of ${toSend.length}…`);
      try { await api(`/admin/stays/${x.registration_id}/allot`, { method: 'POST', body: { send: true } }); ok++; } catch (e: any) { toast(`${x.ref}: ${e.message}`, 'err'); break; }
    }
    setProgress('');
    toast(`Hostel details sent to ${ok} of ${toSend.length}`, ok === toSend.length ? undefined : 'err');
    d.reload();
  };

  return (
    <div className="space-y-5">
      {!d.data.acPrice && !d.data.nonAcPrice && <p className="rounded-lg border border-amber-300/30 bg-amber-400/10 p-3 text-sm text-amber-100">No prices set yet, so students can book but can't pay. A Super Admin can set them in Settings → Accommodation.</p>}
      <Card title={`${beds.total} ${beds.total === 1 ? 'person' : 'people'} staying`} action={perms.includes('export') && <Btn size="sm" onClick={() => downloadUrl(`/api/admin/export/Accommodation.csv?demo=${demo}`)}><Download className="h-3.5 w-3.5" /> Export</Btn>}>
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          {([['Male / Female', beds.male, beds.female], ['AC / Non-AC', beds.ac, beds.nonAc], ['Veg / Non-veg', beds.veg, beds.nonVeg]] as const).map(([label, a, b]) => (
            <div key={label} className="rounded-lg border border-white/10 p-3"><div className="text-xs text-slate-400">{label}</div><div className="mt-1 text-xl font-semibold tabular-nums text-white">{a} <span className="text-slate-500">/</span> {b}</div></div>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-400">Beds per night (boys / girls): {beds.nights.map((n: any) => `${night(n.x)}: ${n.male} / ${n.female}`).join(' · ')}</p>
      </Card>

      <Hostels boys={d.data.boys} girls={d.data.girls} onSaved={d.reload}
        action={<Btn size="sm" variant="primary" disabled={!toSend.length || !!progress} busy={!!progress} onClick={sendAll}><Mail className="h-3.5 w-3.5" /> {progress || `Email ${toSend.length} team${toSend.length === 1 ? '' : 's'}`}</Btn>} />

      <Card title={`Bookings · ${rows.length}`}>
        <input className={cx(input, 'mb-3 sm:max-w-xs')} aria-label="Find team or name" placeholder="Find team or name…" value={find} onChange={(e) => setFind(e.target.value)} />
        <div className="mb-4 flex flex-wrap gap-2">
          {FILTERS.map(([k, label, f]) => (
            <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k} className={cx('rounded-full border px-3 py-1 text-xs max-sm:min-h-11', filter === k ? 'border-cyan-400/60 bg-cyan-400/10 text-white' : 'border-white/10 text-slate-400 hover:text-slate-200')}>
              {label} <span className="tabular-nums text-slate-500">{rows.filter(f).length}</span>
            </button>
          ))}
        </div>
        {shown.length === 0 ? <Empty title={rows.length ? 'Nothing here' : 'No bookings yet'} text={rows.length ? 'Try another filter.' : 'They appear here when teams book on the Accommodation page.'} />
          : <ul className="divide-y divide-white/[0.06]">{shown.map((x) => <Row key={x.registration_id} x={x} canDecide={perms.includes('pay.decide')} reload={d.reload} />)}</ul>}
      </Card>
    </div>
  );
};

const Hostels: React.FC<{ boys: string; girls: string; action: React.ReactNode; onSaved: () => void }> = ({ boys, girls, action, onSaved }) => {
  const toast = useToast();
  const [b, setB] = useState(boys || '');
  const [g, setG] = useState(girls || '');
  const [busy, setBusy] = useState(false);
  const dirty = b !== (boys || '') || g !== (girls || '');
  const save = async () => {
    setBusy(true);
    try { await api('/admin/stays/hostels', { method: 'PUT', body: { boys: b, girls: g } }); toast('Hostel details saved. Nothing has been emailed yet.'); onSaved(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const hint = 'Hostel name, address, Google Maps link, contact number';
  return (
    <Card title="Hostel details (sent on the event day)" action={dirty ? undefined : action}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Boys hostel"><textarea className={input} rows={4} maxLength={600} placeholder={hint} value={b} onChange={(e) => setB(e.target.value)} /></Field>
        <Field label="Girls hostel"><textarea className={input} rows={4} maxLength={600} placeholder={hint} value={g} onChange={(e) => setG(e.target.value)} /></Field>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Btn size="sm" variant="primary" disabled={!dirty} busy={busy} onClick={save}>Save hostel details</Btn>
        <span className="text-xs text-slate-500">Students can't see these until you send the email. Each team gets only the hostels its members need.</span>
      </div>
    </Card>
  );
};

const Row: React.FC<{ x: Stay; canDecide: boolean; reload: () => void }> = ({ x, canDecide, reload }) => {
  const toast = useToast();
  const [room, setRoom] = useState(x.allotment || '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState('');
  const run = async (key: string, path: string, body: unknown, done: (out: any) => string) => {
    setBusy(key);
    try { toast(done(await api(`/admin/stays/${x.registration_id}/${path}`, { method: 'POST', body }))); reload(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  };
  return (
    <li className="space-y-3 py-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-white">{x.team_name || x.leader}</span><span className="font-mono text-xs text-slate-500">{x.ref}</span>
        {!live(x) && <Badge tone="rose">Registration cancelled</Badge>}
        {x.due > 0 ? <span className="flex items-center gap-1 text-xs text-slate-400">{inr(x.due)} <PayBadge s={x.pay_status} /></span> : <Badge>No charge set</Badge>}
        {x.allotted_at && <Badge tone="emerald">Hostel email sent {when(x.allotted_at)}</Badge>}
        <span className="ml-auto flex items-center gap-1 text-[11px] text-slate-500">Team fee <PayBadge s={x.fee_status} /></span>
      </div>
      <div className="text-xs text-slate-400">{x.leader} · {x.phone} · {x.college}</div>
      <div className="flex flex-wrap gap-2">
        <Badge tone="sky">{x.room === 'ac' ? 'AC' : 'Non-AC'}</Badge>
        <Badge tone="sky">{x.nights.length} night{x.nights.length === 1 ? '' : 's'}: {x.nights.map(night).join(', ')}</Badge>
        {x.people.map((p) => <Badge key={p.id}>{p.name} · {p.gender === 'male' ? 'Male' : 'Female'} · {p.food === 'veg' ? 'Veg' : 'Non-veg'}</Badge>)}
      </div>
      {x.note && <p className="text-xs text-amber-200">Note: {x.note}</p>}

      {x.pay_status === 'pending' && (
        <div className="space-y-2 rounded-lg border border-white/10 p-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
            <span>Says they paid <b className={x.claimed_amount === x.due ? 'text-white' : 'text-rose-300'}>{inr(x.claimed_amount)}</b></span>
            <span>UTR <span className="font-mono text-white">{x.utr}</span></span>
            {canDecide && x.file_id && <a className="inline-flex items-center gap-1 text-cyan-300 hover:underline" href={`/api/files/${x.file_id}`} target="_blank" rel="noreferrer"><Receipt className="h-3.5 w-3.5" /> Open receipt</a>}
            {x.pay_flags.map((f) => <Badge key={f} tone="rose">{FLAG_LABEL[f] || f}</Badge>)}
          </div>
          {canDecide ? (
            <div className="flex flex-wrap gap-2">
              <Btn size="sm" variant="success" busy={busy === 'approve'} onClick={() => window.confirm(`Is ${inr(x.claimed_amount)} from ${x.ref} in the bank account?`) && run('approve', 'payment', { decision: 'approve' }, () => 'Accommodation payment approved')}>Approve payment</Btn>
              <input className={cx(input, 'min-w-0 flex-1 basis-48 py-1.5 text-xs')} placeholder="Reason, if you reject it" value={reason} onChange={(e) => setReason(e.target.value)} />
              <Btn size="sm" variant="danger" disabled={!reason.trim()} busy={busy === 'reject'} onClick={() => run('reject', 'payment', { decision: 'reject', reason }, (o) => `Rejected · email ${o.email}`)}>Reject</Btn>
            </div>
          ) : <p className="text-xs text-slate-500">Waiting for a payment admin.</p>}
        </div>
      )}
      {cleared(x) && (
        <div className="flex flex-wrap gap-2">
          <input className={cx(input, 'min-w-0 flex-1 basis-48 py-1.5 text-xs')} maxLength={300} placeholder="Room details for this team (optional), e.g. Boys: 204, Girls: 112" value={room} onChange={(e) => setRoom(e.target.value)} />
          <Btn size="sm" busy={busy === 'save'} disabled={room === (x.allotment || '')} onClick={() => run('save', 'allot', { allotment: room }, () => 'Room details saved')}>Save</Btn>
          <Btn size="sm" busy={busy === 'send'} onClick={() => window.confirm(`Email the hostel details to ${x.leader} (${x.email})?`) && run('send', 'allot', { allotment: room, send: true }, (o) => `Hostel details · email ${o.email}`)}><Mail className="h-3.5 w-3.5" /> {x.allotted_at ? 'Send again' : 'Send hostel email'}</Btn>
        </div>
      )}
    </li>
  );
};
