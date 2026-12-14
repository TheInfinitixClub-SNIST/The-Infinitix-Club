import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  MapPin,
  Clock,
  Trophy,
  Rocket,
  ArrowUpRight,
  ArrowLeft,
  CheckCircle2,
  Brain,
  HeartPulse,
  Cloud,
  Cpu,
  ShieldCheck,
  Mail,
  Award,
  Medal,
  Users,
  Layers,
  ChevronRight,
  ListChecks,
  CalendarDays,
  MessageSquare,
  Handshake,
  ScrollText,
} from 'lucide-react';
import { HeroScene, PixelTree, PixelCloud, PixelSunset, PixelBush, Signpost, InfinitixBadge } from '../components/PixelArt.tsx';

/* ============================================================================
   HACKATHON CONFIG — edit everything here. No database required.
   To make it live later, fetch this shape from a Supabase `hackathons` table
   the same way Events.tsx does, and fall back to this object.
   ========================================================================== */
export const HACKATHON = {
  name: 'HACK-INFI',
  edition: '2027',
  tagline:
    'A 24-hour flagship hackathon where student teams design, build, and ship real projects — with mentors on the floor the whole time.',
  // ISO date-time of the opening ceremony. Set your real date here.
  startsAt: '2027-01-09T09:00:00+05:30',
  dateLabel: 'January 9–10, 2027',
  venue: 'SNIST Campus',
  durationLabel: '24 Hours',
  // Registration now happens in-site at /register. Fee is per person (INR) — a
  // 2-member team pays 2 × this, a 3-member team pays 3 ×.
  fee: 199,
  teamSizeMax: 3,
  // UPI / PhonePe manual payment. Students scan the QR and pay the fee in
  // /register, then upload the receipt. The council verifies it in /infinite
  // and mails the team. Replace these with your real details and drop your
  // PhonePe QR image at public/payment-qr.png.
  payment: {
    upiId: 'REPLACE-WITH-YOUR-UPI-ID@upi',
    payeeName: 'The Infinitix Club',
    qrImage: '/payment-qr.png',
  },
  stats: [
    { icon: Clock, value: '24', unit: 'hrs', label: 'Non-stop build time' },
    { icon: Trophy, value: '₹1.5L', unit: '', label: 'Total prize pool' },
    { icon: Users, value: '100+', unit: '', label: 'Competing teams' },
    { icon: Layers, value: '6', unit: '', label: 'Problem tracks' },
  ],
  tracks: [
    {
      icon: Cloud,
      title: 'Cloud Computing & Innovation',
      blurb:
        'Serverless, containers, and cloud-native builds — scalable systems that deploy and survive real traffic.',
      accent: 'cyan' as const,
    },
    {
      icon: Brain,
      title: 'Generative AI & AI Agents',
      blurb:
        'Chatbots, assistants, and smart tools that solve a real problem — not just a flashy demo.',
      accent: 'purple' as const,
    },
    {
      icon: HeartPulse,
      title: 'HealthTech & MedTech',
      blurb:
        'Diagnostics, triage, and medical intelligence built responsibly for real care settings.',
      accent: 'cyan' as const,
    },
    {
      icon: Cpu,
      title: 'Smart Cities & IoT',
      blurb:
        'Sensors, edge devices, and data pipelines that make campuses and cities measurably smarter.',
      accent: 'purple' as const,
    },
    {
      icon: ShieldCheck,
      title: 'Cybersecurity & Data Privacy',
      blurb:
        'Threat detection, secure-by-design systems, and privacy-first handling of real-world data.',
      accent: 'cyan' as const,
    },
    {
      icon: Rocket,
      title: 'Open Innovation',
      blurb:
        'A wildcard track — bring the problem that keeps you up at night and solve it in 24 hours.',
      accent: 'purple' as const,
    },
  ],
  // Problem Statements. `track` must match a track title above. `level` is one
  // of 'beginner' | 'intermediate' | 'advanced'.
  problemStatements: [
    { id: 'CLD-01', track: 'Cloud Computing & Innovation', title: 'Auto-Scaling Cost Optimizer', level: 'advanced' as const, desc: 'A service that right-sizes cloud workloads in real time and cuts idle spend without hurting performance.' },
    { id: 'CLD-02', track: 'Cloud Computing & Innovation', title: 'One-Click Deploy Platform', level: 'intermediate' as const, desc: 'A mini Heroku: push a repo, get a live URL with logs, autoscaling, and one-click rollbacks.' },
    { id: 'GAI-01', track: 'Generative AI & AI Agents', title: 'Autonomous Research Assistant', level: 'advanced' as const, desc: 'A multi-agent system that plans, searches the web, and returns a cited literature review from a single prompt — with sources it can defend.' },
    { id: 'GAI-02', track: 'Generative AI & AI Agents', title: 'Tool-Using Campus Agent', level: 'intermediate' as const, desc: 'An assistant that answers student queries by actually calling campus APIs — timetables, results, library — not just RAG over static docs.' },
    { id: 'HMT-01', track: 'HealthTech & MedTech', title: 'Triage Copilot for Rural Clinics', level: 'advanced' as const, desc: 'Rank incoming patients by urgency from symptoms and vitals, with explainable output that works offline on low-end hardware.' },
    { id: 'HMT-02', track: 'HealthTech & MedTech', title: 'Plain-Language Report Reader', level: 'intermediate' as const, desc: 'Turn messy lab reports and prescriptions into a summary a patient can actually understand, flagging anything out of range.' },
    { id: 'SCT-01', track: 'Smart Cities & IoT', title: 'Live Energy & Crowd Map', level: 'intermediate' as const, desc: 'Fuse IoT sensor feeds into a real-time map of energy use and crowd density across campus, with short-term forecasts.' },
    { id: 'SCT-02', track: 'Smart Cities & IoT', title: 'Smart Waste & Water Monitor', level: 'beginner' as const, desc: 'Low-cost sensors plus a dashboard that flag overflowing bins or water leaks before they become problems.' },
    { id: 'SEC-01', track: 'Cybersecurity & Data Privacy', title: 'Phishing & Takeover Detector', level: 'advanced' as const, desc: 'Catch phishing and account-takeover attempts in real time, with explainable alerts a human can act on.' },
    { id: 'SEC-02', track: 'Cybersecurity & Data Privacy', title: 'Privacy-First Data Vault', level: 'intermediate' as const, desc: 'Store and share student data with consent controls, encryption, and a clear, tamper-evident audit trail.' },
    { id: 'OPN-01', track: 'Open Innovation', title: 'Your Wildcard Build', level: 'beginner' as const, desc: 'Bring any problem you care about. Pitch it, scope it to 24 hours, and build it. Mentors help you shape it on Day 1.' },
  ],
  schedule: [
    { day: 'Day 1', time: '09:00', title: 'Opening Ceremony & Keynote', detail: 'Problem statements revealed, rules walkthrough, and mentor introductions.' },
    { day: 'Day 1', time: '09:30', title: 'Hacking Begins', detail: 'Teams lock a track and start building. Mentors circulate.' },
    { day: 'Day 1', time: '13:00', title: 'Mentor Checkpoint I', detail: 'Early architecture review and feasibility feedback.' },
    { day: 'Day 1', time: '20:00', title: 'Tech Talk + Dinner', detail: 'A session on building and deploying solutions, followed by dinner.' },
    { day: 'Day 2', time: '02:00', title: 'Midnight Sprint', detail: 'Late-night coding and debugging. Mentors on call.' },
    { day: 'Day 2', time: '06:00', title: 'Code Freeze', detail: 'Repositories locked. Teams prepare a 3-minute demo and 2-minute pitch.' },
    { day: 'Day 2', time: '07:00', title: 'Judging & Demos', detail: 'Live project demonstrations and evaluation by the panel.' },
    { day: 'Day 2', time: '09:00', title: 'Closing Ceremony & Awards', detail: 'Winners, special mentions, and closing celebrations.' },
  ],
  prizes: [
    { place: '1st', title: 'Grand Champion', amount: '₹75,000', perks: ['Cash prize', 'Internship interviews', 'Cloud credits', 'Feature on our socials'], tier: 'gold' as const },
    { place: '2nd', title: 'First Runner-up', amount: '₹45,000', perks: ['Cash prize', 'Mentorship credits', 'Certificates'], tier: 'silver' as const },
    { place: '3rd', title: 'Second Runner-up', amount: '₹30,000', perks: ['Cash prize', 'Swag kit', 'Certificates'], tier: 'bronze' as const },
  ],
  rules: [
    'Teams of 2 to 3 members.',
    'Open to B.Tech students; inter-college teams are welcome.',
    'All code must be written during the event. Pre-built libraries and APIs are fair game; pre-built solutions are not.',
    'Use any stack, model, or cloud. Bring your own API keys where needed.',
    'Code goes to a public (or judge-accessible) repo at freeze time.',
    'Judging: problem fit, technical depth, working demo, and originality.',
  ],
  faqs: [
    { q: 'Who can participate?', a: 'Any B.Tech student — from SNIST or another college, since HACK-INFI is inter-college. You do not need to be an AI expert — curiosity and willingness to build are enough.' },
    { q: 'Do I need a team before registering?', a: 'Teams are 2 to 3 people. If you do not have a full team yet, register and we will help with team-matching at the start.' },
    { q: 'Is there a registration fee?', a: 'Yes — ₹199 per person (so ₹398 for a 2-member team, ₹597 for 3), paid once. During registration you scan our UPI / PhonePe QR, pay the total shown, and upload the payment screenshot. We verify it and email your team a confirmation.' },
    { q: 'What should I bring?', a: 'Your laptop, charger, student ID, and any hardware your idea needs. Food, Wi-Fi, and workspace are provided.' },
    { q: 'Do I need prior AI experience?', a: 'Not at all. We have a beginner-friendly track and mentors on the floor the entire time. Many winners started as first-timers.' },
    { q: 'Will there be food and rest areas?', a: 'Yes — meals, snacks, caffeine, and a quiet rest zone are available across the full 24 hours.' },
  ],
  sponsors: [
    { tier: 'Title Sponsor', name: 'TBA' },
    { tier: 'Powered by', name: 'The Infinitix Club' },
    { tier: 'Venue Partner', name: 'SNIST' },
  ],
  contactEmail: 'hackinfi@gmail.com',
};

