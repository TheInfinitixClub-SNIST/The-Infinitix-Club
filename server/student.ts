// Student-facing API: draft → submit → pay → upload receipt → status, passes and PDF. Only ever the caller's own data.
import express, { Router, Request, RequestHandler, Response } from 'express';
import { q, q1, tx, pool, audit, randomCode, getSettings, feeFor, bad, HttpError, env } from './core';
import { mountStudentIdeas } from './ideas';
import { mountStudentStays } from './stays';
import { mountStudentBuses } from './buses';
import { requireUser, rateLimit, can } from './auth';
import { passPdf } from './pdf';
import { passesFor } from './approve';
import { queueMail, templates } from './mail';
import { wake } from './outbox';
import { checkReceipt, holdWhile } from './receiptCheck';
import { fileUpload, isPictureBomb } from './uploads';
import { ACTIVE, counts, dropPublicInfo, lockPlaces, lookForSubmit, placesChanged, placeTeam, planTidy, publicInfo, refuseClash, refuseClashes, registrationWindow, reopen, validateTeam } from './places';
import { readPayment, recordPayment, storeReceipt } from './payments';
import { logEvent } from './events';

// Server-side file check by magic bytes — the browser's MIME type is not trusted.
export function sniff(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

const clean = (v: unknown, max: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

/**
 * The team this person belongs to. An ACTIVE team always wins: their own if they lead it, otherwise the one a leader added them to
 * (read-only, own pass only). Only then an unfinished or cancelled registration of their own, which is kept either way.
 */
async function myRegistration(user: { id: string; email: string }): Promise<{ reg: any; asMember: string | null; ownDraft: boolean }> {
  const own = await q1(`select * from hk_registrations where user_id = $1`, [user.id]);
  if (own && ACTIVE.includes(own.status)) return { reg: own, asMember: null, ownDraft: false };
  const m = await q1(
    `select r.*, m.id as member_id from hk_members m join hk_registrations r on r.id = m.registration_id
      where m.email = $1 and m.position > 0 and r.status = any($2) order by r.created_at desc limit 1`,
    [user.email, ACTIVE],
  );
  if (m) return { reg: m, asMember: m.member_id, ownDraft: own?.status === 'draft' };
  return { reg: own, asMember: null, ownDraft: false };
}

// Submits wait here in line instead of each holding a database connection while it waits for the places lock.
// With 1,500 teams at once the database would otherwise run out of connections, and even reading a page would fail.
// Three at a time: the lock in the database still lets only one decide, but the next ones are ready the moment it is free.
const lines: Promise<unknown>[] = [Promise.resolve(), Promise.resolve(), Promise.resolve()];
let turn = 0;
let inLine = 0;
let pace = 40; // milliseconds between two finished submits, measured while there is a line
let lastDone = 0;
let turnedAway = 0;
/** More than we can answer within the 26 seconds Netlify allows: the page waits a random while and asks again by itself. */
const comeBack = () => {
  turnedAway = Date.now();
  return new HttpError(503, 'Many teams are registering right now. Your details are saved. Please try again in a minute.', { retryIn: 8 + Math.round(Math.random() * 17) });
};
/** Comes before everything else, even the sign-in check: with 1,500 teams, saying "not yet" must cost next to nothing. */
export const turnAwayWhenFull: RequestHandler = (_req, _res, next) => next(inLine > Math.max(20, 12_000 / pace) ? comeBack() : undefined);
holdWhile(() => inLine > 0 || Date.now() - turnedAway < 30_000);
async function oneByOne<T>(work: () => Promise<T>): Promise<T> {
  const since = Date.now();
  inLine++;
  const k = turn++ % lines.length;
  const mine = lines[k].then(async () => {
    const from = Date.now();
    if (from - since > 18_000) throw comeBack(); // slower than expected; nothing was changed
    try { return await work(); } finally {
      const now = Date.now();
      pace = Math.min(1000, Math.max(5, pace * 0.9 + (now - Math.max(lastDone, from)) * 0.1)); // only time spent working, not time without work
      lastDone = now;
    }
  });
  lines[k] = mine.catch(() => {});
  return mine.finally(() => { inLine--; });
}
export const submitsWaiting = () => inLine;

export function publicRoutes(): Router {
  const r = express.Router();
  r.get('/settings', async (_req, res) => {
    const { full, taken, waiting } = await publicInfo();
    const { upiAccountName, stayBoys, stayGirls, ...s } = full; // private: the bank holder's name, and where students sleep
    res.json({ ...s, taken, window: registrationWindow(full, { taken, waiting }), spotsLeft: s.maxTeams ? Math.max(0, s.maxTeams - taken) : null, now: new Date().toISOString() });
  });
  r.get('/announcements', async (_req, res) => {
    res.json((await publicInfo()).announcements);
  });
  return r;
}

const FULL = 'All places were taken a moment ago. You can still join the waiting list: no payment is needed, and we will email you if a place opens.';

export function studentRoutes(): Router {
  const r = express.Router();
  r.use(requireUser);
  // Maintenance: everything can still be read (passes too), but nothing can be changed.
  r.use(async (req, _res, next) => {
    if (req.method === 'GET') return next();
    const { full } = await publicInfo();
    next(full.maintenance ? new HttpError(503, full.maintenance) : undefined);
  });

  r.get('/me', async (req, res) => {
    const u = req.user!;
    const s = await getSettings();
    const { reg, asMember, ownDraft } = await myRegistration(u);
    if (!reg) return res.json({ user: u, registration: null, asMember: false });
    const stay = await q1(`select pay_status, amount, allotted_at is not null as allotted from hk_stays where registration_id = $1`, [reg.id]);
    const members = await q(`select id, position, name, email, phone, college, branch, roll_no, year from hk_members where registration_id = $1 order by position`, [reg.id]);
    const payments = asMember ? [] : await q(
      `select id, file_id, utr, claimed_amount, paid_on, expected_amount, status, verified_amount, reason, created_at, decided_at, stage, auto_check->>'status' as auto_status
         from hk_payments where registration_id = $1 and status <> 'superseded' order by created_at desc`, [reg.id]);
    const passes = reg.payment_status === 'approved'
      ? (await passesFor(reg.id, asMember || undefined)).map(({ id, member_id, token, code, status, name }) => ({ id, member_id, token, code, status, name }))
      : [];
    const checkins = await q(
      `select ps.member_id, c.created_at from hk_checkins c join hk_passes ps on ps.id = c.pass_id where ps.registration_id = $1 and c.reversed_at is null`, [reg.id]);
    const { draft, user_id, ...rest } = reg;
    const ahead = reg.status === 'waitlisted'
      ? Number((await q1(`select count(*) n from hk_registrations where status = 'waitlisted' and is_demo = $1 and (submitted_at, id) < ($2, $3)`, [reg.is_demo, reg.submitted_at, reg.id]))!.n) : null;
    res.json({
      user: u, asMember: !!asMember, memberId: asMember, ownDraft, stay, waitingPosition: ahead === null ? null : ahead + 1,
      canRestart: !asMember && reg.status === 'cancelled' && ['student', 'expired'].includes(reg.cancelled_by) && !payments.some((p: any) => p.status !== 'rejected' && p.status !== 'resubmit'),
      registration: { ...rest, draft: asMember ? {} : draft }, members, payments, passes, checkins, fee: reg.fee_expected ?? feeFor(s, Math.max(1, (draft?.members || []).length)),
    });
  });

  // Autosave: the form calls this as the student types, so a refresh or a later sign-in resumes where they left off.
  r.put('/draft', rateLimit('draft', 120, 60, (req) => req.user!.id), express.json({ limit: '32kb' }), async (req, res) => {
    const u = req.user!;
    const s = await getSettings();
    const existing = await q1(`select id, status from hk_registrations where user_id = $1`, [u.id]);
    if (existing && existing.status !== 'draft') throw new HttpError(409, 'This registration is already submitted. Contact the organisers to change it.');
    if (!existing) {
      const w = registrationWindow(s, await publicInfo());
      if (!w.open) throw new HttpError(409, w.reason);
    }
    // Each save is stamped with the browser tab it came from and a number that only goes up. Nothing typed is ever replaced silently:
    // a save that arrives late is ignored, and one from a form that hasn't seen another device's changes is refused, so the student chooses.
    // Pages opened before this existed send no stamp, and save as they always did.
    const { _save, ...form } = req.body ?? {};
    const tab = typeof _save?.tab === 'string' ? _save.tab.slice(0, 40) : null;
    const n = Number.isSafeInteger(_save?.n) ? _save.n : 0;
    const draft = JSON.stringify(tab ? { ...form, _save: { tab, n } } : form);
    let saved = false;
    for (let i = 0; ; i++) {
      try {
        saved = !!(await pool.query(
          `insert into hk_registrations as r (ref, user_id, draft, is_demo) values ($1, $2, $3, $4)
           on conflict (user_id) do update set draft = excluded.draft, updated_at = now()
            where r.status = 'draft' and ($5::text is null or r.draft->'_save' is null
               or (r.draft->'_save'->>'tab' = $5 and (r.draft->'_save'->>'n')::numeric <= $6)
               or (r.draft->'_save'->>'tab' <> $5 and concat(r.draft->'_save'->>'tab', ':', r.draft->'_save'->>'n') = $7))`,
          [`HI-${randomCode(6)}`, u.id, draft, s.demoMode, tab, n, String(_save?.seen ?? '')])).rowCount;
        break;
      } catch (err: any) {
        if (err.code !== '23505' || i > 4) throw err; // that registration ID is taken: try another
      }
    }
    if (!saved) {
      const now = (await q1(`select status, draft from hk_registrations where user_id = $1`, [u.id]))!;
      if (now.status !== 'draft') throw new HttpError(409, 'This registration is already submitted. Contact the organisers to change it.');
      if (now.draft._save?.tab === tab) return void res.json({ ok: true, stale: true, n: now.draft._save.n });
      return void res.status(409).json({ error: 'This form was also changed on another device or tab. Tap Edit to choose which version to keep.', draft: now.draft });
    }
    res.json({ ok: true, savedAt: new Date().toISOString() });
  });

  r.post('/submit', rateLimit('submit', 20, 600, (req) => req.user!.id), async (req, res) => {
    const u = req.user!;
    const s = await getSettings();
    // What can be refused without waiting in line is refused first.
    const draft = await q1(`select status, draft, is_demo from hk_registrations where user_id = $1`, [u.id]);
    if (!draft) throw bad('Fill in the form first.');
    let checked: ReturnType<typeof validateTeam> | null = null;
    if (draft.status === 'draft') {
      checked = validateTeam(s, draft.draft, u.email);
      // The page shows "Join the waiting list" when it's full. If the last place went while they were reading, ask before putting them on the list.
      const w = registrationWindow(s, await publicInfo());
      if (!w.open) throw new HttpError(409, w.reason);
    }
    const submit = () => tx(async (c) => {
      // One at a time, so two simultaneous submits can't both take the last place or the same person.
      // (The places lock always comes before a registration's own lock. Mixing the order could make two requests wait for each other.)
      await lockPlaces(c);
      const { reg, counts: n, clash } = await lookForSubmit(c, u.id, checked?.members || [], draft.is_demo);
      if (reg.status !== 'draft') return { already: true, reg }; // a double click or a retry: same answer, nothing done twice
      const team = validateTeam(s, reg.draft, u.email);
      // The form was saved again while this was waiting in line: check the people who are in it now.
      if (JSON.stringify(team.members) === JSON.stringify(checked?.members)) refuseClash(team.members, clash);
      else await refuseClashes(c, team.members, reg.is_demo, reg.id);
      const w = registrationWindow(s, n);
      if (!w.open) throw new HttpError(409, w.reason);
      if (w.waitlist && req.query.waitlist !== '1') throw new HttpError(409, FULL);
      const row = await placeTeam(c, s, reg.id, team, w.waitlist ? 'waitlisted' : 'submitted', 'online');
      if (row.status === 'submitted') { // not the waiting list: this email asks them to pay
        await queueMail({
          to: u.email, template: 'registration_received', registrationId: reg.id, by: 'system', priority: 4, key: `received:${reg.id}:${new Date(row.submitted_at).getTime()}`,
          mail: templates.registration_received(s, { name: team.members[0].name, ref: row.ref, team: row.team_name, fee: row.fee_expected, payBy: row.pay_by }),
        }, c);
      }
      await audit(u.email, 'registration.submit', reg.id, { status: row.status, fee: row.fee_expected, members: team.members.length }, c);
      return { already: false, reg: row };
    });
    const out = await oneByOne(submit).catch((err) => {
      // Organisers see who is stuck and why (console → System), without the form's contents.
      if (err instanceof HttpError && err.message !== FULL) logEvent('warn', 'submit', err.message, { email: u.email });
      throw err;
    });
    if (!out.already) { void dropPublicInfo(true); wake(); if (out.reg.pay_by) planTidy().catch(() => {}); }
    res.json({ ok: true, status: out.reg.status, ref: out.reg.ref });
  });

  r.post('/cancel', express.json(), async (req, res) => {
    const u = req.user!;
    await tx(async (c) => {
      await lockPlaces(c);
      const reg = (await c.query(`select * from hk_registrations where user_id = $1 for update`, [u.id])).rows[0];
      if (reg?.status === 'confirmed') throw new HttpError(409, 'Your team is confirmed and paid. Contact the organisers to cancel.');
      if (!reg || !['submitted', 'waitlisted'].includes(reg.status)) throw bad('There is no registration to cancel.');
      if (!['not_paid', 'rejected', 'resubmit'].includes(reg.payment_status)) throw new HttpError(409, 'Your payment is being checked or already approved. Contact the organisers to cancel.');
      await c.query(`update hk_registrations set status = 'cancelled', cancelled_by = 'student', cancelled_at = now(), cancel_reason = 'Cancelled by student', pay_by = null, updated_at = now() where id = $1`, [reg.id]);
      await audit(u.email, 'registration.cancel', reg.id, {}, c);
    });
    placesChanged();
    res.json({ ok: true });
  });

  // Register again after cancelling (or after the payment deadline passed). Same registration ID; the old version is kept in hk_reg_history.
  r.post('/restart', rateLimit('restart', 10, 3600, (req) => req.user!.id), express.json(), async (req, res) => {
    const u = req.user!;
    const s = await getSettings();
    await tx(async (c) => {
      const reg = (await c.query(`select * from hk_registrations where user_id = $1 for update`, [u.id])).rows[0];
      if (!reg || reg.status === 'draft') return; // already restarted, e.g. a double click
      if (reg.status !== 'cancelled') throw new HttpError(409, 'Your registration is still active.');
      const team = (await c.query(`select coalesce(r.team_name, r.ref) as team from hk_members m join hk_registrations r on r.id = m.registration_id where m.email = $1 and r.status = any($2) limit 1`, [u.email, ACTIVE])).rows[0];
      if (team) throw new HttpError(409, `You are already in team "${team.team}", so you can't register another one.`);
      if (!['student', 'expired'].includes(reg.cancelled_by)) throw new HttpError(409, 'An organiser cancelled this registration. Please contact us to register again.');
      const money = (await c.query(
        `select 1 from hk_payments where registration_id = $1 and status in ('pending', 'under_review', 'approved', 'refunded') union all select 1 from hk_stays where registration_id = $1 and pay_status in ('pending', 'approved')`, [reg.id])).rowCount;
      if (money) throw new HttpError(409, 'There is a payment on this registration. Please contact us, so it is not lost.');
      const w = registrationWindow(s, await publicInfo());
      if (!w.open) throw new HttpError(409, w.reason);
      await reopen(c, reg, u.email);
    });
    res.json({ ok: true });
  });

  // Step 1 of payment: upload the receipt bytes (raw body). Returns a file id used in step 2.
  r.post('/receipt', fileUpload(rateLimit('receipt', 15, 600, (req) => req.user!.id)), async (req: Request, res: Response) => {
    const u = req.user!;
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || !buf.length) throw bad('Choose a file to upload.');
    const mime = sniff(buf);
    if (!mime) throw bad('Only PNG, JPG, WEBP or PDF files are accepted.');
    if (isPictureBomb(buf, mime)) throw bad('That picture is far too large to open. Please upload a normal phone screenshot.');
    res.json({ fileId: await storeReceipt(u.id, buf, mime), mime, size: buf.length });
  });

  // Step 2: attach the transaction details. Never auto-approves — an admin checks it against the bank account.
  r.post('/payment', rateLimit('payment', 15, 600, (req) => req.user!.id), express.json(), async (req, res) => {
    const u = req.user!;
    const s = await getSettings();
    if (!s.paymentsOpen) throw new HttpError(409, 'Payments are closed right now.');
    const p = readPayment(req.body);
    const late = (await q1(`select status from hk_registrations where user_id = $1`, [u.id]))?.status === 'cancelled';
    const out = await tx(async (c) => {
      if (late) await lockPlaces(c);
      let reg = (await c.query(`select * from hk_registrations where user_id = $1 for update`, [u.id])).rows[0];
      if (!reg || reg.status === 'draft') throw bad('Submit your registration first.');
      if (reg.status === 'waitlisted') throw new HttpError(409, "You're on the waiting list. Don't pay until we email you that a place has opened.");
      // The same payment sent again (a retry after the connection dropped): it is already here, so say so instead of showing an error.
      const same = (await c.query(`select id from hk_payments where registration_id = $1 and upper(utr) = $2 and status in ('pending', 'under_review', 'approved')`, [reg.id, p.utr])).rows[0];
      if (same) return { paymentId: null };
      if (reg.status === 'cancelled') {
        // They paid, but the deadline passed first. If their place is still free it is theirs again; if not, an organiser has to decide.
        if (reg.cancelled_by !== 'expired') throw new HttpError(409, 'This registration was cancelled, so a payment can\'t be added. If you have already paid, please contact us.');
        if (!late) throw new HttpError(503, 'Please try again in a few seconds.'); // the deadline passed in this very moment
        const people = (await c.query(`select email, phone from hk_members where registration_id = $1`, [reg.id])).rows;
        await refuseClashes(c, people, reg.is_demo, reg.id);
        const n = await counts(reg.is_demo, c);
        if (s.maxTeams > 0 && n.taken >= s.maxTeams) {
          logEvent('error', 'payment', `Team ${reg.ref} paid after its deadline, and no place is free. Transaction ID ${p.utr}. Contact them.`, { email: u.email });
          throw new HttpError(409, 'Your payment arrived after the deadline and all places are now taken. Don\'t pay again. Please contact us with your registration ID and screenshot, and we will help you.');
        }
        reg = (await c.query(`update hk_registrations set status = 'submitted', cancelled_at = null, cancelled_by = null, cancel_reason = null, pay_by = null, updated_at = now() where id = $1 returning *`, [reg.id])).rows[0];
        await audit('system', 'registration.reinstate', reg.id, { why: 'paid after the deadline, place still free' }, c);
      }
      if (!['not_paid', 'rejected', 'resubmit'].includes(reg.payment_status)) throw new HttpError(409, 'Your payment is already submitted, and an organiser is checking it. Please don\'t pay again.');
      return { paymentId: await recordPayment(c, reg, p, String(req.body?.fileId), u.id, u.email, false) };
    });
    if (!out.paymentId) return void res.json({ ok: true, status: 'pending', already: true });
    checkReceipt(out.paymentId).catch((err) => console.error('[receipt-check]', err.message)); // advisory, runs in the background
    // No email here: the dashboard shows "Under verification", and the free mail plan allows about 300 a day.
    res.json({ ok: true, status: 'pending' });
  });

  // Entry pass PDF for the caller (leader: whole team; member: own page).
  r.get('/passes.pdf', async (req, res) => {
    const { reg, asMember } = await myRegistration(req.user!);
    if (!reg || reg.payment_status !== 'approved') throw new HttpError(404, 'No entry pass yet.');
    const passes = await passesFor(reg.id, asMember || undefined);
    const pdf = await passPdf(passes, await getSettings());
    res.setHeader('content-type', 'application/pdf');
    res.setHeader('content-disposition', `attachment; filename="${reg.ref}-entry-pass.pdf"`);
    res.send(Buffer.from(pdf));
  });

  mountStudentIdeas(r);
  mountStudentStays(r, myRegistration);
  mountStudentBuses(r, myRegistration);
  return r;
}

/** Files are served only through here: payment QR to anyone, receipts to their owner or payment admins. */
export function fileRoutes(): Router {
  const r = express.Router();
  r.get('/:id', async (req: Request, res) => {
    const id = String(req.params.id);
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, 'Not found');
    const f = await q1(`select id, owner_id, kind, mime, bytes from hk_files where id = $1`, [id]);
    const allowed = f && (f.kind === 'payment_qr' || (req.user && (f.owner_id === req.user.id || can(req.role, 'pay.view'))));
    if (!allowed) throw new HttpError(404, 'Not found');
    res.setHeader('content-type', f.mime);
    res.setHeader('x-content-type-options', 'nosniff');
    // Browsers refuse to open a PDF in a sandbox; the type is fixed by sniff() and nosniff, so it can't run as a page.
    res.setHeader('content-security-policy', `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'${f.mime === 'application/pdf' ? '' : '; sandbox'}`);
    res.setHeader('cache-control', f.kind === 'payment_qr' ? 'public, max-age=300' : 'private, no-store');
    res.setHeader('content-disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${f.kind}-${f.id.slice(0, 8)}.${f.mime.split('/')[1].replace('jpeg', 'jpg')}"`);
    res.send(f.bytes);
  });
  return r;
}

export { env };
