// What each email says. Sending, retrying and logging are in outbox.ts. Without SMTP settings every send is logged as "mock":
// the email is rendered and stored for preview, and nothing claims it was delivered.
import { env, Settings } from './core';
import type { Mail } from './outbox';

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Branded wrapper: same dark navy + cyan→purple as the website, table layout for mail clients. */
export function layout(s: Settings, title: string, inner: string, cta?: { label: string; url: string }) {
  return `<!doctype html><html><body style="margin:0;background:#eef0f6;font-family:Arial,Helvetica,sans-serif;color:#1b1d2a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef0f6;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:#0b0d19;padding:22px 28px">
  <div style="font-size:12px;letter-spacing:2px;color:#00f2fe;font-weight:bold">THE INFINITIX CLUB · SNIST</div>
  <div style="font-size:24px;font-weight:bold;color:#ffffff;margin-top:6px">${esc(s.name)} ${esc(s.edition)}</div>
</td></tr>
<tr><td style="height:4px;background:linear-gradient(90deg,#00f2fe,#b57bff);background-color:#7a8cff"></td></tr>
<tr><td style="padding:28px">
  <h1 style="margin:0 0 14px;font-size:20px;color:#0b0d19">${esc(title)}</h1>
  ${inner}
  ${cta ? `<p style="margin:26px 0 6px"><a href="${esc(cta.url)}" style="display:inline-block;background:#6d3fe0;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:8px">${esc(cta.label)}</a></p>` : ''}
</td></tr>
<tr><td style="padding:18px 28px;background:#f6f7fb;font-size:12px;color:#6a6f85">
  ${esc(s.venue)} · ${esc(s.dateLabel)}<br>Event questions: ${esc(s.contactEmail)}${s.eventPhone ? ` · ${esc(s.eventPhone)}` : ''}<br>Payment or website problem: ${esc(s.helpEmail || s.contactEmail)}${s.contactPhone ? ` · ${esc(s.contactPhone)}` : ''}
</td></tr></table></td></tr></table></body></html>`;
}

const p = (t: string) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.55">${t}</p>`;
const kvTable = (rows: [string, unknown][]) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:8px 0 16px;border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><td style="padding:7px 0;border-bottom:1px solid #eceef5;font-size:13px;color:#6a6f85;width:42%">${esc(k)}</td><td style="padding:7px 0;border-bottom:1px solid #eceef5;font-size:14px;font-weight:bold">${esc(v)}</td></tr>`)
    .join('')}</table>`;

const dash = () => `${env.appBaseUrl}/hackathon/me`;
const ist = (d: string | Date) => `${new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })} IST`;

