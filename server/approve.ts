// One-click approval: one DB transaction for the money/identity part (idempotent, row-locked),
// then email and Sheets as separate jobs that can fail and be retried without re-approving.
import pg from 'pg';
import { tx, q, q1, pool, audit, randomCode, randomToken, getSettings, HttpError } from './core';
import { passPdf, qrPng, passQrData, PassInfo } from './pdf';
import { queueMail, sendMail, templates } from './mail';
import { onBuild, onMailResult, resendMail, wake, mailReady } from './outbox';
import { syncSheets, sheetsReady } from './sheets';

export interface Step { step: string; status: 'ok' | 'skipped' | 'mock' | 'failed' | 'queued'; detail?: string }

/** Creates a pass for every member that lacks one. Codes/tokens are CSPRNG; uniqueness is enforced by the DB. */
async function ensurePasses(c: pg.PoolClient, registrationId: string) {
  const missing = (await c.query(
    `select m.id from hk_members m left join hk_passes p on p.member_id = m.id where m.registration_id = $1 and p.id is null`,
    [registrationId],
  )).rows;
  for (const m of missing) {
    for (let attempt = 0; ; attempt++) {
      await c.query('savepoint pass');
      try {
        await c.query('insert into hk_passes (registration_id, member_id, token, code) values ($1, $2, $3, $4)', [registrationId, m.id, randomToken(), randomCode(8)]);
        await c.query('release savepoint pass');
        break;
      } catch (err: any) {
        await c.query('rollback to savepoint pass');
        if (err.code !== '23505' || attempt > 5) throw err; // code collision (1 in ~10^12): draw again
      }
    }
  }
  return missing.length;
}

export async function passesFor(registrationId: string, memberId?: string): Promise<(PassInfo & { id: string; member_id: string })[]> {
  return q(
    `select ps.id, ps.member_id, ps.token, ps.code, ps.status, m.name, m.email, m.college, r.team_name, r.ref
       from hk_passes ps join hk_members m on m.id = ps.member_id join hk_registrations r on r.id = ps.registration_id
      where ps.registration_id = $1 and ($2::uuid is null or ps.member_id = $2) order by m.position`,
    [registrationId, memberId || null],
  );
}

async function setJob(registrationId: string, kind: string, status: string, error?: string) {
  await pool.query(
    `insert into hk_jobs (registration_id, kind, status, attempts, last_error) values ($1, $2, $3, 1, $4)
     on conflict (registration_id, kind) do update set status = excluded.status, attempts = hk_jobs.attempts + 1,
       last_error = excluded.last_error, updated_at = now()`,
    [registrationId, kind, status, error || null],
  );
}

/** The approval email, put together when it is sent: QR images inline and the PDF attached. Null if the team has no approved payment any more. */
onBuild('approval', async (registrationId) => {
  const r = await q1(
    `select r.ref, r.team_name, l.name, l.email, p.verified_amount
       from hk_registrations r join hk_members l on l.registration_id = r.id and l.position = 0
       join hk_payments p on p.registration_id = r.id and p.status = 'approved' where r.id = $1`,
    [registrationId],
  );
  const passes = (await passesFor(registrationId)).filter((x) => x.status === 'active');
  if (!r || !passes.length) return null;
  const s = await getSettings();
  const cids = passes.map((x, i) => ({ name: x.name, code: x.code, cid: `pass${i}@infinitix` }));
  const attachments = [
    ...(await Promise.all(passes.map(async (x, i) => ({ filename: `qr-${i + 1}.png`, content: await qrPng(passQrData(x.token), 300), cid: cids[i].cid, contentType: 'image/png' })))),
    { filename: `${r.ref}-entry-pass.pdf`, content: await passPdf(passes, s), contentType: 'application/pdf' },
  ];
  return { mail: templates.payment_approved(s, { name: r.name, ref: r.ref, team: r.team_name, amount: r.verified_amount, passes: cids }), attachments };
});
/** Keeps the participant's "email" badge in step with the queue. */
onMailResult(async (row, status, error) => {
  if (row.template !== 'payment_approved' || !row.registration_id) return;
  await setJob(row.registration_id, 'approval_email', status === 'sent' ? 'ok' : status === 'queued' ? 'pending' : status, error);
});