/* --- palette (pixel theme) --- */
const C = {
  purple: '#b57bff',
  cyan: '#5ff0e6',
  gold: '#ffcb47',
  muted: 'text-[#bdb8e0]',
};
const TRACK_COLORS = ['#5ff0e6', '#b57bff', '#ff7ab6', '#7ee081', '#ffcb47', '#ff9f6b'];

/* --- motion (subtle reveal) --- */
const EASE = [0.16, 1, 0.3, 1] as [number, number, number, number];
const container = { hidden: { opacity: 0 }, visible: { opacity: 1, transition: { staggerChildren: 0.08 } } };
const item = { hidden: { opacity: 0, y: 16 }, visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE } } };
const reveal = { variants: container, initial: 'hidden', whileInView: 'visible', viewport: { once: true, amount: 0.15 } } as const;

const pc = (color: string) => ({ ['--pc' as string]: color }) as React.CSSProperties;

/* ---------------------------------------------------------------------------
   Section heading: pixel icon + "Lead <purple>Accent</purple>"
   --------------------------------------------------------------------------- */
const SectionHeading: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  lead: string;
  accent: string;
  sub?: string;
}> = ({ icon: Icon, lead, accent, sub }) => (
  <div className="mb-8 sm:mb-10">
    <h2 className="flex items-center gap-3 text-2xl sm:text-4xl font-bold tracking-wide text-[#ece8ff]">
      <Icon className="w-7 h-7 sm:w-8 sm:h-8 shrink-0 text-[#b57bff]" />
      <span>
        {lead} <span className="text-[#b57bff]">{accent}</span>
      </span>
    </h2>
    {sub && <p className={`mt-2 text-sm sm:text-base ${C.muted}`}>{sub}</p>}
  </div>
);

