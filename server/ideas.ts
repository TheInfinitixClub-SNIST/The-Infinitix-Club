// Ideathon: teams upload an idea deck (PDF or PPTX); organisers score it and shortlist or reject.
// Shortlisting moves the team to the hackathon stage, where it pays the hackathon fee through the normal payment flow.
// The files live in S3-compatible object storage (a separate Neon project, so reviewers' downloads can't use up the
// hackathon database's free transfer allowance); only the object key and metadata are kept in Postgres.
import express, { Router, Request, Response } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { q, q1, tx, audit, randomCode, getSettings, feeFor, ideaDeadlinePassed, HttpError, bad, env } from './core';
import { requirePerm, rateLimit } from './auth';
import { sendMail, templates } from './mail';

const MAX_IDEA = 10 * 1024 * 1024;
const rawUpload = express.raw({ type: () => true, limit: MAX_IDEA });

const e = process.env;
const BUCKET = e.IDEA_S3_BUCKET || 'ideas';
const s3 = e.IDEA_S3_ENDPOINT && e.IDEA_S3_ACCESS_KEY_ID && e.IDEA_S3_SECRET_ACCESS_KEY
  ? new S3Client({
      endpoint: e.IDEA_S3_ENDPOINT,
      region: e.IDEA_S3_REGION || 'ap-southeast-1',
      credentials: { accessKeyId: e.IDEA_S3_ACCESS_KEY_ID, secretAccessKey: e.IDEA_S3_SECRET_ACCESS_KEY },
      forcePathStyle: true, // Neon object storage only supports path-style addressing
    })
  : null;
// Local dev without storage credentials: files go to a temp folder and are streamed by the API.
const LOCAL_DIR = path.join(os.tmpdir(), 'hk-ideas');
if (!s3) console.warn(env.production ? '[ideas] IDEA_S3_* not set: idea uploads are disabled' : `[ideas] IDEA_S3_* not set: storing idea files in ${LOCAL_DIR}`);

export const PDF = 'application/pdf';
export const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

/** PDF by its header; PPTX is a zip whose entry names (stored uncompressed) include ppt/. The browser's type is not trusted. */
export function sniffIdea(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf.toString('latin1', 0, 5) === '%PDF-') return PDF;
  if (buf.toString('latin1', 0, 4) === 'PK\x03\x04' && buf.includes('ppt/presentation.xml')) return PPTX;
  return null;
}

