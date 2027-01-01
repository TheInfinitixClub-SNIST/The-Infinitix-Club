// Who gets a place: capacity, the waiting list, payment deadlines and the one lock that every change to them takes.
import type pg from 'pg';
import { audit, feeFor, getSettings, HttpError, bad, kv, pool, q, q1, Settings, tx } from './core';
import { queueMail, templates } from './mail';
import { wake } from './outbox';

export const ACTIVE = ['submitted', 'waitlisted', 'confirmed'];

/** Held (for a few milliseconds) by everything that gives or frees a place, so two of them can't both use the last one. */
export const lockPlaces = (c: pg.PoolClient) => c.query('select pg_advisory_xact_lock(724002)');

export interface Counts { taken: number; waiting: number }
/** Hackathon places taken (ideathon teams don't hold one until they're shortlisted), and teams waiting for one. */
const countSql = (demo: string) =>
  `select count(*) filter (where status in ('submitted', 'confirmed')) as taken, count(*) filter (where status = 'waitlisted') as waiting
     from hk_registrations where is_demo = ${demo} and status in ('submitted', 'confirmed', 'waitlisted') and stage = 'hackathon'`;
export async function counts(isDemo: boolean, c: pg.PoolClient | pg.Pool = pool): Promise<Counts> {
  const r = (await c.query(countSql('$1'), [isDemo])).rows[0];
  return { taken: Number(r.taken), waiting: Number(r.waiting) };
}

/**
 * Everything a submit has to know, in one trip to the database: the student's registration (locked), whether anyone on the team is
 * already in another team, and how many places are taken. When 1,500 teams submit together, every trip is a wait for all of them.
 */
export async function lookForSubmit(c: pg.PoolClient, userId: string, people: { email: string; phone: string }[], isDemo: boolean) {
  const r = (await c.query(
    `with r as (select id, status, draft, ref, is_demo, pay_by from hk_registrations where user_id = $1 for update)
     select r.*, n.taken, n.waiting, x.email as clash_email, x.phone as clash_phone, x.team as clash_team
       from r cross join (${countSql('$4')}) n left join lateral (${clashSql('$2', '$3', '$5', '$4', 'r.id')}) x on true`,
    [userId, people.map((m) => m.email), people.map((m) => m.phone), isDemo, ACTIVE])).rows[0];
  return { reg: r, counts: { taken: Number(r.taken), waiting: Number(r.waiting) }, clash: r.clash_team ? { email: r.clash_email, phone: r.clash_phone, team: r.clash_team } : null };
}

export type WindowState = 'maintenance' | 'paused' | 'soon' | 'closed' | 'waitlist' | 'limited' | 'open';
/** The single rule for "can a team register now?". Every button, page and the server itself use it. */
export function registrationWindow(s: Settings, n: Counts) {
  const now = Date.now();
  const when = (d: string) => `${new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })} IST`;
  const no = (state: WindowState, reason: string) => ({ open: false, state, reason, waitlist: false });
  if (s.maintenance) return no('maintenance', s.maintenance);
  if (!s.registrationsOpen) return no('paused', 'Registrations are paused right now. Please check back soon.');
  if (s.regOpensAt && now < Date.parse(s.regOpensAt)) return no('soon', `Registrations open on ${when(s.regOpensAt)}.`);
  if (s.regClosesAt && now > Date.parse(s.regClosesAt)) return no('closed', `Registrations closed on ${when(s.regClosesAt)}.`);
  // While teams are waiting, a place that opens belongs to them, so a new team joins the back of the list.
  const waitlist = s.maxTeams > 0 && (n.taken >= s.maxTeams || n.waiting > 0);
  const left = s.maxTeams > 0 ? s.maxTeams - n.taken : Infinity;
  return { open: true, state: (waitlist ? 'waitlist' : left <= s.limitedSpots ? 'limited' : 'open') as WindowState, reason: '', waitlist };
}