const SUBJECT = 'Payment Confirmed – Your Hackathon Entry Pass';
const queueApproval = (c: pg.PoolClient | pg.Pool, reg: { id: string; email: string }, by: string, key?: string) =>
  queueMail({ to: reg.email, template: 'payment_approved', subject: SUBJECT, build: 'approval', registrationId: reg.id, by, priority: 1, key }, c);

/** "Retry" and "Send again" on the participant's page. */
export async function sendApprovalEmail(registrationId: string, by: string, force = false): Promise<Step> {
  const step = 'Confirmation email';
  const last = await q1(`select id, status from hk_email_log where registration_id = $1 and template = 'payment_approved' order by id desc limit 1`, [registrationId]);
  if (['sent', 'delivered'].includes(last?.status) && !force) return { step, status: 'skipped', detail: 'Already sent earlier' };
  let id: number | null = last ? Number(last.id) : null;
  if (!id) {
    const l = await q1(`select email from hk_members where registration_id = $1 and position = 0`, [registrationId]);
    id = await queueApproval(pool, { id: registrationId, email: l.email }, by);
  }
  const out = await resendMail(id!, by);
  return {
    step,
    status: out.status === 'sent' ? 'ok' : out.status === 'queued' ? 'queued' : out.status,
    detail: out.status === 'sent' ? 'Sent to the team leader' : out.status === 'mock' ? 'SMTP not configured: email rendered and logged, NOT sent'
      : out.status === 'queued' ? `Waiting to be sent; it is retried automatically${out.error ? ` (${out.error})` : ''}` : out.error,
  };
}

export async function runSheetsJob(registrationId: string, by: string): Promise<Step> {
  const out = await syncSheets(by);
  await setJob(registrationId, 'sheets', out.status, out.error);
  return {
    step: 'Google Sheets sync',
    status: out.status,
    detail: out.status === 'ok' ? 'Sheet updated' : out.status === 'mock' ? 'Sheets not configured: nothing written' : out.error,
  };
}

/** After an approval the sheet is updated in the background, one at a time: the organiser doesn't wait for Google. */
let sheetsLine: Promise<unknown> = Promise.resolve();
const sheetsLater = (registrationId: string, by: string) => {
  sheetsLine = sheetsLine.then(() => runSheetsJob(registrationId, by)).catch((err) => setJob(registrationId, 'sheets', 'failed', String(err.message).slice(0, 500)).catch(() => {}));
};

