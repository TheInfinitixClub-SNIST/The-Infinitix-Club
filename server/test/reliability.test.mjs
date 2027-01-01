// What happens when things go wrong: lost emails, restarts, a stopped database, full events, late payers, manual entries, backups.
// Own throwaway databases, its own fake mail server; no real email is ever sent. Run: npm run build:server && npm run test:api
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn, execSync } from 'node:child_process';

const PORT = 8801, SMTP = 2599, DB = 'infinitix_hk_rel', BACKUP = 'infinitix_hk_rel_backup', RESTORED = 'infinitix_hk_rel_restored';
const BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sql = (q, db = DB) => execSync(`psql -d ${db} -tA`, { input: q }).toString().trim();
const until = async (what, fn, ms = 8000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) assert.fail(`waited ${ms} ms for: ${what}`); await sleep(60); } };

// ---------- A mail server we can switch off, or tell to refuse ----------
const mail = { box: [], mode: 'ok', server: null, sockets: new Set() };
/** Subjects with a dash or an apostrophe travel encoded, and long ones over several lines. */
const readSubject = (raw) => (raw.match(/^Subject: (.*(?:\n[ \t].*)*)/im)?.[1] || '').replace(/\?=\s+=\?/g, '?==?')
  .replace(/=\?utf-8\?([QB])\?([^?]*)\?=/gi, (_, kind, s) => (kind.toUpperCase() === 'B' ? Buffer.from(s, 'base64') : Buffer.from(s.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (_x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1')).toString('utf8'))
  .replace(/\n\s*/g, ' ');
function smtpServer() {
  return net.createServer((s) => {
    mail.sockets.add(s); s.on('close', () => mail.sockets.delete(s)); s.on('error', () => {});
    let data = null, to = '', buf = '';
    s.write('220 test\r\n');
    s.on('data', (d) => {
      buf += d.toString('latin1');
      for (let i; (i = buf.indexOf('\r\n')) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data !== null) {
          if (line === '.') {
            if (mail.mode === 'hang') return; // accepted the connection, never answers
            mail.box.push({ to, raw: data, id: data.match(/Message-ID: <([^>]+)>/i)?.[1], subject: readSubject(data) }); data = null; s.write('250 queued\r\n');
          } else data += line + '\n';
          continue;
        }
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO') s.write('250-test\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (cmd === 'AUTH') s.write('235 ok\r\n');
        else if (cmd === 'RCPT') { to = line.match(/<([^>]+)>/)[1]; s.write(mail.mode === 'refuse' && /nobody/.test(to) ? '550 no such mailbox\r\n' : mail.mode === 'busy' ? '451 try later\r\n' : '250 ok\r\n'); }
        else if (cmd === 'DATA') { data = ''; s.write('354 go\r\n'); }
        else if (cmd === 'QUIT') { s.write('221 bye\r\n'); s.end(); }
        else s.write('250 ok\r\n');
      }
    });
  });
}
const mailUp = () => new Promise((r) => { mail.server = smtpServer().listen(SMTP, r); });
const mailDown = () => new Promise((r) => { for (const s of mail.sockets) s.destroy(); mail.server.close(r); });
const inbox = (email, subject) => mail.box.filter((m) => m.to === email && (!subject || subject.test(m.subject)));

// ---------- The server, which we stop and start ----------
let server;
const ENV = {
  ...process.env, PORT: String(PORT), DATABASE_URL: `postgres://localhost/${DB}`, BACKUP_DATABASE_URL: `postgres://localhost/${BACKUP}`, REDIS_URL: process.env.TEST_REDIS_URL || 'redis://localhost:6390', REDIS_DB: '4',
  DEV_LOGIN: '1', NODE_ENV: 'test', APP_BASE_URL: BASE, ADMIN_EMAIL: 'boss@club.test', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(SMTP), SMTP_USER: 'u', SMTP_APP_PASSWORD: 'p', SMTP_INSECURE: '1',
  MAIL_BACKOFF_MIN: '0.01,0.01,0.01,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02', MAIL_STUCK_MS: '1500', BREVO_WEBHOOK_SECRET: 'a-long-enough-test-secret',
};
async function start(extra = {}) {
  server = spawn('node', ['server-dist/index.cjs'], { env: { ...ENV, ...extra }, stdio: 'ignore' });
  await until('server start', async () => { try { return (await fetch(`${BASE}/api/health`)).ok; } catch { return false; } }, 15000);
}
const stop = (signal = 'SIGTERM') => new Promise((r) => { if (server.exitCode !== null || server.signalCode) return r(); server.once('exit', r); server.kill(signal); });

async function login(email) {
  const r = await fetch(`${BASE}/api/auth/dev?email=${encodeURIComponent(email)}`, { redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const call = async (method, path, body) => {
    const raw = body instanceof Uint8Array;
    const res = await fetch(`${BASE}/api${path}`, { method, headers: { cookie, 'x-hk': '1', ...(body ? { 'content-type': raw ? 'image/png' : 'application/json' } : {}) }, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
    return { status: res.status, body: (res.headers.get('content-type') || '').includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  return { cookie, get: (p) => call('GET', p), post: (p, b) => call('POST', p, b || {}), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b) };
}
let serial = 0;
const phone = () => `9${String(100000000 + ++serial)}`;
const people = (name, n = 3) => Array.from({ length: n }, (_, i) => ({ name: `${name} ${i}`, email: i ? `${name}.m${i}@student.test` : '', phone: phone(), college: 'SNIST', branch: '', roll: '', year: '2' }));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da6364f8ffff3f0005fe02fea7d6a6e60000000049454e44ae426082', 'hex');
const picture = () => new Uint8Array(Buffer.concat([PNG, Buffer.from(String(++serial))]));
const utr = () => `7${String(10000000000 + ++serial)}`;

/** A team that has registered: { lead, members, name }. */
async function team(name, { n = 3, waitlist = false } = {}) {
  const lead = await login(`${name}@student.test`);
  const members = people(name, n);
  assert.equal((await lead.put('/student/draft', { team_name: `Team ${name}`, problem: 'GAI-02', members })).status, 200);
  const r = await lead.post(`/student/submit${waitlist ? '?waitlist=1' : ''}`);
  return { lead, members, name, submit: r, email: `${name}@student.test`, me: async () => (await lead.get('/student/me')).body };
}
async function pay(t, id = utr(), amount = 1199) {
  const up = await t.lead.post('/student/receipt', picture());
  return t.lead.post('/student/payment', { fileId: up.body.fileId, utr: id, amount, paidOn: '2027-01-01' });
}
let boss;
const approve = async (t, amount = 1199) => {
  const p = (await t.me()).payments[0];
  return boss.post(`/admin/payments/${p.id}/decision`, { decision: 'approve', verifiedAmount: amount });
};
const settings = async (s) => { const r = await boss.put('/admin/settings', s); assert.equal(r.status, 200, JSON.stringify(r.body)); };

before(async () => {
  for (const d of [DB, BACKUP, RESTORED]) execSync(`dropdb --if-exists ${d} 2>/dev/null; createdb ${d}`);
  execSync('redis-cli -p 6390 -n 4 flushdb');
  await mailUp();
  await start();
  boss = await login('boss@club.test');
  await settings({ upiId: 'test@okbank', upiName: 'Test Payee', demoMode: false });
});
after(async () => { await stop('SIGKILL'); await mailDown().catch(() => {}); for (const d of [DB, BACKUP, RESTORED]) execSync(`dropdb --if-exists ${d}`); });

// =====================================================================================================================
test('A. three members: register, pay, approve, everyone opens their own pass; one confirmation email with the passes', async () => {
  const t = await team('asha');
  assert.equal(t.submit.body.status, 'submitted');
  await until('registration email', () => inbox(t.email, /Registration received/).length);
  assert.equal((await pay(t)).status, 200);
  assert.equal((await approve(t)).body.steps.find((s) => s.step === 'Confirmation email').status, 'queued');
  const [m] = await until('pass email', () => { const x = inbox(t.email, /Entry Pass/); return x.length && x; });
  assert.match(m.raw, /entry-pass\.pdf/);
  const me = await t.me();
  assert.equal(me.registration.status, 'confirmed');
  assert.equal(me.passes.length, 3);
  const friend = await login('asha.m1@student.test');
  const mine = (await friend.get('/student/me')).body;
  assert.deepEqual([mine.asMember, mine.passes.length, mine.passes[0].name], [true, 1, 'asha 1']);
  assert.equal((await friend.get('/student/passes.pdf')).body.subarray(0, 5).toString(), '%PDF-');
  const stranger = await login('nosy@student.test');
  assert.equal((await stranger.get('/student/passes.pdf')).status, 404);
  const log = (await boss.get('/admin/emails')).body.log.filter((e) => e.to_email === t.email);
  assert.deepEqual(log.map((e) => e.status), ['sent', 'sent']);
});

test('B. four members pay the same fixed team fee', async () => {
  const t = await team('four', { n: 4 });
  assert.equal((await t.me()).registration.fee_expected, 1199);
  assert.equal((await pay(t)).status, 200);
  assert.equal((await approve(t)).status, 200);
  assert.equal((await t.me()).passes.length, 4);
});

test('D. a student with an old draft is added to another team: they see that team and their own pass, and the draft is kept', async () => {
  const b = await login('drafty.m1@student.test');
  await b.put('/student/draft', { team_name: 'My own idea', members: [{ name: 'Drafty' }] });
  const t = await team('drafty');
  let me = (await b.get('/student/me')).body;
  assert.deepEqual([me.asMember, me.ownDraft, me.registration.team_name], [true, true, 'Team drafty']);
  await pay(t); await approve(t);
  assert.equal((await b.get('/student/passes.pdf')).status, 200); // used to be 404
  me = (await b.get('/student/me')).body;
  assert.deepEqual([me.passes.length, me.passes[0].name], [1, 'drafty 1']);
  assert.equal((await b.get('/student/stay')).body.registration.team_name, 'Team drafty');
  assert.equal(sql(`select draft->>'team_name' from hk_registrations r join hk_users u on u.id = r.user_id where u.email = 'drafty.m1@student.test'`), 'My own idea');
  assert.match((await b.post('/student/submit')).body.error, /members|already registered/); // and it can't become a second team
});

test('a cancelled registration does not hide the team someone was added to, and the student can register again with the same ID', async () => {
  const t = await team('again');
  const before = (await t.me()).registration;
  assert.equal((await t.lead.post('/student/restart')).status, 409); // still active
  assert.equal((await t.lead.post('/student/cancel')).status, 200);
  assert.equal((await t.me()).canRestart, true);
  const [r1, r2] = await Promise.all([t.lead.post('/student/restart'), t.lead.post('/student/restart')]); // a double click
  assert.deepEqual([r1.status, r2.status], [200, 200]);
  const me = await t.me();
  assert.deepEqual([me.registration.status, me.registration.ref, me.registration.draft.members.length], ['draft', before.ref, 3]);
  assert.equal(sql(`select count(*) from hk_reg_history where registration_id = '${before.id}'`), '1');
  assert.equal((await t.lead.post('/student/submit')).status, 200);
  assert.equal((await until('second email', () => inbox(t.email, /Registration received/).length === 2)), true);
  // Cancel, then a friend adds them to their team
  await t.lead.post('/student/cancel');
  const other = await login('rescuer@student.test');
  const members = people('rescuer'); members[1].email = t.email;
  await other.put('/student/draft', { team_name: 'Rescuers', members });
  assert.equal((await other.post('/student/submit')).status, 200);
  assert.deepEqual([(await t.me()).asMember, (await t.me()).registration.team_name], [true, 'Rescuers']);
  assert.match((await t.lead.post('/student/restart')).body.error, /already in team/);
});

test('a team an organiser cancelled, or one with money on it, can not restart by itself', async () => {
  const t = await team('strict');
  const id = (await t.me()).registration.id;
  await boss.post(`/admin/registrations/${id}/action`, { action: 'cancel', reason: 'Fake details' });
  assert.match((await t.lead.post('/student/restart')).body.error, /organiser cancelled/);
  const p = await team('paid');
  await pay(p); await approve(p);
  assert.equal((await p.lead.post('/student/cancel')).status, 409);
  const pid = (await p.me()).registration.id;
  await boss.post(`/admin/registrations/${pid}/action`, { action: 'cancel', reason: 'Asked by phone' });
  assert.equal((await p.me()).passes.every((x) => x.status === 'revoked'), true);
  assert.equal((await p.lead.post('/student/restart')).status, 409);
  // Restoring gives the same passes back
  assert.equal((await boss.post(`/admin/registrations/${pid}/action`, { action: 'restore' })).status, 200);
  assert.equal((await p.me()).passes.every((x) => x.status === 'active'), true);
});

// ---------- Email ----------
test('mail service down: registration and approval still succeed, the email waits, and goes out once when the service is back', async () => {
  await mailDown();
  const t = await team('mailless');
  assert.equal(t.submit.status, 200);
  await pay(t);
  const began = Date.now();
  assert.equal((await approve(t)).status, 200);
  assert.ok(Date.now() - began < 2000, 'the organiser does not wait for the mail service');
  assert.equal((await t.me()).passes.length, 3);
  await until('a failed try', () => sql(`select attempts from hk_email_log where to_email = '${t.email}' and template = 'payment_approved'`) >= 1);
  assert.equal(sql(`select status from hk_email_log where to_email = '${t.email}' and template = 'payment_approved'`).replace('processing', 'pending'), 'pending');
  await mailUp();
  await until('delivery after the outage', () => inbox(t.email, /Entry Pass/).length);
  await sleep(1500);
  assert.equal(inbox(t.email, /Entry Pass/).length, 1);
});

test('the server is killed while an email is waiting, and while one is being sent: nothing is lost after the restart', async () => {
  await mailDown();
  const t = await team('killed');
  await pay(t); await approve(t);
  await stop('SIGKILL');
  await mailUp();
  mail.mode = 'hang';
  await start();
  boss = await login('boss@club.test');
  await until('sending has begun', () => sql(`select count(*) from hk_email_log where status = 'processing'`) !== '0');
  await stop('SIGKILL'); // in the middle of sending
  mail.mode = 'ok';
  await start();
  boss = await login('boss@club.test');
  await until('both emails', () => inbox(t.email, /Entry Pass/).length && inbox(t.email, /Registration received/).length);
  assert.equal(new Set(inbox(t.email, /Entry Pass/).map((m) => m.id)).size, 1); // the same Message-ID, so mail apps show one
  assert.equal(sql(`select count(*) from hk_email_log where status in ('pending', 'processing')`), '0');
});

test('a mailbox that does not exist is reported, not retried for ever; organisers can send again; quick clicks send one copy', async () => {
  mail.mode = 'refuse';
  const t = await team('nobody');
  await until('failed', () => sql(`select status from hk_email_log where to_email = '${t.email}'`) === 'failed');
  assert.equal(sql(`select attempts from hk_email_log where to_email = '${t.email}'`), '1');
  assert.ok((await boss.get('/admin/system')).body.events.some((e) => e.source === 'alert' && /could not be delivered/.test(e.message)));
  assert.ok((await boss.get('/admin/overview')).body.alerts.some((a) => /could not be delivered/.test(a.text)));
  mail.mode = 'ok';
  const id = sql(`select id from hk_email_log where to_email = '${t.email}'`);
  assert.equal((await boss.post(`/admin/emails/${id}/resend`)).body.status, 'sent');
  await Promise.all([1, 2, 3].map(() => boss.post(`/admin/emails/${id}/resend`))); // three clicks on an email that was sent
  await sleep(500);
  assert.equal(inbox(t.email).length, 2);
});

test('delivery reports from the mail service', async () => {
  const e = sql(`select id || '|' || provider_id from hk_email_log where status = 'sent' order by id limit 1`).split('|');
  const report = (secret, body) => fetch(`${BASE}/api/report/mail/${secret}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await report('wrong-secret-wrong-secret', { event: 'delivered', 'message-id': e[1] })).status, 404);
  assert.equal((await report(ENV.BREVO_WEBHOOK_SECRET, { event: 'delivered', 'message-id': e[1] })).status, 200);
  assert.equal(sql(`select status from hk_email_log where id = ${e[0]}`), 'delivered');
});

test('an announcement is queued once per team, even if the server stops in the middle', async () => {
  await mailDown();
  assert.equal((await boss.post('/admin/announcements', { title: 'Reporting time', body: 'Come at 9.', email: true })).status, 200);
  await stop('SIGKILL'); await mailUp(); await start(); boss = await login('boss@club.test');
  const confirmed = Number(sql(`select count(*) from hk_registrations where status = 'confirmed'`));
  await until('all announcements', () => mail.box.filter((m) => /Reporting time/.test(m.subject)).length >= confirmed);
  await sleep(600);
  assert.equal(mail.box.filter((m) => /Reporting time/.test(m.subject)).length, confirmed);
});

// ---------- Places ----------
test('G. full: new teams are asked before joining the waiting list, can not pay, and never go above the limit', async () => {
  const taken = Number(sql(`select count(*) from hk_registrations where status in ('submitted', 'confirmed')`));
  await settings({ maxTeams: taken + 1 });
  // Six teams fight for the one free place at the same moment
  const six = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => team(`rush${i}`)));
  assert.deepEqual(six.map((t) => t.submit.status).sort(), [200, 409, 409, 409, 409, 409]);
  assert.match(six.find((t) => t.submit.status === 409).submit.body.error, /waiting list/);
  const pub = await until('full shown', async () => { const p = await (await fetch(`${BASE}/api/public/settings`)).json(); return p.window.state === 'waitlist' && p; });
  assert.equal(pub.spotsLeft, 0);
  const w1 = six.filter((t) => t.submit.status === 409)[0], w2 = six.filter((t) => t.submit.status === 409)[1];
  assert.equal((await w1.lead.post('/student/submit?waitlist=1')).body.status, 'waitlisted');
  assert.equal((await w2.lead.post('/student/submit?waitlist=1')).body.status, 'waitlisted');
  assert.deepEqual([(await w1.me()).waitingPosition, (await w2.me()).waitingPosition], [1, 2]);
  assert.match((await pay(w1)).body.error, /waiting list/);
  assert.equal(inbox(w1.email).length, 0);
  const id = (await w1.me()).registration.id;
  assert.match((await boss.post(`/admin/registrations/${id}/action`, { action: 'promote' })).body.error, /places are taken/);
  // A place frees: it belongs to the waiting teams, not to whoever comes next
  const winner = six.find((t) => t.submit.status === 200);
  await winner.lead.post('/student/cancel');
  const late = await team('latecomer');
  assert.equal(late.submit.status, 409);
  // Two organisers promote two teams at once for one place
  const ids = [id, (await w2.me()).registration.id];
  const got = await Promise.all(ids.map((x) => boss.post(`/admin/registrations/${x}/action`, { action: 'promote' })));
  assert.deepEqual(got.map((g) => g.status).sort(), [200, 409]);
  assert.equal(Number(sql(`select count(*) from hk_registrations where status in ('submitted', 'confirmed')`)), taken + 1);
  await settings({ maxTeams: 150 });
  // Now there is room: clear the list for the next tests
  for (const x of ids) await boss.post(`/admin/registrations/${x}/action`, { action: 'promote' });
});

test('H. an unpaid place expires, its team is told, and the next waiting team gets it with a deadline; payers are never expired', async () => {
  assert.equal(sql(`select count(*) from hk_registrations where pay_by is not null`), '0'); // off by default: nobody has a deadline
  const old = await team('longago');
  await settings({ payHours: 48, claimHours: 24, autoPromote: true });
  assert.equal((await old.me()).registration.pay_by, null); // teams from before the switch keep no deadline
  const slow = await team('slow'), paid = await team('paidproof'), uploaded = await team('uploaded'), waiting0 = Number(sql(`select count(*) from hk_registrations where status in ('submitted', 'confirmed')`));
  assert.ok((await slow.me()).registration.pay_by);
  await settings({ maxTeams: waiting0 });
  const next = await team('nextup', { waitlist: true });
  assert.equal(next.submit.body.status, 'waitlisted');
  await pay(paid);
  await uploaded.lead.post('/student/receipt', picture()); // uploaded a screenshot, hasn't pressed submit yet
  sql(`update hk_registrations set pay_by = now() - interval '1 minute' where pay_by is not null and payment_status = 'not_paid'`);
  await settings({ tagline: 'x' }); // any change that touches places looks for passed deadlines
  await until('expired', async () => (await slow.me()).registration.status === 'cancelled');
  assert.deepEqual([(await paid.me()).registration.status, (await uploaded.me()).registration.status, (await old.me()).registration.status], ['submitted', 'submitted', 'submitted']);
  const n = (await until('promoted', async () => { const m = await next.me(); return m.registration.status === 'submitted' && m; })).registration;
  const hours = (Date.parse(n.pay_by) - Date.now()) / 3600e3;
  assert.ok(hours > 23.9 && hours <= 24, String(hours));
  await until('both told', () => inbox(slow.email, /reserved place has ended/).length && inbox(next.email, /place has opened/).length);
  // The slow team had paid after all. No place is free, so nothing is lost silently: they are told to contact us, and organisers see it.
  assert.match((await pay(slow)).body.error, /Don't pay again/);
  assert.ok((await boss.get('/admin/system')).body.events.some((e) => e.source === 'payment' && /paid after its deadline/.test(e.message)));
  await settings({ maxTeams: 150 });
  assert.equal((await pay(slow)).status, 200); // a place is free: it is theirs again
  assert.equal((await slow.me()).registration.status, 'submitted');
  await settings({ payHours: 0, claimHours: 0, autoPromote: false });
});

test('P. registration closes while a student is typing: clear message, the draft stays, and paying still works for registered teams', async () => {
  const t = await team('closing');
  const late = await login('tooslow@student.test');
  await late.put('/student/draft', { team_name: 'Too slow', members: people('tooslow') });
  await settings({ regClosesAt: '2026-12-31T00:00:00+05:30' });
  assert.match((await late.post('/student/submit')).body.error, /Registrations closed on/);
  assert.equal((await late.get('/student/me')).body.registration.draft.team_name, 'Too slow');
  assert.equal((await late.put('/student/draft', { team_name: 'Still saving', members: people('tooslow') })).status, 200);
  assert.equal((await pay(t)).status, 200);
  await settings({ regClosesAt: '2027-12-31T00:00:00+05:30' });
  await settings({ maintenance: 'Back at 6 PM' });
  assert.deepEqual([(await late.post('/student/submit')).status, (await late.get('/student/me')).status], [503, 200]);
  await settings({ maintenance: '' });
});

// ---------- Payments ----------
test('I, J. rejected, corrected and resubmitted; three organisers approve together; the same transaction ID can not pay for two teams', async () => {
  const t = await team('fixme');
  const id = utr();
  assert.equal((await pay(t, id)).status, 200);
  assert.equal((await pay(t, id)).body.already, true); // the reply was lost and the phone sent it again
  assert.match((await pay(t)).body.error, /don't pay again/i);
  const p = (await t.me()).payments[0];
  assert.equal((await boss.post(`/admin/payments/${p.id}/decision`, { decision: 'resubmit', reason: 'Screenshot is blurred' })).status, 200);
  await until('told why', () => inbox(t.email, /re-upload/).length);
  assert.equal((await pay(t, id)).status, 200); // same payment, better screenshot
  const q = (await t.me()).payments[0];
  const all = await Promise.all([1, 2, 3].map(() => boss.post(`/admin/payments/${q.id}/decision`, { decision: 'approve', verifiedAmount: 1199 })));
  assert.deepEqual(all.map((r) => [r.status, !!r.body.already]).sort(), [[200, false], [200, true], [200, true]]);
  await until('one pass email', () => inbox(t.email, /Entry Pass/).length);
  await sleep(500);
  assert.equal(inbox(t.email, /Entry Pass/).length, 1);
  const thief = await team('thief');
  assert.match((await pay(thief, id)).body.error, /already been used/);
  // Claimed before the real owner was approved: flagged, and stopped at approval
  const x = utr(), one = await team('claimone'), two = await team('claimtwo');
  assert.equal((await pay(one, x)).status, 200);
  assert.equal((await pay(two, x)).status, 200);
  assert.ok((await boss.get('/admin/payments?q=claimtwo')).body[0].flags.includes('duplicate_utr'));
  assert.equal((await approve(one)).status, 200);
  assert.match((await approve(two)).body.error, /already approved for Team claimone/);
  assert.equal((await two.me()).passes.length, 0);
});

test('approve and reject clicked at the same moment: one wins, nothing is half done', async () => {
  for (let i = 0; i < 4; i++) {
    const t = await team(`clash${i}`);
    await pay(t);
    const p = (await t.me()).payments[0].id;
    const r = await Promise.all([boss.post(`/admin/payments/${p}/decision`, { decision: 'approve', verifiedAmount: 1199 }), boss.post(`/admin/payments/${p}/decision`, { decision: 'reject', reason: 'No such payment' })]);
    const me = await t.me();
    assert.ok(r.every((x) => [200, 409].includes(x.status)), JSON.stringify(r.map((x) => [x.status, x.body])));
    assert.equal(me.registration.payment_status === 'approved', me.registration.status === 'confirmed' && me.passes.length === 3);
  }
});

// ---------- Manual entry ----------
test('manual entry: same ID, passes and email as a normal team; the leader finds it when they first sign in', async () => {
  const members = people('phoned'); members[0].email = 'Phoned@Student.test';
  const up = await boss.post('/admin/manual/receipt', picture());
  const body = { members, team_name: 'Phoned in', problem: 'SCI-01', reason: 'Website did not open on her phone', via: 'WhatsApp', payment: { utr: utr(), amount: 1199, paidOn: '2027-01-01', fileId: up.body.fileId }, approve: true };
  assert.match((await boss.post('/admin/manual', { ...body, reason: '' })).body.error, /Write why/);
  const r = await boss.post('/admin/manual', body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.ref, /^HI-[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(r.body.status, 'confirmed');
  const [m] = await until('pass email', () => { const x = inbox('phoned@student.test', /Entry Pass/); return x.length && x; });
  assert.match(m.raw, /entry-pass\.pdf/);
  const lead = await login('phoned@student.test');
  const me = (await lead.get('/student/me')).body;
  assert.deepEqual([me.registration.ref, me.asMember, me.passes.length, me.payments[0].status], [r.body.ref, false, 3, 'approved']);
  assert.equal((await lead.get(`/files/${me.payments[0].file_id}`)).status, 200); // their receipt is theirs
  // Duplicates of every kind
  assert.match((await boss.post('/admin/manual', body)).body.error, /already has a registration/);
  const other = people('phoned2'); other[0].email = 'phoned2@student.test'; other[1].phone = members[1].phone;
  assert.match((await boss.post('/admin/manual', { members: other, team_name: 'Copy', reason: 'test' })).body.error, /already registered in team/);
  other[1].phone = phone();
  const up2 = await boss.post('/admin/manual/receipt', picture());
  assert.match((await boss.post('/admin/manual', { members: other, team_name: 'Copy', reason: 'test', payment: { ...body.payment, fileId: up2.body.fileId } })).body.error, /already used by Phoned in/);
  assert.equal(sql(`select count(*) from hk_members where email = 'phoned2@student.test'`), '0'); // refused means nothing was saved
  const log = sql(`select actor || ' ' || (detail->>'reason') from hk_audit where action = 'registration.manual'`);
  assert.equal(log, 'boss@club.test Website did not open on her phone');
  // The gate treats it like any other
  const look = (await boss.get(`/admin/gate/lookup?q=${me.passes[0].code}`)).body;
  assert.equal(look.result, 'valid');
});

test('manual entry for someone who already has a draft, without payment, when registration is closed, and by role', async () => {
  const s = await login('halfway@student.test');
  await s.put('/student/draft', { team_name: 'Half', members: [{ name: 'Half' }] });
  await settings({ regClosesAt: '2026-12-31T00:00:00+05:30' });
  const members = people('halfway'); members[0].email = 'halfway@student.test';
  const r = await boss.post('/admin/manual', { members, team_name: 'Halfway there', reason: 'Form kept failing' });
  assert.deepEqual([r.status, r.body.status], [200, 'submitted']);
  await settings({ regClosesAt: '2027-12-31T00:00:00+05:30' });
  const me = (await s.get('/student/me')).body;
  assert.deepEqual([me.registration.team_name, me.registration.source], ['Halfway there', 'manual']);
  await until('pay email', () => inbox('halfway@student.test', /Registration received/).length);
  // The student can go on by themselves from here, or an organiser adds the payment for them
  const up = await boss.post('/admin/manual/receipt', picture());
  const a = await boss.post(`/admin/registrations/${me.registration.id}/payment`, { utr: utr(), amount: 1199, paidOn: '2027-01-01', fileId: up.body.fileId, reason: 'Upload failed on his phone' });
  assert.equal(a.status, 200);
  assert.equal((await boss.post(`/admin/registrations/${me.registration.id}/payment`, { utr: utr(), amount: 1199, paidOn: '2027-01-01', fileId: up.body.fileId, reason: 'again' })).status, 409);
  // Roles
  await boss.post('/admin/admins', { email: 'coord@club.test', role: 'coordinator' });
  await boss.post('/admin/admins', { email: 'gate@club.test', role: 'gate' });
  const coord = await login('coord@club.test'), gate = await login('gate@club.test');
  const m2 = people('bycoord'); m2[0].email = 'bycoord@student.test';
  const up2 = await coord.post('/admin/manual/receipt', picture());
  const b2 = { members: m2, team_name: 'By coordinator', reason: 'phone call', payment: { utr: utr(), amount: 1199, paidOn: '2027-01-01', fileId: up2.body.fileId } };
  assert.equal((await coord.post('/admin/manual', { ...b2, approve: true })).status, 403); // may not approve money
  assert.equal((await coord.post('/admin/manual', b2)).status, 200);
  assert.equal((await gate.post('/admin/manual', b2)).status, 403);
  assert.equal((await gate.get('/admin/system')).status, 403);
  assert.equal((await s.post('/admin/manual', b2)).status, 403);
});

test('editing a member: duplicates are refused, a corrected email lets them in', async () => {
  const t = await team('typo');
  const m = (await t.me()).members[1];
  assert.match((await boss.patch(`/admin/members/${m.id}`, { email: 'asha.m1@student.test' })).body.error, /already registered in team/);
  assert.match((await boss.patch(`/admin/members/${m.id}`, { email: 'typo.m2@student.test' })).body.error, /Another member/);
  assert.equal((await boss.patch(`/admin/members/${m.id}`, { email: 'Right.Address@student.test' })).status, 200);
  assert.equal((await (await login('right.address@student.test')).get('/student/me')).body.asMember, true);
});

// ---------- Gate ----------
test('N. the same pass at two gates at once: one check-in; revoked passes are refused', async () => {
  const t = await team('gates');
  await pay(t); await approve(t);
  const [a, b] = (await t.me()).passes;
  const r = await Promise.all(['Gate 1', 'Gate 2', 'Gate 3'].map((gate) => boss.post('/admin/gate/checkin', { passId: a.id, gate, method: 'qr' })));
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409, 409]);
  assert.equal(sql(`select count(*) from hk_checkins where pass_id = '${a.id}'`), '1');
  await boss.post(`/admin/passes/${b.id}/revoke`, { reason: 'Lost phone' });
  assert.match((await boss.post('/admin/gate/checkin', { passId: b.id, gate: 'Gate 1' })).body.error, /revoked/);
});

// ---------- Outages ----------
test('the database stops for a while: clear message, the server stays up, and everything works again by itself', async () => {
  const t = await team('outage');
  await t.lead.put('/student/draft', {}).catch(() => {});
  // Refuse new connections and cut the open ones
  sql(`alter database ${DB} allow_connections false; select pg_terminate_backend(pid) from pg_stat_activity where datname = '${DB}'`, 'postgres');
  try {
    const r = await t.lead.get('/student/me');
    assert.equal(r.status, 503);
    assert.match(r.body.error, /try again in a few seconds/);
    const h = await fetch(`${BASE}/api/health/full`);
    assert.deepEqual([h.status, (await h.json()).database], [503, 'down']);
    assert.equal((await fetch(`${BASE}/api/health`)).status, 200); // still serving
    assert.equal((await fetch(`${BASE}/api/public/settings`)).status, 200); // visitors notice nothing
  } finally { sql(`alter database ${DB} allow_connections true`, 'postgres'); }
  assert.equal((await t.lead.get('/student/me')).status, 200);
  assert.equal((await pay(t)).status, 200);
  await until('the outage is in the error log', async () => (await boss.get('/admin/system')).body.events.some((e) => /database/i.test(e.message)));
});

test('a normal stop waits for the work in progress; signing in, drafts and places survive a restart', async () => {
  const t = await team('restart');
  const s = await login('typing@student.test');
  await s.put('/student/draft', { team_name: 'Typing', members: people('typing') });
  const busy = Promise.all(Array.from({ length: 10 }, () => s.get('/student/me')));
  await sleep(20);
  await stop('SIGTERM');
  assert.ok((await busy).every((r) => r.status === 200));
  sql(`update hk_settings set data = data || '{"venue":"Changed while it was off"}'`);
  await start();
  await until('visitors get fresh settings after a restart', async () => (await (await fetch(`${BASE}/api/public/settings`)).json()).venue === 'Changed while it was off');
  assert.equal((await s.get('/student/me')).body.registration.draft.team_name, 'Typing'); // same cookie, still signed in
  assert.equal((await t.me()).registration.status, 'submitted');
});

// ---------- Scale details ----------
test('hundreds of students behind one campus address are not blocked', async () => {
  const before = Date.now();
  // In waves of 100: a Mac refuses more than 128 new connections in one instant, before our server even sees them.
  const all = [];
  for (let i = 0; i < 4000; i += 100) all.push(...await Promise.all(Array.from({ length: 100 }, () => fetch(`${BASE}/api/public/settings`, { headers: { 'x-forwarded-for': '103.1.2.3' } }).then((r) => r.status))));
  assert.ok(all.every((s) => s === 200));
  const sign = [];
  for (let i = 0; i < 1300; i += 100) sign.push(...await Promise.all(Array.from({ length: 100 }, () => fetch(`${BASE}/api/auth/google?next=/register`, { redirect: 'manual', headers: { 'x-forwarded-for': '103.1.2.3' } }).then((r) => r.status))));
  assert.ok(sign.every((s) => s === 302), String(new Set(sign)));
  assert.ok(Date.now() - before < 20000);
});

// ---------- Backup and restore ----------
test('backup, then restore into an empty database: teams, passes and receipts are all there', async () => {
  const b = await boss.post('/admin/system/backup');
  assert.equal(b.status, 200, JSON.stringify(b.body));
  sql(`update hk_email_log set status = 'pending' where id = (select max(id) from hk_email_log)`);
  const again = await boss.post('/admin/system/backup');
  assert.equal(again.body.files, 0); // receipts are copied once
  execSync('npx tsx server/restore.ts', { env: { ...process.env, DATABASE_URL: `postgres://localhost/${RESTORED}`, BACKUP_DATABASE_URL: `postgres://localhost/${BACKUP}` }, stdio: 'pipe' });
  for (const t of ['hk_registrations', 'hk_members', 'hk_payments', 'hk_passes', 'hk_checkins', 'hk_users', 'hk_admins', 'hk_stays', 'hk_reg_history']) {
    assert.equal(sql(`select count(*) from ${t}`, RESTORED), sql(`select count(*) from ${t}`), t);
  }
  const fingerprint = `select md5(string_agg(md5(bytes) || id::text, '' order by id)) from hk_files`;
  assert.equal(sql(fingerprint, RESTORED), sql(fingerprint));
  assert.equal(sql(`select string_agg(token || code, '' order by id) = (select string_agg(token || code, '' order by id) from hk_passes) from hk_passes`, RESTORED), 't');
  assert.equal(sql(`select md5(string_agg(token || code, '' order by id)) from hk_passes`, RESTORED), sql(`select md5(string_agg(token || code, '' order by id)) from hk_passes`));
  assert.equal(sql(`select count(*) from hk_email_log where status in ('pending', 'processing')`, RESTORED), '0'); // nobody is emailed by surprise
  assert.throws(() => execSync('npx tsx server/restore.ts', { env: { ...process.env, DATABASE_URL: `postgres://localhost/${RESTORED}`, BACKUP_DATABASE_URL: `postgres://localhost/${BACKUP}` }, stdio: 'pipe' })); // never over existing data
  // The server runs on the restored copy, and a pass scans
  const code = sql(`select code from hk_passes where status = 'active' limit 1`, RESTORED);
  await stop();
  await start({ DATABASE_URL: `postgres://localhost/${RESTORED}` });
  const b2 = await login('boss@club.test');
  assert.notEqual((await b2.get(`/admin/gate/lookup?q=${code}`)).body.result, 'invalid');
  await stop(); await start(); boss = await login('boss@club.test');
});

test('student data is only deleted after the event, by a Super Admin who types the words, and completely', async () => {
  const words = 'DELETE ALL STUDENT DATA';
  assert.match((await boss.post('/admin/system/retention/delete', { confirm: words })).body.error, /after the event/);
  await settings({ startsAt: '2026-01-01T09:00:00+05:30', endsAt: '2026-01-02T09:00:00+05:30' });
  assert.equal((await boss.post('/admin/system/retention/delete', { confirm: 'yes' })).status, 400);
  const coord = await login('coord@club.test');
  assert.equal((await coord.post('/admin/system/retention/delete', { confirm: words })).status, 403);
  const r = await boss.post('/admin/system/retention/delete', { confirm: words });
  assert.equal(r.status, 200);
  for (const t of ['hk_registrations', 'hk_members', 'hk_payments', 'hk_passes', 'hk_email_log', 'hk_reg_history', 'hk_events']) assert.equal(sql(`select count(*) from ${t}`), '0', t);
  assert.equal(sql(`select count(*) from hk_files where kind = 'receipt'`), '0');
  assert.equal(sql(`select count(*) from hk_users`), '3'); // organisers stay
  assert.equal(sql('select count(*) from hk_backup_runs', BACKUP), '0');
  assert.match(sql(`select action || detail::text from hk_audit`), /retention\.delete.*registrations/);
});