export interface MemberIn { name: string; email: string; phone: string; college: string; branch: string; roll: string; year: number }
const clean = (v: unknown, max: number) => String(v ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').slice(0, max);
/** "+91 98765-43210", "098765 43210" and "9876543210" are the same number. */
export const phone10 = (v: unknown) => clean(v, 25).replace(/[^\d+]/g, '').replace(/^(\+?91|0)(?=\d{10}$)/, '');

/** Full check of a team, for the form and for manual entry. Returns cleaned members or throws with a message people can act on. */
export function validateTeam(s: Settings, d: any, leaderEmail: string) {
  const members: MemberIn[] = (Array.isArray(d?.members) ? d.members : []).slice(0, 20).map((m: any, i: number) => ({
    name: clean(m?.name, 80),
    email: i === 0 ? leaderEmail : clean(m?.email, 120).toLowerCase().replace(/\s/g, ''),
    phone: phone10(m?.phone),
    college: clean(m?.college, 120),
    branch: clean(m?.branch, 60), // optional
    roll: clean(m?.roll, 30).toUpperCase(), // optional
    year: Number(m?.year),
  }));
  const min = s.teamMode === 'individual' ? 1 : s.teamMin;
  const max = s.teamMode === 'individual' ? 1 : s.teamMax;
  if (members.length < min || members.length > max) throw bad(min === max ? `Exactly ${min} participant(s) needed.` : `A team needs ${min}–${max} members.`);
  members.forEach((m, i) => {
    const who = i === 0 ? 'Team leader' : `Member ${i + 1}`;
    if (m.name.length < 2) throw bad(`${who}: enter the full name.`);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m.email)) throw bad(`${who}: enter a valid email.`);
    if (!/^[6-9]\d{9}$/.test(m.phone)) throw bad(`${who}: enter a 10-digit Indian mobile number.`);
    if (m.college.length < 2) throw bad(`${who}: enter the college name.`);
    if (!Number.isInteger(m.year) || m.year < 1 || m.year > 6) throw bad(`${who}: choose the year of study.`);
  });
  if (new Set(members.map((m) => m.email)).size !== members.length) throw bad('Each member needs a different email.');
  if (new Set(members.map((m) => m.phone)).size !== members.length) throw bad('Each member needs a different phone number.');
  const teamName = s.teamMode === 'team' ? clean(d.team_name, 40) : null;
  if (s.teamMode === 'team' && (!teamName || teamName.length < 2)) throw bad('Enter a team name.');
  return { members, teamName, problem: clean(d.problem, 120) || null };
}

const clashSql = (emails: string, phones: string, active: string, demo: string, except: string) =>
  `select m.email, m.phone, coalesce(t.team_name, t.ref) as team from hk_members m join hk_registrations t on t.id = m.registration_id
    where (m.email = any(${emails}) or m.phone = any(${phones})) and t.status = any(${active}) and t.is_demo = ${demo} and t.id <> ${except} limit 1`;
/** Nobody can be on two active teams. The caller holds the places lock. */
export async function refuseClashes(c: pg.PoolClient, people: { email: string; phone: string }[], isDemo: boolean, exceptRegistration: string) {
  refuseClash(people, (await c.query(clashSql('$1', '$2', '$3', '$4', '$5'), [people.map((m) => m.email), people.map((m) => m.phone), ACTIVE, isDemo, exceptRegistration])).rows[0]);
}
export function refuseClash(people: { email: string }[], x?: { email: string; phone: string; team: string } | null) {
  if (!x) return;
  const who = people.some((m) => m.email === x.email) ? x.email : `Phone ${x.phone}`;
  throw new HttpError(409, `${who} is already registered in team "${x.team}". One person can only be in one team.`);
}

/** Turns a draft row into a registered team: members, team name, fee and deadline. The caller holds the places lock and has checked for clashes. */
export async function placeTeam(c: pg.PoolClient, s: Settings, regId: string, team: ReturnType<typeof validateTeam>, status: 'submitted' | 'waitlisted', source: 'online' | 'manual') {
  const { members, teamName, problem } = team;
  const people = members.map((m, i) => ({ position: i, name: m.name, email: m.email, phone: m.phone, college: m.college, branch: m.branch, roll_no: m.roll, year: m.year }));
  try {
    // Members and registration in one statement: one trip, and never one without the other.
    return (await c.query(
      `with people as (insert into hk_members (registration_id, position, name, email, phone, college, branch, roll_no, year)
         select $1, position, name, email, phone, college, branch, roll_no, year
           from jsonb_to_recordset($8::jsonb) as m(position int, name text, email text, phone text, college text, branch text, roll_no text, year int))
       update hk_registrations set status = $2, team_name = $3, problem = $4, fee_expected = $5, stage = 'hackathon', idea_status = null, source = $6,
         pay_by = case when $2 = 'submitted' and $7::numeric > 0 then now() + $7::numeric * interval '1 hour' end,
         payment_status = 'not_paid', cancelled_at = null, cancelled_by = null, cancel_reason = null, submitted_at = now(), updated_at = now() where id = $1 returning *`,
      [regId, status, teamName, problem, feeFor(s, members.length), source, source === 'online' ? s.payHours : 0, JSON.stringify(people)])).rows[0];
  } catch (err: any) {
    if (err.code === '23505') throw new HttpError(409, 'That team name is taken. Pick another one.');
    throw err;
  }
}

