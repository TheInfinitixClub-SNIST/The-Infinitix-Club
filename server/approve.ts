// One-click approval: one DB transaction for the money/identity part (idempotent, row-locked),
// then email and Sheets as separate jobs that can fail and be retried without re-approving.
import pg from 'pg';
import { tx, q, q1, pool, audit, randomCode, randomToken, getSettings, HttpError } from './core';
import { passPdf, qrPng, passQrData, PassInfo } from './pdf';
import { sendMail, templates } from './mail';
import { syncSheets } from './sheets';

export interface Step { step: string; status: 'ok' | 'skipped' | 'mock' | 'failed'; detail?: string }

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

/** Sends the approval email with QR images inline and the PDF attached. Skips if already sent unless `force`. */
export async function sendApprovalEmail(registrationId: string, by: string, force = false): Promise<Step> {
  const job = await q1(`select status from hk_jobs where registration_id = $1 and kind = 'approval_email'`, [registrationId]);
  if (job?.status === 'ok' && !force) return { step: 'Confirmation email', status: 'skipped', detail: 'Already sent earlier' };
  const r = await q1(
    `select r.ref, r.team_name, l.name, l.email, p.verified_amount
       from hk_registrations r join hk_members l on l.registration_id = r.id and l.position = 0
       join hk_payments p on p.registration_id = r.id and p.status = 'approved' where r.id = $1`,
    [registrationId],
  );
  if (!r) return { step: 'Confirmation email', status: 'failed', detail: 'No approved payment' };
  const s = await getSettings();
  const passes = (await passesFor(registrationId)).filter((x) => x.status === 'active');
  const cids = passes.map((x, i) => ({ name: x.name, code: x.code, cid: `pass${i}@infinitix` }));
  const attachments = [
    ...(await Promise.all(passes.map(async (x, i) => ({ filename: `qr-${i + 1}.png`, content: await qrPng(passQrData(x.token), 300), cid: cids[i].cid, contentType: 'image/png' })))),
    { filename: `${r.ref}-entry-pass.pdf`, content: await passPdf(passes, s), contentType: 'application/pdf' },
  ];
  const out = await sendMail({
    to: r.email,
    mail: templates.payment_approved(s, { name: r.name, ref: r.ref, team: r.team_name, amount: r.verified_amount, passes: cids }),
    template: 'payment_approved',
    registrationId,
    by,
    attachments,
  });
  const status = out.status === 'sent' ? 'ok' : out.status;
  await setJob(registrationId, 'approval_email', status, out.error);
  return {
    step: 'Confirmation email',
    status: status as Step['status'],
    detail: out.status === 'sent' ? `Accepted by Gmail for ${r.email}` : out.status === 'mock' ? 'SMTP not configured: email rendered and logged, NOT sent' : out.error,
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
    await c.query(`insert into hk_jobs (registration_id, kind, status) values ($1, 'approval_email', 'pending'), ($1, 'sheets', 'pending') on conflict do nothing`, [reg.id]);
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
  try {
    const s = await getSettings();
    await passPdf(await passesFor(res.regId), s);
    steps.push({ step: 'PDF entry pass', status: 'ok' });
  } catch (err: any) {
    steps.push({ step: 'PDF entry pass', status: 'failed', detail: err.message });
  }
  steps.push(await sendApprovalEmail(res.regId, by).catch((err) => ({ step: 'Confirmation email', status: 'failed' as const, detail: err.message })));
  steps.push(await runSheetsJob(res.regId, by).catch((err) => ({ step: 'Google Sheets sync', status: 'failed' as const, detail: err.message })));
  steps.push({ step: 'Dashboard statistics', status: 'ok', detail: 'Read live from the database' });
  return { already: false, registrationId: res.regId, steps };
}