async function putFile(key: string, buf: Buffer, mime: string) {
  if (s3) return void await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: buf, ContentType: mime }));
  if (env.production) throw new HttpError(503, "Idea uploads aren't switched on yet. Please try again later.");
  fs.mkdirSync(path.dirname(path.join(LOCAL_DIR, key)), { recursive: true });
  fs.writeFileSync(path.join(LOCAL_DIR, key), buf);
}
async function deleteFile(key: string) {
  if (s3) await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
  else fs.rmSync(path.join(LOCAL_DIR, key), { force: true });
}
/** Short-lived signed link (the bucket is private), or the bytes themselves in local dev. */
async function sendFile(res: Response, f: { key: string; name: string; mime: string }) {
  const disposition = `${f.mime === PDF ? 'inline' : 'attachment'}; filename="${f.name.replace(/[^\w.\- ]/g, '_')}"`;
  if (s3) {
    const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: f.key, ResponseContentDisposition: disposition, ResponseContentType: f.mime }), { expiresIn: 300 });
    return res.redirect(302, url);
  }
  const p = path.join(LOCAL_DIR, f.key);
  if (!fs.existsSync(p)) throw new HttpError(404, 'File not found');
  res.setHeader('content-type', f.mime);
  res.setHeader('content-disposition', disposition);
  res.setHeader('cache-control', 'private, no-store');
  res.send(fs.readFileSync(p));
}

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/** POST /student/idea (raw body) and GET /student/idea. Mounted inside the signed-in student router. */
export function mountStudentIdeas(r: Router) {
  r.post('/idea', rateLimit('idea', 20, 3600, (req) => req.user!.id), rawUpload, async (req: Request, res: Response) => {
    const u = req.user!;
    const s = await getSettings();
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || !buf.length) throw bad('Choose your idea file to upload.');
    const mime = sniffIdea(buf);
    if (!mime) throw bad('Upload a PDF or a PowerPoint (.pptx) file. Old .ppt files: open them and save as PDF or .pptx.');
    const reg = await q1(`select id, ref, status, idea_status, idea_file, is_demo from hk_registrations where user_id = $1`, [u.id]);
    if (!reg || reg.status === 'draft') throw bad('Submit your registration first.');
    if (reg.status === 'cancelled') throw new HttpError(409, 'This registration was cancelled.');
    if (reg.idea_status !== 'pending') throw new HttpError(409, reg.idea_status ? 'Your idea has already been reviewed, so it can no longer be changed.' : 'This registration is not part of the ideathon.');
    if (ideaDeadlinePassed(s)) throw new HttpError(409, 'The idea submission deadline has passed.');
    const name = text(decodeURIComponent(String(req.headers['x-file-name'] || '')), 120) || `${reg.ref}.${mime === PDF ? 'pdf' : 'pptx'}`;
    const key = `ideas/${reg.is_demo ? 'demo' : 'live'}/${reg.ref}/${randomCode(10)}.${mime === PDF ? 'pdf' : 'pptx'}`;
    await putFile(key, buf, mime);
    const file = { key, name, size: buf.length, mime, at: new Date().toISOString() };
    await q(`update hk_registrations set idea_file = $2, updated_at = now() where id = $1`, [reg.id, JSON.stringify(file)]);
    if (reg.idea_file?.key) deleteFile(reg.idea_file.key).catch((err) => console.error('[ideas] delete old', err.message));
    await audit(u.email, 'idea.upload', reg.id, { name, size: buf.length, replaced: !!reg.idea_file });
    const { key: _k, ...pub } = file;
    res.json({ ok: true, file: pub });
  });

  // The leader and team members can open their own deck.
  r.get('/idea', async (req: Request, res: Response) => {
    const u = req.user!;
    const reg = await q1(
      `select r.idea_file from hk_registrations r where (r.user_id = $1 or exists (select 1 from hk_members m where m.registration_id = r.id and m.email = $2))
          and r.idea_file is not null order by r.created_at desc limit 1`, [u.id, u.email]);
    if (!reg) throw new HttpError(404, 'No idea file uploaded yet.');
    await sendFile(res, reg.idea_file);
  });
}

