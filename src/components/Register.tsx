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
  const eventEmail = s?.contactEmail || EVENT.contactEmail;
  const id = regRef ? ` My registration ID is ${regRef}.` : '';
  const link = 'px-ghost inline-flex min-h-11 items-center justify-center gap-1.5 px-2 text-sm font-semibold';
  const people = [
    { what: 'Payment or website problem', phone: s?.contactPhone, whatsapp: s?.supportWhatsapp, email: s?.helpEmail || eventEmail, hello: `Hi, I need help with my ${EVENT.name} payment or the website.${id}`, subject: `${EVENT.name} payment or website` },
    { what: 'Questions about the event', phone: s?.eventPhone, whatsapp: s?.eventPhone, email: eventEmail, hello: `Hi, I have a question about ${EVENT.name}.${id}`, subject: `${EVENT.name} question` },
  ];
  return (
    <section className="border-2 border-[#3d2f85] bg-[#0f0c26] p-4 sm:p-5" aria-label="Help">
      <h2 className="flex items-center gap-2 text-lg"><LifeBuoy className="h-5 w-5 shrink-0 text-[#5ff0e6]" aria-hidden /> {title}</h2>
      <p className="mt-1 text-sm text-[#bdb8e0]">{text}{regRef && <> Your registration ID is <b className="font-mono text-white">{regRef}</b>.</>}</p>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        {people.map((p) => (
          <div key={p.what} className="min-w-0">
            <h3 className="text-base text-[#5ff0e6]">{p.what}</h3>
            <p className="mt-1 break-words text-sm text-[#d6d1f5]">{p.phone && <>{p.phone}<br /></>}<span className="break-all">{p.email}</span></p>
            <div className="mt-3 grid auto-cols-fr grid-flow-col gap-2">
              {p.phone && <a className={link} href={`tel:+${digits(p.phone)}`} aria-label={`Call ${p.phone}, ${p.what}`}><Phone className="h-4 w-4 shrink-0" aria-hidden /> Call</a>}
              {p.whatsapp && <a className={link} target="_blank" rel="noreferrer" href={`https://wa.me/${digits(p.whatsapp)}?text=${encodeURIComponent(p.hello)}`} aria-label={`WhatsApp, ${p.what}`}><MessageCircle className="h-4 w-4 shrink-0 max-[379px]:hidden" aria-hidden /> WhatsApp</a>}
              <a className={link} href={`mailto:${p.email}?subject=${encodeURIComponent(p.subject + (regRef ? ` ${regRef}` : ''))}`} aria-label={`Email ${p.email}, ${p.what}`}><Mail className="h-4 w-4 shrink-0" aria-hidden /> Email</a>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
