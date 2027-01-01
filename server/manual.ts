// Manual entry: an organiser registers a team that had trouble with the website (they called or sent a WhatsApp message).
// It goes through the same checks and the same code as the website, so the result is an ordinary registration:
// same ID, same passes, same emails, and the leader sees it on their dashboard when they sign in with that Google address.
import express, { Router, Request, Response } from 'express';
import { approvePayment } from './approve';
import { requirePerm, can } from './auth';
import { audit, bad, getSettings, HttpError, q1, randomCode, tx } from './core';
import { queueMail, templates } from './mail';
import { wake } from './outbox';
import { counts, lockPlaces, placesChanged, placeTeam, refuseClashes, reopen, validateTeam } from './places';
import { readPayment, recordPayment, storeReceipt } from './payments';
import { checkReceipt } from './receiptCheck';
import { sniff } from './student';
import { fileUpload, isPictureBomb } from './uploads';
import type pg from 'pg';

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/** The leader's account: the one they signed in with, or a placeholder that becomes theirs when they first sign in with Google (see auth.ts). */
async function leaderAccount(c: pg.PoolClient, email: string, name: string): Promise<string> {
  const u = (await c.query(`select id from hk_users where email = $1`, [email])).rows[0];
  return u?.id ?? (await c.query(`insert into hk_users (google_sub, email, name) values ($1, $2, $3) returning id`, [`manual:${email}`, email, name])).rows[0].id;
}

/** The organiser uploaded the screenshot; from now on it belongs to the team leader, who can open it like their own. */
const handOver = (c: pg.PoolClient, fileId: string, userId: string) => c.query(`update hk_files set owner_id = $2 where id = $1`, [fileId, userId]);

