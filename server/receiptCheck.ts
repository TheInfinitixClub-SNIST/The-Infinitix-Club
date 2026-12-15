// Automatic pre-check of payment screenshots with free OCR (tesseract.js). Advisory only: it NEVER approves a payment.
// It reads the screenshot and checks four things against what the student typed: the UTR, the exact amount,
// a "successful" status and our payee (UPI ID or payee name). All four pass → 'auto_verified' ("partially verified");
// anything missing → 'needs_review' ("under verification"). An organiser still checks the bank and clicks Approve.
import os from 'node:os';
import { createWorker } from 'tesseract.js';
import { q, q1, getSettings } from './core';

export type AutoCheck = {
  status: 'auto_verified' | 'needs_review';
  checks: { utr: boolean; amount: boolean; success: boolean; payee: boolean };
  reasons: string[];
  at: string;
};

// OCR mixes up look-alike characters; normalise both sides the same way before comparing.
const norm = (s: string) => s.toUpperCase().replace(/O/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/[^A-Z0-9]/g, '');

/** A payee name counts as seen when 2+ of its words (4+ letters) are on the screenshot, or its only word is. */
const nameSeen = (flat: string, name: string) => {
  const w = name.split(/\s+/).filter((x) => x.length >= 4);
  return w.length > 0 && w.filter((x) => flat.includes(norm(x))).length >= Math.min(2, w.length);
};

/** Pure check on OCR text, kept separate so it can be tested without images. */
export function judgeText(text: string, p: { utr: string; amount: number; flags: string[] }, payee: { upiId: string; names: string[] }): AutoCheck {
  const flat = norm(text);
  const lower = text.toLowerCase();
  const amt = String(p.amount);
  const checks = {
    utr: p.utr.length >= 8 && flat.includes(norm(p.utr)),
    // "₹398", "Rs 398", "398.00", "₹ 398" — the number must stand alone, so 1398 or 3980 don't count.
    amount: new RegExp(`(^|[^0-9.,])${amt}(\\.0{1,2})?(?![0-9])`).test(text.replace(/,/g, '')),
    success: /success|completed|paid\b|money sent|sent to|payment done|transferred/.test(lower) && !/failed|declined|cancelled|reversed|pending|processing/.test(lower),
    // Apps show the UPI ID (often masked to its last 4 digits + handle) or the bank account holder's name.
    payee: (!!payee.upiId && (flat.includes(norm(payee.upiId.split('@')[0])) || flat.includes(norm(payee.upiId.replace(/^.*(.{4}@)/, '$1')))))
      || payee.names.some((n) => nameSeen(flat, n)),
  };
  const reasons: string[] = [];
  if (!checks.utr) reasons.push('UTR not found on the screenshot');
  if (!checks.amount) reasons.push(`Amount ₹${amt} not found`);
  if (!checks.success) reasons.push('No "successful" status visible');
  if (!checks.payee) reasons.push('Our UPI ID / payee name not visible');
  if (p.flags.length) reasons.push('Payment has flags (duplicate or mismatch)');
  return { status: reasons.length ? 'needs_review' : 'auto_verified', checks, reasons, at: new Date().toISOString() };
}

// ponytail: one OCR at a time, fresh worker per check (frees ~150 MB on the 512 MB free instance between runs).
// Swap for a long-lived worker pool if uploads ever queue up.
let chain: Promise<unknown> = Promise.resolve();

export function checkReceipt(paymentId: string): Promise<AutoCheck | null> {
  const run = chain.then(() => doCheck(paymentId));
  chain = run.catch(() => {});
  return run;
}

async function doCheck(paymentId: string): Promise<AutoCheck | null> {
  const p = await q1(
    `select p.id, p.utr, p.expected_amount, p.flags, f.mime, f.bytes from hk_payments p join hk_files f on f.id = p.file_id where p.id = $1`, [paymentId]);
  if (!p) return null;
  const s = await getSettings();
  let result: AutoCheck;
  if (!String(p.mime).startsWith('image/')) {
    result = { status: 'needs_review', checks: { utr: false, amount: false, success: false, payee: false }, reasons: ['PDF receipts are checked by hand'], at: new Date().toISOString() };
  } else {
    // errorHandler is required: without it a broken image makes tesseract throw outside the promise and crash the whole API.
    const worker = await createWorker('eng', 1, { cachePath: os.tmpdir(), errorHandler: () => {} }); // language data downloads once, outside the repo
    try {
      const { data } = await worker.recognize(p.bytes);
      result = judgeText(data.text, { utr: p.utr, amount: p.expected_amount, flags: p.flags }, { upiId: s.upiId, names: [s.upiAccountName, s.upiName] });
    } catch {
      result = { status: 'needs_review', checks: { utr: false, amount: false, success: false, payee: false }, reasons: ["Couldn't read the image"], at: new Date().toISOString() };
    } finally {
      await worker.terminate();
    }
  }
  await q(`update hk_payments set auto_check = $2 where id = $1`, [paymentId, JSON.stringify(result)]);
  return result;
}

/** On boot: check open payments that were uploaded before this feature existed (or while the server was down). */
export async function backfillReceiptChecks() {
  const rows = await q(`select id from hk_payments where auto_check is null and status in ('pending','under_review') order by created_at limit 50`);
  for (const r of rows) await checkReceipt(r.id).catch((e) => console.error('[receipt-check]', r.id, e.message));
}
