// Privacy policy for HACK-INFI. Keep it true: when the server starts storing or sharing something new, change this page too.
import React, { useEffect } from 'react';
import { Shell } from './Register.tsx';
import { EVENT } from '../data/event.ts';

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section>
    <h2 className="mb-2 text-lg font-semibold text-white">{title}</h2>
    <div className="space-y-2">{children}</div>
  </section>
);
const List: React.FC<{ items: [string, string][] }> = ({ items }) => (
  <ul className="space-y-2">
    {items.map(([what, text]) => <li key={what}><b className="text-white">{what}:</b> {text}</li>)}
  </ul>
);
const mail = <a className="break-all text-[#5ff0e6] underline" href={`mailto:${EVENT.contactEmail}`}>{EVENT.contactEmail}</a>;

export const Privacy: React.FC = () => {
  useEffect(() => { document.title = `Privacy — ${EVENT.name} ${EVENT.edition}`; }, []);
  return (
    <Shell>
      <h1 className="hk-px text-center text-2xl sm:text-3xl">Privacy policy</h1>
      <p className="mt-3 text-center text-sm text-[#bdb8e0]">{EVENT.name} {EVENT.edition}, run by The Infinitix Club, SNIST · From 1 January 2027</p>

      <div className="px mt-8 space-y-7 p-5 text-[15px] leading-relaxed text-[#d6d1f5] sm:p-7">
        <Section title="In short">
          <p>We collect only what we need to run the hackathon. We don't sell your details, show ads or use tracking tools. We delete everything by <b className="text-white">20 April 2027</b>, three months after the event.</p>
        </Section>

        <Section title="What we collect">
          <List items={[
            ['When you sign in with Google', 'your name, email address, profile photo and Google account ID. We never see your password.'],
            ['When you register', 'each team member\'s name, email, phone number, college and year, plus branch and roll number if you give them. Your form is saved as you type.'],
            ['When you pay', 'the UPI transaction ID, amount, date and your payment screenshot. We never ask for your UPI PIN, card or bank login.'],
            ['If you book accommodation', 'who is staying, male or female, food preference, room type, nights and any note you add.'],
            ['At the event', 'when and at which gate each person checked in, and your team\'s judging marks.'],
            ['To keep the site working', 'a record of the emails we sent you and the actions taken on your registration. Your internet (IP) address is used for a short time to block misuse, and our hosting companies may keep it in their logs.'],
          ]} />
        </Section>

        <Section title="Why we use it">
          <p>To register your team, check your payment, make your entry passes, arrange your stay, contact you about the event and judge the projects. We don't use it for anything else.</p>
        </Section>

        <Section title="Who can see it">
          <List items={[
            ['Your team', 'members who sign in with the email address used in the registration can see the team\'s details, including phone numbers.'],
            ['Organisers', 'only people we have added, and each sees what their job needs. Gate volunteers can\'t see payments or phone numbers.'],
            ['The hostel', 'if you book a stay, we may give the hostel the names and phone numbers of the people staying.'],
            ['Companies that run the site for us', 'Google (sign-in and fonts), Netlify (website), Render and Neon (server and database, in Singapore) and Brevo (email).'],
          ]} />
        </Section>

        <Section title="If you add teammates">
          <p>Please ask them first, and show them this page. Anyone under 18 should also ask a parent or guardian before registering.</p>
        </Section>

        <Section title="Cookies">
          <p>We use one cookie to keep you signed in for up to 7 days, and another for a few minutes while you sign in. Your browser also keeps a copy of your unfinished form until you submit it. None of these track you on other sites.</p>
        </Section>

        <Section title="How we protect it">
          <p>The site uses an encrypted connection (HTTPS). Payment screenshots are private: only you and the organisers who check payments can open them. No website can promise perfect security, so if something goes wrong with your details, we will tell you.</p>
        </Section>

        <Section title="How long we keep it">
          <p>Registrations, payment screenshots, accommodation details and entry passes are deleted by 20 April 2027, along with any copies the organisers downloaded.</p>
        </Section>

        <Section title="Your choices">
          <p>You can ask to see, correct or delete your details at any time. Write to {mail} from the email address you registered with. If we delete them before the event, your registration is cancelled too.</p>
        </Section>

        <Section title="Questions">
          <p>Write to {mail}. If we change this policy, we will update this page and the date at the top.</p>
        </Section>
      </div>
    </Shell>
  );
};
