// Entry pass PDF: one page per team member, with the entry QR (token only) and the 8-character backup code.
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, PDFPage, StandardFonts, rgb, rectangle, fill, pushGraphicsState, popGraphicsState, setFillingRgbColor } from 'pdf-lib';
import QRCode from 'qrcode';
import { Settings } from './core';

export interface PassInfo {
  token: string;
  code: string;
  status: string;
  name: string;
  email: string;
  college: string;
  team_name: string | null;
  ref: string;
}

export const passQrData = (token: string) => `HKPASS:${token}`;
export const qrPng = (data: string, width = 480) => QRCode.toBuffer(data, { width, margin: 1, errorCorrectionLevel: 'M' });

// The built-in PDF fonts only cover Latin-1; drop anything else rather than crash on an unusual name.
const safe = (s: string | null | undefined) => (s || '').replace(/[^\x20-\x7E -ÿ–—‘’“”•]/g, '');

// The live server has a tenth of a processor, so this file avoids PNGs: unpacking and packing them again was 95% of the work.
// The logo is a JPEG (public/infinitix_logo_1.png on white), which goes into the PDF as it is.
let logoBytes: Uint8Array | null = null;
const logo = () => {
  if (!logoBytes) {
    const p = path.join(process.cwd(), 'server/pass-logo.jpg');
    logoBytes = Uint8Array.from(fs.existsSync(p) ? fs.readFileSync(p) : []); // a copy: pdf-lib can't read a Buffer that shares its memory
  }
  return logoBytes;
};

/** The QR as one shape made of rectangles: sharp at any size, and no picture to pack. */
function drawQr(page: PDFPage, data: string, x: number, top: number, size: number) {
  const { modules } = QRCode.create(data, { errorCorrectionLevel: 'M' });
  const n = modules.size, m = size / (n + 2); // one empty square on every side, like qrPng
  const ops = [pushGraphicsState(), setFillingRgbColor(0, 0, 0)];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!modules.data[r * n + c]) continue;
      const from = c;
      while (c + 1 < n && modules.data[r * n + c + 1]) c++;
      ops.push(rectangle(x + (from + 1) * m, top - (r + 2) * m, (c - from + 1) * m, m));
    }
  }
  page.pushOperators(...ops, fill(), popGraphicsState());
}

const INK = rgb(0.043, 0.051, 0.098); // #0b0d19, the site's background
const CYAN = rgb(0, 0.949, 0.996); // #00f2fe
const PURPLE = rgb(0.71, 0.48, 1); // #b57bff
const GREY = rgb(0.38, 0.4, 0.47);

export async function passPdf(passes: PassInfo[], s: Settings): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${s.name} ${s.edition} entry pass`);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const mono = await doc.embedFont(StandardFonts.CourierBold);
  const logoImg = logo().length ? await doc.embedJpg(logo()) : null;

  for (const p of passes) {
    const W = 420, H = 595; // A5
    const page = doc.addPage([W, H]);
    // Header band
    page.drawRectangle({ x: 0, y: H - 110, width: W, height: 110, color: INK });
    page.drawRectangle({ x: 0, y: H - 114, width: W / 2, height: 4, color: CYAN });
    page.drawRectangle({ x: W / 2, y: H - 114, width: W / 2, height: 4, color: PURPLE });
    if (logoImg) {
      page.drawRectangle({ x: 24, y: H - 84, width: 104, height: 54, color: rgb(1, 1, 1) });
      const h = 44, w = (logoImg.width / logoImg.height) * h;
      page.drawImage(logoImg, { x: 24 + (104 - w) / 2, y: H - 79, width: w, height: h });
    }
    page.drawText(safe(`${s.name} ${s.edition}`), { x: 146, y: H - 52, size: 22, font: bold, color: rgb(1, 1, 1) });
    page.drawText('ENTRY PASS', { x: 146, y: H - 74, size: 11, font: bold, color: CYAN });
    if (p.status !== 'active') page.drawText('REVOKED - NOT VALID', { x: 146, y: H - 94, size: 11, font: bold, color: rgb(0.9, 0.2, 0.2) });

    let y = H - 150;
    page.drawText(safe(p.name), { x: 32, y, size: 20, font: bold, color: INK, maxWidth: W - 64 });
    y -= 22;
    page.drawText(safe(p.college), { x: 32, y, size: 10.5, font: reg, color: GREY, maxWidth: W - 64 });
    y -= 26;
    const row = (label: string, value: string) => {
      page.drawText(label.toUpperCase(), { x: 32, y, size: 7.5, font: bold, color: GREY });
      page.drawText(safe(value), { x: 140, y, size: 10, font: bold, color: INK, maxWidth: W - 172 });
      y -= 17;
    };
    if (p.team_name) row('Team', p.team_name);
    row('Registration ID', p.ref);
    row('Date', s.dateLabel);
    row('Time', s.timeLabel);
    row('Venue', s.venue);

    const size = 170;
    drawQr(page, passQrData(p.token), (W - size) / 2, y - 8, size);
    y -= size + 30;
    page.drawText('BACKUP CODE', { x: (W - bold.widthOfTextAtSize('BACKUP CODE', 7.5)) / 2, y, size: 7.5, font: bold, color: GREY });
    y -= 26;
    const codeText = p.code.split('').join(' ');
    page.drawText(codeText, { x: (W - mono.widthOfTextAtSize(codeText, 22)) / 2, y, size: 22, font: mono, color: INK });

    const steps = [
      'Show this QR at the gate. If it does not scan, give the volunteer the backup code.',
      'Carry your college ID card: the volunteer checks it matches this pass.',
      'This pass admits one person and works once. Do not share it.',
    ];
    y = 64;
    for (const t of steps) {
      page.drawText(`• ${t}`, { x: 32, y, size: 8, font: reg, color: GREY, maxWidth: W - 64 });
      y -= 13;
    }
    page.drawText(safe(`Questions: ${s.contactEmail}`), { x: 32, y: 18, size: 7.5, font: reg, color: GREY });
  }
  return doc.save();
}
