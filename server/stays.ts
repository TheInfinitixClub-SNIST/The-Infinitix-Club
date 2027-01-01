// Accommodation: a team books hostel places (gender, food, nights, AC / non-AC), pays by UPI like the team fee,
// and gets its hostel details by email on the event day. Separate from registration money and entry passes on purpose.
import express, { Router } from 'express';
import { q, q1, tx, pool, audit, getSettings, bad, env, HttpError, Settings } from './core';
import { requirePerm, rateLimit } from './auth';
import { sendMail, templates } from './mail';

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const one = <T extends string>(v: unknown, allowed: readonly T[], msg: string): T => {
  if (!allowed.includes(v as T)) throw bad(msg);
  return v as T;
};

/** Nights on offer: before Day 1, between the two days, and after the last day (IST dates). */
export const nightsOnOffer = (s: Settings) =>
  [-1, 0, 1].map((n) => new Date(Date.parse(s.startsAt) + 5.5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10));
const pricesOf = (s: Settings) => ({
  acPrice: s.stayAcPrice, nonAcPrice: s.stayNonAcPrice,
  girlsAcPrice: s.stayGirlsAcPrice || s.stayAcPrice, girlsNonAcPrice: s.stayGirlsNonAcPrice || s.stayNonAcPrice,
});
/** What the booking costs. 0 while the price for anyone in it isn't announced, so nobody pays for half a team. */
const amountOf = (s: Settings, stay: { room: string; people: { gender: string }[] | null; nights: string[] }) => {
  const p = pricesOf(s);
  const [boys, girls] = stay.room === 'ac' ? [p.acPrice, p.girlsAcPrice] : [p.nonAcPrice, p.girlsNonAcPrice];
  const each = (stay.people || []).map((x) => (x.gender === 'female' ? girls : boys));
  return each.includes(0) ? 0 : each.reduce((a, b) => a + b, 0) * stay.nights.length;
};

/** Members staying, with names, in team order. `st` is the hk_stays alias. */
const PEOPLE = `(select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'phone', m.phone, 'gender', x->>'gender', 'food', x->>'food') order by m.position)
  from jsonb_array_elements(st.people) x join hk_members m on m.id = (x->>'id')::uuid)`;

type MyReg = (user: { id: string; email: string }) => Promise<{ reg: any; asMember: string | null }>;

