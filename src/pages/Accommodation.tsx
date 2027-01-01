// Accommodation: who stays, male/female, food, AC / non-AC, nights, then payment. Hostel details arrive by email on the event day.
import React, { useEffect, useState } from 'react';
import { Bus, MapPin, UtensilsCrossed, Users, MailCheck, Loader2, Check, Clock, BedDouble } from 'lucide-react';
import { Shell, ErrorBox, GoogleButton, PayStep } from './Register.tsx';
import { EVENT } from '../data/event.ts';
import { RegisterCta, RegisterNote } from '../components/Register.tsx';
import { api, useApi, useSettings, useTabState, clearTabState, signInUrl, AUTH_ERRORS, inr } from '../lib/hk.ts';

const card = 'px p-5 sm:p-7';
const muted = 'text-[#bdb8e0]';
const FACTS = [
  { icon: MapPin, title: 'Who can stay', text: 'Students travelling 30 km or more to reach SNIST.' },
  { icon: Users, title: 'Separate hostels', text: 'Boys and girls stay in different hostels, even if they are in the same team.' },
  { icon: BedDouble, title: 'Separate from your team fee', text: 'The stay has its own price, per person and per night. It depends on the room (AC or non-AC) and the hostel (boys or girls). You see the total before you pay.' },
  { icon: UtensilsCrossed, title: 'Food', text: 'Dinner and breakfast are included. Tell us if you eat veg or non-veg.' },
  { icon: MailCheck, title: 'Hostel details', text: 'Your hostel and its location are shared on the day of the event, by email to the team leader and on this page. Check your Spam folder too.' },
  { icon: Bus, title: 'Using the college bus too?', text: 'Choose your bus stops on your dashboard, for the days you travel from home. A hostel booking does not include a bus.' },
];
const ROOM: Record<string, string> = { ac: 'AC', non_ac: 'Non-AC' };
const GENDER: Record<string, string> = { male: 'Male', female: 'Female' };
const FOOD: Record<string, string> = { veg: 'Veg', non_veg: 'Non-veg' };
const night = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

type Person = { id: string; name: string; gender: string; food: string };

/** A row of choices: radio buttons underneath, so keyboards and screen readers work. */
const Choice: React.FC<{ name: string; legend: string; hideLegend?: boolean; options: Record<string, React.ReactNode>; value: string; onChange: (v: string) => void }> = ({ name, legend, hideLegend, options, value, onChange }) => (
  <fieldset>
    <legend className={hideLegend ? 'sr-only' : 'mb-1.5 text-sm text-[#d6d1f5]'}>{legend}</legend>
    <div className="grid auto-cols-fr grid-flow-col gap-2">
      {Object.entries(options).map(([k, text]) => (
        <label key={k} className={`cursor-pointer border-2 px-3 py-2.5 text-center text-sm font-semibold transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-[#5ff0e6] ${value === k ? 'border-[#b57bff] bg-[#3a2477] text-white' : 'border-[#3d2f85] bg-[#0c0a1f] text-[#bdb8e0] hover:border-[#6b4fd0]'}`}>
          <input type="radio" className="sr-only" name={name} checked={value === k} onChange={() => onChange(k)} />{text}
        </label>
      ))}
    </div>
  </fieldset>
);