/* ---------------------------------------------------------------------------
   Countdown — falls back to "Registrations open" once the start has passed.
   --------------------------------------------------------------------------- */
function useCountdown(target: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const diff = new Date(target).getTime() - now;
  if (isNaN(diff)) return null;
  if (diff <= 0) return { past: true as const };
  return {
    past: false as const,
    d: Math.floor(diff / 86_400_000),
    h: Math.floor((diff % 86_400_000) / 3_600_000),
    m: Math.floor((diff % 3_600_000) / 60_000),
    s: Math.floor((diff % 60_000) / 1000),
  };
}

const Countdown: React.FC<{ target: string }> = ({ target }) => {
  const c = useCountdown(target);
  if (!c) return null;
  if (c.past) {
    return (
      <span className="px inline-flex items-center gap-2 px-4 py-2 text-sm text-[#5ff0e6]" style={pc('#2f9e98')}>
        <span className="w-2 h-2 bg-[#5ff0e6] animate-pulse" /> Registrations are open now
      </span>
    );
  }
  const cells = [
    { v: c.d, l: 'Days' },
    { v: c.h, l: 'Hours' },
    { v: c.m, l: 'Mins' },
    { v: c.s, l: 'Secs' },
  ];
  return (
    <div className="flex items-center gap-3 sm:gap-4" role="timer" aria-label="Time until the hackathon begins">
      {cells.map((cell) => (
        <div key={cell.l} className="px flex flex-col items-center min-w-[60px] sm:min-w-[72px] py-2.5 px-2">
          <span className="hk-title text-base sm:text-xl text-white tabular-nums">{String(cell.v).padStart(2, '0')}</span>
          <span className={`text-[11px] uppercase tracking-wider mt-1.5 ${C.muted}`}>{cell.l}</span>
        </div>
      ))}
    </div>
  );
};

