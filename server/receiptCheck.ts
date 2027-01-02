// Automatic pre-check of payment screenshots with free OCR (tesseract.js). Advisory only: it NEVER approves a payment.
// It reads the screenshot and checks four things against what the student typed: the UTR, the exact amount,
// a "successful" status and our payee (UPI ID or payee name). All four pass → 'auto_verified' ("partially verified");
// anything missing → 'needs_review' ("under verification"). An organiser still checks the bank and clicks Approve.
import os from 'node:os';
import type { ServerResponse } from 'node:http';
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

/** Width × height from the file header, without unpacking it. Infinity when unknown (WEBP, broken files). */
export function pixels(b: Buffer): number {
  if (b.length > 24 && b[0] === 0x89) return b.readUInt32BE(16) * b.readUInt32BE(20);
  if (b[0] !== 0xff || b[1] !== 0xd8) return Infinity;
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2)) {
    if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1])) return b.readUInt16BE(i + 5) * b.readUInt16BE(i + 7);
  }
  return Infinity;
}
// A 150 KB file can unpack to 900 million pixels and use up the server's 512 MB. Phone screenshots are 2 to 4.6 million
// (measured worst case at 4.6 million: 312 MB; at 16 million: 644 MB), and the page shrinks photos to 4 million.
export const MAX_PIXELS = 5_000_000;

// ponytail: one OCR at a time, fresh worker per check (frees ~150 MB on the 512 MB free instance between runs).
// Swap for a long-lived worker pool if uploads ever queue up.
let chain: Promise<unknown> = Promise.resolve();
let waiting = 0;
export const ocrWaiting = () => waiting;

// Reading one screenshot takes about half a second of a full CPU, and our server has half a CPU. It only helps the organisers, so it
// waits while students are using the site: more than 5 requests still waiting for an answer, or more than 50 in the last 5 seconds.
// After 10 minutes it goes ahead anyway.
const times = new Float64Array(50);
let at = 0;
let open = 0;
export const countRequest = (res: ServerResponse) => {
  times[at] = Date.now(); at = (at + 1) % times.length;
  open++; res.once('close', () => { open--; });
};
let lineWaiting = () => false;
/** Students who were asked to come back in a moment are not visible as requests, but they are still waiting. */
export const holdWhile = (fn: () => boolean) => { lineWaiting = fn; };
async function quiet() {
  const since = Date.now();
  while ((open > 5 || Date.now() - times[at] < 5000 || lineWaiting()) && Date.now() - since < 600_000) await new Promise((r) => setTimeout(r, 1000));
}

export function checkReceipt(paymentId: string): Promise<AutoCheck | null> {
  waiting++;
  const run = chain.then(quiet).then(() => doCheck(paymentId)).finally(() => { waiting--; });
  chain = run.catch(() => {});
  return run;
}

async function doCheck(paymentId: string): Promise<AutoCheck | null> {
  const p = await q1(
    `select p.id, p.utr, p.expected_amount, p.flags, p.status, f.mime, f.bytes from hk_payments p join hk_files f on f.id = p.file_id where p.id = $1`, [paymentId]);
  if (!p || !['pending', 'under_review'].includes(p.status)) return null; // already decided: don't spend 20 seconds of our small server on it
  const s = await getSettings();
  let result: AutoCheck;
  const pdf = !String(p.mime).startsWith('image/');
  if (pdf || pixels(p.bytes) > MAX_PIXELS) {
    result = { status: 'needs_review', checks: { utr: false, amount: false, success: false, payee: false }, reasons: [pdf ? 'PDF receipts are checked by hand' : 'This picture is too large or an unusual type, so check it by hand'], at: new Date().toISOString() };
  } else {
    // errorHandler is required: without it a broken image makes tesseract throw outside the promise and crash the whole API.
    const worker = await createWorker('eng', 1, { cachePath: os.tmpdir(), errorHandler: () => {} }); // language data downloads once, outside the repo
    let timer: NodeJS.Timeout | undefined;
    try {
      // One unreadable picture must not hold up everyone else's check.
      const { data } = await Promise.race([worker.recognize(p.bytes), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('too slow')), 180_000); })]);
      result = judgeText(data.text, { utr: p.utr, amount: p.expected_amount, flags: p.flags }, { upiId: s.upiId, names: [s.upiAccountName, s.upiName] });
    } catch {
      result = { status: 'needs_review', checks: { utr: false, amount: false, success: false, payee: false }, reasons: ["Couldn't read the image"], at: new Date().toISOString() };
    } finally {
      clearTimeout(timer);
      await worker.terminate();
    }
  }
  await q(`update hk_payments set auto_check = $2 where id = $1`, [paymentId, JSON.stringify(result)]);
  return result;
}

/** On boot: check open payments that were uploaded before this feature existed (or while the server was down). */
export async function backfillReceiptChecks() {
  const rows = await q(`select id from hk_payments where auto_check is null and status in ('pending','under_review') order by created_at limit 2000`);
  for (const r of rows) await checkReceipt(r.id).catch((e) => console.error('[receipt-check]', r.id, e.message));
}
