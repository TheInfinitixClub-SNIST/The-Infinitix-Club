// Screenshot pre-check rules on OCR-like text. Run: npx tsx --test server/test/receiptCheck.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeText, pixels, MAX_PIXELS } from '../receiptCheck';

const payee = { upiId: '9000001562@yesfam', names: ['Example Payee Person', 'The Infinitix Club'] };

test('picture size is read from the header, so a tiny file that unpacks to a huge picture is never opened', () => {
  const png = Buffer.alloc(32); png[0] = 0x89; png.writeUInt32BE(30000, 16); png.writeUInt32BE(30000, 20);
  assert.ok(pixels(png) > MAX_PIXELS);
  // A JPEG: start, one 4-byte block to skip, then the block that holds height 2400 and width 1080.
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xc0, 0, 17, 8, 2400 >> 8, 2400 & 255, 1080 >> 8, 1080 & 255, 3, 0, 0]);
  assert.equal(pixels(jpg), 2400 * 1080);
  assert.equal(pixels(Buffer.from('RIFF0000WEBPVP8 000000000000')), Infinity);
});
const pay = { utr: '634912345678', amount: 398, flags: [] as string[] };

test('clear successful receipt → auto_verified', () => {
  const r = judgeText('Payment Successful ₹398 Paid to Example Payee Person XXXXXX1562@yesfam UPI transaction ID 6349 1234 5678', pay, payee);
  assert.equal(r.status, 'auto_verified', r.reasons.join('; '));
});

test('OCR look-alikes in the UTR still match', () => {
  assert.equal(judgeText('Payment Successful Rs 398.00 sent to 1562@yesfam UTR 6349I2345678', pay, payee).checks.utr, true);
});

test('wrong amount, other payee, failed or pending payments need review', () => {
  assert.equal(judgeText('Payment Successful ₹3980 to 1562@yesfam 634912345678', pay, payee).checks.amount, false);
  assert.equal(judgeText('Payment Successful ₹398 to someone@okaxis 634912345678', pay, payee).checks.payee, false);
  assert.equal(judgeText('Payment Failed ₹398 to 1562@yesfam 634912345678', pay, payee).checks.success, false);
  assert.equal(judgeText('Payment pending ₹398 paid to 1562@yesfam 634912345678', pay, payee).checks.success, false);
});

test('one matching name word is not enough', () => {
  assert.equal(judgeText('Payment Successful ₹398 to Example Kumar 634912345678', pay, payee).checks.payee, false);
});

test('flags (duplicate UTR etc.) always keep it under review', () => {
  const r = judgeText('Payment Successful ₹398 Example Payee Person 634912345678', { ...pay, flags: ['duplicate_utr'] }, payee);
  assert.equal(r.status, 'needs_review');
});