/* ---------------------------------------------------------------------------
   Buttons
   --------------------------------------------------------------------------- */
const RegisterButton: React.FC<{ ps?: string | null; children: React.ReactNode; className?: string }> = ({ ps, children, className = '' }) => (
  <Link
    to={ps ? `/register?ps=${encodeURIComponent(ps)}` : '/register'}
    className={`px-btn inline-flex items-center justify-center gap-2 px-6 py-3 text-base font-semibold tracking-wide ${className}`}
  >
    {children}
    <ArrowUpRight className="w-4 h-4" />
  </Link>
);

/* ---------------------------------------------------------------------------
   Problem statements — browse by track and SELECT one to register against.
   --------------------------------------------------------------------------- */
const DIFF: Record<string, { label: string; color: string }> = {
  beginner: { label: 'Beginner', color: '#7ee081' },
  intermediate: { label: 'Intermediate', color: '#ffcb47' },
  advanced: { label: 'Advanced', color: '#ff7a8a' },
};

const ProblemStatements: React.FC<{ selected: string | null; onSelect: (id: string | null) => void }> = ({ selected, onSelect }) => {
  const trackNames = ['All', ...HACKATHON.tracks.map((t) => t.title)];
  const [filter, setFilter] = useState('All');
  const list = filter === 'All' ? HACKATHON.problemStatements : HACKATHON.problemStatements.filter((p) => p.track === filter);
  const selectedPs = HACKATHON.problemStatements.find((p) => p.id === selected) || null;

  return (
    <section id="problems" className="mt-24 sm:mt-28 scroll-mt-28">
      <SectionHeading
        icon={ListChecks}
        lead="Problem"
        accent="Statements"
        sub="Pick the problem you want to solve, then register against it. You can change your mind any time before the deadline."
      />

      <div className="flex gap-4 overflow-x-auto py-2 px-1 -mx-1 mb-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {trackNames.map((name) => {
          const count = name === 'All' ? HACKATHON.problemStatements.length : HACKATHON.problemStatements.filter((p) => p.track === name).length;
          const active = filter === name;
          return (
            <button
              key={name}
              onClick={() => setFilter(name)}
              aria-pressed={active}
              className={`px shrink-0 py-1.5 px-3.5 text-sm whitespace-nowrap transition-colors ${active ? 'text-white' : `${C.muted} hover:text-white px-hover`}`}
              style={active ? { ...pc('#b57bff'), backgroundColor: '#3a2477' } : undefined}
            >
              {name}
              <span className="ml-1.5 opacity-60">{count}</span>
            </button>
          );
        })}
      </div>

      {selectedPs && (
        <div className="px mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-5 py-3.5" style={{ ...pc('#2f9e98'), backgroundColor: '#0f2430' }}>
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-[#5ff0e6] shrink-0" />
            <span className="text-sm text-[#ece8ff] truncate">
              Selected <span className="font-semibold text-[#5ff0e6]">{selectedPs.id}</span> · {selectedPs.title}
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <Link to={`/register?ps=${encodeURIComponent(selectedPs.id)}`} className="px-btn inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold">
              Register with this problem <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
            <button onClick={() => onSelect(null)} className={`text-sm ${C.muted} hover:text-white px-2 py-2`}>
              Clear
            </button>
          </div>
        </div>
      )}

      <motion.div key={filter} variants={container} initial="hidden" animate="visible" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {list.map((ps) => {
          const isSel = ps.id === selected;
          const diff = DIFF[ps.level];
          return (
            <motion.div
              key={ps.id}
              variants={item}
              className={`px flex flex-col p-5 ${isSel ? '' : 'px-hover'}`}
              style={isSel ? pc('#5ff0e6') : undefined}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="hk-title text-[10px] text-[#5ff0e6]">{ps.id}</span>
                <span className="hk-px text-xs uppercase tracking-wider px-2 py-0.5" style={{ color: diff.color, backgroundColor: `${diff.color}1a` }}>
                  {diff.label}
                </span>
              </div>
              <span className={`text-xs mb-1 ${C.muted}`}>{ps.track}</span>
              <h3 className="text-lg font-semibold text-white mb-2">{ps.title}</h3>
              <p className={`text-sm leading-relaxed flex-1 ${C.muted}`}>{ps.desc}</p>
              <button
                onClick={() => onSelect(isSel ? null : ps.id)}
                aria-pressed={isSel}
                className={`mt-5 inline-flex items-center justify-center gap-2 w-full py-2 text-sm font-semibold ${isSel ? 'px-btn' : 'px-ghost'}`}
              >
                {isSel ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" /> Selected
                  </>
                ) : (
                  'Select this problem'
                )}
              </button>
            </motion.div>
          );
        })}
      </motion.div>
    </section>
  );
};