/**
 * Turns a cancelled registration back into a draft, with the same ID. What it was (team, members, payments) is kept in hk_reg_history.
 * The caller has locked the row and checked that no payment would be lost.
 */
export async function reopen(c: pg.PoolClient, reg: any, by: string) {
  const members = (await c.query(`select position, name, email, phone, college, branch, roll_no, year from hk_members where registration_id = $1 order by position`, [reg.id])).rows;
  const payments = (await c.query(`select id, utr, claimed_amount, verified_amount, status, reason, created_at from hk_payments where registration_id = $1`, [reg.id])).rows;
  const { draft, ...row } = reg;
  await c.query(`insert into hk_reg_history (registration_id, ref, snapshot, archived_by) values ($1, $2, $3, $4)`, [reg.id, reg.ref, JSON.stringify({ registration: row, members, payments }), by]);
  await c.query(`update hk_payments set status = 'superseded' where registration_id = $1 and status in ('rejected', 'resubmit')`, [reg.id]);
  await c.query(`delete from hk_stays where registration_id = $1`, [reg.id]);
  await c.query(`delete from hk_buses where registration_id = $1`, [reg.id]);
  await c.query(`delete from hk_members where registration_id = $1`, [reg.id]); // their (revoked) passes go with them
  const again = members.length
    ? { team_name: reg.team_name || '', problem: reg.problem || '', members: members.map((m: any) => ({ name: m.name, email: m.email, phone: m.phone, college: m.college, branch: m.branch, roll: m.roll_no, year: String(m.year) })) }
    : { ...draft, _save: undefined };
  await c.query(
    `update hk_registrations set status = 'draft', payment_status = 'not_paid', draft = $2, team_name = null, problem = null, fee_expected = null, submitted_at = null, confirmed_at = null, pay_by = null,
       promoted_at = null, cancelled_at = null, cancelled_by = null, cancel_reason = null, source = 'online', updated_at = now() where id = $1`, [reg.id, JSON.stringify(again)]);
  await audit(by, 'registration.restart', reg.id, { members: members.length }, c);
}

/** Gives one waiting team a place and queues its email, all in the caller's transaction (which holds the places lock). */
async function promote(c: pg.PoolClient, s: Settings, regId: string, by: string) {
  const reg = (await c.query(
    `update hk_registrations set status = 'submitted', promoted_at = now(), updated_at = now(),
       pay_by = case when $2::numeric > 0 then now() + $2::numeric * interval '1 hour' end where id = $1 and status = 'waitlisted' returning *`, [regId, s.claimHours])).rows[0];
  if (!reg) throw bad('Only teams on the waiting list can be promoted.');
  const l = (await c.query(`select name, email from hk_members where registration_id = $1 and position = 0`, [regId])).rows[0];
  await queueMail({
    to: l.email, template: 'waitlist_promoted', registrationId: regId, by, priority: 1, key: `promoted:${regId}:${new Date(reg.promoted_at).getTime()}`,
    mail: templates.waitlist_promoted(s, { name: l.name, ref: reg.ref, team: reg.team_name, fee: reg.fee_expected, payBy: reg.pay_by }),
  }, c);
  await audit(by, 'registration.promote', regId, { pay_by: reg.pay_by }, c);
}

/** An organiser promotes a team. Refused when every place is taken: raising the limit is a separate, deliberate step in Settings. */
export async function promoteTeam(regId: string, by: string) {
  const s = await getSettings();
  await tx(async (c) => {
    await lockPlaces(c);
    const reg = (await c.query(`select is_demo from hk_registrations where id = $1`, [regId])).rows[0];
    if (!reg) throw new HttpError(404, 'Registration not found');
    const n = await counts(reg.is_demo, c);
    if (s.maxTeams > 0 && n.taken >= s.maxTeams) throw new HttpError(409, `All ${s.maxTeams} places are taken. Free a place, or raise "Max teams" in Settings first.`);
    await promote(c, s, regId, by);
  });
  placesChanged();
}

