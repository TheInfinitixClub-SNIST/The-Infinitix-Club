// Guards in front of every file upload. Files are held in memory while they arrive, and the server has 512 MB in all.
import express, { Request, Response, NextFunction, RequestHandler } from 'express';
import { HttpError } from './core';
import { pixels } from './receiptCheck';

const MB = 1024 * 1024;
const MAX_FILE = 10 * MB;
// ponytail: counted in this process, which is right for one server; move to Redis if there is ever more than one.
// Measured with 48 files of 10 MB at once: 983 MB of memory without this limit, about 250 MB with it. The screenshot reader
// needs up to 200 MB more. Screenshots are usually under 0.5 MB, so about 80 can arrive together; the page retries the rest.
const MAX_ARRIVING = 40 * MB;
const MAX_PER_PERSON = 3; // more than one, so a retry works while a dropped connection is still timing out
let arriving = 0;
const people = new Map<string, number>();

const admit: RequestHandler = (req, res, next) => {
  const size = Number(req.headers['content-length']);
  if (!Number.isSafeInteger(size) || size < 0) return next(new HttpError(411, 'The file size is missing. Please try again.'));
  if (size > MAX_FILE) return next(new HttpError(413, 'That file is larger than 10 MB. Please upload a smaller one.'));
  const who = req.user!.id;
  if ((people.get(who) || 0) >= MAX_PER_PERSON) return next(new HttpError(429, 'Your other uploads are still going. Wait for them to finish.'));
  if (arriving + size > MAX_ARRIVING) return next(new HttpError(503, 'Many people are uploading right now. Please try again in a few seconds.'));
  arriving += size;
  people.set(who, (people.get(who) || 0) + 1);
  res.once('close', () => { // finished, refused or disconnected
    arriving -= size;
    const left = people.get(who)! - 1;
    if (left) people.set(who, left); else people.delete(who);
  });
  next();
};

/** The raw file as req.body, for a signed-in user. `limiter` runs after the checks above, so "server busy" and "too large" don't use up anyone's tries. */
export const fileUpload = (...limiter: RequestHandler[]) => [admit, ...limiter, express.raw({ type: () => true, limit: MAX_FILE, inflate: false })];

/** Nobody using the site sends compressed requests, and a few KB can unpack to gigabytes (a "zip bomb"), so they are never unpacked. */
export const noCompressedBodies = (req: Request, _res: Response, next: NextFunction) =>
  next(/^(identity)?$/i.test(String(req.headers['content-encoding'] || '').trim()) ? undefined : new HttpError(415, 'Compressed requests are not accepted.'));

function webpPixels(b: Buffer): number {
  if (b.length < 30) return Infinity;
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') return (b.readUIntLE(24, 3) + 1) * (b.readUIntLE(27, 3) + 1);
  if (kind === 'VP8 ') return (b.readUInt16LE(26) & 0x3fff) * (b.readUInt16LE(28) & 0x3fff);
  if (kind === 'VP8L') { const v = b.readUInt32LE(21); return ((v & 0x3fff) + 1) * (((v >>> 14) & 0x3fff) + 1); }
  return Infinity;
}
/** A small file that opens into a gigantic picture: it would freeze the browser of the organiser who checks it. Phone screenshots are under 5 million pixels. */
export const isPictureBomb = (b: Buffer, mime: string) => {
  const n = mime === 'image/webp' ? webpPixels(b) : mime.startsWith('image/') ? pixels(b) : 0;
  return Number.isFinite(n) && n > 50_000_000;
};