export function mountManual(r: Router) {
  r.post('/manual/receipt', requirePerm('regs.manual'), fileUpload(), async (req: Request, res: Response) => {
    const buf = req.body as Buffer;
    const mime = Buffer.isBuffer(buf) ? sniff(buf) : null;
    if (!mime) throw bad('Only PNG, JPG, WEBP or PDF files are accepted.');
    if (isPictureBomb(buf, mime)) throw bad('That picture is far too large to open.');
    res.json({ fileId: await storeReceipt(req.user!.id, buf, mime) });
  });

  r.post('/manual', requirePerm('regs.manual'), express.json({ limit: '32kb' }), async (req, res) => {
    const b = req.body || {};
    const by = req.user!.email;
    const s = await getSettings();
    const reason = text(b.reason, 500);
    if (reason.length < 3) throw bad('Write why this team is registered by hand (it is kept in the audit log).');
    const leaderEmail = text(b.members?.[0]?.email, 120).toLowerCase().replace(/\s/g, '');
    const team = validateTeam(s, b, leaderEmail);
    const pay = b.payment ? readPayment(b.payment) : null;
    if (pay && !b.payment.fileId) throw bad('Upload the payment screenshot first.');
    if (b.approve && !pay) throw bad('Add the payment before approving.');
    if (b.approve && !can(req.role, 'pay.decide')) throw new HttpError(403, 'Your role can register a team, but a payment admin has to approve the payment.');

    const out = await tx(async (c) => {
      await lockPlaces(c);
      const userId = await leaderAccount(c, leaderEmail, team.members[0].name);
      let reg = (await c.query(`select * from hk_registrations where user_id = $1 for update`, [userId])).rows[0];
      if (reg && !['draft', 'cancelled'].includes(reg.status)) throw new HttpError(409, `${leaderEmail} already has a registration: ${reg.ref} (${reg.team_name || 'no team name'}). Open it instead of entering it again.`);
      if (reg?.status === 'cancelled') {
        if ((await c.query(`select 1 from hk_payments where registration_id = $1 and status in ('pending', 'under_review', 'approved')`, [reg.id])).rowCount) throw new HttpError(409, `${reg.ref} was cancelled but has a payment on it. Restore that registration instead.`);
        await reopen(c, reg, by);
      }
      if (!reg) {
        for (let i = 0; !reg; i++) {
          reg = (await c.query(`insert into hk_registrations (ref, user_id, is_demo) values ($1, $2, $3) on conflict (ref) do nothing returning *`, [`HI-${randomCode(6)}`, userId, s.demoMode])).rows[0];
          if (i > 5) throw new Error('no free registration ID');
        }
      }
      await refuseClashes(c, team.members, reg.is_demo, reg.id);
      const n = await counts(reg.is_demo, c);
      const full = s.maxTeams > 0 && n.taken >= s.maxTeams;
      if (full && !b.waitlist) throw new HttpError(409, `All ${s.maxTeams} places are taken. Tick "Add to the waiting list", or raise "Max teams" in Settings first.`);
      if (!full && n.waiting && !b.waitlist && !b.aheadOfQueue) throw new HttpError(409, `${n.waiting} team(s) are already on the waiting list. Tick "Give this team a place first" to put it ahead of them, or add it to the waiting list.`);
      const waiting = full || !!b.waitlist;
      if (waiting && pay) throw new HttpError(409, 'A team on the waiting list can\'t have a payment yet. Remove the payment, or give the team a place.');
      const row = await placeTeam(c, s, reg.id, team, waiting ? 'waitlisted' : 'submitted', 'manual');
      await audit(by, 'registration.manual', reg.id, { reason, via: text(b.via, 40), status: row.status, fee: row.fee_expected, members: team.members.length, payment: pay?.utr || null }, c);
      let paymentId: string | null = null;
      if (pay) {
        paymentId = await recordPayment(c, row, pay, String(b.payment.fileId), req.user!.id, by, true);
        await handOver(c, String(b.payment.fileId), userId);
      } else if (!waiting) {
        await queueMail({
          to: leaderEmail, template: 'registration_received', registrationId: reg.id, by, priority: 4, key: `received:${reg.id}:${new Date(row.submitted_at).getTime()}`,
          mail: templates.registration_received(s, { name: team.members[0].name, ref: row.ref, team: row.team_name, fee: row.fee_expected, payBy: row.pay_by }),
        }, c);
      }
      return { id: reg.id as string, ref: row.ref as string, status: row.status as string, paymentId };
    });
    placesChanged();
    wake();
    if (!out.paymentId) return void res.json({ ok: true, ...out });
    checkReceipt(out.paymentId).catch((err) => console.error('[receipt-check]', err.message));
    if (!b.approve) return void res.json({ ok: true, ...out });
    // The team is saved whatever happens next. If approving fails, it waits under Payment verification like any other.
    try {
      const done = await approvePayment(out.paymentId, by, Number(b.verifiedAmount ?? pay!.amount), `Manual entry: ${reason}`.slice(0, 1000));
      res.json({ ok: true, ...out, status: 'confirmed', steps: done.steps });
    } catch (err: any) {
      res.json({ ok: true, ...out, approveError: err instanceof HttpError ? err.message : 'The payment could not be approved just now. Approve it under Payment verification.' });
    }
  });

  /** A registered team whose payment proof won't go through: the organiser adds it for them. */
  r.post('/registrations/:id/payment', requirePerm('regs.manual'), express.json(), async (req, res) => {
    const by = req.user!.email;
    const p = readPayment(req.body);
    const reason = text(req.body?.reason, 500);
    if (reason.length < 3) throw bad('Write why the payment is added by hand (it is kept in the audit log).');
    if (!(await q1(`select 1 from hk_registrations where id = $1`, [req.params.id]))) throw new HttpError(404, 'Registration not found');
    const id = await tx(async (c) => {
      const reg = (await c.query(`select * from hk_registrations where id = $1 for update`, [req.params.id])).rows[0];
      if (reg.status !== 'submitted') throw new HttpError(409, reg.status === 'cancelled' ? 'Restore this registration first.' : reg.status === 'waitlisted' ? 'This team is on the waiting list. Promote it first.' : `This registration is ${reg.status}.`);
      if (!['not_paid', 'rejected', 'resubmit'].includes(reg.payment_status)) throw new HttpError(409, 'This team already has a payment waiting or approved.');
      const paymentId = await recordPayment(c, reg, p, String(req.body?.fileId), req.user!.id, by, true);
      await handOver(c, String(req.body.fileId), reg.user_id);
      await audit(by, 'payment.manual', reg.id, { reason, paymentId, utr: p.utr }, c);
      return paymentId;
    });
    checkReceipt(id).catch((err) => console.error('[receipt-check]', err.message));
    res.json({ ok: true, paymentId: id });
  });
}