/** Releases unpaid places whose deadline has passed, then (if switched on) hands free places to the next waiting teams. */
export async function tidyPlaces(): Promise<{ expired: number; promoted: number }> {
  const s = await getSettings();
  const out = await tx(async (c) => {
    await lockPlaces(c);
    // Never someone who sent a payment, was asked to send it again, or has uploaded a receipt they haven't submitted yet.
    const gone = (await c.query(
      `update hk_registrations r set status = 'cancelled', cancelled_by = 'expired', cancelled_at = now(), cancel_reason = 'Not paid in time', updated_at = now()
        where r.status = 'submitted' and r.payment_status = 'not_paid' and r.pay_by < now() and r.stage = 'hackathon'
          and not exists (select 1 from hk_payments p where p.registration_id = r.id)
          and not exists (select 1 from hk_files f where f.owner_id = r.user_id and f.kind = 'receipt' and f.created_at > r.submitted_at
                            and not exists (select 1 from hk_stays x where x.file_id = f.id))
        returning r.id, r.ref, r.team_name, r.pay_by`)).rows;
    for (const r of gone) {
      const l = (await c.query(`select name, email from hk_members where registration_id = $1 and position = 0`, [r.id])).rows[0];
      await queueMail({ to: l.email, template: 'reservation_expired', registrationId: r.id, by: 'system', priority: 3, key: `expired:${r.id}:${new Date(r.pay_by).getTime()}`, mail: templates.reservation_expired(s, { name: l.name, ref: r.ref, team: r.team_name }) }, c);
      await audit('system', 'registration.expire', r.id, { pay_by: r.pay_by }, c);
    }
    let promoted = 0;
    if (s.autoPromote && s.maxTeams > 0) {
      const n = await counts(s.demoMode, c);
      const next = (await c.query(
        `select id from hk_registrations where status = 'waitlisted' and is_demo = $1 and stage = 'hackathon' order by submitted_at, id limit $2`, [s.demoMode, Math.max(0, s.maxTeams - n.taken)])).rows;
      for (const r of next) { await promote(c, s, r.id, 'system'); promoted++; }
    }
    return { expired: gone.length, promoted };
  });
  if (out.expired || out.promoted) { void dropPublicInfo(); wake(); }
  return out;
}

// ---------- One timer for the next payment deadline (no polling) ----------
let timer: NodeJS.Timeout | undefined;
export async function planTidy() {
  clearTimeout(timer);
  const r = await q1(`select extract(epoch from min(pay_by) - now()) * 1000 as ms from hk_registrations where status = 'submitted' and payment_status = 'not_paid' and pay_by is not null
    and not exists (select 1 from hk_payments p where p.registration_id = hk_registrations.id)`);
  if (r?.ms == null) return;
  // A protected team (receipt uploaded, not submitted) stays due, so look again in 10 minutes at the earliest.
  timer = setTimeout(() => { tidyPlaces().catch((e) => console.error('[places]', e.message)).finally(() => { setTimeout(() => planTidy().catch(() => {}), 10 * 60_000).unref(); }); }, Math.min(Math.max(Number(r.ms) + 1000, 1000), 6 * 3600_000));
  timer.unref();
}
export const stopPlaces = () => clearTimeout(timer);

/** After any change that can free or take a place. */
export function placesChanged() {
  void dropPublicInfo();
  wake();
  tidyPlaces().then(planTidy).catch((e) => console.error('[places]', e.message));
}

// ---------- What every visitor's page loads ----------
// Kept in Redis so several servers agree, and for a few seconds in memory so a crowd doesn't even reach Redis. Visitors never
// wake the database (Neon charges for the hours it is awake). Dropped after any change made through the API; the hour limit picks up direct database edits.
export interface PublicInfo extends Counts { full: Settings; announcements: object[] }
let near: { info: PublicInfo; at: number } | null = null;
let loading: Promise<PublicInfo> | null = null;
const NEAR_MS = 3000;

export async function publicInfo(): Promise<PublicInfo> {
  if (near && Date.now() - near.at < NEAR_MS) return near.info;
  // 1,500 visitors in the same instant share one lookup.
  loading ||= (async () => {
    // Each change moves to a new version, so a copy that was being made while something changed is never used.
    const version = (await kv.get('public:v').catch(() => null)) || '0';
    const cached = await kv.get(`public:${version}`).catch(() => null);
    let info: PublicInfo;
    if (cached) info = JSON.parse(cached);
    else {
      const full = await getSettings();
      const announcements = await q(`select id, title, body, urgent, created_at from hk_announcements where is_demo = $1 order by created_at desc limit 20`, [full.demoMode]);
      info = { full, announcements, ...(await counts(full.demoMode)) };
      await kv.set(`public:${version}`, JSON.stringify(info), 3600).catch(() => {});
    }
    return info;
  })();
  const mine = loading;
  try {
    const info = await mine;
    if (loading === mine) near = { info, at: Date.now() }; // not if something changed while it loaded
    return info;
  } finally { if (loading === mine) loading = null; }
}
/** `soon`: other people's pages may be up to 3 seconds behind. Used when many teams register together, so each one doesn't cause a new count. */
export async function dropPublicInfo(soon = false) {
  await kv.incr('public:v', 30 * 86400).catch(() => {});
  if (soon) return;
  near = null;
  loading = null;
}