export async function approvePayment(paymentId: string, by: string, verifiedAmount: number, notes: string): Promise<{ steps: Step[]; already: boolean; registrationId: string }> {
  const steps: Step[] = [];
  const res = await tx(async (c) => {
    // Lock the registration first, then the payment: concurrent approvals queue here instead of racing.
    const p = (await c.query('select registration_id from hk_payments where id = $1', [paymentId])).rows[0];
    if (!p) throw new HttpError(404, 'Payment not found');
    const reg = (await c.query('select * from hk_registrations where id = $1 for update', [p.registration_id])).rows[0];
    const pay = (await c.query('select * from hk_payments where id = $1 for update', [paymentId])).rows[0];
    if (pay.status === 'approved') return { already: true, regId: reg.id, created: 0 };
    if (reg.payment_status === 'approved') throw new HttpError(409, 'Another payment for this registration is already approved.');
    if (!['pending', 'under_review', 'rejected', 'resubmit'].includes(pay.status)) throw new HttpError(409, `This submission is ${pay.status} and can't be approved.`);
    if (!['submitted', 'confirmed'].includes(reg.status)) throw new HttpError(409, `Registration is ${reg.status}; it can't be confirmed.`);
    if (!Number.isInteger(verifiedAmount) || verifiedAmount <= 0) throw new HttpError(400, 'Enter the amount you actually received.');
    // One bank transaction pays for one team. (A unique index in the database says the same, in case two organisers click together.)
    const twin = (await c.query(
      `select r.ref, r.team_name from hk_payments p join hk_registrations r on r.id = p.registration_id where upper(p.utr) = upper($1) and p.status = 'approved' and p.registration_id <> $2
       union all select r.ref, r.team_name from hk_stays x join hk_registrations r on r.id = x.registration_id where upper(x.utr) = upper($1) and x.pay_status = 'approved' limit 1`, [pay.utr, reg.id])).rows[0];
    if (twin) throw new HttpError(409, `Transaction ID ${pay.utr} is already approved for ${twin.team_name || 'another registration'} (${twin.ref}). Ask this team for their own payment.`);
    steps.push({ step: 'Validate registration and payment', status: 'ok' });

    await c.query(
      `update hk_payments set status = 'approved', verified_amount = $2, notes = coalesce(nullif($3, ''), notes), decided_by = $4, decided_at = now() where id = $1`,
      [paymentId, verifiedAmount, notes, by],
    );
    await c.query(`update hk_payments set status = 'superseded' where registration_id = $1 and id <> $2 and status in ('pending', 'under_review', 'resubmit')`, [reg.id, paymentId]);
    steps.push({ step: 'Payment marked Approved', status: 'ok', detail: `Rs. ${verifiedAmount} verified` });
    if (pay.stage === 'ideathon') {
      // Entry fee only: the team stays in review. Passes come after shortlisting and the hackathon fee.
      await c.query(`update hk_registrations set payment_status = 'approved', updated_at = now() where id = $1`, [reg.id]);
      await audit(by, 'payment.approve', reg.id, { paymentId, verifiedAmount, expected: pay.expected_amount, utr: pay.utr, notes, stage: 'ideathon' }, c);
      steps.push({ step: 'Ideathon fee recorded — team is now in the review queue', status: 'ok' });
      return { already: false, regId: reg.id, created: 0, ideathon: true };
    }
    await c.query(`update hk_registrations set payment_status = 'approved', status = 'confirmed', confirmed_at = now(), updated_at = now() where id = $1`, [reg.id]);
    steps.push({ step: 'Registration Confirmed', status: 'ok' });
    const created = await ensurePasses(c, reg.id);
    steps.push({ step: 'Entry passes, QR tokens and backup codes', status: 'ok', detail: `${created} created` });
    await c.query(`insert into hk_jobs (registration_id, kind, status) values ($1, 'approval_email', 'pending'), ($1, 'sheets', $2) on conflict do nothing`, [reg.id, sheetsReady() ? 'pending' : 'mock']);
    // Saved together with the approval: if the server stops right here, the email still goes out after the restart.
    const l = (await c.query(`select email from hk_members where registration_id = $1 and position = 0`, [reg.id])).rows[0];
    await queueApproval(c, { id: reg.id, email: l.email }, by, `approval:${paymentId}`);
    await audit(by, 'payment.approve', reg.id, { paymentId, verifiedAmount, expected: pay.expected_amount, utr: pay.utr, notes }, c);
    steps.push({ step: 'Audit log', status: 'ok' });
    return { already: false, regId: reg.id, created };
  });

  if (res.already) {
    return { already: true, registrationId: res.regId, steps: [{ step: 'Already approved', status: 'skipped', detail: 'Nothing changed: no duplicate passes, emails or rows' }] };
  }
  if ('ideathon' in res) {
    const r = await q1(`select r.ref, r.idea_file is not null as has_file, l.name, l.email from hk_registrations r join hk_members l on l.registration_id = r.id and l.position = 0 where r.id = $1`, [res.regId]);
    const s = await getSettings();
    const out = await sendMail({
      to: r.email, template: 'idea_fee_approved', registrationId: res.regId, by,
      mail: templates.idea_fee_approved(s, { name: r.name, ref: r.ref, uploaded: r.has_file }),
    }).catch((err) => ({ status: 'failed' as const, error: err.message as string }));
    steps.push({ step: 'Confirmation email', status: out.status === 'sent' ? 'ok' : (out.status as Step['status']), detail: out.status === 'sent' ? `Sent to ${r.email}` : out.status === 'mock' ? 'SMTP not configured: email logged, NOT sent' : out.error });
    return { already: false, registrationId: res.regId, steps };
  }
  // The email (with its PDF) and the sheet start only after this answer has left: building them keeps our small server busy, and the
  // organiser should be able to go on with the next payment at once. Nothing may be awaited between here and the return.
  setImmediate(() => { wake(); if (sheetsReady()) sheetsLater(res.regId, by); });
  steps.push({ step: 'Confirmation email', status: mailReady() ? 'queued' : 'mock', detail: mailReady() ? 'Being sent now; retried automatically if the mail service is down' : 'SMTP not configured: email rendered and logged, NOT sent' });
  steps.push({ step: 'Google Sheets sync', status: sheetsReady() ? 'queued' : 'mock', detail: sheetsReady() ? 'Being updated now' : 'Sheets not configured: nothing written' });
  steps.push({ step: 'Dashboard statistics', status: 'ok', detail: 'Read live from the database' });
  return { already: false, registrationId: res.regId, steps };
}