export const templates = {
  registration_received: (s: Settings, r: { name: string; ref: string; team: string | null; fee: number; payBy?: string | Date | null }): Mail => ({
    subject: `Registration received – ${s.name} ${s.edition}`,
    html: layout(s, 'We have your registration', p(`Hi ${esc(r.name)},`) + p('Your registration is saved, but your place is not confirmed yet. Next step: pay the fee and upload your payment receipt from your dashboard.') +
      kvTable([['Registration ID', r.ref], ['Team', r.team || 'Individual'], ['Amount to pay', `Rs. ${r.fee}`], ...(r.payBy ? [['Pay before', ist(r.payBy)] as [string, unknown]] : [])]), { label: 'Open my dashboard', url: dash() }),
    text: `Hi ${r.name}, your registration ${r.ref} is saved but not confirmed yet. Pay Rs. ${r.fee}${r.payBy ? ` before ${ist(r.payBy)}` : ''} and upload the receipt at ${dash()}`,
  }),
  waitlist_promoted: (s: Settings, r: { name: string; ref: string; team: string | null; fee: number; payBy?: string | Date | null }): Mail => ({
    subject: `A place has opened for your team – ${r.ref}`,
    html: layout(s, 'A place has opened for your team', p(`Hi ${esc(r.name)},`) +
      p(`Good news: your team is off the waiting list for <b>${esc(s.name)} ${esc(s.edition)}</b>. Pay the fee and upload your receipt to confirm your place.`) +
      kvTable([['Registration ID', r.ref], ['Team', r.team || 'Individual'], ['Amount to pay', `Rs. ${r.fee}`], ...(r.payBy ? [['Pay before', ist(r.payBy)] as [string, unknown]] : [])]) +
      (r.payBy ? p('If we do not receive your payment proof by then, the place goes to the next team.') : ''), { label: `Pay Rs. ${r.fee}`, url: `${env.appBaseUrl}/register` }),
    text: `Hi ${r.name}, your team is off the waiting list (${r.ref}). Pay Rs. ${r.fee}${r.payBy ? ` before ${ist(r.payBy)}` : ''} at ${env.appBaseUrl}/register to confirm your place.`,
  }),
  reservation_expired: (s: Settings, r: { name: string; ref: string; team: string | null }): Mail => ({
    subject: `Your reserved place has ended – ${r.ref}`,
    html: layout(s, 'Your reserved place has ended', p(`Hi ${esc(r.name)},`) + p('We did not receive a payment for your team in time, so its place was released. Your details are saved: you can register again from your dashboard while places are left.') +
      p('<b>Already paid?</b> Do not pay again. Reply to this email with your registration ID and the payment screenshot, and we will sort it out.') +
      kvTable([['Registration ID', r.ref], ['Team', r.team || 'Individual']]), { label: 'Open my dashboard', url: dash() }),
    text: `Hi ${r.name}, we did not receive a payment for ${r.ref} in time, so its place was released. You can register again at ${dash()}. Already paid? Do not pay again: reply to this email with your payment screenshot.`,
  }),
  payment_approved: (s: Settings, r: { name: string; ref: string; team: string | null; amount: number; passes: { name: string; code: string; cid: string }[] }): Mail => ({
    subject: 'Payment Confirmed – Your Hackathon Entry Pass',
    html: layout(s, 'Payment confirmed – you are in!', p(`Hi ${esc(r.name)},`) +
      p(`Your payment is verified and your place at <b>${esc(s.name)} ${esc(s.edition)}</b> is confirmed.`) +
      kvTable([['Registration ID', r.ref], ['Team', r.team || 'Individual'], ['Verified amount', `Rs. ${r.amount}`], ['Date', s.dateLabel], ['Time', s.timeLabel], ['Venue', s.venue]]) +
      `<h2 style="font-size:16px;margin:18px 0 8px">Entry passes</h2>` +
      p('Each person has their own pass. Show the QR at the gate; if it will not scan, read out the backup code. Carry your college ID — volunteers check that it matches the pass.') +
      r.passes.map((x) => `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border:1px solid #e3e5f0;border-radius:10px;margin:0 0 12px"><tr>
        <td style="padding:12px;width:150px"><img src="cid:${x.cid}" width="140" height="140" alt="Entry QR for ${esc(x.name)}" style="display:block"></td>
        <td style="padding:12px"><div style="font-size:15px;font-weight:bold">${esc(x.name)}</div>
        <div style="font-size:11px;color:#6a6f85;margin-top:10px;letter-spacing:1px">BACKUP CODE</div>
        <div style="font-family:'Courier New',monospace;font-size:22px;font-weight:bold;letter-spacing:3px">${esc(x.code)}</div></td></tr></table>`).join('') +
      p('The PDF passes are attached. You can also open them any time from your dashboard.'), { label: 'Download entry pass', url: dash() }),
    text: `Hi ${r.name}, your payment for ${r.ref} is confirmed. Backup codes: ${r.passes.map((x) => `${x.name}: ${x.code}`).join(', ')}. Passes: ${dash()}`,
  }),
  payment_rejected: (s: Settings, r: { name: string; ref: string; reason: string }): Mail => ({
    subject: `Payment not verified – ${r.ref}`,
    html: layout(s, 'We could not verify your payment', p(`Hi ${esc(r.name)},`) + p(`Reason: <b>${esc(r.reason)}</b>`) + p('If you think this is a mistake, reply to this email with your transaction details.'), { label: 'Open my dashboard', url: dash() }),
    text: `Hi ${r.name}, we could not verify the payment for ${r.ref}. Reason: ${r.reason}`,
  }),
  payment_resubmit: (s: Settings, r: { name: string; ref: string; reason: string }): Mail => ({
    subject: `Please re-upload your payment receipt – ${r.ref}`,
    html: layout(s, 'Please resubmit your payment details', p(`Hi ${esc(r.name)},`) + p(`We need a clearer receipt or corrected details: <b>${esc(r.reason)}</b>`) + p('Upload it again from your dashboard. No need to pay twice.'), { label: 'Resubmit receipt', url: dash() }),
    text: `Hi ${r.name}, please re-upload your payment receipt for ${r.ref}: ${r.reason}. ${dash()}`,
  }),
  idea_fee_approved: (s: Settings, r: { name: string; ref: string; uploaded: boolean }): Mail => {
    const by = new Date(s.ideaDeadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
    const next = r.uploaded ? 'Your idea file is in. You can still replace it from your dashboard until the deadline.' : `Next step: upload your idea as a PDF or PowerPoint (.pptx) from your dashboard by ${by}.`;
    return {
      subject: `Ideathon entry confirmed – ${r.ref}`,
      html: layout(s, 'Your ideathon entry is confirmed', p(`Hi ${esc(r.name)},`) + p('We received your ideathon entry fee.') + p(esc(next)) +
        p('Our team reviews every idea. Shortlisted teams get an email to pay the hackathon fee and confirm their place.'), { label: r.uploaded ? 'Open my dashboard' : 'Upload my idea', url: dash() }),
      text: `Hi ${r.name}, your ideathon fee for ${r.ref} is confirmed. ${next} ${dash()}`,
    };
  },
  idea_shortlisted: (s: Settings, r: { name: string; ref: string; team: string | null; fee: number }): Mail => ({
    subject: `You're shortlisted for ${s.name} ${s.edition}!`,
    html: layout(s, 'Congratulations — your team is shortlisted!', p(`Hi ${esc(r.name)},`) +
      p(`Your idea made it through the ideathon. To confirm your place in the ${esc(s.name)} hackathon, pay the hackathon fee and upload the receipt from your dashboard.`) +
      kvTable([['Registration ID', r.ref], ['Team', r.team || 'Individual'], ['Amount to pay', `Rs. ${r.fee}`], ['Hackathon', `${s.dateLabel} · ${s.venue}`]]) +
      p('Your entry passes arrive by email once the payment is verified.'), { label: `Pay Rs. ${r.fee}`, url: `${env.appBaseUrl}/register` }),
    text: `Hi ${r.name}, your team ${r.team || ''} (${r.ref}) is shortlisted for ${s.name}! Pay Rs. ${r.fee} at ${env.appBaseUrl}/register to confirm your place.`,
  }),
  stay_allotted: (s: Settings, r: { name: string; ref: string; team: string | null; nights: string[]; room: string; allotment: string; groups: { title: string; details: string; names: string[] }[] }): Mail => {
    const nights = r.nights.map((n) => new Date(`${n}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'long' })).join(', ');
    const links = (t: string) => esc(t).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:#6d3fe0">${u}</a>`).replace(/\n/g, '<br>');
    return {
      subject: `Your hostel details – ${r.ref}`,
      html: layout(s, 'Your hostel is ready', p(`Hi ${esc(r.name)},`) + p('Here is where your team is staying. Boys and girls stay in different hostels, so please go to the right one.') +
        r.groups.map((g) => p(`<b>${esc(g.title)}</b> – ${esc(g.names.join(', '))}<br>${links(g.details)}`)).join('') +
        kvTable([['Registration ID', r.ref], ['Team', r.team || 'Individual'], ['Nights', nights], ['Room type', r.room === 'ac' ? 'AC' : 'Non-AC'], ...(r.allotment ? [['Room details', r.allotment] as [string, unknown]] : [])]) +
        p('Bring your college ID, and share this email with your teammates.'), { label: 'Open accommodation page', url: `${env.appBaseUrl}/hackathon/accommodation` }),
      text: `Hi ${r.name}, your hostel details for ${r.ref}.\n\n${r.groups.map((g) => `${g.title} (${g.names.join(', ')}):\n${g.details}`).join('\n\n')}\n\nNights: ${nights}. Room type: ${r.room === 'ac' ? 'AC' : 'Non-AC'}.${r.allotment ? ` Room details: ${r.allotment}.` : ''}\nBring your college ID.`,
    };
  },
  bus_details: (s: Settings, r: { name: string; ref: string; team: string | null; note: string; people: { name: string; am: { stop: string; time: string; bus: string } | null; pm: { stop: string; time: string; bus: string } | null }[] }): Mail => {
    const line = (x: { stop: string; time: string; bus: string } | null) => (x ? `Bus ${x.bus.replace(/^bus\s*(no\b\.?|number\b)?[\s:-]*/i, '')} · ${x.stop}${x.time ? ` · ${x.time}` : ''}` : 'Own transport');
    return {
      subject: `Your college bus details – ${r.ref}`,
      html: layout(s, 'Your college bus', p(`Hi ${esc(r.name)},`) + p(`Here are your team's college buses for ${esc(s.name)} ${esc(s.edition)} (${esc(s.dateLabel)}). The same stops apply on both days. Please reach your stop 10 minutes early.`) +
        r.people.map((x) => `<h2 style="font-size:16px;margin:18px 0 0">${esc(x.name)}</h2>${kvTable([['Morning, to college', line(x.am)], ['Evening, going home', line(x.pm)]])}`).join('') +
        (r.note ? p(esc(r.note).replace(/\n/g, '<br>')) : '') +
        p(`Registration ID: <b>${esc(r.ref)}</b>${r.team ? ` · Team: <b>${esc(r.team)}</b>` : ''}. Carry your college ID, and share this email with your teammates.`), { label: 'Open my dashboard', url: dash() }),
      text: `Hi ${r.name}, your team's college buses for ${s.dateLabel} (same stops on both days):\n\n${r.people.map((x) => `${x.name}\n  Morning: ${line(x.am)}\n  Evening: ${line(x.pm)}`).join('\n\n')}\n\n${r.note ? `${r.note}\n\n` : ''}Registration ID: ${r.ref}. Reach your stop 10 minutes early and carry your college ID.`,
    };
  },
  checked_in: (s: Settings, r: { name: string }): Mail => ({
    subject: `Checked in – welcome to ${s.name}!`,
    html: layout(s, `Welcome, ${r.name}!`, p(`You're checked in at ${esc(s.name)} ${esc(s.edition)}. Have a great hack!`)),
    text: `Welcome ${r.name}, you're checked in.`,
  }),
  custom: (s: Settings, r: { name: string; subject: string; body: string }): Mail => ({
    subject: r.subject,
    html: layout(s, r.subject, p(`Hi ${esc(r.name)},`) + r.body.split(/\n{2,}/).map((para) => p(esc(para).replace(/\n/g, '<br>'))).join('')),
    text: `Hi ${r.name},\n\n${r.body}`,
  }),
};
export type TemplateName = keyof typeof templates;

export { sendMail, queueMail, mailReady } from './outbox';