/** Review queue for organisers. Mounted inside the admin router (which already requires an organiser). */
export function mountAdminIdeas(r: Router, demoParam: (v: unknown) => Promise<boolean>) {
  r.get('/ideas', requirePerm('ideas.review'), async (req, res) => {
    const demo = await demoParam(req.query.demo);
    const rows = await q(
      `select r.id, r.ref, r.team_name, r.problem, r.status, r.stage, r.payment_status, r.idea_status,
              r.idea_file - 'key' as idea_file, r.idea_score, r.idea_notes, r.idea_decided_by, r.idea_decided_at, r.submitted_at,
              l.name as leader, l.email, l.phone, l.college, (select count(*) from hk_members m where m.registration_id = r.id)::int as members
         from hk_registrations r join hk_members l on l.registration_id = r.id and l.position = 0
        where r.is_demo = $1 and r.idea_status is not null and r.status <> 'draft'
        order by (r.idea_status = 'pending') desc, r.idea_score desc nulls last, r.submitted_at asc limit 2000`, [demo]);
    res.json(rows);
  });

  r.get('/ideas/:id/file', requirePerm('ideas.review'), async (req, res) => {
    const reg = await q1(`select idea_file from hk_registrations where id = $1`, [String(req.params.id)]);
    if (!reg?.idea_file) throw new HttpError(404, 'This team has not uploaded a file.');
    await sendFile(res, reg.idea_file);
  });

  r.post('/ideas/:id/decision', requirePerm('ideas.review'), express.json(), async (req, res) => {
    const decision = String(req.body?.decision);
    if (!['save', 'shortlist', 'reject', 'pending'].includes(decision)) throw bad('Unknown decision');
    const rawScore = req.body?.score;
    const score = rawScore === '' || rawScore == null ? null : Number(rawScore);
    if (score !== null && !(Number.isFinite(score) && score >= 0 && score <= 10)) throw bad('Score must be between 0 and 10.');
    const notes = text(req.body?.notes, 1000);
    const by = req.user!.email;
    const s = await getSettings();

    const out = await tx(async (c) => {
      const reg = (await c.query(`select * from hk_registrations where id = $1 for update`, [String(req.params.id)])).rows[0];
      if (!reg || !reg.idea_status) throw new HttpError(404, 'Ideathon team not found');
      if (reg.status !== 'submitted') throw new HttpError(409, `This registration is ${reg.status}.`);
      const decided = `idea_score = $2, idea_notes = nullif($3, ''), idea_decided_by = $4, idea_decided_at = now(), updated_at = now()`;
      const base = [reg.id, score, notes, by];
      if (decision === 'save') {
        await c.query(`update hk_registrations set idea_score = $2, idea_notes = nullif($3, ''), updated_at = now() where id = $1`, [reg.id, score, notes]);
      } else if (decision === 'shortlist') {
        if (reg.stage !== 'ideathon' || reg.idea_status !== 'pending') throw new HttpError(409, 'Only teams still under review can be shortlisted.');
        if (reg.payment_status !== 'approved') throw new HttpError(409, "Approve this team's ideathon fee in Payment verification first.");
        if (!reg.idea_file) throw new HttpError(409, "This team hasn't uploaded their idea yet.");
        const n = Number((await c.query(`select count(*) n from hk_members where registration_id = $1`, [reg.id])).rows[0].n);
        await c.query(`update hk_registrations set ${decided}, idea_status = 'shortlisted', stage = 'hackathon', payment_status = 'not_paid', fee_expected = $5 where id = $1`, [...base, feeFor(s, n)]);
      } else if (decision === 'reject') {
        if (reg.idea_status !== 'pending') throw new HttpError(409, 'Move the team back to "Under review" first.');
        await c.query(`update hk_registrations set ${decided}, idea_status = 'rejected' where id = $1`, base);
      } else {
        // Undo. A shortlisted team can only go back while it hasn't sent a hackathon payment.
        if (reg.idea_status === 'shortlisted') {
          if (reg.payment_status !== 'not_paid') throw new HttpError(409, 'This team has already submitted its hackathon payment, so the shortlist can no longer be undone here.');
          const paid = (await c.query(`select 1 from hk_payments where registration_id = $1 and stage = 'ideathon' and status = 'approved'`, [reg.id])).rowCount;
          await c.query(`update hk_registrations set ${decided}, idea_status = 'pending', stage = 'ideathon', payment_status = $5, fee_expected = $6 where id = $1`,
            [...base, paid ? 'approved' : 'not_paid', s.ideathonFee]);
        } else {
          await c.query(`update hk_registrations set ${decided}, idea_status = 'pending' where id = $1`, base);
        }
      }
      await audit(by, `idea.${decision}`, reg.id, { score, notes }, c);
      return (await c.query(`select ref, team_name, fee_expected from hk_registrations where id = $1`, [reg.id])).rows[0];
    });

    let email: string | undefined;
    if (decision === 'shortlist') {
      const l = await q1(`select name, email from hk_members where registration_id = $1 and position = 0`, [String(req.params.id)]);
      const m = await sendMail({
        to: l.email, template: 'idea_shortlisted', registrationId: String(req.params.id), by,
        mail: templates.idea_shortlisted(s, { name: l.name, ref: out.ref, team: out.team_name, fee: out.fee_expected }),
      }).catch((err) => ({ status: 'failed', error: err.message }));
      email = m.status;
    }
    res.json({ ok: true, email });
  });
}
export const ideaStorageConfigured = !!s3 || !env.production;
