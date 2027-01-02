// End-to-end API test against a throwaway local Postgres DB + Redis. Run: npm run build:server && npm run test:api
// Needs: local Postgres (createdb allowed) and redis on :6390 (or TEST_REDIS_URL). Uses DEV_LOGIN instead of Google.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { gzipSync, deflateSync, brotliCompressSync } from 'node:zlib';

const PORT = 8799;
const BASE = `http://localhost:${PORT}`;
const DB = 'infinitix_hk_test';
let server;

before(async () => {
  execSync(`dropdb --if-exists ${DB} && createdb ${DB}`);
  server = spawn('node', ['server-dist/index.cjs'], {
    env: { ...process.env, PORT: String(PORT), DATABASE_URL: `postgres://localhost/${DB}`, REDIS_URL: process.env.TEST_REDIS_URL || 'redis://localhost:6390', REDIS_DB: '3',
      DEV_LOGIN: '1', NODE_ENV: 'test', APP_BASE_URL: BASE, ADMIN_EMAIL: 'boss@club.test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));
  execSync('redis-cli -p 6390 -n 3 flushdb');
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) {
        // Most tests use teams of 2 at Rs. 199 each; the last test covers the real default (Rs. 1199 per team of 3–4).
        const s = JSON.parse(execSync(`psql -d ${DB} -tAc "select data from hk_settings"`));
        assert.deepEqual([s.fee, s.feeMode, s.teamMin, s.teamMax], [1199, 'per_team', 3, 4]);
        execSync(`psql -q -d ${DB} -c "update hk_settings set data = data || '{\\"fee\\":199,\\"feeMode\\":\\"per_member\\",\\"teamMin\\":2,\\"teamMax\\":3}'"`);
        return;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start');
});
after(() => server?.kill());

/** A signed-in browser: keeps the session cookie and sends the CSRF header. */
async function login(email) {
  const r = await fetch(`${BASE}/api/auth/dev?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email.split('@')[0])}`, { redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const call = async (method, path, body, headers = {}) => {
    const isBuf = body instanceof Uint8Array;
    const res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { cookie, 'x-hk': '1', ...(body && !isBuf ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body ? (isBuf ? body : JSON.stringify(body)) : undefined,
    });
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, body: ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()), headers: res.headers };
  };
  return { cookie, get: (p) => call('GET', p), post: (p, b, h) => call('POST', p, b, h), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b), del: (p) => call('DELETE', p) };
}

const member = (i, email, extra = {}) => ({ name: `Student ${i}`, email, phone: `98765432${10 + i}`, college: 'SNIST', branch: 'CSE-DS', year: 2, ...extra });
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da6364f8ffff3f0005fe02fea7d6a6e60000000049454e44ae426082', 'hex');
const pngVariant = (n) => Buffer.concat([PNG, Buffer.from([n])]);

let A, B, boss, gate, stranger, regA, payA, payB, passes;

test('unauthenticated and non-admin access is refused', async () => {
  assert.equal((await fetch(`${BASE}/api/student/me`)).status, 401);
  assert.equal((await fetch(`${BASE}/api/admin/overview`)).status, 401);
  stranger = await login('random@student.test');
  assert.equal((await stranger.get('/admin/overview')).status, 403);
  assert.equal((await stranger.get('/admin/payments')).status, 403);
});

test('CSRF: state-changing request without our header or from another origin is refused', async () => {
  A = await login('leader.a@student.test');
  const noHeader = await fetch(`${BASE}/api/student/draft`, { method: 'PUT', headers: { cookie: A.cookie, 'content-type': 'application/json' }, body: '{}' });
  assert.equal(noHeader.status, 403);
  const evil = await fetch(`${BASE}/api/student/draft`, { method: 'PUT', headers: { cookie: A.cookie, 'x-hk': '1', origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' });
  assert.equal(evil.status, 403);
});

test('autosave never replaces newer typing silently', async () => {
  const P = await login('two.devices@student.test');
  const save = (tab, n, seen, team_name) => P.put('/student/draft', { team_name, members: [], _save: { tab, n, seen } });
  const team = async () => (await P.get('/student/me')).body.registration.draft.team_name;
  // The very first saves arriving together: every one is counted, and the newest wins.
  const first = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => save('phone', n, '', `v${n}`)));
  assert.ok(first.every((r) => r.status === 200), JSON.stringify(first));
  assert.equal(await team(), 'v6');
  // A save that arrives late is ignored, and says so.
  const late = await save('phone', 3, '', 'old');
  assert.deepEqual([late.status, late.body.stale, late.body.n], [200, true, 6]);
  assert.equal(await team(), 'v6');
  // The same save sent twice (its reply was lost) is fine.
  assert.equal((await save('phone', 6, '', 'v6')).body.stale, undefined);
  // Another device that has seen the latest version may continue it...
  assert.equal((await save('laptop', 1, 'phone:6', 'laptop')).status, 200);
  // ...but the phone, which hasn't seen that, is asked instead of replacing it.
  const clash = await save('phone', 7, 'phone:6', 'phone again');
  assert.equal(clash.status, 409);
  assert.equal(clash.body.draft.team_name, 'laptop');
  assert.equal(await team(), 'laptop');
  assert.equal((await save('phone', 8, 'laptop:1', 'phone chosen')).status, 200);
  // Pages opened before this existed send no stamp and still save.
  assert.equal((await P.put('/student/draft', { team_name: 'older page', members: [] })).status, 200);
  assert.equal(await team(), 'older page');
});

test('draft autosave, validation and submit', async () => {
  assert.equal((await A.put('/student/draft', { team_name: 'Byte Benders', members: [member(1, 'ignored@x.test')] })).status, 200);
  const me = await A.get('/student/me');
  assert.equal(me.body.registration.status, 'draft');
  assert.match(me.body.registration.ref, /^HI-[A-HJ-NP-Z2-9]{6}$/);
  // Team of 1 is below the 2-member minimum.
  const tooSmall = await A.post('/student/submit');
  assert.equal(tooSmall.status, 400);
  assert.match(tooSmall.body.error, /2–3 members/);
  await A.put('/student/draft', { team_name: 'Byte Benders', members: [member(1, 'whatever@x.test'), member(2, 'bad-email')] });
  assert.match((await A.post('/student/submit')).body.error, /valid email/);
  // Branch and roll number are optional; roll is stored upper-case.
  await A.put('/student/draft', { team_name: 'Byte Benders', problem: 'GAI-03', members: [member(1, 'whatever@x.test', { roll: '23311a6701' }), member(2, 'member.a2@student.test', { branch: '' })] });
  const ok = await A.post('/student/submit');
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.status, 'submitted');
  const me2 = await A.get('/student/me');
  regA = me2.body.registration;
  assert.equal(regA.stage, 'hackathon');
  assert.equal(regA.idea_status, null);
  assert.equal(regA.fee_expected, 398);
  assert.equal(regA.problem, 'GAI-03');
  assert.equal(me2.body.members[0].roll_no, '23311A6701');
  assert.equal(me2.body.members[1].branch, '');
  assert.equal(me2.body.members[1].roll_no, '');
  // Leader email is always the Google account, whatever was typed.
  assert.equal(me2.body.members[0].email, 'leader.a@student.test');
  // Draft is locked after submit, for pages that stamp their saves too.
  assert.equal((await A.put('/student/draft', { team_name: 'x', _save: { tab: 'late', n: 1, seen: '' } })).status, 409);
  assert.equal((await A.put('/student/draft', {})).status, 409);
});

test('duplicates: team name and a member already on another team', async () => {
  B = await login('leader.b@student.test');
  await B.put('/student/draft', { team_name: 'byte benders', members: [member(3, ''), member(4, 'member.b2@student.test')] });
  const r1 = await B.post('/student/submit');
  assert.equal(r1.status, 409);
  assert.match(r1.body.error, /team name is taken/);
  await B.put('/student/draft', { team_name: 'Null Pointers', members: [member(3, ''), member(4, 'member.a2@student.test')] });
  const r2 = await B.post('/student/submit');
  assert.equal(r2.status, 409);
  assert.match(r2.body.error, /already registered/);
  // Same phone number as a member of another team, with a new email: also blocked.
  await B.put('/student/draft', { team_name: 'Null Pointers', members: [member(3, ''), member(4, 'member.b2@student.test', { phone: member(1, '').phone })] });
  const r3 = await B.post('/student/submit');
  assert.equal(r3.status, 409);
  assert.match(r3.body.error, /Phone \d{10} is already registered in team/);
  await B.put('/student/draft', { team_name: 'Null Pointers', members: [member(3, ''), member(4, 'member.b2@student.test')] });
  assert.equal((await B.post('/student/submit')).status, 200);
});

test('uploads: over 10 MB, zip bombs, picture bombs, floods and too many tries are refused, and the server stays up', async () => {
  const MB = 1024 * 1024;
  const Z = await login('attacker@student.test');
  const send = (who, body, headers = {}) => who.post('/student/receipt', new Uint8Array(body), { 'content-type': 'image/png', ...headers });
  // 20 MB, then one byte over the limit; exactly 10 MB is fine.
  const big = await send(Z, Buffer.alloc(20 * MB, 1));
  assert.equal(big.status, 413);
  assert.match(big.body.error, /larger than 10 MB/);
  assert.equal((await send(Z, Buffer.alloc(10 * MB + 1, 1))).status, 413);
  assert.equal((await send(Z, Buffer.concat([PNG, Buffer.alloc(10 * MB - PNG.length)]))).status, 200);
  // Zip bombs: 200 KB that would unpack to 200 MB, as an upload and as form data, in each format Node can unpack.
  for (const [how, zip] of [['gzip', gzipSync], ['deflate', deflateSync], ['br', brotliCompressSync]]) {
    const bomb = zip(Buffer.alloc((how === 'br' ? 20 : 200) * MB));
    assert.ok(bomb.length < MB);
    assert.equal((await send(Z, bomb, { 'content-encoding': how })).status, 415, how);
    const form = await fetch(`${BASE}/api/student/payment`, { method: 'POST', headers: { cookie: Z.cookie, 'x-hk': '1', 'content-type': 'application/json', 'content-encoding': how }, body: bomb });
    assert.equal(form.status, 415, how);
  }
  // Picture bombs: tiny files whose header says 30000 x 30000 (PNG) and 16000 x 16000 (WEBP).
  const png = Buffer.from(PNG); png.writeUInt32BE(30000, 16); png.writeUInt32BE(30000, 20);
  assert.match((await send(Z, png)).body.error, /far too large to open/);
  const webp = Buffer.alloc(40); webp.write('RIFF'); webp.write('WEBPVP8X', 8); webp.writeUIntLE(15999, 24, 3); webp.writeUIntLE(15999, 27, 3);
  assert.match((await send(Z, webp)).body.error, /far too large to open/);
  webp.writeUIntLE(1079, 24, 3); webp.writeUIntLE(2399, 27, 3);
  assert.equal((await send(Z, webp)).status, 200); // a normal WEBP screenshot
  // That is 4 tries (files over 10 MB and zip bombs are turned away before they count); 15 in ten minutes are allowed.
  const more = [];
  for (let i = 0; i < 13; i++) more.push((await send(Z, pngVariant(90 + i))).status);
  assert.deepEqual(more, [...Array(11).fill(200), 429, 429]);
  const pays = [];
  for (let i = 0; i < 17; i++) pays.push((await Z.post('/student/payment', { utr: 'x' })).status);
  assert.deepEqual([pays[14], pays[15]], [400, 429]);

  // A flood: 12 people each send four 10 MB files at once. Some are told to try again; nothing crashes, and it recovers.
  const crowd = await Promise.all(Array.from({ length: 12 }, (_, i) => login(`flood${i}@student.test`)));
  const full = Buffer.concat([PNG, Buffer.alloc(10 * MB - PNG.length)]);
  const got = (await Promise.all(crowd.flatMap((who) => [1, 2, 3, 4].map(() => send(who, full).then((r) => r.status, () => 0)))));
  assert.ok(got.includes(200) && got.some((s) => s === 503 || s === 429), String(got));
  assert.ok(got.every((s) => [200, 429, 503].includes(s)), String(got));
  assert.equal((await send(crowd[0], pngVariant(99))).status, 200);
});

test('receipt upload is validated on the server', async () => {
  const txt = await A.post('/student/receipt', new Uint8Array(Buffer.from('just some text pretending to be a png')), { 'content-type': 'image/png' });
  assert.equal(txt.status, 400);
  const big = await A.post('/student/receipt', new Uint8Array(Buffer.alloc(10 * 1024 * 1024 + 10, 1)), { 'content-type': 'image/png' });
  assert.equal(big.status, 413);
  const up = await A.post('/student/receipt', new Uint8Array(pngVariant(1)), { 'content-type': 'image/png' });
  assert.equal(up.status, 200);
  assert.equal(up.body.mime, 'image/png');
  assert.equal((await A.post('/student/payment', { fileId: up.body.fileId, utr: '12 3', amount: 398, paidOn: '2026-12-14' })).status, 400);
  const pay = await A.post('/student/payment', { fileId: up.body.fileId, utr: '412345678901', amount: 398, paidOn: '2026-12-14' });
  assert.equal(pay.status, 200, JSON.stringify(pay.body));
  assert.equal((await A.get('/student/me')).body.registration.payment_status, 'pending');
  // Second submission while pending is refused.
  const up2 = await A.post('/student/receipt', new Uint8Array(pngVariant(2)), { 'content-type': 'image/png' });
  assert.equal((await A.post('/student/payment', { fileId: up2.body.fileId, utr: '412345678999', amount: 398, paidOn: '2026-12-14' })).status, 409);
  // Another student can't read A's receipt.
  assert.equal((await B.get(`/files/${up.body.fileId}`)).status, 404);
  assert.equal((await A.get(`/files/${up.body.fileId}`)).status, 200);
});

test('duplicate transaction ID is flagged, not blocked', async () => {
  const up = await B.post('/student/receipt', new Uint8Array(pngVariant(3)), { 'content-type': 'image/png' });
  assert.equal((await B.post('/student/payment', { fileId: up.body.fileId, utr: '412345678901', amount: 300, paidOn: '2026-12-14' })).status, 200);
  boss = await login('boss@club.test');
  const list = await boss.get('/admin/payments?status=open');
  assert.equal(list.status, 200);
  payA = list.body.find((p) => p.ref === regA.ref);
  payB = list.body.find((p) => p.ref !== regA.ref);
  assert.deepEqual(payB.flags.sort(), ['amount_mismatch', 'duplicate_utr']);
});

test('roles: gate volunteer gets the scanner but no money or receipts', async () => {
  assert.equal((await boss.post('/admin/admins', { email: 'gate@club.test', role: 'gate' })).status, 200);
  gate = await login('gate@club.test');
  assert.deepEqual((await gate.get('/admin/me')).body.perms, ['gate.scan']);
  assert.equal((await gate.get('/admin/payments')).status, 403);
  assert.equal((await gate.get('/admin/overview')).status, 403);
  assert.equal((await gate.get(`/files/${payA.file_id}`)).status, 404);
  assert.equal((await gate.put('/admin/settings', { fee: 1 })).status, 403);
  assert.equal((await gate.post(`/admin/payments/${payA.id}/decision`, { decision: 'approve', verifiedAmount: 398 })).status, 403);
  assert.equal((await boss.get(`/files/${payA.file_id}`)).status, 200);
});

test('approval is one click, idempotent under simultaneous clicks', async () => {
  const [r1, r2, r3] = await Promise.all([1, 2, 3].map(() => boss.post(`/admin/payments/${payA.id}/decision`, { decision: 'approve', verifiedAmount: 398, notes: 'Matched in bank app' })));
  const fresh = [r1, r2, r3].filter((r) => r.status === 200 && !r.body.already);
  const repeats = [r1, r2, r3].filter((r) => r.status === 200 && r.body.already);
  assert.equal(fresh.length, 1, JSON.stringify([r1.body, r2.body, r3.body]));
  assert.equal(repeats.length, 2);
  const steps = Object.fromEntries(fresh[0].body.steps.map((s) => [s.step, s.status]));
  assert.equal(steps['Payment marked Approved'], 'ok');
  assert.equal(steps['Entry passes, QR tokens and backup codes'], 'ok');
  assert.equal(steps['Confirmation email'], 'mock'); // no SMTP in tests: logged as mock, never claimed as sent
  assert.equal(steps['Google Sheets sync'], 'mock');
  const me = await A.get('/student/me');
  assert.equal(me.body.registration.status, 'confirmed');
  passes = me.body.passes;
  assert.equal(passes.length, 2);
  for (const p of passes) assert.match(p.code, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.notEqual(passes[0].code, passes[1].code);
  await new Promise((r) => setTimeout(r, 800)); // the queue sends it in the background
  const detail = await boss.get(`/admin/registrations/${regA.id}`);
  assert.deepEqual(detail.body.emails.filter((e) => e.template === 'payment_approved').map((e) => e.status), ['mock']);
  // A mock email was never delivered, so retry tries again (a really-sent one, status ok, is skipped unless forced).
  assert.equal((await boss.post(`/admin/registrations/${regA.id}/retry`, { job: 'email' })).body.status, 'mock');
  execSync(`psql -q -d ${DB} -c "update hk_email_log set status = 'sent' where template = 'payment_approved'"`);
  assert.equal((await boss.post(`/admin/registrations/${regA.id}/retry`, { job: 'email' })).body.status, 'skipped');
  assert.equal((await boss.post(`/admin/registrations/${regA.id}/retry`, { job: 'email', force: true })).body.status, 'mock');
});

test('entry pass PDF for the student, and team member sees only their own pass', async () => {
  const pdf = await A.get('/student/passes.pdf');
  assert.equal(pdf.status, 200);
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
  const m2 = await login('member.a2@student.test');
  const me = await m2.get('/student/me');
  assert.equal(me.body.asMember, true);
  assert.equal(me.body.passes.length, 1);
  assert.equal(me.body.payments.length, 0);
});

test('gate: QR scan, simultaneous check-in at two gates, backup code, reverse', async () => {
  const look = await gate.get(`/admin/gate/lookup?q=${encodeURIComponent(`HKPASS:${passes[0].token}`)}`);
  assert.equal(look.body.result, 'valid');
  assert.equal(look.body.person.name, 'Student 1');
  const passId = look.body.person.pass_id;
  const [g1, g2] = await Promise.all([
    gate.post('/admin/gate/checkin', { passId, gate: 'Gate 1', method: 'qr' }),
    boss.post('/admin/gate/checkin', { passId, gate: 'Gate 2', method: 'qr' }),
  ]);
  assert.deepEqual([g1.status, g2.status].sort(), [200, 409]);
  assert.equal((await gate.get(`/admin/gate/lookup?q=${encodeURIComponent(`HKPASS:${passes[0].token}`)}`)).body.result, 'already');
  // Backup code works the same way (lower-case and spaces tolerated).
  const code = passes[1].code.toLowerCase().replace(/(....)/, '$1 ');
  assert.equal((await gate.get(`/admin/gate/lookup?q=${encodeURIComponent(code)}`)).body.result, 'valid');
  assert.equal((await gate.get('/admin/gate/lookup?q=ZZZZZZZZ')).body.result, 'invalid');
  // A registration ID has 8 characters like a backup code, and so does this name: both must still find the person.
  for (const what of [look.body.person.ref, 'student 1']) {
    const found = (await gate.get(`/admin/gate/lookup?q=${encodeURIComponent(what)}`)).body;
    assert.equal(found.method, 'search', what);
    assert.ok(found.matches.some((x) => x.person.ref === look.body.person.ref), what);
  }
  // Reversing needs a reason and the right role.
  const ci = (await boss.get(`/admin/registrations/${regA.id}`)).body.members[0].checkin_id;
  assert.equal((await gate.post(`/admin/checkins/${ci}/reverse`, { reason: 'wrong person' })).status, 403);
  assert.equal((await boss.post(`/admin/checkins/${ci}/reverse`, {})).status, 400);
  assert.equal((await boss.post(`/admin/checkins/${ci}/reverse`, { reason: 'Scanned the wrong teammate' })).status, 200);
  assert.equal((await gate.post('/admin/gate/checkin', { passId, gate: 'Gate 1', method: 'qr' })).status, 200);
});

test('revoked pass is refused at the gate', async () => {
  const look = await gate.get(`/admin/gate/lookup?q=${passes[1].code}`);
  assert.equal((await boss.post(`/admin/passes/${look.body.person.pass_id}/revoke`, { reason: 'Lost phone, reissue' })).status, 200);
  const again = await gate.get(`/admin/gate/lookup?q=${passes[1].code}`);
  assert.equal(again.body.result, 'invalid');
  assert.equal((await gate.post('/admin/gate/checkin', { passId: look.body.person.pass_id, method: 'code' })).status, 409);
});

test('wrong backup codes are rate limited per volunteer', async () => {
  let last;
  for (let i = 0; i < 26; i++) last = await gate.get('/admin/gate/lookup?q=QQQQQQQQ');
  assert.equal(last.status, 429);
});

test('reject asks for a reason, then the student can resubmit', async () => {
  assert.equal((await boss.post(`/admin/payments/${payB.id}/decision`, { decision: 'reject' })).status, 400);
  const rej = await boss.post(`/admin/payments/${payB.id}/decision`, { decision: 'reject', reason: 'Transaction ID belongs to another team' });
  assert.equal(rej.status, 200);
  assert.equal(rej.body.email, 'mock');
  assert.equal((await B.get('/student/me')).body.registration.payment_status, 'rejected');
  const up = await B.post('/student/receipt', new Uint8Array(pngVariant(4)), { 'content-type': 'image/png' });
  assert.equal((await B.post('/student/payment', { fileId: up.body.fileId, utr: '598765432100', amount: 398, paidOn: '2026-12-14' })).status, 200);
});

test('exports never contain entry tokens or backup codes', async () => {
  const csv = (await boss.get('/admin/export/All Registrations')).body.toString();
  assert.match(csv, /Byte Benders/);
  for (const p of passes) {
    assert.ok(!csv.includes(p.token));
    assert.ok(!csv.includes(p.code));
  }
  const coordinatorBlocked = await gate.get('/admin/export/All Registrations');
  assert.equal(coordinatorBlocked.status, 403);
});

test('settings drive the public page and fee', async () => {
  assert.equal((await boss.put('/admin/settings', { fee: 249, upiId: 'infinitix@okaxis', venue: 'SNIST Auditorium' })).status, 200);
  const pub = await (await fetch(`${BASE}/api/public/settings`)).json();
  assert.equal(pub.fee, 249);
  assert.equal(pub.venue, 'SNIST Auditorium');
  assert.equal(pub.upiId, 'infinitix@okaxis');
  assert.equal((await boss.put('/admin/settings', { upiId: 'not a upi' })).status, 400);
  const audit = await boss.get('/admin/audit');
  assert.ok(audit.body.some((a) => a.action === 'settings.update'));
  assert.ok(audit.body.some((a) => a.action === 'payment.approve'));
});

test('evaluation: organisers type judge sheets; gate volunteers cannot', async () => {
  assert.equal((await gate.get('/admin/eval')).status, 403);
  const e = (await boss.get('/admin/eval')).body;
  const team = e.teams.find((t) => t.id === regA.id);
  assert.ok(team, 'confirmed team is listed');
  const marks = (n) => Object.fromEntries(e.criteria.map((c) => [c, n]));
  assert.equal((await boss.put(`/admin/eval/${regA.id}`, { judge: 'Dr. Rao', scores: { ...marks(8), [e.criteria[0]]: 11 } })).status, 400);
  assert.equal((await boss.put(`/admin/eval/${regA.id}`, { judge: '', scores: marks(8) })).status, 400);
  assert.equal((await boss.put(`/admin/eval/${regA.id}`, { judge: 'Dr. Rao', scores: marks(8) })).body.total, 8 * e.criteria.length);
  assert.equal((await boss.put(`/admin/eval/${regA.id}`, { judge: 'Dr. Rao', scores: marks(7.5) })).body.total, 7.5 * e.criteria.length); // re-entry updates, no duplicate
  await boss.put(`/admin/eval/${regA.id}`, { judge: 'Ms. Iyer', scores: marks(6) });
  const sheets = (await boss.get('/admin/eval')).body.teams.find((t) => t.id === regA.id).sheets;
  assert.deepEqual(sheets.map((s) => s.judge), ['Dr. Rao', 'Ms. Iyer']);
  assert.equal((await boss.del(`/admin/eval/score/${sheets[1].id}`)).status, 200);
  assert.equal((await boss.get('/admin/eval')).body.teams.find((t) => t.id === regA.id).sheets.length, 1);
});

test('overview numbers come from the database', async () => {
  const o = (await boss.get('/admin/overview')).body;
  assert.equal(o.stats.registrations, 2);
  assert.equal(o.stats.participants, 4);
  assert.equal(o.stats.approved, 1);
  assert.equal(o.stats.verifiedRevenue, 398);
  assert.equal(o.stats.checkedIn, 1);
});

const FAKE_PDF = new Uint8Array(Buffer.from('%PDF-1.4\n% idea deck\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n'));
const FAKE_PPTX = new Uint8Array(Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(40), Buffer.from('[Content_Types].xml ppt/presentation.xml ppt/slides/slide1.xml')]));
const payFee = async (who, amount, n) => {
  const up = await who.post('/student/receipt', new Uint8Array(pngVariant(n)), { 'content-type': 'image/png' });
  const r = await who.post('/student/payment', { fileId: up.body.fileId, utr: `5123456789${n}`, amount, paidOn: '2026-12-20' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = (await boss.get('/admin/payments?status=open')).body.find((x) => x.utr === `5123456789${n}`);
  return boss.post(`/admin/payments/${p.id}/decision`, { decision: 'approve', verifiedAmount: amount });
};

// Simulate records created before direct registration replaced the first round.
function legacyEntry(team) {
  execSync(`psql -q -d ${DB} -c "update hk_registrations set stage='ideathon', idea_status='pending', fee_expected=99 where team_name='${team}'"`);
}

test('legacy: ₹99 entry, idea upload, review, shortlist, then the hackathon fee', async () => {
  assert.equal((await boss.put('/admin/settings', { ideathon: true, ideathonFee: 99, ideaDeadline: '2030-01-01T00:00:00+05:30' })).status, 200);
  const C = await login('leader.c@student.test');
  await C.put('/student/draft', { team_name: 'Idea Forge', members: [member(5, ''), member(6, 'member.c2@student.test')] });
  assert.equal((await C.post('/student/submit')).status, 200);
  legacyEntry('Idea Forge');
  let reg = (await C.get('/student/me')).body.registration;
  assert.equal(reg.stage, 'ideathon');
  assert.equal(reg.idea_status, 'pending');
  assert.equal(reg.fee_expected, 99);

  // Only PDF / PPTX, checked by content; the stored file's key is never sent to the browser.
  assert.equal((await C.post('/student/idea', new Uint8Array(Buffer.from('not really a deck at all')), { 'x-file-name': 'idea.pdf' })).status, 400);
  const up = await C.post('/student/idea', FAKE_PDF, { 'x-file-name': encodeURIComponent('Idea Forge deck.pdf') });
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal(up.body.file.name, 'Idea Forge deck.pdf');
  assert.equal(up.body.file.key, undefined);
  assert.equal((await C.get('/student/idea')).body.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await stranger.get('/student/idea')).status, 404);

  // Can't shortlist before the entry fee is verified; organisers without the role can't review at all.
  const ideas = await boss.get('/admin/ideas');
  const row = ideas.body.find((x) => x.ref === reg.ref);
  assert.equal(row.idea_file.key, undefined);
  assert.match((await boss.post(`/admin/ideas/${row.id}/decision`, { decision: 'shortlist' })).body.error, /ideathon fee/);
  assert.equal((await gate.get('/admin/ideas')).status, 403);

  // Approving the ₹99 creates no passes and keeps the team in review; the deck can still be replaced.
  const ok = await payFee(C, 99, 41);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.ok(ok.body.steps.some((s) => /Ideathon fee recorded/.test(s.step)));
  let me = (await C.get('/student/me')).body;
  assert.equal(me.registration.status, 'submitted');
  assert.equal(me.registration.payment_status, 'approved');
  assert.equal(me.passes.length, 0);
  assert.equal((await C.post('/student/idea', FAKE_PPTX, { 'x-file-name': 'deck.pptx' })).status, 200);
  assert.equal((await boss.get(`/admin/ideas/${row.id}/file`)).body.subarray(0, 2).toString(), 'PK');

  // Shortlist: moves to the hackathon stage with the full fee and emails the leader.
  const sl = await boss.post(`/admin/ideas/${row.id}/decision`, { decision: 'shortlist', score: 8.5, notes: 'Strong' });
  assert.equal(sl.status, 200, JSON.stringify(sl.body));
  assert.equal(sl.body.email, 'mock');
  const fee = (await boss.get('/admin/settings')).body.fee;
  reg = (await C.get('/student/me')).body.registration;
  assert.equal(reg.stage, 'hackathon');
  assert.equal(reg.payment_status, 'not_paid');
  assert.equal(reg.fee_expected, fee * 2);
  assert.equal((await C.post('/student/idea', FAKE_PDF)).status, 409); // reviewed: no more changes

  // Second approved payment (the hackathon fee) confirms the team and creates the passes.
  const ok2 = await payFee(C, fee * 2, 42);
  assert.equal(ok2.status, 200, JSON.stringify(ok2.body));
  me = (await C.get('/student/me')).body;
  assert.equal(me.registration.status, 'confirmed');
  assert.equal(me.passes.length, 2);
  assert.deepEqual(me.payments.filter((p) => p.status === 'approved').map((p) => p.stage).sort(), ['hackathon', 'ideathon']);
  assert.equal((await boss.post(`/admin/ideas/${row.id}/decision`, { decision: 'pending' })).status, 409); // paid: can't undo
});

test('ideathon: not selected, undo, and the deadline', async () => {
  const D = await login('leader.d@student.test');
  await D.put('/student/draft', { team_name: 'Late Owls', members: [member(7, ''), member(8, 'member.d2@student.test')] });
  assert.equal((await D.post('/student/submit')).status, 200);
  legacyEntry('Late Owls');
  const id = (await boss.get('/admin/ideas')).body.find((x) => x.team_name === 'Late Owls').id;
  assert.equal((await boss.post(`/admin/ideas/${id}/decision`, { decision: 'reject', score: 3 })).status, 200);
  assert.equal((await D.get('/student/me')).body.registration.idea_status, 'rejected');
  assert.equal((await D.post('/student/idea', FAKE_PDF)).status, 409);
  assert.equal((await boss.post(`/admin/ideas/${id}/decision`, { decision: 'pending' })).status, 200);
  assert.equal((await boss.post(`/admin/ideas/${id}/decision`, { decision: 'save', score: 11 })).status, 400);
  assert.equal((await boss.put('/admin/settings', { ideaDeadline: '2026-01-01T00:00:00+05:30' })).status, 200);
  assert.match((await D.post('/student/idea', FAKE_PDF)).body.error, /deadline has passed/);
  const E = await login('leader.e@student.test');
  const late = await E.put('/student/draft', { team_name: 'Too Late', members: [member(9, ''), member(10, 'member.e2@student.test')] });
  assert.equal(late.status, 200);
  const pub = await (await fetch(`${BASE}/api/public/settings`)).json();
  assert.equal(pub.ideathon, false);
  assert.equal(pub.endsAt, '2027-01-20T16:30:00+05:30');
});

test('team fee: one price for 3 or 4 members, other sizes refused; SNIST spellings count as one college', async () => {
  assert.equal((await boss.put('/admin/settings', { ideathon: false, fee: 1199, feeMode: 'per_team', teamMin: 3, teamMax: 4 })).status, 200);
  const team = async (n, colleges) => {
    const who = await login(`flat${n}@student.test`);
    const members = Array.from({ length: n }, (_, i) => member(0, `flat${n}.m${i}@student.test`, { phone: `80000000${n}${i}`, ...(colleges ? { college: colleges[i % colleges.length] } : {}) }));
    await who.put('/student/draft', { team_name: `Flat ${n}`, members });
    const r = await who.post('/student/submit');
    return { status: r.status, error: r.body.error, fee: (await who.get('/student/me')).body.registration?.fee_expected };
  };
  assert.match((await team(2)).error, /3–4 members/);
  assert.deepEqual(await team(3, ['Snist', 'Sreenidhi Institute of Science and Technology (SNIST)', 'SNIST']), { status: 200, error: undefined, fee: 1199 });
  assert.deepEqual(await team(4), { status: 200, error: undefined, fee: 1199 });
  assert.equal((await team(5)).status, 400);
  const o = (await boss.get('/admin/overview?demo=1')).body;
  assert.equal(o.colleges.filter((c) => /snist/i.test(c.college)).length, 1, JSON.stringify(o.colleges));
});

test('visitors do not wake the database: public settings come from memory, and any change refreshes them', async () => {
  const pub = async () => (await fetch(`${BASE}/api/public/settings`)).json();
  assert.equal((await boss.put('/admin/settings', { venue: 'Hall A' })).status, 200);
  assert.equal((await pub()).venue, 'Hall A');
  // Changed behind the API's back: still the old value, so the request never read the database.
  execSync(`psql -q -d ${DB} -c "update hk_settings set data = data || '{\\"venue\\":\\"Hall B\\"}'"`);
  // Reads of the tables this page needs. Not total commits: Postgres's own autovacuum adds to those at random.
  const queries = () => Number(execSync(`psql -d ${DB} -tAc "select sum(seq_scan + coalesce(idx_scan, 0)) from pg_stat_user_tables where relname in ('hk_settings', 'hk_registrations')"`).toString());
  await new Promise((r) => setTimeout(r, 1200));
  const before = queries();
  for (let i = 0; i < 50; i++) assert.equal((await pub()).venue, 'Hall A');
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(queries() - before, 0, '50 visits must not reach the database');
  // A change through the API shows at once, and so does a new team in the places count.
  assert.equal((await boss.put('/admin/settings', { venue: 'Hall C' })).status, 200);
  const now = await pub();
  assert.equal(now.venue, 'Hall C');
  const F = await login('fresh.count@student.test');
  await F.put('/student/draft', { team_name: 'Counted', members: [0, 1, 2].map((i) => member(0, `count${i}@student.test`, { phone: `810000000${i}` })) });
  assert.equal((await F.post('/student/submit')).status, 200);
  await new Promise((r) => setTimeout(r, 3200)); // other people's pages may be up to 3 seconds behind
  assert.equal((await pub()).taken, now.taken + 1);
});

test('college buses: stops, choices per person, bus numbers later, one email to the leader, and a resend when something changes', async () => {
  const H = await login('bus.lead@student.test');
  await H.put('/student/draft', { team_name: 'Bus Riders', members: [0, 1, 2].map((i) => member(0, `rider${i}@student.test`, { phone: `840000000${i}`, name: `Rider ${i}` })) });
  assert.equal((await H.post('/student/submit')).status, 200);
  assert.equal((await H.get('/student/bus')).body.open, false);
  assert.equal((await H.post('/student/bus', { people: [] })).status, 409); // not open yet
  assert.equal((await gate.get('/admin/buses')).status, 403);
  assert.equal((await H.put('/admin/buses', { open: true })).status, 403);
  assert.match((await boss.put('/admin/buses', { open: true, morning: [{ name: 'Uppal' }], evening: [] })).body.error, /evening stop/);
  assert.match((await boss.put('/admin/buses', { morning: [{ name: ' ' }] })).body.error, /needs a name/);
  const stops = { open: true, note: 'Call <Ravi>', morning: [{ name: 'Uppal', time: '7:40 AM' }, { name: 'LB Nagar', time: '7:30 AM' }], evening: [{ name: 'Uppal' }] };
  assert.equal((await boss.put('/admin/buses', stops)).status, 200);

  const d = (await H.get('/student/bus')).body;
  const [up, lb] = d.morning, [home] = d.evening;
  const [a, b, c] = d.members;
  const picks = [{ id: a.id, am: up.id, pm: home.id }, { id: b.id, am: lb.id, pm: home.id }, { id: c.id, am: 'none', pm: 'none' }];
  assert.match((await H.post('/student/bus', { people: picks.slice(0, 2) })).body.error, /morning stop for Rider 2/);
  assert.match((await H.post('/student/bus', { people: [{ ...picks[0], pm: up.id }, ...picks.slice(1)] })).body.error, /evening stop for Rider 0/);
  assert.equal((await H.post('/student/bus', { people: picks })).status, 200);

  const view = async () => (await boss.get('/admin/buses')).body;
  const row = async () => (await view()).rows.find((x) => x.team_name === 'Bus Riders');
  const id = (await row()).registration_id;
  const send = () => boss.post(`/admin/buses/${id}/send`);
  assert.match((await send()).body.error, /payment first/);
  execSync(`psql -q -d ${DB} -c "update hk_registrations set status = 'confirmed' where id = '${id}'"`);
  assert.match((await send()).body.error, /bus number for the morning stop "Uppal"/);
  // Bus numbers go in later; the stops keep their IDs, so nobody has to choose again.
  const numbered = { ...stops, morning: [{ ...up, bus: 'Bus No. 12' }, { ...lb, bus: '7A' }], evening: [{ ...home, time: '6:15 PM', bus: '12' }] };
  assert.equal((await boss.put('/admin/buses', numbered)).status, 200);
  assert.equal((await send()).body.email, 'mock');
  const mails = (await boss.get(`/admin/registrations/${id}`)).body.emails.filter((e) => e.template === 'bus_details');
  assert.deepEqual(mails.map((e) => e.to_email), ['bus.lead@student.test']); // the leader only
  const html = (await boss.get(`/admin/emails/${mails[0].id}/html`)).body.toString();
  for (const part of ['Rider 1', 'Bus 12 · Uppal · 7:40 AM', 'Bus 7A · LB Nagar · 7:30 AM', 'Bus 12 · Uppal · 6:15 PM', 'Own transport', 'Call &lt;Ravi&gt;']) assert.ok(html.includes(part), part);
  assert.equal((await row()).changed, false);

  // A changed bus is flagged for a new email; a removed stop is never emailed.
  assert.equal((await boss.put('/admin/buses', { ...numbered, morning: [{ ...up, bus: '15' }, { ...lb, bus: '7A' }] })).status, 200);
  assert.equal((await row()).changed, true);
  assert.equal((await boss.put('/admin/buses', { ...numbered, morning: [{ ...up, bus: '15' }] })).status, 200);
  assert.match((await send()).body.error, /Rider 1's morning stop was removed/);
  const csv = (await boss.get('/admin/export/Buses.csv?demo=1')).body.toString();
  assert.match(csv, /Rider 0,8400000000,Uppal,7:40 AM,15,Uppal,6:15 PM,12,Yes/);
  // Saving the Settings page must not disturb the stops.
  const all = (await boss.get('/admin/settings')).body;
  assert.equal((await boss.put('/admin/settings', all)).status, 200);
  assert.equal((await view()).morning[0].bus, '15');
  assert.equal((await boss.put('/admin/buses', { ...numbered, open: false })).status, 200);
  assert.equal((await H.post('/student/bus', { people: picks })).status, 409);
  assert.equal((await H.get('/student/bus')).body.people.length, 3); // they still see what they chose
});

test('accommodation: book, price, pay, verify, then the hostel email; locations stay private until sent', async () => {
  assert.equal((await boss.put('/admin/settings', { stayAcPrice: 0, stayNonAcPrice: 0, staysOpen: true, paymentsOpen: true })).status, 200);
  const G = await login('stay.lead@student.test');
  assert.equal((await G.get('/student/stay')).body.registration, null);
  assert.equal((await G.post('/student/stay', { room: 'ac' })).status, 400);
  await G.put('/student/draft', { team_name: 'Night Owls', members: [0, 1, 2].map((i) => member(0, `owl${i}@student.test`, { phone: `820000000${i}`, name: `Owl ${i}` })) });
  assert.equal((await G.post('/student/submit')).status, 200);
  let d = (await G.get('/student/stay')).body;
  assert.equal(d.members.length, 3);
  assert.deepEqual(d.offer.nights, ['2027-01-18', '2027-01-19', '2027-01-20']);
  const [m0, m1] = d.members;
  const ask = { room: 'non_ac', nights: ['2027-01-19', '2027-01-18', '1999-01-01'], note: 'No nuts', people: [{ id: m0.id, gender: 'male', food: 'veg' }, { id: m1.id, gender: 'female', food: 'non_veg' }] };
  assert.match((await G.post('/student/stay', { ...ask, nights: [] })).body.error, /night/);
  assert.match((await G.post('/student/stay', { ...ask, people: [{ id: m0.id, gender: 'x', food: 'veg' }] })).body.error, /male or female for/);
  assert.match((await G.post('/student/stay', { ...ask, people: [{ id: regA.id, gender: 'male', food: 'veg' }] })).body.error, /who is staying/); // not on this team
  assert.equal((await G.post('/student/stay', ask)).status, 200);
  d = (await G.get('/student/stay')).body;
  assert.deepEqual(d.stay.nights, ['2027-01-18', '2027-01-19']); // unknown dates dropped
  assert.equal(d.stay.amount, 0);

  const upload = async (n) => (await G.post('/student/receipt', new Uint8Array(pngVariant(n)), { 'content-type': 'image/png' })).body.fileId;
  const pay = async (n, extra = {}) => G.post('/student/stay/payment', { fileId: await upload(n), utr: `6000000000${n}`, amount: 1200, paidOn: '2026-12-31', ...extra });
  assert.match((await pay(71)).body.error, /haven't been announced/);
  assert.equal((await boss.put('/admin/settings', { stayAcPrice: 500, stayNonAcPrice: 300 })).status, 200);
  const amount = async () => (await G.get('/student/stay')).body.stay.amount;
  assert.equal(await amount(), 1200); // 2 people x 2 nights x 300; no girls' price = same as boys
  await boss.put('/admin/settings', { stayGirlsNonAcPrice: 350, stayGirlsAcPrice: 900 });
  assert.equal(await amount(), 1300); // (boy 300 + girl 350) x 2 nights
  await G.post('/student/stay', { ...ask, room: 'ac' });
  assert.equal(await amount(), 2800); // (500 + 900) x 2
  await G.post('/student/stay', ask);
  await boss.put('/admin/settings', { stayNonAcPrice: 0 });
  assert.equal(await amount(), 0); // the boy's price is missing, so nobody pays yet
  await boss.put('/admin/settings', { stayNonAcPrice: 300, stayGirlsNonAcPrice: 0, stayGirlsAcPrice: 0 });
  assert.equal((await pay(72, { utr: '412345678901', amount: 1000 })).status, 200); // a team-fee UTR reused, wrong amount

  const id = (await boss.get('/admin/stays')).body.rows.find((x) => x.team_name === 'Night Owls').registration_id;
  const row = async () => (await boss.get('/admin/stays')).body.rows.find((x) => x.registration_id === id);
  assert.deepEqual((await row()).pay_flags.sort(), ['amount_mismatch', 'duplicate_utr']);
  assert.equal((await G.post('/student/stay', ask)).status, 409); // locked while the payment is checked
  assert.equal((await gate.get('/admin/stays')).status, 403);
  assert.equal((await boss.post(`/admin/stays/${id}/payment`, { decision: 'reject' })).status, 400);
  assert.equal((await boss.post(`/admin/stays/${id}/payment`, { decision: 'reject', reason: 'Wrong amount' })).body.email, 'mock');
  assert.equal((await G.get('/student/stay')).body.stay.pay_reason, 'Wrong amount');
  assert.match((await boss.post(`/admin/stays/${id}/allot`, { send: true })).body.error, /payment first/);
  assert.equal((await pay(73)).status, 200);
  assert.deepEqual((await row()).pay_flags, []);
  assert.equal((await boss.post(`/admin/stays/${id}/payment`, { decision: 'approve' })).status, 200);
  assert.equal((await boss.post(`/admin/stays/${id}/payment`, { decision: 'approve' })).status, 409);

  // Paying for a bed must not touch the team's own fee, status or entry passes.
  const me = (await G.get('/student/me')).body;
  assert.equal(me.registration.payment_status, 'not_paid');
  assert.equal(me.registration.status, 'submitted');
  assert.equal(me.passes.length, 0);

  assert.match((await boss.post(`/admin/stays/${id}/allot`, { send: true })).body.error, /hostel details first/);
  assert.equal((await boss.put('/admin/stays/hostels', { boys: 'Himalaya Hostel\nhttps://maps.example/boys?a=1&b=2', girls: 'Ganga Hostel <b>' })).status, 200);
  const pub = JSON.stringify(await (await fetch(`${BASE}/api/public/settings`)).json());
  assert.ok(!/Himalaya|Ganga|stayBoys/.test(pub), 'hostel locations must not be public');
  assert.equal((await G.get('/student/stay')).body.stay.hostel, null);
  assert.equal((await boss.post(`/admin/stays/${id}/allot`, { allotment: 'Boys 204, Girls 112', send: true })).body.email, 'mock');
  const html = (await boss.get(`/admin/registrations/${id}`)).body.emails.find((e) => e.template === 'stay_allotted');
  const mail = (await boss.get(`/admin/emails/${html.id}/html`)).body.toString();
  for (const part of ['Himalaya Hostel', 'href="https://maps.example/boys?a=1&amp;b=2"', 'Ganga Hostel &lt;b&gt;', 'Boys 204, Girls 112', 'Owl 0', 'Owl 1']) assert.ok(mail.includes(part), part);
  assert.equal((await G.get('/student/stay')).body.stay.hostel.room, 'Boys 204, Girls 112');
  assert.equal((await stranger.get('/student/stay')).body.stay, null);
  const csv = (await boss.get('/admin/export/Accommodation')).body.toString();
  assert.match(csv, /Night Owls,.*Female,Non-veg,Non-AC,2,/);
});

test('emails go to team leaders only: no member copies, no receipt-received or waiting-list mail', async () => {
  assert.equal((await boss.post('/admin/announcements', { title: 'Leaders only', body: 'Hello', email: true })).status, 200);
  assert.equal((await boss.post(`/admin/registrations/${regA.id}/email`, { subject: 'Hi', body: 'Team', allMembers: true })).body.results.length, 1);
  assert.equal((await boss.put('/admin/settings', { maxTeams: 1 })).status, 200); // full: the next team waits
  const W = await login('waiting.lead@student.test');
  await W.put('/student/draft', { team_name: 'Waiters', members: [0, 1, 2].map((i) => member(0, `wait${i}@student.test`, { phone: `830000000${i}` })) });
  assert.match((await W.post('/student/submit')).body.error, /still join the waiting list/); // asked first, never put on it by surprise
  assert.equal((await W.post('/student/submit?waitlist=1')).body.status, 'waitlisted');
  await new Promise((r) => setTimeout(r, 300));
  const one = (sql) => execSync(`psql -d ${DB} -tAc "${sql}"`).toString().trim();
  assert.equal(one(`select count(*) from hk_email_log e where not exists (select 1 from hk_members m where m.registration_id = e.registration_id and m.position = 0 and m.email = e.to_email)`), '0');
  assert.ok(Number(one(`select count(*) from hk_email_log where template = 'announcement'`)) >= 1);
  assert.equal(one(`select count(*) from hk_email_log where template = 'payment_submitted' or to_email = 'waiting.lead@student.test'`), '0');
  // Coming off the waiting list is the one time they do get an email: the page told them to wait for it before paying.
  const w = (await W.get('/student/me')).body.registration;
  assert.match((await boss.post(`/admin/registrations/${w.id}/action`, { action: 'promote' })).body.error, /places are taken/); // never above the limit
  assert.equal((await boss.put('/admin/settings', { maxTeams: 150 })).status, 200);
  assert.equal((await boss.post(`/admin/registrations/${w.id}/action`, { action: 'promote' })).status, 200);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(one(`select count(*) from hk_email_log where template = 'waitlist_promoted' and to_email = 'waiting.lead@student.test'`), '1');
});

test('two teams submitting the same person at the same moment: only one gets in', async () => {
  const leads = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => login(`race${n}@student.test`)));
  await Promise.all(leads.map((L, n) => L.put('/student/draft', { team_name: `Racers ${n}`, members: [
    member(0, '', { phone: `84000000${n}0` }), member(1, 'shared@student.test', { phone: `84000000${n}1` }), member(2, `race.m${n}@student.test`, { phone: `84000000${n}2` })] })));
  const got = await Promise.all(leads.map((L) => L.post('/student/submit')));
  assert.deepEqual(got.map((r) => r.status).sort(), [200, 409, 409, 409, 409, 409]);
});

test('repeated uploads do not pile up, and bad requests are refused clearly instead of failing', async () => {
  const U = await login('race1@student.test');
  const ids = [];
  for (const n of [71, 72, 73]) ids.push((await U.post('/student/receipt', new Uint8Array(pngVariant(n)), { 'content-type': 'image/png' })).body.fileId);
  assert.deepEqual([(await U.get(`/files/${ids[0]}`)).status, (await U.get(`/files/${ids[2]}`)).status], [404, 200]);
  assert.equal((await A.get(`/files/${ids[2]}`)).status, 404);
  assert.equal((await boss.get('/admin/registrations/not-an-id')).status, 404);
  const broken = await fetch(`${BASE}/api/student/draft`, { method: 'PUT', headers: { cookie: U.cookie, 'x-hk': '1', 'content-type': 'application/json' }, body: '{"team_name":' });
  assert.equal(broken.status, 400);
});
