// Student-facing API: draft → submit → pay → upload receipt → status, passes and PDF. Only ever the caller's own data.
import express, { Router, Request, Response } from 'express';
import crypto from 'node:crypto';
import { q, q1, tx, pool, audit, randomCode, getSettings, feeFor, bad, HttpError, Settings, env } from './core';
import { mountStudentIdeas } from './ideas';
import { mountStudentStays } from './stays';
import { mountStudentBuses } from './buses';
import { requireUser, rateLimit, can } from './auth';
import { passPdf } from './pdf';
import { passesFor } from './approve';
import { sendMail, templates } from './mail';
import { checkReceipt } from './receiptCheck';
import { fileUpload, isPictureBomb } from './uploads';

const ACTIVE = ['submitted', 'waitlisted', 'confirmed'];

// Server-side file check by magic bytes — the browser's MIME type is not trusted.
export function sniff(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

export function registrationWindow(s: Settings, taken: number) {
  const now = Date.now();
  if (!s.registrationsOpen) return { open: false, reason: 'Registrations are paused right now.' };
  if (s.regOpensAt && now < Date.parse(s.regOpensAt)) return { open: false, reason: `Registrations open on ${new Date(s.regOpensAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}.` };
  if (s.regClosesAt && now > Date.parse(s.regClosesAt)) return { open: false, reason: 'Registrations are closed.' };
  return { open: true, reason: '', waitlist: s.maxTeams > 0 && taken >= s.maxTeams };
}
/** Hackathon places taken. Ideathon teams don't hold one until they're shortlisted. */
export const takenCount = async (isDemo: boolean) =>
  Number((await q1(`select count(*) n from hk_registrations where is_demo = $1 and status in ('submitted','confirmed') and stage = 'hackathon'`, [isDemo]))!.n);

interface MemberIn { name: string; email: string; phone: string; college: string; branch: string; roll: string; year: number }
const clean = (v: unknown, max: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

/** Full validation used at submit. Returns cleaned members or throws with a message the student can act on. */
function validate(s: Settings, d: any, leaderEmail: string) {
  const members: MemberIn[] = (Array.isArray(d.members) ? d.members : []).map((m: any, i: number) => ({
    name: clean(m?.name, 80),
    email: i === 0 ? leaderEmail : clean(m?.email, 120).toLowerCase(),
    phone: clean(m?.phone, 20).replace(/[\s-]/g, '').replace(/^\+?91(?=\d{10}$)/, ''),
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

/** The caller's registration (as leader), or the team they belong to as a member (read-only, own pass only). */
async function myRegistration(user: { id: string; email: string }) {
  const own = await q1(`select * from hk_registrations where user_id = $1`, [user.id]);
  if (own) return { reg: own, asMember: null as string | null };
  const m = await q1(
    `select r.*, m.id as member_id from hk_members m join hk_registrations r on r.id = m.registration_id
      where m.email = $1 and m.position > 0 and r.status in ('submitted','waitlisted','confirmed') order by r.created_at desc limit 1`,
    [user.email],
  );
  return m ? { reg: m, asMember: m.member_id as string } : { reg: null, asMember: null };
}

// What every visitor's page loads, kept in memory so visitors don't wake the database (Neon's free plan has 400 running
// hours a month). Dropped after any change made through the API (see index.ts); the hour limit picks up direct database edits.
// ponytail: one server process; with several, share it through Redis.
let publicInfo: { full: Settings; taken: number; at: number } | null = null;
export const dropPublicInfo = () => { publicInfo = null; };

export function publicRoutes(): Router {
  const r = express.Router();
  r.get('/settings', async (_req, res) => {
    if (!publicInfo || Date.now() - publicInfo.at > 3600e3) {
      const now = await getSettings();
      publicInfo = { full: now, taken: await takenCount(now.demoMode), at: Date.now() };
    }
    const { full, taken } = publicInfo;
    const { upiAccountName, stayBoys, stayGirls, ...s } = full; // private: the bank holder's name, and where students sleep
    res.json({ ...s, taken, window: registrationWindow(full, taken), spotsLeft: s.maxTeams ? Math.max(0, s.maxTeams - taken) : null });
  });
  r.get('/announcements', async (_req, res) => {
    const s = await getSettings();
    res.json(await q(`select id, title, body, urgent, created_at from hk_announcements where is_demo = $1 order by created_at desc limit 20`, [s.demoMode]));
  });
  return r;
}

export function studentRoutes(): Router {
  const r = express.Router();
  r.use(requireUser);

  r.get('/me', async (req, res) => {
    const u = req.user!;
    const s = await getSettings();
    const { reg, asMember } = await myRegistration(u);
    if (!reg) return res.json({ user: u, registration: null, asMember: false });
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
    res.json({ user: u, asMember: !!asMember, registration: { ...rest, draft: asMember ? {} : draft }, members, payments, passes, checkins, fee: reg.fee_expected ?? feeFor(s, Math.max(1, (draft?.members || []).length)) });
  });

  // Autosave: the form calls this as the student types, so a refresh or a later sign-in resumes where they left off.
  r.put('/draft', rateLimit('draft', 120, 60, (req) => req.user!.id), express.json({ limit: '32kb' }), async (req, res) => {
    const u = req.user!;
    const s = await getSettings();
    const existing = await q1(`select id, status from hk_registrations where user_id = $1`, [u.id]);
    if (existing && existing.status !== 'draft') throw new HttpError(409, 'This registration is already submitted. Contact the organisers to change it.');
    if (!existing) {
      const taken = await takenCount(s.demoMode);
      const w = registrationWindow(s, taken);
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
    const out = await tx(async (c) => {
      const reg = (await c.query(`select * from hk_registrations where user_id = $1 for update`, [u.id])).rows[0];
      if (!reg) throw bad('Fill in the form first.');
      if (reg.status !== 'draft') return { already: true, reg };
      const { members, teamName, problem } = validate(s, reg.draft, u.email);
      // One submit at a time, so two simultaneous ones can't both take the final slot or the same person.
      await c.query('select pg_advisory_xact_lock(724002)');
      // Nobody can be on two active teams: same email or same phone number blocks the submit.
      const clash = (await c.query(
        `select m.email, m.phone, coalesce(r.team_name, r.ref) as team from hk_members m join hk_registrations r on r.id = m.registration_id
          where (m.email = any($1) or m.phone = any($5)) and r.status = any($2) and r.is_demo = $3 and r.id <> $4`,
        [members.map((m) => m.email), ACTIVE, reg.is_demo, reg.id, members.map((m) => m.phone)],
      )).rows;
      if (clash.length) {
        const x = clash[0];
        const mine = members.find((m) => m.email === x.email) ? x.email : `Phone ${x.phone}`;
        throw new HttpError(409, `${mine} is already registered in team "${x.team}". One person can only be in one team.`);
      }
      const taken = Number((await c.query(`select count(*) n from hk_registrations where is_demo = $1 and status in ('submitted','confirmed') and stage = 'hackathon'`, [reg.is_demo])).rows[0].n);
      const w = registrationWindow(s, taken);
      if (!w.open) throw new HttpError(409, w.reason);
      const status = w.waitlist ? 'waitlisted' : 'submitted';
      const fee = feeFor(s, members.length);
      const stage = 'hackathon';
      for (const [i, m] of members.entries()) {
        await c.query(
          `insert into hk_members (registration_id, position, name, email, phone, college, branch, roll_no, year) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [reg.id, i, m.name, m.email, m.phone, m.college, m.branch, m.roll, m.year],
        );
      }
      try {
        await c.query('savepoint s');
        const updated = (await c.query(
          `update hk_registrations set status = $2, team_name = $3, problem = $4, fee_expected = $5, stage = $6,
             idea_status = null, submitted_at = now(), updated_at = now() where id = $1 returning *`,
          [reg.id, status, teamName, problem, fee, stage],
        )).rows[0];
        await audit(u.email, 'registration.submit', reg.id, { status, fee, stage }, c);
        return { already: false, reg: updated, leader: members[0] };
      } catch (err: any) {
        if (err.code === '23505') throw new HttpError(409, 'That team name is taken. Pick another one.');
        throw err;
      }
    });
    if (!out.already && out.leader && out.reg.status === 'submitted') { // not the waiting list: this email asks them to pay
      sendMail({
        to: u.email, template: 'registration_received', registrationId: out.reg.id, by: 'system',
        mail: templates.registration_received(s, { name: out.leader.name, ref: out.reg.ref, team: out.reg.team_name, fee: out.reg.fee_expected }),
      }).catch((err) => console.error('[mail] registration_received', err.message));
    }
    res.json({ ok: true, status: out.reg.status, ref: out.reg.ref });
  });

  r.post('/cancel', express.json(), async (req, res) => {
    const u = req.user!;
    const reg = await q1(`select * from hk_registrations where user_id = $1`, [u.id]);
    if (!reg || reg.status === 'cancelled') throw bad('Nothing to cancel.');
    if (['approved', 'pending', 'under_review'].includes(reg.payment_status)) throw new HttpError(409, 'Your payment is being processed or already approved. Contact the organisers to cancel.');
    await pool.query(`update hk_registrations set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Cancelled by student', updated_at = now() where id = $1`, [reg.id]);
    await audit(u.email, 'registration.cancel', reg.id, {});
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
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    // Keep one unused upload per person: the free database holds 1 GB, and repeated uploads could fill it.
    await pool.query(`delete from hk_files f where f.owner_id = $1 and f.kind = 'receipt'
      and not exists (select 1 from hk_payments p where p.file_id = f.id) and not exists (select 1 from hk_stays x where x.file_id = f.id)`, [u.id]);
    const f = await q1(`insert into hk_files (owner_id, kind, mime, size, sha256, bytes) values ($1, 'receipt', $2, $3, $4, $5) returning id`, [u.id, mime, buf.length, sha, buf]);
    res.json({ fileId: f!.id, mime, size: buf.length });
  });

  // Step 2: attach the transaction details. Never auto-approves — an admin checks it against the bank account.
  r.post('/payment', rateLimit('payment', 15, 600, (req) => req.user!.id), express.json(), async (req, res) => {
    const u = req.user!;
    const s = await getSettings();
    if (!s.paymentsOpen) throw new HttpError(409, 'Payments are closed right now.');
    const utr = clean(req.body?.utr, 40).replace(/\s/g, '').toUpperCase();
    const amount = Number(req.body?.amount);
    const paidOn = String(req.body?.paidOn || '');
    if (!/^[A-Z0-9]{8,35}$/.test(utr)) throw bad('Enter the UPI transaction ID / UTR exactly as shown in your payment app (letters and numbers only).');
    if (!Number.isInteger(amount) || amount <= 0 || amount > 100000) throw bad('Enter the amount you paid, in rupees.');
    const day = Date.parse(paidOn);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || !day || day > Date.now() + 86400000 || day < Date.parse('2026-01-01')) throw bad('Enter the date you paid.');
    const out = await tx(async (c) => {
      const reg = (await c.query(`select * from hk_registrations where user_id = $1 for update`, [u.id])).rows[0];
      if (!reg || reg.status === 'draft') throw bad('Submit your registration first.');
      if (reg.status === 'waitlisted') throw new HttpError(409, "You're on the waiting list. Don't pay until we email you that a spot opened.");
      if (reg.status === 'cancelled') throw new HttpError(409, 'This registration was cancelled.');
      if (!['not_paid', 'rejected', 'resubmit'].includes(reg.payment_status)) throw new HttpError(409, 'Your payment is already submitted.');
      const file = (await c.query(`select id, sha256 from hk_files where id = $1 and owner_id = $2 and kind = 'receipt'`, [req.body?.fileId, u.id])).rows[0];
      if (!file) throw bad('Upload the receipt again.');
      if ((await c.query(`select 1 from hk_payments where file_id = $1`, [file.id])).rowCount) throw bad('Upload the receipt again.');
      const flags: string[] = [];
      if ((await c.query(`select 1 from hk_payments where upper(utr) = $1 and registration_id <> $2 and status <> 'superseded' union all select 1 from hk_stays where upper(utr) = $1`, [utr, reg.id])).rowCount) flags.push('duplicate_utr');
      if ((await c.query(`select 1 from hk_payments p join hk_files f on f.id = p.file_id where f.sha256 = $1 and p.registration_id <> $2`, [file.sha256, reg.id])).rowCount) flags.push('duplicate_receipt');
      if (amount !== reg.fee_expected) flags.push('amount_mismatch');
      await c.query(`update hk_payments set status = 'superseded' where registration_id = $1 and status in ('rejected','resubmit')`, [reg.id]);
      const pay = (await c.query(
        `insert into hk_payments (registration_id, file_id, utr, claimed_amount, paid_on, expected_amount, flags, stage) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [reg.id, file.id, utr, amount, paidOn, reg.fee_expected, flags, reg.stage],
      )).rows[0];
      await c.query(`update hk_registrations set payment_status = 'pending', updated_at = now() where id = $1`, [reg.id]);
      await audit(u.email, 'payment.submit', reg.id, { paymentId: pay.id, utr, amount, flags }, c);
      return { reg, flags, paymentId: pay.id as string };
    });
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
