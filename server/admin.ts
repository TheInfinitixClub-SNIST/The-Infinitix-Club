// /claude admin API. Every route checks the caller's role on the server (requirePerm); the UI only hides buttons.
import express, { Router, Request, Response } from 'express';
import crypto from 'node:crypto';
import { q, q1, tx, pool, audit, getSettings, DEFAULT_SETTINGS, kv, HttpError, bad, env, PAYMENT_STATUS_LABEL } from './core';
import { requirePerm, can, permsOf, Role, rateLimit } from './auth';
import { approvePayment, sendApprovalEmail, runSheetsJob, passesFor } from './approve';
import { passPdf } from './pdf';
import { sendMail, templates, mailReady, TemplateName } from './mail';
import { syncSheets, sheetsReady, serviceAccountEmail } from './sheets';
import { buildReports, toCsv } from './reports';
import { sniff } from './student';
import { fileUpload } from './uploads';
import { ACTIVE, counts, lockPlaces, phone10, placesChanged, promoteTeam, refuseClashes } from './places';
import { queueMail } from './mail';
import { resendMail, wake, DAILY_LIMIT } from './outbox';
import { mountManual } from './manual';
import { mountSystem } from './system';
import { mountAdminIdeas } from './ideas';
import { mountAdminStays } from './stays';
import { mountAdminBuses } from './buses';

const demoParam = async (v: unknown) => (v === '1' ? true : v === '0' ? false : (await getSettings()).demoMode);
const pageOf = (v: unknown, size: number) => Math.max(0, (Number(v) || 1) - 1) * size;
const text = (v: unknown, max = 2000) => String(v ?? '').trim().slice(0, max);

