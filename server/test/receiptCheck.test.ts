// Screenshot pre-check rules on OCR-like text. Run: npx tsx --test server/test/receiptCheck.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeText } from '../receiptCheck';

const payee = { upiId: '9515081562@yesfam', names: ['Teegulla Gaurav Ganesh', 'The Infinitix Club'] };
const pay = { utr: '634912345678', amount: 398, flags: [] as string[] };

test('clear successful receipt → auto_verified', () => {
  const r = judgeText('Payment Successful ₹398 Paid to Teegulla Gaurav Ganesh XXXXXX1562@yesfam UPI transaction ID 6349 1234 5678', pay, payee);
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
  assert.equal(judgeText('Payment Successful ₹398 to Gaurav Kumar 634912345678', pay, payee).checks.payee, false);
});

test('flags (duplicate UTR etc.) always keep it under review', () => {
  const r = judgeText('Payment Successful ₹398 Teegulla Gaurav Ganesh 634912345678', { ...pay, flags: ['duplicate_utr'] }, payee);
  assert.equal(r.status, 'needs_review');
});
