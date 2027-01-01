// Terms for HACK-INFI. They must match what the site and the organisers really do: change them together.
import React from 'react';
import { Link } from 'react-router-dom';
import { PolicyPage, Section, List, mail } from './Privacy.tsx';
import { EVENT } from '../data/event.ts';
import { inr } from '../lib/hk.ts';

const link = 'text-[#5ff0e6] underline';
const Points: React.FC<{ items: React.ReactNode[] }> = ({ items }) => <ul className="list-disc space-y-1.5 pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;

export const Terms: React.FC = () => (
  <PolicyPage title="Terms and conditions">
    <Section title="In short">
      <p>Register with true details, pay only through this site, build your project during the event and treat everyone with respect. By registering, you accept these terms for your whole team, so please show them to your teammates.</p>
    </Section>

    <Section title="Who can take part">
      <Points items={[
        'B.Tech students of any college. Bring your college ID.',
        `Teams of ${EVENT.teamMin} to ${EVENT.teamMax}. One person can be in only one team.`,
        'The team leader registers, pays and gets our emails for the whole team.',
        'Anyone under 18 needs a parent or guardian to agree first.',
        'If the details are false, we may cancel the registration.',
      ]} />
    </Section>

    <Section title="Fee and your place">
      <Points items={[
        <>The fee is {inr(EVENT.fee)} for the whole team. Pay only with the QR or UPI details shown on your own registration page.</>,
        'Your place is confirmed only after an organiser has checked your payment and your entry passes are ready. Uploading a screenshot does not confirm it.',
        'Teams on the waiting list should not pay until we email them.',
        'Edited, reused or fake payment screenshots are rejected, and we may cancel the registration.',
      ]} />
    </Section>

    <Section title="Cancelling and refunds" id="refunds">
      <List items={[
        ['Before you pay', 'you can cancel from your dashboard at any time.'],
        ['After you pay', 'the fee is not refunded if your team cancels or does not come.'],
        ['If we cancel the event, or can\'t give you a place', 'we return the full fee.'],
        ['If you paid twice or paid too much', 'we return the extra amount.'],
      ]} />
      <p>To ask for a refund, write to {mail} with your registration ID. We send it back by UPI.</p>
    </Section>

    <Section title="At the event">
      <Points items={[
        'Write your code during the event. Ready-made libraries and APIs are fine; ready-made solutions are not.',
        'Use only code, data and designs you are allowed to use.',
        'The judges\' decision is final.',
        'Your project stays yours. Judges and organisers need to be able to see your code to judge it.',
        'Entry passes are personal. Don\'t share or sell them.',
      ]} />
    </Section>

    <Section title="Behaviour">
      <p>Follow the college rules and the organisers' instructions. Harassment, cheating, damage, alcohol, drugs, or trying to break into our systems or anyone else's are not allowed. We may remove a person or team for this, without a refund.</p>
    </Section>

    <Section title="Accommodation">
      <p>Hostel stays are booked and paid for separately on the <Link to="/hackathon/accommodation" className={link}>accommodation page</Link>. Boys and girls stay in different hostels, and hostel rules apply. The refund rules above apply to this payment too.</p>
    </Section>

    <Section title="Changes and responsibility">
      <p>We may need to change the timing, place or rules. If we do, we will update the site and email team leaders. Look after your own laptop and belongings; we can't take responsibility for loss or theft.</p>
    </Section>

    <Section title="Your details">
      <p>Our <Link to="/privacy" className={link}>privacy policy</Link> explains what we collect, who sees it and when we delete it.</p>
    </Section>

    <Section title="Questions">
      <p>Write to {mail}. If we change these terms, we will update this page and the date at the top.</p>
    </Section>
  </PolicyPage>
);