export function adminRoutes(): Router {
  const r = express.Router();
  r.use((req, _res, next) => (req.user && req.role ? next() : next(new HttpError(req.user ? 403 : 401, req.user ? 'This Google account is not an organiser.' : 'Please sign in.'))));

  r.get('/me', (req, res) => res.json({ user: req.user, role: req.role, perms: permsOf(req.role) }));
  mountAdminIdeas(r, demoParam);
  mountAdminStays(r, demoParam);
  mountAdminBuses(r, demoParam);
  mountManual(r);
  mountSystem(r);

  // ---------- Overview ----------
  r.get('/overview', requirePerm('regs.view'), async (req, res) => {
    const demo = await demoParam(req.query.demo);
    const s = await getSettings();
    const money = can(req.role, 'pay.view');
    const [c] = await q(
      `select count(*) filter (where status not in ('draft','cancelled')) as registrations,
              count(*) filter (where status = 'draft') as drafts,
              count(*) filter (where status = 'waitlisted') as waitlisted,
              count(*) filter (where status = 'confirmed') as confirmed,
              count(*) filter (where status = 'cancelled') as cancelled,
              count(*) filter (where payment_status = 'not_paid' and status in ('submitted')) as not_paid,
              count(*) filter (where payment_status = 'pending') as pending,
              count(*) filter (where payment_status = 'under_review') as under_review,
              count(*) filter (where payment_status = 'approved') as approved,
              count(*) filter (where payment_status = 'rejected') as rejected,
              count(*) filter (where payment_status = 'resubmit') as resubmit,
              count(*) filter (where payment_status = 'refunded') as refunded,
              coalesce(sum(fee_expected) filter (where status in ('submitted','confirmed')), 0) as expected_revenue
         from hk_registrations where is_demo = $1`, [demo]);
    const [p] = await q(
      `select count(m.*) as participants from hk_members m join hk_registrations r on r.id = m.registration_id
        where r.is_demo = $1 and r.status not in ('draft','cancelled')`, [demo]);
    const [a] = await q(
      `select count(ps.*) filter (where ps.status = 'active') as passes, count(ci.*) as checked_in
         from hk_passes ps join hk_registrations r on r.id = ps.registration_id
         left join hk_checkins ci on ci.pass_id = ps.id and ci.reversed_at is null where r.is_demo = $1`, [demo]);
    const [rev] = await q(
      `select coalesce(sum(p.verified_amount), 0) as verified from hk_payments p join hk_registrations r on r.id = p.registration_id
        where r.is_demo = $1 and p.status = 'approved'`, [demo]);
    const daily = await q(
      `select to_char(d, 'YYYY-MM-DD') as day,
              (select count(*) from hk_registrations r where r.is_demo = $1 and (r.submitted_at at time zone 'Asia/Kolkata')::date = d) as registrations,
              (select coalesce(sum(p.verified_amount),0) from hk_payments p join hk_registrations r on r.id = p.registration_id
                where r.is_demo = $1 and p.status = 'approved' and (p.decided_at at time zone 'Asia/Kolkata')::date = d) as revenue,
              (select count(*) from hk_payments p join hk_registrations r on r.id = p.registration_id
                where r.is_demo = $1 and p.status = 'approved' and (p.decided_at at time zone 'Asia/Kolkata')::date = d) as approvals
         from generate_series((now() at time zone 'Asia/Kolkata')::date - 20, (now() at time zone 'Asia/Kolkata')::date, '1 day') d`, [demo]);
    const colleges = await q(
      // "SNIST", "Snist" and "S.N.I.S.T" are one college: group on letters/digits only, show the most common spelling.
      // Group spellings together: "Snist", "SNIST" and the autocomplete's "Sreenidhi … (SNIST)" all key on "snist".
      // Double backslashes: a template string drops single ones, and then the regex never matches.
      `select mode() within group (order by m.college) as college, count(*) n from hk_members m join hk_registrations r on r.id = m.registration_id
        where r.is_demo = $1 and r.status not in ('draft','cancelled')
        group by lower(regexp_replace(coalesce(substring(m.college from '\\(([^()]+)\\)\\s*$'), m.college), '[^a-zA-Z0-9]', '', 'g')) order by 2 desc limit 8`, [demo]);
    const hourly = await q(
      `select to_char(date_trunc('hour', ci.created_at at time zone 'Asia/Kolkata'), 'DD Mon HH24:00') as hour, count(*) n
         from hk_checkins ci join hk_passes ps on ps.id = ci.pass_id join hk_registrations r on r.id = ps.registration_id
        where r.is_demo = $1 and ci.reversed_at is null group by date_trunc('hour', ci.created_at at time zone 'Asia/Kolkata') order by 1 limit 48`, [demo]);
    const recentRegs = await q(
      `select r.id, r.ref, r.team_name, r.submitted_at, l.name from hk_registrations r join hk_members l on l.registration_id = r.id and l.position = 0
        where r.is_demo = $1 and r.submitted_at is not null order by r.submitted_at desc limit 6`, [demo]);
    const recentPays = money ? await q(
      `select p.id, r.id as registration_id, r.ref, r.team_name, p.claimed_amount, p.status, p.created_at, p.decided_at, p.decided_by, p.flags
         from hk_payments p join hk_registrations r on r.id = p.registration_id where r.is_demo = $1 and p.status <> 'superseded'
        order by greatest(p.created_at, coalesce(p.decided_at, p.created_at)) desc limit 8`, [demo]) : [];
    const recentCheckins = await q(
      `select ci.created_at, ci.gate, ci.by_email, m.name, r.team_name from hk_checkins ci join hk_passes ps on ps.id = ci.pass_id
         join hk_members m on m.id = ps.member_id join hk_registrations r on r.id = ps.registration_id
        where r.is_demo = $1 and ci.reversed_at is null order by ci.created_at desc limit 6`, [demo]);
    const [j] = await q(
      `select count(*) filter (where j.kind = 'sheets' and j.status = 'failed') as failed_sheets
         from hk_jobs j join hk_registrations r on r.id = j.registration_id where r.is_demo = $1`, [demo]);
    const [flagged] = await q(
      `select count(*) n from hk_payments p join hk_registrations r on r.id = p.registration_id
        where r.is_demo = $1 and p.status in ('pending','under_review') and cardinality(p.flags) > 0`, [demo]);
    const { taken, waiting } = await counts(demo);
    const free = s.maxTeams ? Math.max(0, s.maxTeams - taken) : null;
    const [stuck] = await q(`select count(*) filter (where status = 'failed') as failed, count(*) filter (where status in ('pending', 'processing') and created_at < now() - interval '15 minutes') as late from hk_email_log where created_at > now() - interval '30 days'`);
    const started = Number(c.registrations) + Number(c.drafts) + Number(c.cancelled);
    const alerts: { level: 'info' | 'warn' | 'error'; text: string }[] = [];
    if (s.demoMode) alerts.push({ level: 'warn', text: 'Demo mode is ON: new registrations are marked as demo data and kept apart from real ones.' });
    if (!mailReady()) alerts.push({ level: 'warn', text: 'Email is not configured (SMTP app password missing): emails are rendered and logged as "mock", not sent.' });
    if (!sheetsReady()) alerts.push({ level: 'warn', text: 'Google Sheets is not configured: syncs are recorded as "mock".' });
    if (!env.googleClientId) alerts.push({ level: 'error', text: 'Google sign-in is not configured (GOOGLE_CLIENT_ID / SECRET missing).' });
    if (Number(flagged.n)) alerts.push({ level: 'error', text: `${flagged.n} payment submission(s) flagged (duplicate transaction ID, reused receipt or amount mismatch).` });
    if (Number(stuck.failed)) alerts.push({ level: 'error', text: `${stuck.failed} email(s) could not be delivered. Open Email and press "Send again".` });
    if (Number(stuck.late)) alerts.push({ level: 'warn', text: `${stuck.late} email(s) are waiting to be sent. They are retried automatically; see System for the reason.` });
    if (Number(j.failed_sheets)) alerts.push({ level: 'warn', text: `${j.failed_sheets} Google Sheets sync(s) failed.` });
    if (waiting) alerts.push(free ? { level: 'warn', text: `${waiting} team(s) are on the waiting list and ${free} place(s) are free. Promote the next team${s.autoPromote ? '' : ', or switch on automatic promotion in Settings'}.` } : { level: 'info', text: `${waiting} team(s) on the waiting list.` });
    if (s.maintenance) alerts.push({ level: 'error', text: 'Maintenance mode is ON: students can\'t register, pay or change anything. Clear the message in Settings to end it.' });
    if (!s.contactPhone && !s.supportWhatsapp) alerts.push({ level: 'warn', text: 'No support phone or WhatsApp number is set (Settings), so students only see the email address.' });
    const N = (v: unknown) => Number(v || 0);
    res.json({
      demo,
      stats: {
        registrations: N(c.registrations), participants: N(p.participants), teams: N(c.registrations), drafts: N(c.drafts),
        waitlisted: N(c.waitlisted), confirmed: N(c.confirmed), cancelled: N(c.cancelled),
        notPaid: N(c.not_paid), pending: N(c.pending), underReview: N(c.under_review), approved: N(c.approved),
        rejected: N(c.rejected), resubmit: N(c.resubmit), refunded: N(c.refunded),
        verifiedRevenue: money ? N(rev.verified) : null, expectedRevenue: money ? N(c.expected_revenue) : null,
        slotsLeft: free, maxTeams: s.maxTeams,
        passes: N(a.passes), checkedIn: N(a.checked_in), yetToArrive: N(a.passes) - N(a.checked_in),
        conversion: started ? Math.round((N(c.confirmed) / started) * 100) : 0,
      },
      daily: daily.map((d) => ({ day: d.day, registrations: N(d.registrations), revenue: money ? N(d.revenue) : 0, approvals: N(d.approvals) })),
      colleges: colleges.map((x) => ({ college: x.college, n: N(x.n) })),
      hourly: hourly.map((x) => ({ hour: x.hour, n: N(x.n) })),
      recentRegs, recentPays, recentCheckins, alerts,
      integrations: { email: mailReady(), sheets: sheetsReady(), google: !!env.googleClientId },
    });
  });

  r.get('/badges', async (req, res) => {
    const demo = await demoParam(req.query.demo);
    const [b] = await q(
      `select (select count(*) from hk_registrations where is_demo = $1 and payment_status in ('pending','under_review')) as pending,
              (select count(*) from hk_email_log where status = 'failed' and created_at > now() - interval '30 days') as failed_emails,
              (select count(*) from hk_jobs j join hk_registrations r on r.id = j.registration_id where r.is_demo = $1 and j.kind = 'sheets' and j.status = 'failed') as failed_sheets,
              exists(select 1 from hk_registrations where is_demo = $1 and idea_status is not null) as has_ideas`, [demo]);
    res.json({ hasIdeas: can(req.role, 'ideas.review') && b.has_ideas, pending: can(req.role, 'pay.view') ? Number(b.pending) : 0, failedEmails: Number(b.failed_emails), failedSheets: Number(b.failed_sheets) });
  });

  // ---------- Participants & teams ----------
  const SORT: Record<string, string> = { date: 'r.submitted_at', name: 'm.name', team: 'r.team_name', college: 'm.college', ref: 'r.ref', payment: 'r.payment_status' };
  r.get('/participants', requirePerm('regs.view'), async (req, res) => {
    const demo = await demoParam(req.query.demo);
    const size = Math.min(100, Number(req.query.size) || 25);
    const where: string[] = ['r.is_demo = $1', `r.status <> 'draft'`];
    const args: unknown[] = [demo];
    const add = (sql: string, v: unknown) => { args.push(v); where.push(sql.replace('?', `$${args.length}`)); };
    if (req.query.q) add(`(m.name ilike ? or m.email ilike $${args.length + 1} or m.phone ilike $${args.length + 1} or r.ref ilike $${args.length + 1} or r.team_name ilike $${args.length + 1} or m.college ilike $${args.length + 1})`, `%${text(req.query.q, 80)}%`);
    if (req.query.status) add('r.status = ?', text(req.query.status, 20));
    if (req.query.payment) add('r.payment_status = ?', text(req.query.payment, 20));
    if (req.query.college) add('m.college ilike ?', `%${text(req.query.college, 80)}%`);
    if (req.query.attendance === 'in') where.push('ci.id is not null');
    if (req.query.attendance === 'out') where.push(`ci.id is null and ps.status = 'active'`);
    if (req.query.pass) add('coalesce(ps.status, \'none\') = ?', text(req.query.pass, 20));
    const sort = SORT[String(req.query.sort)] || 'r.submitted_at';
    const dir = req.query.dir === 'asc' ? 'asc' : 'desc';
    const base = `from hk_members m join hk_registrations r on r.id = m.registration_id
      join hk_users u on u.id = r.user_id
      left join hk_members l on l.registration_id = r.id and l.position = 0
      left join hk_passes ps on ps.member_id = m.id
      left join hk_checkins ci on ci.pass_id = ps.id and ci.reversed_at is null
      left join hk_jobs je on je.registration_id = r.id and je.kind = 'approval_email'
      where ${where.join(' and ')}`;
    const total = Number((await q1(`select count(*) n ${base}`, args))!.n);
    const rows = await q(
      `select m.id as member_id, r.id as registration_id, r.ref, m.name, m.position, case when m.position = 0 then u.picture end as picture,
              m.email, m.phone, m.college, m.branch, m.roll_no, m.year, r.team_name, l.name as leader, r.submitted_at, r.status,
              r.payment_status, coalesce(je.status, 'none') as email_status, coalesce(ps.status, 'none') as pass_status, ps.id as pass_id,
              ci.created_at as checked_in_at
       ${base} order by ${sort} ${dir} nulls last, r.ref, m.position limit ${size} offset ${pageOf(req.query.page, size)}`,
      args,
    );
    res.json({ total, rows, size });
  });

  r.get('/teams', requirePerm('regs.view'), async (req, res) => {
    const demo = await demoParam(req.query.demo);
    const like = req.query.q ? `%${text(req.query.q, 80)}%` : null;
    const status = text(req.query.status, 20) || null;
    const page = Math.min(1000, Math.max(0, Math.floor(Number(req.query.page) || 0)));
    res.json(await q(
      `select r.id, r.ref, r.team_name, r.status, r.payment_status, r.fee_expected, r.submitted_at, r.source, r.pay_by,
              json_agg(json_build_object('id', m.id, 'name', m.name, 'email', m.email, 'position', m.position, 'pass', ps.status, 'in', ci.created_at is not null) order by m.position) as members
         from hk_registrations r join hk_members m on m.registration_id = r.id
         left join hk_passes ps on ps.member_id = m.id left join hk_checkins ci on ci.pass_id = ps.id and ci.reversed_at is null
        where r.is_demo = $1 and r.status <> 'draft' and ($2::text is null or r.team_name ilike $2 or r.ref ilike $2) and ($3::text is null or r.status = $3)
        group by r.id order by ${status === 'waitlisted' ? 'r.submitted_at, r.id' : 'r.submitted_at desc'} limit 60 offset $4`, [demo, like, status, page * 60]));
  });

  r.get('/registrations/:id', requirePerm('regs.view'), async (req, res) => {
    const reg = await q1(
      `select r.id, r.ref, r.status, r.payment_status, r.team_name, r.problem, r.fee_expected, r.is_demo, r.created_at, r.submitted_at,
              r.confirmed_at, r.cancelled_at, r.cancelled_by, r.cancel_reason, r.source, r.pay_by, r.promoted_at, u.email as account_email, u.picture, u.name as account_name
         from hk_registrations r join hk_users u on u.id = r.user_id where r.id = $1`, [req.params.id]);
    if (!reg) throw new HttpError(404, 'Registration not found');
    const members = await q(
      `select m.*, ps.id as pass_id, ps.status as pass_status, ps.revoked_reason, ci.id as checkin_id, ci.created_at as checked_in_at, ci.gate, ci.by_email
         from hk_members m left join hk_passes ps on ps.member_id = m.id left join hk_checkins ci on ci.pass_id = ps.id and ci.reversed_at is null
        where m.registration_id = $1 order by m.position`, [reg.id]);
    const money = can(req.role, 'pay.view');
    res.json({
      registration: reg,
      members,
      payments: money ? await q(`select p.*, f.mime, f.size from hk_payments p join hk_files f on f.id = p.file_id where p.registration_id = $1 order by p.created_at desc`, [reg.id]) : [],
      jobs: await q(`select kind, status, attempts, last_error, updated_at from hk_jobs where registration_id = $1`, [reg.id]),
      emails: await q(`select id, to_email, subject, template, status, error, created_at, sent_by from hk_email_log where registration_id = $1 order by created_at desc limit 30`, [reg.id]),
      audit: await q(`select at, actor, action, detail from hk_audit where registration_id = $1 order by at desc limit 50`, [reg.id]),
    });
  });

  r.patch('/members/:id', requirePerm('regs.edit'), express.json(), async (req, res) => {
    const m = await q1(`select * from hk_members where id = $1`, [req.params.id]);
    if (!m) throw new HttpError(404, 'Member not found');
    const b = req.body || {};
    const next = {
      name: b.name !== undefined ? text(b.name, 80) : m.name,
      phone: b.phone !== undefined ? phone10(b.phone) : m.phone,
      college: b.college !== undefined ? text(b.college, 120) : m.college,
      branch: b.branch !== undefined ? text(b.branch, 60) : m.branch,
      roll_no: b.roll_no !== undefined ? text(b.roll_no, 30).toUpperCase() : m.roll_no,
      year: b.year !== undefined ? Number(b.year) : m.year,
      // The leader's email is their Google identity and can't be edited here.
      email: m.position > 0 && b.email !== undefined ? text(b.email, 120).toLowerCase() : m.email,
    };
    if (next.name.length < 2 || !/^[6-9]\d{9}$/.test(next.phone) || next.college.length < 2 || !(next.year >= 1 && next.year <= 6)) throw bad('Check the edited fields: name, 10-digit mobile number, college and year are needed.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(next.email)) throw bad('Invalid email.');
    const changed = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== m[k]).map(([k, v]) => [k, { from: m[k], to: v }]));
    await tx(async (c) => {
      if (changed.email || changed.phone) { // the same rule as at registration: one person, one team
        await lockPlaces(c);
        const reg = (await c.query(`select id, status, is_demo from hk_registrations where id = $1`, [m.registration_id])).rows[0];
        if (ACTIVE.includes(reg.status)) await refuseClashes(c, [next], reg.is_demo, reg.id);
        if ((await c.query(`select 1 from hk_members where registration_id = $1 and id <> $2 and (email = $3 or phone = $4)`, [m.registration_id, m.id, next.email, next.phone])).rowCount) throw new HttpError(409, 'Another member of this team already has that email or phone number.');
      }
      await c.query(`update hk_members set name=$2, phone=$3, college=$4, branch=$5, year=$6, email=$7, roll_no=$8 where id = $1`, [m.id, next.name, next.phone, next.college, next.branch, next.year, next.email, next.roll_no]);
      await audit(req.user!.email, 'member.edit', m.registration_id, { memberId: m.id, changed }, c);
    });
    res.json({ ok: true });
  });

  r.post('/registrations/:id/action', requirePerm('regs.edit'), express.json(), async (req, res) => {
    const action = String(req.body?.action);
    const reason = text(req.body?.reason, 300);
    const by = req.user!.email;
    if (action === 'promote') { await promoteTeam(String(req.params.id), by); return void res.json({ ok: true }); }
    const s = await getSettings();
    await tx(async (c) => {
      await lockPlaces(c);
      const reg = (await c.query(`select * from hk_registrations where id = $1 for update`, [req.params.id])).rows[0];
      if (!reg) throw new HttpError(404, 'Not found');
      if (action === 'cancel') {
        if (!reason) throw bad('Give a reason.');
        if (!ACTIVE.includes(reg.status)) throw new HttpError(409, `This registration is already ${reg.status}.`);
        await c.query(`update hk_registrations set status = 'cancelled', cancelled_by = 'organiser', cancelled_at = now(), cancel_reason = $2, pay_by = null, updated_at = now() where id = $1`, [reg.id, reason]);
        await c.query(`update hk_passes set status = 'revoked', revoked_reason = 'Registration cancelled', revoked_by = $2, revoked_at = now() where registration_id = $1 and status = 'active'`, [reg.id, by]);
      } else if (action === 'restore') {
        if (reg.status !== 'cancelled') throw bad('Only cancelled registrations can be restored.');
        if (reg.payment_status === 'refunded') throw new HttpError(409, 'This team was refunded. Register it again with a new payment (Manual entry).');
        const people = (await c.query(`select email, phone from hk_members where registration_id = $1`, [reg.id])).rows;
        if (!people.length) throw new HttpError(409, 'This registration was never submitted, so there is nothing to restore.');
        await refuseClashes(c, people, reg.is_demo, reg.id);
        const n = await counts(reg.is_demo, c);
        if (s.maxTeams > 0 && n.taken >= s.maxTeams) throw new HttpError(409, `All ${s.maxTeams} places are taken. Free a place, or raise "Max teams" in Settings first.`);
        try {
          await c.query(`update hk_registrations set status = case when payment_status = 'approved' then 'confirmed' else 'submitted' end, cancelled_at = null, cancelled_by = null, cancel_reason = null, updated_at = now() where id = $1`, [reg.id]);
        } catch (err: any) {
          if (err.code === '23505') throw new HttpError(409, `Another team now uses the name "${reg.team_name}".`);
          throw err;
        }
        // Cancelling revoked the passes of a paid team; they work again now. Passes revoked for another reason stay revoked.
        if (reg.payment_status === 'approved') await c.query(`update hk_passes set status = 'active', revoked_reason = null, revoked_by = null, revoked_at = null where registration_id = $1 and revoked_reason = 'Registration cancelled'`, [reg.id]);
      } else throw bad('Unknown action');
      await audit(by, `registration.${action}`, reg.id, { reason }, c);
    });
    placesChanged();
    res.json({ ok: true });
  });

  r.get('/registrations/:id/passes.pdf', requirePerm('regs.view'), async (req, res) => {
    const passes = await passesFor(String(req.params.id), req.query.member ? String(req.query.member) : undefined);
    if (!passes.length) throw new HttpError(404, 'No passes yet');
    res.setHeader('content-type', 'application/pdf');
    res.setHeader('content-disposition', `attachment; filename="${passes[0].ref}-entry-pass.pdf"`);
    res.send(Buffer.from(await passPdf(passes, await getSettings())));
  });

  r.post(['/passes/:id/revoke', '/passes/:id/restore'], requirePerm('passes.manage'), express.json(), async (req, res) => {
    const reason = text(req.body?.reason, 300);
    const revoke = req.path.endsWith('/revoke');
    if (revoke && !reason) throw bad('Give a reason for revoking.');
    const ps = await q1(
      revoke
        ? `update hk_passes set status = 'revoked', revoked_reason = $2, revoked_by = $3, revoked_at = now() where id = $1 and status = 'active' returning registration_id`
        : `update hk_passes p set status = 'active', revoked_reason = null, revoked_by = null, revoked_at = null from hk_registrations r
            where p.id = $1 and r.id = p.registration_id and r.payment_status = 'approved' and r.status = 'confirmed' returning p.registration_id`,
      revoke ? [req.params.id, reason, req.user!.email] : [req.params.id],
    );
    if (!ps) throw new HttpError(409, revoke ? 'Pass is not active.' : 'Pass can only be restored for a confirmed, paid registration.');
    await audit(req.user!.email, `pass.${revoke ? 'revoke' : 'restore'}`, ps.registration_id, { passId: req.params.id, reason });
    res.json({ ok: true });
  });

  // ---------- Payments ----------
  r.get('/payments', requirePerm('pay.view'), async (req, res) => {
    const demo = await demoParam(req.query.demo);
    const status = text(req.query.status, 20) || null;
    const like = req.query.q ? `%${text(req.query.q, 80)}%` : null;
    res.json(await q(
      `select p.id, p.registration_id, p.utr, p.claimed_amount, p.expected_amount, p.verified_amount, p.paid_on, p.status, p.flags, p.auto_check, p.stage,
              p.created_at, p.decided_at, p.decided_by, p.reason, p.notes, p.file_id, f.mime, r.ref, r.team_name, r.status as reg_status,
              l.name as leader, l.email, l.phone, l.college,
              (select count(*) from hk_payments d where upper(d.utr) = upper(p.utr) and d.id <> p.id and d.status <> 'superseded') as utr_dupes
         from hk_payments p join hk_registrations r on r.id = p.registration_id join hk_files f on f.id = p.file_id
         join hk_members l on l.registration_id = r.id and l.position = 0
        where r.is_demo = $1 and p.status <> 'superseded' and ($2::text is null or p.status = $2 or ($2 = 'open' and p.status in ('pending','under_review')))
          and ($3::text is null or r.ref ilike $3 or l.name ilike $3 or p.utr ilike $3 or r.team_name ilike $3)
        order by (p.status in ('pending','under_review')) desc, p.created_at asc limit 500`, [demo, status, like]));
  });

  r.post('/payments/:id/decision', requirePerm('pay.decide'), express.json(), async (req, res) => {
    const decision = String(req.body?.decision);
    const notes = text(req.body?.notes, 1000);
    const reason = text(req.body?.reason, 300);
    const by = req.user!.email;
    if (decision === 'approve') return res.json(await approvePayment(String(req.params.id), by, Number(req.body?.verifiedAmount), notes));

    const s = await getSettings();
    const out = await tx(async (c) => {
      // Registration first, then payment: the same order as an approval, so an "approve" and a "reject" clicked together queue up instead of blocking each other.
      await c.query(`select 1 from hk_registrations where id = (select registration_id from hk_payments where id = $1) for update`, [req.params.id]);
      const pay = (await c.query(`select p.*, r.ref from hk_payments p join hk_registrations r on r.id = p.registration_id where p.id = $1 for update of p`, [req.params.id])).rows[0];
      if (!pay) throw new HttpError(404, 'Payment not found');
      const set = async (pStatus: string, rStatus: string) => {
        await c.query(`update hk_payments set status = $2, reason = nullif($3, ''), notes = coalesce(nullif($4, ''), notes), decided_by = $5, decided_at = now() where id = $1`, [pay.id, pStatus, reason, notes, by]);
        await c.query(`update hk_registrations set payment_status = $2, updated_at = now() where id = $1`, [pay.registration_id, rStatus]);
      };
      if (decision === 'review') {
        if (!['pending'].includes(pay.status)) throw new HttpError(409, `Payment is ${pay.status}.`);
        await set('under_review', 'under_review');
      } else if (decision === 'reject' || decision === 'resubmit') {
        if (!['pending', 'under_review'].includes(pay.status)) throw new HttpError(409, `Payment is ${pay.status}.`);
        if (!reason) throw bad('Give the reason the student will see.');
        await set(decision === 'reject' ? 'rejected' : 'resubmit', decision === 'reject' ? 'rejected' : 'resubmit');
      } else if (decision === 'refund') {
        if (pay.status !== 'approved') throw new HttpError(409, 'Only approved payments can be refunded.');
        if (!reason) throw bad('Give a reason for the refund.');
        await set('refunded', 'refunded');
        await c.query(`update hk_registrations set status = 'cancelled', cancelled_by = 'organiser', cancelled_at = now(), cancel_reason = $2 where id = $1`, [pay.registration_id, `Refunded: ${reason}`]);
        await c.query(`update hk_passes set status = 'revoked', revoked_reason = 'Refunded', revoked_by = $2, revoked_at = now() where registration_id = $1 and status = 'active'`, [pay.registration_id, by]);
      } else throw bad('Unknown decision');
      await audit(by, `payment.${decision}`, pay.registration_id, { paymentId: pay.id, reason, notes }, c);
      let queued = false;
      if (decision === 'reject' || decision === 'resubmit') { // saved together with the decision, so the student always hears about it
        const l = (await c.query(`select name, email from hk_members where registration_id = $1 and position = 0`, [pay.registration_id])).rows[0];
        queued = (await queueMail({
          to: l.email, template: `payment_${decision === 'reject' ? 'rejected' : 'resubmit'}`, registrationId: pay.registration_id, by, priority: 2, key: `${decision}:${pay.id}`,
          mail: (decision === 'reject' ? templates.payment_rejected : templates.payment_resubmit)(s, { name: l.name, ref: pay.ref, reason }),
        }, c)) !== null;
      }
      return { queued };
    });
    wake();
    if (decision === 'refund') placesChanged();
    res.json({ ok: true, email: out.queued ? (mailReady() ? 'queued' : 'mock') : undefined });
  });

  r.post('/registrations/:id/retry', requirePerm('mail.send'), express.json(), async (req, res) => {
    const job = String(req.body?.job);
    const reg = await q1(`select payment_status from hk_registrations where id = $1`, [req.params.id]);
    if (reg?.payment_status !== 'approved') throw new HttpError(409, 'Registration is not approved.');
    const step = job === 'sheets' ? await runSheetsJob(String(req.params.id), req.user!.email) : await sendApprovalEmail(String(req.params.id), req.user!.email, req.body?.force === true);
    await audit(req.user!.email, `retry.${job}`, String(req.params.id), { status: step.status });
    res.json(step);
  });

  r.post('/registrations/:id/email', requirePerm('mail.send'), express.json(), async (req, res) => {
    const subject = text(req.body?.subject, 150);
    const body = text(req.body?.body, 5000);
    if (!subject || !body) throw bad('Subject and message are required.');
    const s = await getSettings();
    const to = await q(`select name, email from hk_members where registration_id = $1 and position = 0`, [req.params.id]); // leader only, to stay within the mail limit
    const results: object[] = [];
    for (const m of to) results.push({ to: m.email, ...(await sendMail({ to: m.email, template: 'custom', registrationId: String(req.params.id), by: req.user!.email, mail: templates.custom(s, { name: m.name, subject, body }) })) });
    res.json({ results });
  });

  // ---------- Gate ----------
  const personFields = `ps.id as pass_id, ps.status as pass_status, ps.revoked_reason, m.id as member_id, m.name, m.college, m.position,
    case when m.position = 0 then u.picture end as picture, r.ref, r.team_name, r.status as reg_status, r.payment_status,
    ci.id as checkin_id, ci.created_at as checked_in_at, ci.gate as checked_in_gate, ci.by_email as checked_in_by`;
  const personJoin = `from hk_passes ps join hk_members m on m.id = ps.member_id join hk_registrations r on r.id = ps.registration_id
    join hk_users u on u.id = r.user_id left join hk_checkins ci on ci.pass_id = ps.id and ci.reversed_at is null`;
  const verdict = (p: any) =>
    !p ? { result: 'invalid', message: 'No entry pass matches this code.' }
      : p.pass_status !== 'active' ? { result: 'invalid', message: `Pass revoked${p.revoked_reason ? `: ${p.revoked_reason}` : ''}.` }
      : p.payment_status !== 'approved' || p.reg_status !== 'confirmed' ? { result: 'invalid', message: 'Registration is not confirmed / payment not approved.' }
      : p.checkin_id ? { result: 'already', message: 'Already checked in.' }
      : { result: 'valid', message: 'Valid pass. Check the person matches, then confirm.' };

  r.get('/gate/lookup', requirePerm('gate.scan'), async (req, res) => {
    const raw = text(req.query.q, 200);
    const demo = await demoParam(req.query.demo);
    if (raw.startsWith('HKPASS:')) {
      const p = await q1(`select ${personFields} ${personJoin} where ps.token = $1`, [raw.slice(7)]);
      return res.json({ method: 'qr', person: p, ...verdict(p) });
    }
    const code = raw.toUpperCase().replace(/[\s-]/g, '');
    const maybeCode = /^[A-Z0-9]{8}$/.test(code);
    if (maybeCode) {
      const p = /^[A-HJ-NP-Z2-9]{8}$/.test(code) ? await q1(`select ${personFields} ${personJoin} where ps.code = $1`, [code]) : null;
      if (p) return res.json({ method: 'code', person: p, ...verdict(p) });
    }
    if (raw.length < 3) throw bad('Scan a pass, type the 8-character code, or search 3+ letters.');
    const like = `%${raw}%`;
    const list = await q(`select ${personFields} ${personJoin} where r.is_demo = $2 and (m.name ilike $1 or r.ref ilike $1 or r.team_name ilike $1 or m.phone like $1) order by m.name limit 15`, [like, demo]);
    // A registration ID (HI-ABCDEF) and many names are 8 characters too, so it is a wrong code only if it finds nobody either.
    if (maybeCode && !list.length) {
      // Throttle wrong codes per volunteer so the 8-character space can't be brute-forced.
      if ((await kv.incr(`gatefail:${req.user!.email}`, 300)) > 25) throw new HttpError(429, 'Too many wrong codes. Wait 5 minutes.');
      return res.json({ method: 'code', person: null, ...verdict(null) });
    }
    res.json({ method: 'search', matches: list.map((p) => ({ person: p, ...verdict(p) })) });
  });

  r.post('/gate/checkin', requirePerm('gate.scan'), express.json(), async (req, res) => {
    const s = await getSettings();
    if (!s.checkinOpen) throw new HttpError(409, 'Check-in is disabled in Settings.');
    const method = ['qr', 'code', 'search'].includes(req.body?.method) ? req.body.method : 'search';
    const gate = text(req.body?.gate, 40) || 'Main gate';
    const p = await q1(`select ${personFields} ${personJoin} where ps.id = $1`, [req.body?.passId]);
    const v = verdict(p);
    if (v.result === 'invalid') throw new HttpError(409, v.message);
    try {
      const ci = await q1(`insert into hk_checkins (pass_id, gate, by_email, method) values ($1, $2, $3, $4) returning id, created_at`, [p.pass_id, gate, req.user!.email, method]);
      await audit(req.user!.email, 'checkin', null, { passId: p.pass_id, ref: p.ref, name: p.name, gate, method });
      res.json({ result: 'checked_in', at: ci!.created_at });
    } catch (err: any) {
      if (err.code !== '23505') throw err;
      // Another gate got there first (the unique index decides): report who.
      const again = await q1(`select ${personFields} ${personJoin} where ps.id = $1`, [p.pass_id]);
      // The same volunteer at the same gate, moments ago: our first reply got lost on a bad connection and their phone asked again.
      if (again.checked_in_by === req.user!.email && again.checked_in_gate === gate && Date.now() - Date.parse(again.checked_in_at) < 120_000) return void res.json({ result: 'checked_in', at: again.checked_in_at });
      res.status(409).json({ result: 'already', person: again, message: `Already checked in at ${again.checked_in_gate} by ${again.checked_in_by}.` });
    }
  });

  r.post('/checkins/:id/reverse', requirePerm('checkin.reverse'), express.json(), async (req, res) => {
    const reason = text(req.body?.reason, 300);
    if (!reason) throw bad('A reason is required to reverse a check-in.');
    const ci = await q1(`update hk_checkins set reversed_at = now(), reversed_by = $2, reverse_reason = $3 where id = $1 and reversed_at is null returning pass_id`, [req.params.id, req.user!.email, reason]);
    if (!ci) throw new HttpError(409, 'Check-in not found or already reversed.');
    await audit(req.user!.email, 'checkin.reverse', null, { checkinId: req.params.id, passId: ci.pass_id, reason });
    res.json({ ok: true });
  });

  r.get('/attendance', requirePerm('gate.scan'), async (req, res) => {
    const demo = await demoParam(req.query.demo);
    const rows = await q(`select ${personFields} ${personJoin} where r.is_demo = $1 and ps.status = 'active' and r.status = 'confirmed' order by ci.created_at desc nulls last, m.name`, [demo]);
    const recent = await q(
      `select ci.id, ci.created_at, ci.gate, ci.by_email, ci.method, ci.reversed_at, ci.reverse_reason, m.name, r.team_name, r.ref
         from hk_checkins ci join hk_passes ps on ps.id = ci.pass_id join hk_members m on m.id = ps.member_id join hk_registrations r on r.id = ps.registration_id
        where r.is_demo = $1 order by ci.created_at desc limit 50`, [demo]);
    res.json({ total: rows.length, checkedIn: rows.filter((x) => x.checkin_id).length, people: rows, recent });
  });

  // ---------- Email ----------
  r.get('/emails', requirePerm('mail.send'), async (req, res) => {
    const status = text(req.query.status, 10) || null;
    const like = req.query.q ? `%${text(req.query.q, 80)}%` : null;
    const [n] = await q(`select count(*) filter (where status in ('pending', 'processing')) as waiting, count(*) filter (where status = 'failed') as failed, count(*) filter (where sent_at > now() - interval '24 hours') as today from hk_email_log`);
    res.json({
      ready: mailReady(), from: env.smtp.from, waiting: Number(n.waiting), failed: Number(n.failed), sentToday: Number(n.today), dailyLimit: DAILY_LIMIT || null,
      log: await q(`select e.id, e.registration_id, r.ref, e.to_email, e.subject, e.template, e.status, e.error, e.attempts, e.next_attempt_at, e.sent_at, e.delivered_at, e.created_at, e.sent_by
                      from hk_email_log e left join hk_registrations r on r.id = e.registration_id
                     where ($1::text is null or e.status = $1 or ($1 = 'waiting' and e.status in ('pending', 'processing'))) and ($2::text is null or e.to_email ilike $2 or e.subject ilike $2 or r.ref ilike $2)
                     order by e.created_at desc limit 200`, [status, like]),
    });
  });
  r.post('/emails/:id/resend', requirePerm('mail.send'), rateLimit('resend', 60, 60, (q) => q.user!.id), async (req, res) => {
    const out = await resendMail(Number(req.params.id) || 0, req.user!.email);
    await audit(req.user!.email, 'email.resend', null, { emailId: req.params.id, result: out.status });
    res.json(out);
  });
  /** After an outage: everything that failed goes back into the queue. */
  r.post('/emails/retry-failed', requirePerm('mail.send'), async (req, res) => {
    const n = (await pool.query(`update hk_email_log set status = 'pending', attempts = 0, next_attempt_at = now() where status = 'failed' and error is distinct from 'No longer needed' and error not like 'Refused by the mailbox%'`)).rowCount;
    await audit(req.user!.email, 'email.retry_failed', null, { emails: n });
    wake();
    res.json({ ok: true, queued: n });
  });
  r.get('/emails/:id/html', requirePerm('mail.send'), async (req, res) => {
    const e = await q1(`select html from hk_email_log where id = $1`, [req.params.id]);
    if (!e) throw new HttpError(404, 'Not found');
    res.setHeader('content-security-policy', "default-src 'none'; img-src * data: cid:; style-src 'unsafe-inline'; sandbox");
    res.type('html').send(e.html || '<p style="font-family:sans-serif">This email is put together when it is sent, so there is nothing to show yet.</p>');
  });
  r.get('/email-preview/:template', requirePerm('mail.send'), async (req, res) => {
    const s = await getSettings();
    const sample = { name: 'Asha Reddy', ref: 'HI-DEMO42', team: 'Byte Benders', fee: 398, amount: 398, utr: '412345678901', reason: 'Amount does not match', subject: 'Schedule update', body: 'The opening ceremony now starts at 9:30 AM.\n\nSee you there!', passes: [{ name: 'Asha Reddy', code: 'K7M9X2P4', cid: 'x' }],
      nights: [s.startsAt.slice(0, 10)], room: 'non_ac', allotment: 'Room 204', groups: [{ title: 'Girls hostel', names: ['Asha Reddy'], details: s.stayGirls || 'Hostel name, address and map link' }],
      payBy: new Date(Date.now() + 86400_000), note: 'Bus coordinator: 90000 00000', people: [{ name: 'Asha Reddy', am: { stop: 'Uppal X Roads', time: '7:40 AM', bus: '12' }, pm: null }] };
    const t = templates[req.params.template as TemplateName];
    if (!t) throw new HttpError(404, 'Unknown template');
    res.setHeader('content-security-policy', "default-src 'none'; img-src * data:; style-src 'unsafe-inline'; sandbox");
    res.type('html').send((t as any)(s, sample).html);
  });

  // ---------- Announcements ----------
  r.get('/announcements', requirePerm('regs.view'), async (_req, res) => {
    const s = await getSettings();
    res.json(await q(`select * from hk_announcements where is_demo = $1 order by created_at desc`, [s.demoMode]));
  });
  r.post('/announcements', requirePerm('announce'), express.json(), async (req, res) => {
    const title = text(req.body?.title, 150);
    const body = text(req.body?.body, 5000);
    if (!title || !body) throw bad('Title and message are required.');
    const s = await getSettings();
    const a = await q1(`insert into hk_announcements (title, body, urgent, is_demo, created_by) values ($1,$2,$3,$4,$5) returning id`, [title, body, req.body?.urgent === true, s.demoMode, req.user!.email]);
    await audit(req.user!.email, 'announcement.create', null, { id: a!.id, title, email: !!req.body?.email });
    let emailing = 0;
    if (req.body?.email === true) {
      const to = await q(`select m.name, m.email, m.registration_id from hk_members m join hk_registrations r on r.id = m.registration_id where r.is_demo = $1 and r.status = 'confirmed' and m.position = 0`, [s.demoMode]); // leaders only
      emailing = to.length;
      // Queued all together and sent in the background, after more important emails. A restart in the middle loses nobody and emails nobody twice.
      await tx(async (c) => {
        for (const m of to) await queueMail({ to: m.email, template: 'announcement', registrationId: m.registration_id, by: req.user!.email, priority: 9, key: `announce:${a!.id}:${m.registration_id}`, mail: templates.custom(s, { name: m.name, subject: title, body }) }, c);
        await c.query(`update hk_announcements set emailed_at = now() where id = $1`, [a!.id]);
      });
      wake();
    }
    res.json({ ok: true, id: a!.id, emailing });
  });
  r.delete('/announcements/:id', requirePerm('announce'), async (req, res) => {
    await pool.query(`delete from hk_announcements where id = $1`, [req.params.id]);
    await audit(req.user!.email, 'announcement.delete', null, { id: req.params.id });
    res.json({ ok: true });
  });

  // ---------- Evaluation: judges score on paper, organisers type each sheet in (one row per team per judge) ----------
  r.get('/eval', requirePerm('eval'), async (req, res) => {
    const demo = await demoParam(req.query.demo);
    const s = await getSettings();
    const teams = await q(
      `select r.id, r.ref, r.team_name, r.problem,
              (select count(*) from hk_checkins c join hk_passes ps on ps.id = c.pass_id where ps.registration_id = r.id and c.reversed_at is null) as checked_in,
              coalesce((select json_agg(json_build_object('id', sc.id, 'judge', sc.judge, 'scores', sc.scores, 'total', sc.total, 'comment', sc.comment) order by sc.judge)
                          from hk_scores sc where sc.registration_id = r.id), '[]') as sheets
         from hk_registrations r where r.is_demo = $1 and r.status = 'confirmed' order by r.team_name`, [demo]);
    res.json({ criteria: s.evalCriteria, max: 10, teams });
  });
  r.put('/eval/:id', requirePerm('eval'), express.json(), async (req, res) => {
    const s = await getSettings();
    const judge = text(req.body?.judge, 60).replace(/\s+/g, ' ');
    if (!judge) throw bad('Enter the judge name (as on the paper sheet).');
    const scores: Record<string, number> = {};
    for (const c of s.evalCriteria) {
      const v = Number(req.body?.scores?.[c]);
      if (!Number.isFinite(v) || v < 0 || v > 10) throw bad(`${c}: enter marks from 0 to 10.`);
      scores[c] = Math.round(v * 2) / 2; // paper sheets allow half marks
    }
    const total = Object.values(scores).reduce((a, b) => a + b, 0);
    const reg = await q1(`select id from hk_registrations where id = $1 and status = 'confirmed'`, [req.params.id]);
    if (!reg) throw bad('Only confirmed teams can be scored.');
    await pool.query(
      `insert into hk_scores (registration_id, judge, scores, total, comment, entered_by) values ($1,$2,$3,$4,$5,$6)
       on conflict (registration_id, judge) do update set scores = excluded.scores, total = excluded.total, comment = excluded.comment, entered_by = excluded.entered_by, updated_at = now()`,
      [reg.id, judge, JSON.stringify(scores), total, text(req.body?.comment, 500) || null, req.user!.email]);
    await audit(req.user!.email, 'eval.score', reg.id, { judge, total });
    res.json({ ok: true, total });
  });
  r.delete('/eval/score/:id', requirePerm('eval'), async (req, res) => {
    const row = await q1(`delete from hk_scores where id = $1 returning registration_id, judge`, [req.params.id]);
    if (row) await audit(req.user!.email, 'eval.delete', row.registration_id, { judge: row.judge });
    res.json({ ok: true });
  });

  // ---------- Settings ----------
  r.get('/settings', requirePerm('regs.view'), async (_req, res) => res.json(await getSettings()));
  r.put('/settings', requirePerm('settings'), express.json({ limit: '64kb' }), async (req, res) => {
    const cur = await getSettings();
    const b = req.body || {};
    const next: any = { ...cur };
    for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
      // The hostel addresses are edited on the Accommodation page; an old Settings tab must not overwrite them.
      if (!(k in b) || ['qrFileId', 'qrFee', 'ideathon', 'stayBoys', 'stayGirls'].includes(k)) continue;
      const v = b[k];
      if (typeof def === 'number') { if (!Number.isFinite(Number(v)) || Number(v) < 0) throw bad(`${k} must be a number`); next[k] = Math.round(Number(v)); }
      else if (typeof def === 'boolean') next[k] = v === true;
      else if (Array.isArray(def)) next[k] = (Array.isArray(v) ? v : []).map((x: unknown) => text(x, 300)).filter(Boolean).slice(0, 30);
      else next[k] = text(v, 600);
    }
    if (!['per_member', 'per_team'].includes(next.feeMode) || !['team', 'individual'].includes(next.teamMode)) throw bad('Invalid fee or team mode');
    if (next.teamMin < 1 || next.teamMax < next.teamMin || next.teamMax > 6) throw bad('Team size must be 1–6, min ≤ max');
    for (const k of ['startsAt', 'endsAt', 'regOpensAt', 'regClosesAt', 'ideaDeadline']) if (next[k] && Number.isNaN(Date.parse(next[k]))) throw bad(`${k} is not a valid date`);
    if (next.upiId && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(next.upiId)) throw bad('UPI ID looks wrong (expected name@bank)');
    for (const k of ['contactPhone', 'supportWhatsapp', 'eventPhone']) if (next[k] && phone10(next[k]).replace(/\D/g, '').length < 10) throw bad('Support numbers need at least 10 digits.');
    for (const k of ['contactEmail', 'helpEmail']) if (next[k] && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(next[k])) throw bad(`${next[k]} is not a valid email address.`);
    if (next.payHours > 720 || next.claimHours > 720) throw bad('Payment deadlines can be at most 720 hours (30 days).');
    const changed = Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify((cur as any)[k]));
    await pool.query(`update hk_settings set data = $1, updated_at = now(), updated_by = $2 where id = 1`, [JSON.stringify(next), req.user!.email]);
    await audit(req.user!.email, 'settings.update', null, { changed: Object.fromEntries(changed.map((k) => [k, { from: (cur as any)[k], to: next[k] }])) });
    placesChanged(); // a higher limit may give waiting teams a place
    res.json(next);
  });
  r.post('/settings/qr', requirePerm('settings'), fileUpload(), async (req: Request, res: Response) => {
    const buf = req.body as Buffer;
    const mime = Buffer.isBuffer(buf) ? sniff(buf) : null;
    if (!mime || mime === 'application/pdf') throw bad('Upload the QR as PNG, JPG or WEBP.');
    const f = await q1(`insert into hk_files (owner_id, kind, mime, size, sha256, bytes) values ($1, 'payment_qr', $2, $3, $4, $5) returning id`,
      [req.user!.id, mime, buf.length, crypto.createHash('sha256').update(buf).digest('hex'), buf]);
    await pool.query(`update hk_settings set data = data || jsonb_build_object('qrFileId', $1::text, 'qrFee', $3::int), updated_at = now(), updated_by = $2 where id = 1`, [f!.id, req.user!.email, (await getSettings()).fee]);
    await audit(req.user!.email, 'settings.qr', null, { fileId: f!.id });
    res.json({ fileId: f!.id });
  });
  r.post('/demo/purge', requirePerm('settings'), express.json(), async (req, res) => {
    if (req.body?.confirm !== 'DELETE DEMO DATA') throw bad('Type the confirmation text.');
    const out = await tx(async (c) => {
      const n = (await c.query(`delete from hk_registrations where is_demo = true`)).rowCount;
      await c.query(`delete from hk_announcements where is_demo = true`);
      await c.query(`delete from hk_files f where f.kind = 'receipt' and not exists (select 1 from hk_payments p where p.file_id = f.id) and not exists (select 1 from hk_stays x where x.file_id = f.id)`);
      await audit(req.user!.email, 'demo.purge', null, { registrations: n }, c);
      return n;
    });
    res.json({ deleted: out });
  });

  // ---------- Admins ----------
  r.get('/admins', requirePerm('admins'), async (_req, res) => res.json(await q(`select a.*, u.name, u.picture, u.last_login_at from hk_admins a left join hk_users u on u.email = a.email order by a.created_at`)));
  r.post('/admins', requirePerm('admins'), express.json(), async (req, res) => {
    const email = text(req.body?.email, 120).toLowerCase();
    const role = String(req.body?.role) as Role;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad('Enter the Google email of the organiser.');
    if (!['super', 'payment', 'coordinator', 'gate'].includes(role)) throw bad('Pick a role.');
    if (email === req.user!.email && role !== 'super') throw bad("You can't demote yourself.");
    await pool.query(`insert into hk_admins (email, role, added_by) values ($1, $2, $3) on conflict (email) do update set role = excluded.role, active = true`, [email, role, req.user!.email]);
    await audit(req.user!.email, 'admin.set', null, { email, role });
    res.json({ ok: true });
  });
  r.delete('/admins/:email', requirePerm('admins'), async (req, res) => {
    const email = String(req.params.email).toLowerCase();
    if (email === req.user!.email) throw bad("You can't remove yourself.");
    await pool.query(`delete from hk_admins where email = $1`, [email]);
    await audit(req.user!.email, 'admin.remove', null, { email });
    res.json({ ok: true });
  });

  r.get('/audit', requirePerm('audit'), async (req, res) => {
    const like = req.query.q ? `%${text(req.query.q, 80)}%` : null;
    res.json(await q(`select a.*, r.ref from hk_audit a left join hk_registrations r on r.id = a.registration_id
                       where ($1::text is null or a.action ilike $1 or a.actor ilike $1 or r.ref ilike $1) order by a.at desc limit 300`, [like]));
  });

  // ---------- Sheets & exports ----------
  r.get('/sheets', requirePerm('sheets'), async (_req, res) => {
    const meta = (await q1(`select value from hk_meta where key = 'sheets'`))?.value || null;
    const failed = await q(`select j.registration_id, r.ref, j.last_error, j.updated_at from hk_jobs j join hk_registrations r on r.id = j.registration_id where j.kind = 'sheets' and j.status = 'failed'`);
    res.json({ ready: sheetsReady(), sheetId: env.sheetId || null, serviceAccount: serviceAccountEmail(), meta, failed });
  });
  r.post('/sheets/sync', requirePerm('sheets'), rateLimit('sheets', 10, 60), async (req, res) => {
    const out = await syncSheets(req.user!.email);
    if (out.status !== 'failed') await pool.query(`update hk_jobs set status = $1, updated_at = now() where kind = 'sheets' and status = 'failed'`, [out.status]);
    await audit(req.user!.email, 'sheets.sync', null, { status: out.status });
    res.json(out);
  });

  const MONEY_TABS = new Set(['Approved Payments', 'Pending Payments', 'Rejected Payments', 'Revenue Summary']);
  r.get('/export/:tab', requirePerm('export'), async (req, res) => {
    const demo = await demoParam(req.query.demo);
    const reports = await buildReports(demo);
    const tab = String(req.params.tab).replace(/\.csv$/, '');
    if (!reports[tab]) throw new HttpError(404, 'Unknown report');
    if (MONEY_TABS.has(tab) && !can(req.role, 'pay.view')) throw new HttpError(403, "Your role can't export payment reports.");
    await audit(req.user!.email, 'export', null, { tab, demo });
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="${(demo ? 'DEMO-' : '') + tab.replace(/\s+/g, '-')}.csv"`);
    res.send(toCsv(reports[tab]));
  });

  return r;
}

export { PAYMENT_STATUS_LABEL };