export function mountStudentStays(r: Router, myRegistration: MyReg) {
  r.get('/stay', async (req, res) => {
    const s = await getSettings();
    const { reg, asMember } = await myRegistration(req.user!);
    const offer = { open: s.staysOpen, nights: nightsOnOffer(s), ...pricesOf(s) };
    if (!reg || reg.status === 'draft') return res.json({ offer, registration: null, members: [], stay: null });
    const members = await q(`select id, name from hk_members where registration_id = $1 order by position`, [reg.id]);
    const st = await q1(`select st.*, ${PEOPLE} as people from hk_stays st where st.registration_id = $1`, [reg.id]);
    const stay = st && {
      room: st.room, nights: st.nights, note: st.note, people: st.people || [], pay_status: st.pay_status, pay_reason: st.pay_reason,
      amount: ['pending', 'approved'].includes(st.pay_status) ? st.amount : amountOf(s, st),
      // The hostel's location is private until the organisers send it.
      hostel: st.allotted_at && { boys: s.stayBoys, girls: s.stayGirls, room: st.allotment, at: st.allotted_at },
    };
    res.json({ offer, registration: { ref: reg.ref, status: reg.status, team_name: reg.team_name }, asMember: !!asMember, members, stay });
  });

  /** The leader's own live registration, locked together with its booking. */
  const locked = async (c: any, userId: string) => {
    const reg = (await c.query(`select id, ref, status from hk_registrations where user_id = $1 for update`, [userId])).rows[0];
    if (!reg || !['submitted', 'confirmed'].includes(reg.status)) throw new HttpError(409, 'Register your team first. The team leader books the stay.');
    const stay = (await c.query(`select * from hk_stays where registration_id = $1 for update`, [reg.id])).rows[0];
    return { reg, stay };
  };
  const mustBeEditable = (stay: any) => {
    if (stay && ['pending', 'approved'].includes(stay.pay_status)) throw new HttpError(409, "You've already paid for this booking. Email us to change it.");
    if (stay?.allotted_at) throw new HttpError(409, 'Your hostel is already allotted. Email us to change the booking.');
  };

  r.post('/stay', rateLimit('stay', 40, 600, (req) => req.user!.id), express.json(), async (req, res) => {
    const s = await getSettings();
    if (!s.staysOpen) throw new HttpError(409, 'Accommodation bookings are closed.');
    const b = req.body || {};
    const room = one(b.room, ['ac', 'non_ac'], 'Choose AC or non-AC.');
    const offered = nightsOnOffer(s);
    const nights = offered.filter((n) => Array.isArray(b.nights) && b.nights.includes(n));
    if (!nights.length) throw bad('Choose at least one night.');
    const asked = Array.isArray(b.people) ? b.people.slice(0, 10) : [];
    if (!asked.length) throw bad('Choose who is staying.');
    await tx(async (c) => {
      const { reg, stay } = await locked(c, req.user!.id);
      mustBeEditable(stay);
      const team = (await c.query(`select id, name from hk_members where registration_id = $1 order by position`, [reg.id])).rows;
      const people = team.flatMap((m: any) => {
        const p = asked.find((x: any) => x?.id === m.id);
        return p ? [{ id: m.id, gender: one(p.gender, ['male', 'female'], `Choose male or female for ${m.name}.`), food: one(p.food, ['veg', 'non_veg'], `Choose a food preference for ${m.name}.`) }] : [];
      });
      if (!people.length) throw bad('Choose who is staying.');
      await c.query(
        `insert into hk_stays (registration_id, room, nights, people, note) values ($1, $2, $3, $4, nullif($5, ''))
         on conflict (registration_id) do update set room = excluded.room, nights = excluded.nights, people = excluded.people, note = excluded.note, updated_at = now()`,
        [reg.id, room, nights, JSON.stringify(people), text(b.note, 300)]);
      await audit(req.user!.email, 'stay.book', reg.id, { room, nights, people: people.length }, c);
    });
    res.json({ ok: true });
  });

  r.delete('/stay', async (req, res) => {
    await tx(async (c) => {
      const { reg, stay } = await locked(c, req.user!.id);
      if (!stay) return;
      mustBeEditable(stay);
      await c.query(`delete from hk_stays where registration_id = $1`, [reg.id]);
      await audit(req.user!.email, 'stay.cancel', reg.id, {}, c);
    });
    res.json({ ok: true });
  });

  // The receipt itself is uploaded with POST /receipt, like the team fee. Never auto-approved.
  r.post('/stay/payment', rateLimit('stay-payment', 15, 600, (req) => req.user!.id), express.json(), async (req, res) => {
    const u = req.user!;
    const s = await getSettings();
    if (!s.paymentsOpen) throw new HttpError(409, 'Payments are closed right now.');
    const utr = text(req.body?.utr, 40).replace(/\s/g, '').toUpperCase();
    const claimed = Number(req.body?.amount);
    const paidOn = String(req.body?.paidOn || '');
    const day = Date.parse(paidOn);
    if (!/^[A-Z0-9]{8,35}$/.test(utr)) throw bad('Enter the UPI transaction ID / UTR exactly as shown in your payment app (letters and numbers only).');
    if (!Number.isInteger(claimed) || claimed <= 0 || claimed > 100000) throw bad('Enter the amount you paid, in rupees.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || !day || day > Date.now() + 86400000 || day < Date.parse('2026-01-01')) throw bad('Enter the date you paid.');
    await tx(async (c) => {
      const { reg, stay } = await locked(c, u.id);
      if (!stay) throw bad('Save your booking first.');
      if (stay.utr?.toUpperCase() === utr && ['pending', 'approved'].includes(stay.pay_status)) return; // the same payment sent again after a lost reply
      if (!['not_paid', 'rejected'].includes(stay.pay_status)) throw new HttpError(409, 'Your accommodation payment is already submitted.');
      const due = amountOf(s, stay);
      if (!due) throw new HttpError(409, "Accommodation charges haven't been announced yet, so please don't pay now.");
      const file = (await c.query(`select id, sha256 from hk_files where id::text = $1 and owner_id = $2 and kind = 'receipt'`, [String(req.body?.fileId), u.id])).rows[0];
      if (!file) throw bad('Upload the receipt again.');
      const flags: string[] = [];
      const dup = (sql: string, args: unknown[]) => c.query(sql, args).then((x: any) => x.rowCount > 0);
      // The team fee counts too: one payment can't cover both.
      if (await dup(`select 1 from hk_payments where upper(utr) = $1 and status <> 'superseded' union all select 1 from hk_stays where upper(utr) = $1 and registration_id <> $2`, [utr, reg.id])) flags.push('duplicate_utr');
      if (await dup(`select 1 from hk_payments p join hk_files f on f.id = p.file_id where f.sha256 = $1 union all select 1 from hk_stays x join hk_files f on f.id = x.file_id where f.sha256 = $1 and x.registration_id <> $2`, [file.sha256, reg.id])) flags.push('duplicate_receipt');
      if (claimed !== due) flags.push('amount_mismatch');
      await c.query(`update hk_stays set pay_status = 'pending', pay_reason = null, amount = $2, claimed_amount = $3, utr = $4, paid_on = $5, file_id = $6, pay_flags = $7, updated_at = now() where registration_id = $1`,
        [reg.id, due, claimed, utr, paidOn, file.id, flags]);
      await audit(u.email, 'stay.pay', reg.id, { utr, claimed, due, flags }, c);
    });
    res.json({ ok: true });
  });
}

export function mountAdminStays(r: Router, demoParam: (v: unknown) => Promise<boolean>) {
  r.get('/stays', requirePerm('stays'), async (req, res) => {
    const s = await getSettings();
    const rows = await q(
      `select st.*, ${PEOPLE} as people, r.ref, r.team_name, r.status as reg_status, r.payment_status as fee_status, l.name as leader, l.email, l.phone, l.college
         from hk_stays st join hk_registrations r on r.id = st.registration_id join hk_members l on l.registration_id = r.id and l.position = 0
        where r.is_demo = $1 order by (st.pay_status = 'pending') desc, st.created_at limit 1000`, [await demoParam(req.query.demo)]);
    res.json({
      nights: nightsOnOffer(s), ...pricesOf(s), boys: s.stayBoys, girls: s.stayGirls,
      rows: rows.map((x) => ({ ...x, people: x.people || [], due: ['pending', 'approved'].includes(x.pay_status) ? x.amount : amountOf(s, x) })),
    });
  });

  r.post('/stays/:id/payment', requirePerm('pay.decide'), express.json(), async (req, res) => {
    const decision = one(req.body?.decision, ['approve', 'reject'], 'Unknown decision');
    const reason = text(req.body?.reason, 300);
    if (decision === 'reject' && !reason) throw bad('Give the reason the student will see.');
    const by = req.user!.email;
    const done = await q1(
      `update hk_stays set pay_status = $2, pay_reason = nullif($3, ''), decided_by = $4, decided_at = now(), updated_at = now()
        where registration_id = $1 and pay_status = 'pending' returning registration_id, utr, claimed_amount`,
      [String(req.params.id), decision === 'approve' ? 'approved' : 'rejected', decision === 'approve' ? '' : reason, by]);
    if (!done) throw new HttpError(409, 'This payment is not waiting for a decision. Refresh the page.');
    await audit(by, `stay.${decision}`, done.registration_id, { utr: done.utr, claimed: done.claimed_amount, reason });
    let email: string | undefined;
    if (decision === 'reject') {
      const l = await q1(`select l.name, l.email, r.ref from hk_registrations r join hk_members l on l.registration_id = r.id and l.position = 0 where r.id = $1`, [done.registration_id]);
      email = (await sendMail({
        to: l.email, template: 'stay_payment_rejected', registrationId: done.registration_id, by,
        mail: templates.custom(await getSettings(), { name: l.name, subject: `Accommodation payment not verified – ${l.ref}`, body: `We could not verify your accommodation payment.\n\nReason: ${reason}\n\nPlease open the Accommodation page on our website and send the payment details again.` }),
      })).status;
    }
    res.json({ ok: true, email });
  });

  /** Saves this team's room details and, when asked, emails the hostel location to the leader. */
  r.post('/stays/:id/allot', requirePerm('stays'), express.json(), async (req, res) => {
    const id = String(req.params.id);
    const by = req.user!.email;
    const s = await getSettings();
    const st = await q1(
      `select st.*, ${PEOPLE} as people, r.ref, r.team_name, r.status as reg_status, l.name as leader, l.email
         from hk_stays st join hk_registrations r on r.id = st.registration_id join hk_members l on l.registration_id = r.id and l.position = 0
        where st.registration_id::text = $1`, [id]);
    if (!st) throw new HttpError(404, 'Booking not found');
    const allotment = req.body?.allotment === undefined ? st.allotment || '' : text(req.body.allotment, 300);
    await pool.query(`update hk_stays set allotment = nullif($2, ''), updated_at = now() where registration_id = $1`, [st.registration_id, allotment]);
    if (req.body?.send !== true) return res.json({ ok: true });

    if (st.reg_status === 'cancelled') throw new HttpError(409, 'This registration was cancelled.');
    if (amountOf(s, st) > 0 && st.pay_status !== 'approved') throw new HttpError(409, 'Approve this team\'s accommodation payment first.');
    const groups = ([['male', 'Boys hostel', s.stayBoys], ['female', 'Girls hostel', s.stayGirls]] as const)
      .map(([gender, title, details]) => ({ title, details, names: (st.people || []).filter((x: any) => x.gender === gender).map((x: any) => x.name as string) }))
      .filter((g) => g.names.length);
    const missing = groups.find((g) => !g.details);
    if (missing) throw new HttpError(409, `Fill in the ${missing.title.toLowerCase()} details first.`);
    const m = await sendMail({
      to: st.email, template: 'stay_allotted', registrationId: st.registration_id, by,
      mail: templates.stay_allotted(s, { name: st.leader, ref: st.ref, team: st.team_name, nights: st.nights, room: st.room, allotment, groups }),
    });
    if (m.status === 'failed') throw new HttpError(502, `The email could not be sent: ${m.error}`);
    if (m.status === 'mock' && env.production) throw new HttpError(503, "Email isn't set up on the server, so nothing was sent.");
    await pool.query(`update hk_stays set allotted_by = $2, allotted_at = now() where registration_id = $1`, [st.registration_id, by]);
    await audit(by, 'stay.allot', st.registration_id, { allotment, email: m.status });
    res.json({ ok: true, email: m.status });
  });

  // Hostel addresses live in Settings but coordinators need to fill them in on the day, so they get their own route.
  r.put('/stays/hostels', requirePerm('stays'), express.json(), async (req, res) => {
    const v = { stayBoys: text(req.body?.boys, 600), stayGirls: text(req.body?.girls, 600) };
    await pool.query(`update hk_settings set data = data || $1::jsonb, updated_at = now(), updated_by = $2 where id = 1`, [JSON.stringify(v), req.user!.email]);
    await audit(req.user!.email, 'stay.hostels', null, v);
    res.json({ ok: true });
  });
}

/** Rows for the CSV export and the Google Sheet: one line per person staying. */
export async function stayRows(isDemo: boolean): Promise<(string | number | null)[][]> {
  const rows = await q(
    `select st.*, ${PEOPLE} as people, r.ref, r.team_name from hk_stays st join hk_registrations r on r.id = st.registration_id
      where r.is_demo = $1 and r.status <> 'cancelled' order by st.created_at`, [isDemo]);
  return [['Registration ID', 'Team', 'Participant', 'Phone', 'Male / Female', 'Food', 'Room', 'Nights', 'Which nights', 'Payment', 'Room details', 'Hostel details sent', 'Note'],
    ...rows.flatMap((x) => (x.people || []).map((p: any) => [x.ref, x.team_name || '', p.name, p.phone, p.gender === 'male' ? 'Male' : 'Female', p.food === 'veg' ? 'Veg' : 'Non-veg',
      x.room === 'ac' ? 'AC' : 'Non-AC', x.nights.length, x.nights.join(' '), { not_paid: 'Not paid', pending: 'To verify', approved: 'Paid', rejected: 'Rejected' }[x.pay_status as string]!, x.allotment || '', x.allotted_at ? 'Yes' : 'No', x.note || '']))];
}
