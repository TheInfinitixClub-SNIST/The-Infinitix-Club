// Hostel stay for outstation teams. Facts only: anything the organisers haven't decided is answered by email.
import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { BedDouble, MapPin, UtensilsCrossed, Users, Mail, ArrowUpRight } from 'lucide-react';
import { Shell } from './Register.tsx';
import { HACKATHON } from './Hackathon.tsx';
import { useApi } from '../lib/hk.ts';

const FACTS = [
  { icon: MapPin, title: 'Who can stay', text: 'Students travelling 30 km or more to reach SNIST.' },
  { icon: Users, title: 'Separate hostels', text: 'Boys and girls stay in separate hostel accommodation.' },
  { icon: UtensilsCrossed, title: 'Meals', text: 'Dinner on Day 1 and breakfast on Day 2 are included.' },
  { icon: BedDouble, title: 'When', text: 'Check in on 19 January after 6 PM. Hacking starts again at 9 AM on 20 January.' },
];

const STEPS = [
  'Register your team first, and note your registration ID.',
  'Email us your registration ID, your college, and how many boys and girls need to stay.',
  'We reply to confirm your place and tell you about any charges.',
  'Bring your college ID with you.',
];

export const Accommodation: React.FC = () => {
  const email = useApi('/public/settings').data?.contactEmail || HACKATHON.contactEmail;
  useEffect(() => { document.title = `Accommodation — ${HACKATHON.name} ${HACKATHON.edition}`; }, []);
  const body = 'Registration ID: \nTeam name: \nCollege: \nCity you are travelling from: \nNumber of boys staying: \nNumber of girls staying: \nContact phone: \n';
  return (
    <Shell>
      <header className="text-center">
        <h1 className="hk-title text-xl sm:text-3xl leading-[1.5]">Accommodation</h1>
        <p className="mt-4 text-[#bdb8e0]">Coming from far away? Stay in the hostel between Day 1 and Day 2.</p>
      </header>

      <div className="mt-10 grid gap-6 sm:grid-cols-2">
        {FACTS.map(({ icon: Icon, title, text }) => (
          <section key={title} className="px flex gap-4 p-5">
            <Icon className="w-6 h-6 shrink-0 text-[#5ff0e6]" />
            <div>
              <h2 className="text-lg font-semibold">{title}</h2>
              <p className="mt-1 text-sm leading-relaxed text-[#c9c1ee]">{text}</p>
            </div>
          </section>
        ))}
      </div>

      <section className="px mt-8 p-5 sm:p-7">
        <h2 className="text-xl font-semibold">How to ask for a place</h2>
        <ol className="mt-4 list-decimal space-y-2 pl-5 text-[#d6d1f5]">
          {STEPS.map((s) => <li key={s}>{s}</li>)}
        </ol>
        <p className="mt-4 text-sm font-semibold text-[#ffcb47]">Please write to us early, so we can arrange your stay.</p>
        <div className="mt-6 flex flex-col gap-4 sm:flex-row">
          <a href={`mailto:${email}?subject=${encodeURIComponent(`${HACKATHON.name} accommodation request`)}&body=${encodeURIComponent(body)}`}
            className="px-btn inline-flex items-center justify-center gap-2 px-6 py-3 font-semibold"><Mail className="w-4 h-4" /> Request accommodation</a>
          <Link to="/register" className="px-ghost inline-flex items-center justify-center gap-2 px-6 py-3 font-semibold">Register your team <ArrowUpRight className="w-4 h-4" /></Link>
        </div>
        <p className="mt-4 text-sm text-[#bdb8e0]">Button not working? Write to <a href={`mailto:${email}`} className="break-all text-[#5ff0e6] hover:underline">{email}</a>.</p>
      </section>
    </Shell>
  );
};
