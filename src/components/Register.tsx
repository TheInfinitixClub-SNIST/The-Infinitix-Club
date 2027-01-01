// The Register button and the help box, the same everywhere on the site.
import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, LifeBuoy, Mail, MessageCircle, Phone } from 'lucide-react';
import { EVENT } from '../data/event.ts';
import { registration, useSettings } from '../lib/hk.ts';

/** Says and does what registration currently allows: Register, Join waiting list, or a label that can't be pressed. */
export const RegisterCta: React.FC<{ ps?: string | null; className?: string; compact?: boolean; to?: string }> = ({ ps, className = 'px-btn px-6 py-3 text-base tracking-wide', compact, to }) => {
  const r = registration(useSettings().data);
  const look = `inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold ${className}`;
  const text = compact ? r.short : r.cta;
  if (!r.can) return <span className={`${look} cursor-not-allowed opacity-60`} role="link" aria-disabled="true">{text}</span>;
  return <Link to={to || (ps ? `/register?ps=${encodeURIComponent(ps)}` : '/register')} className={look}>{text} <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden /></Link>;
};

/** The deadline, or why registration isn't possible. */
export const RegisterNote: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { note } = registration(useSettings().data);
  return note ? <p className={className} role="status">{note}</p> : null;
};

const digits = (v: string) => { const d = v.replace(/\D/g, ''); return d.length === 10 ? `91${d}` : d; };

/** Phone and WhatsApp appear once an organiser adds them in the console; email is always there. */
export const Help: React.FC<{ regRef?: string; title?: string; text?: string }> = ({ regRef, title = 'Need help?', text = "If something doesn't work, tell us. We can register your team for you." }) => {
  const s = useSettings().data;
  const email = s?.contactEmail || EVENT.contactEmail;
  const hello = `Hi, I need help with ${EVENT.name} registration.${regRef ? ` My registration ID is ${regRef}.` : ''}`;
  const link = 'px-ghost inline-flex min-h-11 flex-1 items-center justify-center gap-2 px-4 text-sm font-semibold';
  return (
    <section className="border-2 border-[#3d2f85] bg-[#0f0c26] p-4 sm:p-5" aria-label="Help">
      <h2 className="flex items-center gap-2 text-lg"><LifeBuoy className="h-5 w-5 shrink-0 text-[#5ff0e6]" aria-hidden /> {title}</h2>
      <p className="mt-1 text-sm text-[#bdb8e0]">{text}{regRef && <> Your registration ID is <b className="font-mono text-white">{regRef}</b>.</>}</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        {s?.contactPhone && <a className={link} href={`tel:+${digits(s.contactPhone)}`}><Phone className="h-4 w-4 shrink-0" aria-hidden /> Call {s.contactPhone}</a>}
        {s?.supportWhatsapp && <a className={link} target="_blank" rel="noreferrer" href={`https://wa.me/${digits(s.supportWhatsapp)}?text=${encodeURIComponent(hello)}`}><MessageCircle className="h-4 w-4 shrink-0" aria-hidden /> WhatsApp</a>}
        <a className={link} href={`mailto:${email}?subject=${encodeURIComponent(`${EVENT.name} registration${regRef ? ` ${regRef}` : ''}`)}`}><Mail className="h-4 w-4 shrink-0" aria-hidden /> Email us</a>
      </div>
      {!s?.contactPhone && !s?.supportWhatsapp && <p className="mt-3 break-all text-center text-sm text-[#bdb8e0]">{email}</p>}
    </section>
  );
};