/* ---------------------------------------------------------------------------
   FAQ item — accessible disclosure.
   --------------------------------------------------------------------------- */
const FaqItem: React.FC<{ q: string; a: string; open: boolean; onToggle: () => void; id: string }> = ({ q, a, open, onToggle, id }) => (
  <div className="px px-hover" style={open ? pc('#9b6cff') : undefined}>
    <button
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={`${id}-panel`}
      id={`${id}-trigger`}
      className="w-full flex items-center justify-between gap-4 text-left px-5 py-3.5"
    >
      <span className="text-base font-medium text-white">{q}</span>
      <span className="hk-title text-sm text-[#b57bff] shrink-0" aria-hidden="true">
        {open ? '−' : '+'}
      </span>
    </button>
    <div
      id={`${id}-panel`}
      role="region"
      aria-labelledby={`${id}-trigger`}
      className="grid transition-[grid-template-rows] duration-300 ease-out"
      style={{ gridTemplateRows: open ? '1fr' : '0fr' }}
    >
      <div className="overflow-hidden">
        <p className={`px-5 pb-4 text-sm leading-relaxed ${C.muted}`}>{a}</p>
      </div>
    </div>
  </div>
);

/* ---------------------------------------------------------------------------
   Top bar
   --------------------------------------------------------------------------- */
const HackNav: React.FC = () => (
  <header className="fixed top-3 inset-x-0 mx-auto w-[94%] max-w-6xl z-50 select-none">
    <nav className="px flex items-center justify-between gap-2 px-3 sm:px-5 py-2 backdrop-blur-md" style={{ backgroundColor: 'rgba(12,10,31,.85)' }}>
      <Link to="/" aria-label="Back to Infinitix home" className="flex items-center gap-2 shrink-0 group">
        <ArrowLeft className="w-4 h-4 text-[#a49fcf] group-hover:text-[#5ff0e6] transition-colors" />
        <InfinitixBadge />
      </Link>
      <div className="hidden md:flex items-center gap-6 lg:gap-8">
        {[
          { label: 'Tracks', href: '#tracks' },
          { label: 'Problems', href: '#problems' },
          { label: 'Timeline', href: '#schedule' },
          { label: 'Prizes', href: '#prizes' },
          { label: 'FAQ', href: '#faq' },
        ].map((l) => (
          <a key={l.href} href={l.href} className="text-sm text-[#d6d1f5] hover:text-[#b57bff] transition-colors">
            {l.label}
          </a>
        ))}
      </div>
      <Link to="/register" className="px-ghost inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-semibold shrink-0" style={pc('#b57bff')}>
        Register <ArrowUpRight className="w-3.5 h-3.5" />
      </Link>
    </nav>
  </header>
);

/* ===========================================================================
   PAGE
   =========================================================================== */
