// A payment proof, whoever enters it: the student on the payment page, or an organiser through Manual entry.
import type pg from 'pg';
import crypto from 'node:crypto';
import { audit, bad, HttpError, pool } from './core';

export interface PaymentIn { utr: string; amount: number; paidOn: string }

export function readPayment(b: any): PaymentIn {
  const utr = String(b?.utr ?? '').normalize('NFKC').replace(/[\s-]/g, '').toUpperCase().slice(0, 40);
  const amount = Number(b?.amount);
  const paidOn = String(b?.paidOn || '');
  if (!/^[A-Z0-9]{8,35}$/.test(utr)) throw bad('Enter the UPI transaction ID / UTR exactly as shown in your payment app (letters and numbers only).');
  if (!Number.isInteger(amount) || amount <= 0 || amount > 100000) throw bad('Enter the amount you paid, in rupees.');
  const day = Date.parse(paidOn);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || !day || day > Date.now() + 86400000 || day < Date.parse('2026-01-01')) throw bad('Enter the date you paid.');
  return { utr, amount, paidOn };
}

/** Saves a receipt for its owner. Keeps one unused upload per person, so repeated uploads can't fill the database. */
export async function storeReceipt(ownerId: string, buf: Buffer, mime: string): Promise<string> {
  await pool.query(`delete from hk_files f where f.owner_id = $1 and f.kind = 'receipt'
    and not exists (select 1 from hk_payments p where p.file_id = f.id) and not exists (select 1 from hk_stays x where x.file_id = f.id)`, [ownerId]);
  return (await pool.query(`insert into hk_files (owner_id, kind, mime, size, sha256, bytes) values ($1, 'receipt', $2, $3, $4, $5) returning id`,
    [ownerId, mime, buf.length, crypto.createHash('sha256').update(buf).digest('hex'), buf])).rows[0].id;
}

/** Who else used this transaction ID (team fee or accommodation), and whether that one is already approved. */
async function usedBy(c: pg.PoolClient, utr: string, regId: string) {
  return (await c.query(
    `select r.ref, r.team_name, p.status = 'approved' as approved from hk_payments p join hk_registrations r on r.id = p.registration_id
      where upper(p.utr) = $1 and p.registration_id <> $2 and p.status <> 'superseded'
     union all select r.ref, r.team_name, x.pay_status = 'approved' from hk_stays x join hk_registrations r on r.id = x.registration_id where upper(x.utr) = $1
     order by 3 desc limit 1`, [utr, regId])).rows[0] as { ref: string; team_name: string | null; approved: boolean } | undefined;
}

/**
 * Attaches a payment to a registration the caller has locked, and marks it "to be checked". Never approves anything.
 * A transaction ID that is already approved for another team is refused; one that is only claimed by another team is flagged, so that
 * somebody typing your ID first can't stop you from paying. Organisers (`strict`) are always stopped, because they can look it up.
 */
export async function recordPayment(c: pg.PoolClient, reg: any, p: PaymentIn, fileId: string, ownerId: string, by: string, strict: boolean): Promise<string> {
  const file = /^[0-9a-f-]{36}$/.test(fileId) ? (await c.query(`select id, sha256 from hk_files where id = $1 and owner_id = $2 and kind = 'receipt'`, [fileId, ownerId])).rows[0] : null;
  if (!file || (await c.query(`select 1 from hk_payments where file_id = $1 union all select 1 from hk_stays where file_id = $1`, [file.id])).rowCount) throw bad('Upload the payment screenshot again.');
  const flags: string[] = [];
  const other = await usedBy(c, p.utr, reg.id);
  if (other && (strict || other.approved)) {
    throw new HttpError(409, strict
      ? `Transaction ID ${p.utr} is already used by ${other.team_name || 'another team'} (${other.ref}).`
      : 'This transaction ID has already been used for another registration. Check the ID in your payment app. If it is correct, please contact us.');
  }
  if (other) flags.push('duplicate_utr');
  if ((await c.query(`select 1 from hk_payments p join hk_files f on f.id = p.file_id where f.sha256 = $1 and p.registration_id <> $2`, [file.sha256, reg.id])).rowCount) flags.push('duplicate_receipt');
  if (p.amount !== reg.fee_expected) flags.push('amount_mismatch');
  await c.query(`update hk_payments set status = 'superseded' where registration_id = $1 and status in ('rejected','resubmit')`, [reg.id]);
  const id = (await c.query(
    `insert into hk_payments (registration_id, file_id, utr, claimed_amount, paid_on, expected_amount, flags, stage) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
    [reg.id, file.id, p.utr, p.amount, p.paidOn, reg.fee_expected, flags, reg.stage])).rows[0].id as string;
  await c.query(`update hk_registrations set payment_status = 'pending', pay_by = null, updated_at = now() where id = $1`, [reg.id]);
  await audit(by, 'payment.submit', reg.id, { paymentId: id, utr: p.utr, amount: p.amount, flags }, c);
  return id;
}
