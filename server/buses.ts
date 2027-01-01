// College buses: organisers list the stops, each team picks a morning and an evening stop per person (so the picks double as
// the poll for planning routes), bus numbers are filled in later, and then each team leader is emailed the details.
import express, { Router } from 'express';
import { q, q1, tx, pool, audit, getSettings, bad, env, randomCode, HttpError } from './core';
import { requirePerm, rateLimit } from './auth';
import { sendMail, templates } from './mail';

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
type Stop = { id: string; name: string; time: string; bus: string };
type Config = { open: boolean; note: string; morning: Stop[]; evening: Stop[] };
type Person = { id: string; name: string; phone: string; am: string; pm: string };
export type Ride = { stop: string; time: string; bus: string } | null;
const NONE = 'none'; // not using the college bus

async function config(): Promise<Config> {
  const row = await q1<{ value: Partial<Config> }>(`select value from hk_meta where key = 'buses'`);
  return { open: false, note: '', morning: [], evening: [], ...row?.value };
}

/** Everyone in the team with their picks, in team order. `b` is the hk_buses alias. */
const PEOPLE = `(select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'phone', m.phone, 'am', x->>'am', 'pm', x->>'pm') order by m.position)
  from jsonb_array_elements(b.people) x join hk_members m on m.id = (x->>'id')::uuid)`;

/** undefined = they picked a stop that has since been removed. */
const ride = (stops: Stop[], id: string): Ride | undefined => {
  if (id === NONE) return null;
  const s = stops.find((x) => x.id === id);
  return s && { stop: s.name, time: s.time, bus: s.bus };
};
const ridesOf = (c: Config, people: Person[]) => people.map((p) => ({ name: p.name, am: ride(c.morning, p.am), pm: ride(c.evening, p.pm) }));
const emailText = (c: Config, people: Person[]) => JSON.stringify([ridesOf(c, people), c.note]);

export function mountStudentBuses(r: Router, myRegistration: (user: { id: string; email: string }) => Promise<{ reg: any; asMember: string | null }>) {
  r.get('/bus', async (req, res) => {
    const c = await config();
    const { reg, asMember } = await myRegistration(req.user!);
    if (!reg || !['submitted', 'confirmed'].includes(reg.status)) return res.json({ open: false, members: [], people: null });
    const members = await q(`select id, name from hk_members where registration_id = $1 order by position`, [reg.id]);
    const b = await q1(`select ${PEOPLE} as people from hk_buses b where b.registration_id = $1`, [reg.id]);
    res.json({ ...c, asMember: !!asMember, members, people: b?.people || null });
  });

  r.post('/bus', rateLimit('bus', 40, 600, (req) => req.user!.id), express.json(), async (req, res) => {
    const c = await config();
    if (!c.open) throw new HttpError(409, 'Bus choices are closed. Email us to change yours.');
    const asked = Array.isArray(req.body?.people) ? req.body.people.slice(0, 10) : [];
    await tx(async (t) => {
      const reg = (await t.query(`select id, status from hk_registrations where user_id = $1 for update`, [req.user!.id])).rows[0];
      if (!reg || !['submitted', 'confirmed'].includes(reg.status)) throw new HttpError(409, 'Register your team first. The team leader chooses the bus stops.');
      const team = (await t.query(`select id, name from hk_members where registration_id = $1 order by position`, [reg.id])).rows;
      const pick = (stops: Stop[], v: unknown, when: string, name: string) => {
        if (v === NONE || stops.some((s) => s.id === v)) return v as string;
        throw bad(`Choose the ${when} stop for ${name}.`);
      };
      const people = team.map((m: any) => {
        const p = asked.find((x: any) => x?.id === m.id);
        return { id: m.id, am: pick(c.morning, p?.am, 'morning', m.name), pm: pick(c.evening, p?.pm, 'evening', m.name) };
      });
      await t.query(
        `insert into hk_buses (registration_id, people) values ($1, $2)
         on conflict (registration_id) do update set people = excluded.people, updated_at = now()`, [reg.id, JSON.stringify(people)]);
      await audit(req.user!.email, 'bus.choose', reg.id, { people }, t);
    });
    res.json({ ok: true });
  });
}