export const Hackathon: React.FC = () => {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [selectedPs, setSelectedPs] = useState<string | null>(null);
  // Live values from the organiser console (/claude → Settings); the built-in config is the fallback when the API is unreachable.
  const [live, setLive] = useState<any>(null);
  const H = {
    ...HACKATHON,
    ...(live && { name: live.name, edition: live.edition, tagline: live.tagline || HACKATHON.tagline, dateLabel: live.dateLabel, venue: live.venue, startsAt: live.startsAt, contactEmail: live.contactEmail }),
    rules: live?.rules?.length ? live.rules : HACKATHON.rules,
  };

  useEffect(() => {
    fetch('/api/public/settings').then((r) => (r.ok ? r.json() : null)).then(setLive).catch(() => {});
  }, []);
  useEffect(() => {
    document.title = `${H.name} ${H.edition} — The Infinitix Club`;
  }, [H.name, H.edition]);

  const selected = HACKATHON.problemStatements.find((p) => p.id === selectedPs);

  return (
    <main className="hk relative min-h-screen w-full overflow-x-hidden selection:bg-[#8b4dff]/40 selection:text-white">
      {/* night sky */}
      <div aria-hidden="true" className="px-stars pointer-events-none fixed inset-0 z-0 opacity-80" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[720px] z-0 bg-[radial-gradient(900px_500px_at_75%_20%,rgba(122,69,216,.22),transparent_70%)]" />
      <PixelCloud className="pointer-events-none absolute z-0 w-28 top-[880px] right-[4%] opacity-70" />
      <PixelCloud className="pointer-events-none absolute z-0 w-36 top-[1700px] right-[6%] opacity-60" />
      <PixelCloud className="pointer-events-none absolute z-0 w-24 top-[2700px] right-[30%] opacity-60" />

      <HackNav />

      <div className="relative z-10 pt-24 sm:pt-28 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        {/* ============================ HERO ============================ */}
        <section className="grid lg:grid-cols-[1.05fr_1fr] gap-8 lg:gap-6 items-center">
          <motion.div initial="hidden" animate="visible" variants={container}>
            <motion.p variants={item} className="hk-px text-sm sm:text-base font-semibold uppercase tracking-[0.18em] text-[#b57bff] mb-4">
              The Infinitix Club presents
            </motion.p>
            <motion.h1 variants={item} className="hk-title whitespace-nowrap text-[32px] leading-[1.25] sm:text-[40px] sm:leading-[1.2] lg:text-[34px] xl:text-[44px] text-white [text-shadow:4px_4px_0_#3a2477]">
              {H.name}
              {/* one line from sm up; phones are too narrow, so '27 wraps there */}
              <br className="sm:hidden" />
              <span className="hidden sm:inline"> </span>
              <span className="text-[#b57bff]">'{String(H.edition).slice(2)}</span>
            </motion.h1>
            <motion.p variants={item} className={`mt-6 text-base sm:text-lg leading-relaxed max-w-xl ${C.muted}`}>
              {H.tagline}
            </motion.p>

            <motion.div variants={item} className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm sm:text-base text-[#ece8ff]">
              {[
                { icon: Calendar, text: H.dateLabel },
                { icon: Clock, text: H.durationLabel },
                { icon: MapPin, text: H.venue },
              ].map((chip) => (
                <span key={chip.text} className="inline-flex items-center gap-2">
                  <chip.icon className="w-4 h-4 text-[#b57bff] shrink-0" />
                  {chip.text}
                </span>
              ))}
            </motion.div>

            <motion.div variants={item} className="mt-8">
              <p className={`text-xs uppercase tracking-widest mb-3 ${C.muted}`}>Opening ceremony in</p>
              <Countdown target={H.startsAt} />
            </motion.div>

            <motion.div variants={item} className="mt-9 flex flex-wrap items-center gap-5">
              {live && live.window && !live.window.open && live.window.reason && !live.window.waitlist
                ? <span className="px inline-flex px-5 py-3 text-sm text-[#ece8ff]" style={pc('#5b45b8')}>{live.window.reason}</span>
                : <RegisterButton>{live?.window?.waitlist ? 'Join waiting list' : 'Register Now'}</RegisterButton>}
              <a href="#tracks" className="px-ghost inline-flex items-center gap-2 px-6 py-3 text-base font-semibold">
                Explore tracks
              </a>
            </motion.div>
            <motion.p variants={item} className={`mt-4 text-sm ${C.muted}`}>
              Already registered? <Link to="/hackathon/me" className="text-[#5ff0e6] hover:underline">See your status &amp; entry pass</Link>
            </motion.p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: EASE, delay: 0.2 }}>
            <HeroScene className="max-w-[620px] mx-auto" />
          </motion.div>
        </section>

        {/* ============================ STATS ============================ */}
        <motion.section {...reveal} className="px mt-14 sm:mt-16 grid grid-cols-2 lg:grid-cols-4" style={pc('#5b45b8')}>
          {HACKATHON.stats.map((s, i) => {
            const Icon = s.icon;
            return (
              <motion.div
                key={s.label}
                variants={item}
                className={`flex items-center gap-3 sm:gap-4 px-4 sm:px-6 py-5 sm:py-6 ${i % 2 === 1 ? 'border-l-2' : ''} ${i >= 2 ? 'border-t-2 lg:border-t-0' : ''} ${i === 2 ? 'lg:border-l-2' : ''} border-dashed border-[#3d2f85]`}
              >
                <Icon className="w-7 h-7 sm:w-9 sm:h-9 shrink-0" style={{ color: TRACK_COLORS[(i + 4) % TRACK_COLORS.length] }} />
                <div>
                  <div className="text-2xl sm:text-3xl font-extrabold text-white leading-none tracking-tight tabular-nums">
                    {s.value}
                    {s.unit && <span className="text-lg sm:text-xl font-bold text-[#b57bff] ml-1">{s.unit}</span>}
                  </div>
                  <div className={`mt-1.5 text-xs sm:text-sm ${C.muted}`}>{s.label}</div>
                </div>
              </motion.div>
            );
          })}
        </motion.section>

        {/* ============================ TRACKS ============================ */}
        <section id="tracks" className="mt-24 sm:mt-28 scroll-mt-28">
          <SectionHeading icon={ChevronRight} lead="Problem" accent="Tracks" sub="Build for real-world impact across these domains." />
          <motion.div {...reveal} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {HACKATHON.tracks.map((t, i) => {
              const Icon = t.icon;
              const color = TRACK_COLORS[i % TRACK_COLORS.length];
              return (
                <motion.div key={t.title} variants={item} className="px px-hover flex gap-4 p-5 transition-transform hover:-translate-y-1">
                  <span className="w-11 h-11 shrink-0 flex items-center justify-center" style={{ color, backgroundColor: `${color}1a` }}>
                    <Icon className="w-6 h-6" />
                  </span>
                  <div>
                    <h3 className="text-lg font-semibold text-white leading-tight">{t.title}</h3>
                    <p className={`mt-1.5 text-sm leading-relaxed ${C.muted}`}>{t.blurb}</p>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        </section>

        {/* ============================ PROBLEM STATEMENTS ============================ */}
        <ProblemStatements selected={selectedPs} onSelect={setSelectedPs} />

        {/* ============================ TIMELINE ============================ */}
        <section id="schedule" className="mt-24 sm:mt-28 scroll-mt-28">
          <SectionHeading icon={CalendarDays} lead="24-Hour" accent="Timeline" sub="From opening keynote to final demos — here is how the sprint unfolds." />
          <div className="overflow-x-auto -mx-4 px-4 pb-3 [scrollbar-width:thin]">
            <motion.ol {...reveal} className="flex min-w-max lg:min-w-0">
              {HACKATHON.schedule.map((e, i) => {
                const last = i === HACKATHON.schedule.length - 1;
                const color = e.day === 'Day 1' ? C.cyan : C.purple;
                return (
                  <motion.li key={i} variants={item} className="w-44 lg:w-auto lg:flex-1 shrink-0 px-2 text-center">
                    <div className="hk-title text-xs" style={{ color }}>{e.time}</div>
                    <div className={`text-xs uppercase tracking-wider mt-1.5 ${C.muted}`}>{e.day}</div>
                    <div className="relative h-8 my-2 flex items-center justify-center">
                      <span
                        aria-hidden="true"
                        className="absolute top-1/2 border-t-2 border-dashed border-[#5f4bb8]"
                        style={{ left: i === 0 ? '50%' : 0, right: last ? '50%' : 0 }}
                      />
                      <span className="relative w-3.5 h-3.5 px" style={{ ...pc(color), backgroundColor: '#0c0a1f' }} />
                    </div>
                    <h3 className="text-sm sm:text-base font-semibold text-white leading-snug">{e.title}</h3>
                    <p className={`mt-1 text-xs leading-relaxed ${C.muted}`}>{e.detail}</p>
                  </motion.li>
                );
              })}
            </motion.ol>
          </div>
        </section>

        {/* ============================ PRIZES ============================ */}
        <section id="prizes" className="mt-24 sm:mt-28 scroll-mt-28">
          <SectionHeading icon={Trophy} lead="Prizes &" accent="Glory" sub="More than cash — the top teams walk away with interviews, credits, and a spotlight." />
          <motion.div {...reveal} className="grid grid-cols-1 md:grid-cols-3 gap-7 items-stretch">
            {HACKATHON.prizes.map((p) => {
              const gold = p.tier === 'gold';
              const Icon = gold ? Trophy : p.tier === 'silver' ? Medal : Award;
              const color = gold ? C.gold : p.tier === 'silver' ? '#cfd6ea' : '#e59a5c';
              return (
                <motion.div
                  key={p.place}
                  variants={item}
                  className="px flex flex-col p-6"
                  style={gold ? { ...pc(C.gold), backgroundColor: '#1e1838', boxShadow: undefined } : pc('#3d2f85')}
                >
                  <div className="flex items-center justify-between mb-4">
                    <span className="hk-title text-[11px]" style={{ color }}>{p.place} Place</span>
                    <Icon className="w-7 h-7" style={{ color }} />
                  </div>
                  <h3 className="text-xl font-semibold text-white">{p.title}</h3>
                  {/* Clean font, not the pixel one: Press Start 2P has no ₹ glyph. */}
                  <div className="mt-2 text-4xl sm:text-[42px] font-extrabold tracking-tight tabular-nums leading-none" style={{ color: gold ? C.gold : '#fff' }}>{p.amount}</div>
                  <ul className="mt-5 space-y-2">
                    {p.perks.map((perk) => (
                      <li key={perk} className="flex items-center gap-2.5 text-sm text-[#d6d1f5]">
                        <span className="w-1.5 h-1.5 shrink-0" style={{ backgroundColor: color }} />
                        {perk}
                      </li>
                    ))}
                  </ul>
                </motion.div>
              );
            })}
          </motion.div>
        </section>

        {/* ============================ RULES ============================ */}
        <section className="mt-24 sm:mt-28">
          <SectionHeading icon={ScrollText} lead="Rules &" accent="Eligibility" />
          <motion.ul {...reveal} className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {H.rules.map((r: string, i: number) => (
              <motion.li key={i} variants={item} className="px flex items-start gap-3 px-5 py-4">
                <span className="hk-title text-[10px] text-[#b57bff] mt-1 shrink-0">{String(i + 1).padStart(2, '0')}</span>
                <span className="text-sm sm:text-base text-[#d6d1f5] leading-relaxed">{r}</span>
              </motion.li>
            ))}
          </motion.ul>
        </section>

        {/* ============================ FAQ ============================ */}
        <section id="faq" className="mt-24 sm:mt-28 scroll-mt-28">
          <SectionHeading icon={MessageSquare} lead="Frequently Asked" accent="Questions" />
          <div className="flex items-end gap-10">
            <div className="flex-1 max-w-3xl space-y-5">
              {HACKATHON.faqs.map((f, i) => (
                <FaqItem key={i} id={`faq-${i}`} q={f.q} a={f.a} open={openFaq === i} onToggle={() => setOpenFaq((prev) => (prev === i ? null : i))} />
              ))}
            </div>
            <Signpost className="hidden lg:block shrink-0 ml-auto" />
          </div>
        </section>

        {/* ============================ SPONSORS ============================ */}
        <section className="mt-24 sm:mt-28">
          <SectionHeading icon={Handshake} lead="Our" accent="Sponsors" sub="Want to sponsor HACK-INFI? Reach out below." />
          <motion.div {...reveal} className="grid grid-cols-1 sm:grid-cols-3 gap-7">
            {HACKATHON.sponsors.map((sp) => (
              <motion.div key={sp.tier} variants={item} className="px px-hover flex flex-col items-center justify-center text-center px-6 py-7" style={pc('#5b45b8')}>
                <span className={`text-sm ${C.muted}`}>{sp.tier}</span>
                <span className="hk-title mt-3 text-sm sm:text-base text-white leading-relaxed">{sp.name}</span>
              </motion.div>
            ))}
          </motion.div>
        </section>

        {/* ============================ FINAL CTA ============================ */}
        <section className="relative z-10 mt-24 sm:mt-28">
          <div
            className="px relative max-w-3xl mx-auto text-center px-6 sm:px-12 py-12"
            style={{ ...pc('#9b6cff'), backgroundColor: 'rgba(19,16,52,.92)', filter: 'drop-shadow(0 0 30px rgba(139,77,255,.35))' }}
          >
            <h2 className="hk-title text-xl sm:text-3xl leading-[1.5] sm:leading-[1.5] text-white">
              Ready to Build,
              <br />
              Hack, Innovate?
            </h2>
            <p className={`mt-5 text-sm sm:text-base leading-relaxed ${C.muted}`}>
              Grab your team and claim a spot before registrations close. Beginners welcome — we will help you find a team on the floor.
            </p>
            {selected && (
              <p className="mt-5 inline-flex items-center gap-2 text-sm text-[#5ff0e6]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Registering for <span className="font-semibold">{selected.id}</span> · {selected.title}
              </p>
            )}
            <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-5">
              <RegisterButton ps={selectedPs}>Register Now</RegisterButton>
              <a href={`mailto:${H.contactEmail}`} className="px-ghost inline-flex items-center gap-2 px-6 py-3 text-base font-semibold">
                <Mail className="w-4 h-4 text-[#5ff0e6]" />
                Ask a question
              </a>
            </div>
          </div>
        </section>
      </div>

      {/* ============================ SUNSET SCENE (full-bleed) ============================ */}
      <div aria-hidden="true" className="relative -mt-16 h-64 sm:h-80 overflow-hidden">
        <PixelSunset className="absolute left-1/2 -translate-x-1/2 bottom-12 w-[320px] sm:w-[440px]" />
        <PixelTree className="absolute -left-6 bottom-8 w-40 sm:w-56" />
        <PixelTree className="absolute -right-8 bottom-8 w-44 sm:w-64" />
        <PixelBush className="absolute left-[24%] bottom-11 w-12 hidden sm:block" />
        <PixelBush className="absolute right-[26%] bottom-11 w-10 hidden sm:block" />
        <div className="absolute inset-x-0 bottom-0 px-ground" />
      </div>

      {/* ============================ FOOTER ============================ */}
      <footer className="relative z-10 bg-[#1a1433] px-4 sm:px-6 lg:px-8 pb-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2 text-sm text-[#a49fcf] hover:text-[#5ff0e6] transition-colors">
            <ArrowLeft className="w-4 h-4" />
            Back to The Infinitix Club
          </Link>
          <p className="text-xs text-[#7d77a8]">&copy; The Infinitix Club - SNIST, All Rights Reserved</p>
        </div>
      </footer>
    </main>
  );
};

export default Hackathon;