const BookingForm: React.FC<{ data: any; onSaved: () => void; onCancel?: () => void }> = ({ data, onSaved, onCancel }) => {
  const { offer, members, stay } = data;
  const kept = `stay:${data.registration.ref}:`; // choices survive a refresh until they are saved
  const [people, setPeople] = useTabState<Record<string, { gender: string; food: string }>>(`${kept}people`, () => Object.fromEntries((stay?.people || []).map((p: Person) => [p.id, { gender: p.gender, food: p.food }])));
  const [room, setRoom] = useTabState<string>(`${kept}room`, () => stay?.room || '');
  const [nights, setNights] = useTabState<string[]>(`${kept}nights`, () => stay?.nights || []);
  const [note, setNote] = useTabState<string>(`${kept}note`, () => stay?.note || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const staying = Object.keys(people).length;
  // The boys' and girls' hostels can have different prices. Same sum as amountOf() on the server, which decides.
  const rates: Record<string, number[]> = { ac: [offer.acPrice, offer.girlsAcPrice ?? offer.acPrice], non_ac: [offer.nonAcPrice, offer.girlsNonAcPrice ?? offer.nonAcPrice] };
  const [boys, girls] = rates[room] || [0, 0];
  const each = Object.values(people).map((p) => (p.gender === 'female' ? girls : boys));
  const priced = boys > 0 && !each.includes(0);
  const unsure = boys !== girls && Object.values(people).some((p) => !p.gender);
  const roomText = (label: string, [b, g]: number[]) => <>{label}{b > 0 && <span className="block text-xs font-normal text-[#bdb8e0]">{b === g ? inr(b) : <><span className="block">Boys {inr(b)}</span><span className="block">Girls {inr(g)}</span></>} per person, per night</span>}</>;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!staying) return setErr('Tick at least one person who is staying.');
    const unfinished = members.find((m: any) => people[m.id] && (!people[m.id].gender || !people[m.id].food));
    if (unfinished) return setErr(`Choose male or female, and the food preference, for ${unfinished.name}.`);
    if (!room) return setErr('Choose AC or non-AC.');
    if (!nights.length) return setErr('Choose at least one night.');
    setBusy(true);
    try {
      await api('/student/stay', { method: 'POST', body: { room, nights, note, people: Object.entries(people).map(([id, p]) => ({ id, ...p })) } });
      clearTabState(kept);
      onSaved();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={save} className={`${card} space-y-7`}>
      <h2 className="text-xl font-semibold">{stay ? 'Change your booking' : 'Book your stay'}</h2>

      <section>
        <h3 className="font-semibold">1. Who is staying?</h3>
        <ul className="mt-3 space-y-3">
          {members.map((m: any) => {
            const p = people[m.id];
            return (
              <li key={m.id} className={`border-2 p-4 ${p ? 'border-[#5b45b8]' : 'border-[#2b2160]'}`}>
                <label className="flex cursor-pointer items-center gap-3 font-semibold">
                  <input type="checkbox" className="h-5 w-5 accent-[#8b4dff]" checked={!!p} onChange={() => { const { [m.id]: _, ...rest } = people; setPeople(p ? rest : { ...people, [m.id]: { gender: '', food: '' } }); }} />
                  {m.name}
                </label>
                {p && (
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <Choice name={`g-${m.id}`} legend="Male / Female" options={GENDER} value={p.gender} onChange={(gender) => setPeople({ ...people, [m.id]: { ...p, gender } })} />
                    <Choice name={`f-${m.id}`} legend="Food preference" options={FOOD} value={p.food} onChange={(food) => setPeople({ ...people, [m.id]: { ...p, food } })} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h3 className="mb-3 font-semibold">2. Room type</h3>
        <Choice name="room" legend="Room type" hideLegend options={{ ac: roomText('AC', rates.ac), non_ac: roomText('Non-AC', rates.non_ac) }} value={room} onChange={setRoom} />
      </section>

      <section>
        <h3 className="font-semibold">3. Which nights? {nights.length > 0 && <span className={`text-sm font-normal ${muted}`}>({plural(nights.length, 'night')})</span>}</h3>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {offer.nights.map((n: string, i: number) => (
            <label key={n} className={`flex cursor-pointer items-center gap-3 border-2 px-3 py-2.5 ${nights.includes(n) ? 'border-[#b57bff] bg-[#3a2477]' : 'border-[#3d2f85] bg-[#0c0a1f]'}`}>
              <input type="checkbox" className="h-5 w-5 accent-[#8b4dff]" checked={nights.includes(n)} onChange={() => setNights(nights.includes(n) ? nights.filter((x) => x !== n) : [...nights, n])} />
              <span><span className="block text-sm font-semibold">{night(n)}</span><span className="block text-xs text-[#bdb8e0]">{['Night before Day 1', 'Between Day 1 and Day 2', 'After the event'][i]}</span></span>
            </label>
          ))}
        </div>
      </section>

      <label className="block">
        <span className="font-semibold">4. Anything else? <span className={`text-sm font-normal ${muted}`}>(optional)</span></span>
        <textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Food allergies, medical needs, late arrival…"
          className="mt-2 w-full border-2 border-[#3d2f85] bg-[#0c0a1f] px-3.5 py-3 text-base placeholder:text-[#6f69a0] focus:border-[#9b6cff] focus:outline-none" />
      </label>

      <div className="flex items-center justify-between gap-4 border-2 border-[#2b2160] px-4 py-3" aria-live="polite">
        <span className={`text-sm ${muted}`}>{staying && nights.length ? `${staying} ${staying === 1 ? 'person' : 'people'} × ${plural(nights.length, 'night')}` : 'Total'}</span>
        <span className="text-right font-extrabold">{room && priced && !unsure ? <span className="text-xl tabular-nums">{inr(each.reduce((a, b) => a + b, 0) * nights.length)}</span>
          : <span className="text-sm font-semibold text-amber-200">{!room ? 'Choose a room type' : priced ? 'Choose male or female for everyone' : 'Charges will be announced soon'}</span>}</span>
      </div>
      {err && <ErrorBox>{err}</ErrorBox>}
      <div className="flex flex-col gap-3 sm:flex-row-reverse">
        <button disabled={busy} className="px-btn inline-flex flex-1 items-center justify-center gap-2 px-6 py-3 font-semibold disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />} {priced ? 'Save and continue to payment' : 'Save my booking'}</button>
        {onCancel && <button type="button" onClick={() => { clearTabState(kept); onCancel(); }} className="px-ghost px-6 py-3 font-semibold">Back</button>}
      </div>
    </form>
  );
};

const Status: React.FC<{ stay: any }> = ({ stay }) => {
  const [Icon, tone, text] = stay.hostel ? [BedDouble, 'text-emerald-300', 'Your hostel is ready']
    : stay.pay_status === 'approved' ? [Check, 'text-emerald-300', 'Booked and paid. Hostel details will be shared on the day of the event.']
      : stay.pay_status === 'pending' ? [Clock, 'text-amber-200', 'Payment sent. An organiser is checking it.']
        : stay.amount > 0 ? [Clock, 'text-amber-200', 'Saved. Pay below to confirm your place.']
          : [Check, 'text-emerald-300', "Saved. Charges haven't been announced yet, so please come back here later to pay."];
  return <p className={`mt-3 flex items-start gap-2 text-sm font-semibold ${tone as string}`}>{React.createElement(Icon as React.ElementType, { className: 'mt-0.5 h-4 w-4 shrink-0' })}<span>{text as string}</span></p>;
};

const Booking: React.FC<{ data: any; settings: any; reload: () => void }> = ({ data, settings, reload }) => {
  const { stay, offer, registration: reg, asMember } = data;
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState('');
  const open = !asMember && ['submitted', 'confirmed'].includes(reg.status);
  if (!open && !stay) return <div className={card}><p className={muted}>{asMember ? "Your team leader can book the team's stay from this page." : 'You can book a stay once your team is registered and off the waiting list.'}</p></div>;
  if (!stay || editing) {
    if (!offer.open) return <div className={card}><h2 className="text-xl font-semibold">Bookings are closed</h2><p className={`mt-2 text-sm ${muted}`}>Need help? Email us and we'll do our best.</p></div>;
    return <BookingForm data={data} onSaved={() => { setEditing(false); reload(); }} onCancel={editing ? () => setEditing(false) : undefined} />;
  }
  const canEdit = open && offer.open && !stay.hostel && ['not_paid', 'rejected'].includes(stay.pay_status);
  const cancel = async () => {
    if (!window.confirm('Cancel your accommodation booking? Your team registration is not affected.')) return;
    try { await api('/student/stay', { method: 'DELETE' }); reload(); } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="space-y-6">
      <section className={card}>
        <h2 className="text-xl font-semibold">Your booking <span className={`text-sm font-normal ${muted}`}>· {reg.ref}</span></h2>
        <Status stay={stay} />
        {stay.hostel && (
          <div className="mt-4 space-y-3 border-2 border-emerald-400/40 p-4 text-sm">
            {([['male', 'Boys hostel', stay.hostel.boys], ['female', 'Girls hostel', stay.hostel.girls]] as const).filter(([g]) => stay.people.some((p: Person) => p.gender === g)).map(([g, title, details]) => (
              <div key={g}>
                <div className="font-semibold">{title}: {stay.people.filter((p: Person) => p.gender === g).map((p: Person) => p.name).join(', ')}</div>
                <p className="mt-0.5 whitespace-pre-line break-words text-[#d6d1f5]">{details.split(/(https?:\/\/\S+)/).map((t: string, i: number) => (i % 2 ? <a key={i} href={t} target="_blank" rel="noreferrer" className="text-[#5ff0e6] underline">{t}</a> : t))}</p>
              </div>
            ))}
            {stay.hostel.room && <div><b>Room details:</b> {stay.hostel.room}</div>}
          </div>
        )}
        <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-[#8f89bf]">Room</dt><dd>{ROOM[stay.room]}</dd>
          <dt className="text-[#8f89bf]">Nights</dt><dd>{plural(stay.nights.length, 'night')}: {stay.nights.map(night).join(' · ')}</dd>
          <dt className="text-[#8f89bf]">Staying</dt><dd><ul>{stay.people.map((p: Person) => <li key={p.id}>{p.name} <span className={muted}>· {GENDER[p.gender]} · {FOOD[p.food]}</span></li>)}</ul></dd>
          {stay.amount > 0 && <><dt className="text-[#8f89bf]">Total</dt><dd className="font-bold">{inr(stay.amount)}</dd></>}
          {stay.note && <><dt className="text-[#8f89bf]">Note</dt><dd>{stay.note}</dd></>}
        </dl>
        {err && <div className="mt-4"><ErrorBox>{err}</ErrorBox></div>}
        {canEdit && (
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <button onClick={() => setEditing(true)} className="px-ghost px-5 py-2.5 text-sm font-semibold">Change booking</button>
            <button onClick={cancel} className="min-h-11 px-2 text-sm text-[#a49fcf] underline hover:text-rose-300">Cancel booking</button>
          </div>
        )}
      </section>
      {open && stay.amount > 0 && ['not_paid', 'rejected'].includes(stay.pay_status) && !stay.hostel && (
        <PayStep key={stay.amount} s={settings} reg={{ ref: reg.ref, fee_expected: stay.amount }} endpoint="/student/stay/payment" title="accommodation"
          lastPayment={stay.pay_status === 'rejected' ? { status: 'rejected', reason: stay.pay_reason } : null} onDone={() => { reload(); window.scrollTo(0, 0); }} />
      )}
    </div>
  );
};

export const Accommodation: React.FC = () => {
  const auth = useApi('/auth/me');
  const user = auth.data?.user;
  const settings = useSettings();
  const stay = useApi(user ? '/student/stay' : null, [user?.id]);
  const expired = stay.error?.status === 401; // signed out since this page opened
  const email = settings.data?.contactEmail || EVENT.contactEmail;
  const authError = expired ? 'expired' : new URLSearchParams(window.location.search).get('auth_error');
  const failed = auth.error || settings.error || (expired ? null : stay.error);
  useEffect(() => { document.title = `Accommodation — ${EVENT.name} ${EVENT.edition}`; }, []);

  let body: React.ReactNode;
  if (failed) body = <ErrorBox>{(failed as Error).message} <button className="ml-1 underline" onClick={() => { auth.reload(); settings.reload(); stay.reload(); }}>Retry</button></ErrorBox>;
  else if ((auth.loading && !auth.data) || (settings.loading && !settings.data) || (user && !stay.data && !expired)) body = <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[#b57bff]" aria-label="Loading" /></div>;
  else if (!user || expired) {
    body = (
      <section className={`${card} text-center`}>
        <h2 className="text-xl font-semibold">Book your stay</h2>
        <p className={`mt-2 text-sm ${muted}`}>Sign in with the Google account you registered your team with.</p>
        {authError && <div className="mt-4 text-left"><ErrorBox>{AUTH_ERRORS[authError] || 'Sign-in failed.'}</ErrorBox></div>}
        <div className="mx-auto mt-5 max-w-sm"><GoogleButton href={signInUrl('/hackathon/accommodation')} /></div>
      </section>
    );
  } else if (!stay.data.registration) {
    body = (
      <section className={`${card} text-center`}>
        <h2 className="text-xl font-semibold">Register your team first</h2>
        <p className={`mt-2 text-sm ${muted}`}>Then come back here to book a stay for your team.</p>
        <div className="mt-5"><RegisterCta /></div>
        <RegisterNote className="mt-3 text-sm font-semibold text-[#5ff0e6]" />
      </section>
    );
  } else body = <Booking key={stay.data.registration.ref} data={stay.data} settings={settings.data} reload={stay.reload} />;

  return (
    <Shell user={user}>
      <header className="text-center">
        <h1 className="hk-title text-xl leading-[1.5] sm:text-3xl">Accommodation</h1>
        <p className={`mt-4 ${muted}`}>Coming from far away? Book a hostel stay for your team.</p>
      </header>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 sm:gap-6">
        {FACTS.map(({ icon: Icon, title, text }) => (
          <section key={title} className="px flex gap-4 p-5">
            <Icon className="h-6 w-6 shrink-0 text-[#5ff0e6]" />
            <div><h2 className="font-semibold">{title}</h2><p className="mt-1 text-sm leading-relaxed text-[#c9c1ee]">{text}</p></div>
          </section>
        ))}
      </div>
      <div className="mt-8">{body}</div>
      <p className={`mt-8 text-center text-sm ${muted}`}>Bring your college ID. Questions? <a href={`mailto:${email}`} className="break-all text-[#5ff0e6] hover:underline">{email}</a></p>
    </Shell>
  );
};