export function mountAdminBuses(r: Router, demoParam: (v: unknown) => Promise<boolean>) {
  r.get('/buses', requirePerm('stays'), async (req, res) => {
    const demo = await demoParam(req.query.demo);
    const c = await config();
    const rows = await q(
      `select b.registration_id, b.sent, b.sent_at, ${PEOPLE} as people, r.ref, r.team_name, r.status as reg_status, l.name as leader, l.email, l.phone
         from hk_buses b join hk_registrations r on r.id = b.registration_id join hk_members l on l.registration_id = r.id and l.position = 0
        where r.is_demo = $1 order by b.created_at limit 1000`, [demo]);
    const waiting = await q1(
      `select count(*) n from hk_registrations r where r.is_demo = $1 and r.status in ('submitted', 'confirmed') and not exists (select 1 from hk_buses b where b.registration_id = r.id)`, [demo]);
    res.json({
      ...c, notChosen: Number(waiting!.n),
      rows: rows.map(({ sent, ...x }) => ({ ...x, people: x.people || [], changed: sent !== null && sent !== emailText(c, x.people || []) })),
    });
  });

  r.put('/buses', requirePerm('stays'), express.json({ limit: '64kb' }), async (req, res) => {
    const stops = (v: unknown, when: string): Stop[] => {
      const seen = new Set<string>();
      return (Array.isArray(v) ? v : []).slice(0, 100).map((x: any) => {
        const s = { id: /^[A-Z0-9]{6}$/.test(x?.id) ? x.id : randomCode(6), name: text(x?.name, 80), time: text(x?.time, 60), bus: text(x?.bus, 40) };
        if (!s.name) throw bad(`Every ${when} stop needs a name.`);
        if (seen.has(s.id)) s.id = randomCode(6);
        seen.add(s.id);
        return s;
      });
    };
    const c: Config = { open: req.body?.open === true, note: text(req.body?.note, 500), morning: stops(req.body?.morning, 'morning'), evening: stops(req.body?.evening, 'evening') };
    if (c.open && (!c.morning.length || !c.evening.length)) throw bad('Add at least one morning stop and one evening stop before opening it to students.');
    await pool.query(`insert into hk_meta (key, value) values ('buses', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(c)]);
    await audit(req.user!.email, 'bus.stops', null, c);
    res.json({ ok: true });
  });

  /** Emails one team leader the whole team's stops, times and bus numbers. */
  r.post('/buses/:id/send', requirePerm('stays'), async (req, res) => {
    const by = req.user!.email;
    const c = await config();
    const b = await q1(
      `select b.registration_id, ${PEOPLE} as people, r.ref, r.team_name, r.status as reg_status, l.name as leader, l.email
         from hk_buses b join hk_registrations r on r.id = b.registration_id join hk_members l on l.registration_id = r.id and l.position = 0
        where b.registration_id::text = $1`, [String(req.params.id)]);
    if (!b) throw new HttpError(404, 'This team has not chosen its stops.');
    if (b.reg_status !== 'confirmed') throw new HttpError(409, "Approve this team's registration payment first.");
    const people: Person[] = b.people || [];
    const rides = ridesOf(c, people);
    if (!rides.some((p) => p.am !== null || p.pm !== null)) throw new HttpError(409, 'Nobody in this team is using the college bus.');
    for (const p of rides) for (const [when, x] of [['morning', p.am], ['evening', p.pm]] as const) {
      if (x === undefined) throw new HttpError(409, `${p.name}'s ${when} stop was removed. Ask the team to choose again.`);
      if (x && !x.bus) throw new HttpError(409, `Add the bus number for the ${when} stop "${x.stop}" first.`);
    }
    const s = await getSettings();
    const m = await sendMail({
      to: b.email, template: 'bus_details', registrationId: b.registration_id, by,
      mail: templates.bus_details(s, { name: b.leader, ref: b.ref, team: b.team_name, note: c.note, people: rides as { name: string; am: Ride; pm: Ride }[] }),
    });
    if (m.status === 'failed') throw new HttpError(502, `The email could not be sent: ${m.error}`);
    if (m.status === 'mock' && env.production) throw new HttpError(503, "Email isn't set up on the server, so nothing was sent.");
    await pool.query(`update hk_buses set sent = $2, sent_by = $3, sent_at = now() where registration_id = $1`, [b.registration_id, emailText(c, people), by]);
    await audit(by, 'bus.email', b.registration_id, { email: m.status });
    res.json({ ok: true, email: m.status });
  });
}

/** Rows for the CSV export and the Google Sheet: one line per person. */
export async function busRows(isDemo: boolean): Promise<(string | number | null)[][]> {
  const c = await config();
  const rows = await q(
    `select ${PEOPLE} as people, b.sent_at, r.ref, r.team_name from hk_buses b join hk_registrations r on r.id = b.registration_id
      where r.is_demo = $1 and r.status <> 'cancelled' order by b.created_at`, [isDemo]);
  const cells = (x: Ride | undefined) => (x ? [x.stop, x.time, x.bus] : [x === null ? 'Own transport' : 'Stop removed', '', '']);
  return [['Registration ID', 'Team', 'Participant', 'Phone', 'Morning stop', 'Morning time', 'Morning bus', 'Evening stop', 'Evening time', 'Evening bus', 'Emailed'],
    ...rows.flatMap((x) => (x.people || []).map((p: Person) => [x.ref, x.team_name || '', p.name, p.phone, ...cells(ride(c.morning, p.am)), ...cells(ride(c.evening, p.pm)), x.sent_at ? 'Yes' : 'No']))];
}
