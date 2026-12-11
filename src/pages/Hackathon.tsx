import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  MapPin,
  Clock,
  Trophy,
  Rocket,
  Zap,
  ArrowRight,
  ArrowLeft,
  ChevronDown,
  CheckCircle2,
  Brain,
  HeartPulse,
  Cloud,
  Cpu,
  ShieldCheck,
  Mail,
  Flag,
  Award,
  Medal,
  Users,
  Layers,
} from 'lucide-react';
import { VolumetricLightBeam } from '../components/VolumetricLightBeam.tsx';
import { SnistLogo } from '../components/Logos.tsx';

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

/* --- shared motion variants (matched to the rest of the site) --- */
const EASE = [0.16, 1, 0.3, 1] as [number, number, number, number];
const container = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
};
const item = {
  hidden: { opacity: 0, y: 24 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6, ease: EASE } },
};

/* ---------------------------------------------------------------------------
   Section heading, matched to Offerings/Events: "Word <gradient>Word</gradient>"
   --------------------------------------------------------------------------- */
const SectionHeading: React.FC<{ lead: string; accent: string; sub?: string }> = ({ lead, accent, sub }) => (
  <div className="max-w-3xl mb-10 sm:mb-14">
    <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight">
      {lead}{' '}
      <span className="bg-gradient-to-r from-[#00f2fe] via-cyan-300 to-[#8a2be2] bg-clip-text text-transparent">
        {accent}
      </span>
    </h2>
    {sub && <p className="mt-4 text-sm sm:text-base text-slate-400 leading-relaxed">{sub}</p>}
  </div>
);

/* ---------------------------------------------------------------------------
   Live countdown. Falls back to a "Registrations Open" state once the event
   start is in the past, so it never shows negative numbers.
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
  const d = Math.floor(diff / 86_400_000);
  const h = Math.floor((diff % 86_400_000) / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  const s = Math.floor((diff % 60_000) / 1000);
  return { past: false as const, d, h, m, s };
}

const Countdown: React.FC<{ target: string }> = ({ target }) => {
  const c = useCountdown(target);
  if (!c) return null;
  if (c.past) {
    return (
      <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-cyan-500/10 border border-cyan-400/30 text-cyan-200 text-sm font-semibold">
        <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
        Registrations are open now
      </div>
    );
  }
  const cells = [
    { v: c.d, l: 'Days' },
    { v: c.h, l: 'Hours' },
    { v: c.m, l: 'Mins' },
    { v: c.s, l: 'Secs' },
  ];
  return (
    <div className="flex items-center gap-2.5 sm:gap-3" role="timer" aria-label="Time until the hackathon begins">
      {cells.map((cell, i) => (
        <React.Fragment key={cell.l}>
          <div className="flex flex-col items-center min-w-[58px] sm:min-w-[72px] py-3 px-2 rounded-xl bg-white/[0.04] border border-white/10 backdrop-blur-md">
            <span className="text-2xl sm:text-3xl font-extrabold text-white tabular-nums tracking-tight">
              {String(cell.v).padStart(2, '0')}
            </span>
            <span className="text-[10px] sm:text-xs font-medium text-slate-400 uppercase tracking-wider mt-0.5">
              {cell.l}
            </span>
          </div>
          {i < cells.length - 1 && <span className="text-slate-600 text-xl font-bold hidden sm:block">:</span>}
        </React.Fragment>
      ))}
    </div>
  );
};

/* ---------------------------------------------------------------------------
   Primary / secondary buttons — one clear action hierarchy.
   --------------------------------------------------------------------------- */
const RegisterButton: React.FC<{ ps?: string | null; children: React.ReactNode }> = ({ ps, children }) => (
  <Link
    to={ps ? `/register?ps=${encodeURIComponent(ps)}` : '/register'}
    className="group inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-[#00f2fe] to-[#8a2be2] text-slate-950 font-bold text-sm tracking-wide shadow-[0_8px_30px_rgba(0,242,254,0.25)] hover:shadow-[0_10px_40px_rgba(138,43,226,0.35)] hover:-translate-y-0.5 transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0d19]"
  >
    {children}
    <ArrowRight className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-1" />
  </Link>
);

/* ---------------------------------------------------------------------------
   Track card — reuses the mouse-follow spotlight pattern from Offerings.
   --------------------------------------------------------------------------- */
const TrackCard: React.FC<{ track: typeof HACKATHON.tracks[number] }> = ({ track }) => {
  const ref = useRef<HTMLDivElement>(null);
  const isCyan = track.accent === 'cyan';
  const Icon = track.icon;
  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!ref.current) return;
    const r = ref.current.getBoundingClientRect();
    ref.current.style.setProperty('--mouse-x', `${e.clientX - r.left}px`);
    ref.current.style.setProperty('--mouse-y', `${e.clientY - r.top}px`);
  };
  return (
    <motion.div
      ref={ref}
      variants={item}
      onMouseMove={handleMouseMove}
      className={`group relative flex flex-col rounded-2xl overflow-hidden bg-white/[0.03] backdrop-blur-md border border-white/10 p-6 transition-all duration-500 hover:-translate-y-1.5 shadow-[0_8px_32px_rgba(0,0,0,0.36)] ${
        isCyan
          ? 'hover:border-cyan-400/40 hover:shadow-[0_12px_40px_rgba(0,242,254,0.18)]'
          : 'hover:border-purple-400/40 hover:shadow-[0_12px_40px_rgba(138,43,226,0.18)]'
      }`}
    >
      <div
        className={`pointer-events-none absolute -inset-px opacity-0 group-hover:opacity-100 transition-opacity duration-300 ${
          isCyan
            ? 'bg-[radial-gradient(400px_circle_at_var(--mouse-x,50%)_var(--mouse-y,50%),rgba(0,242,254,0.12),transparent_50%)]'
            : 'bg-[radial-gradient(400px_circle_at_var(--mouse-x,50%)_var(--mouse-y,50%),rgba(138,43,226,0.12),transparent_50%)]'
        }`}
        aria-hidden="true"
      />
      <div
        className={`relative z-10 w-11 h-11 rounded-xl flex items-center justify-center mb-4 border ${
          isCyan ? 'bg-cyan-500/10 border-cyan-400/25 text-cyan-300' : 'bg-purple-500/10 border-purple-400/25 text-purple-300'
        }`}
      >
        <Icon className="w-5 h-5" />
      </div>
      <h3 className="relative z-10 text-lg font-bold text-white tracking-tight mb-2">{track.title}</h3>
      <p className="relative z-10 text-sm text-slate-400 leading-relaxed">{track.blurb}</p>
    </motion.div>
  );
};

/* ---------------------------------------------------------------------------
   Problem Statements — browse by track and SELECT one to register against.
   Filter tabs reuse the Events tab language; cards reuse the glass surface.
   --------------------------------------------------------------------------- */
const DIFF: Record<string, { label: string; cls: string }> = {
  beginner: { label: 'Beginner', cls: 'bg-emerald-500/10 text-emerald-300 border-emerald-400/25' },
  intermediate: { label: 'Intermediate', cls: 'bg-amber-500/10 text-amber-300 border-amber-400/25' },
  advanced: { label: 'Advanced', cls: 'bg-rose-500/10 text-rose-300 border-rose-400/25' },
};

const ProblemStatements: React.FC<{ selected: string | null; onSelect: (id: string | null) => void }> = ({
  selected,
  onSelect,
}) => {
  const trackNames = ['All', ...HACKATHON.tracks.map((t) => t.title)];
  const [filter, setFilter] = useState('All');
  const list =
    filter === 'All'
      ? HACKATHON.problemStatements
      : HACKATHON.problemStatements.filter((p) => p.track === filter);
  const selectedPs = HACKATHON.problemStatements.find((p) => p.id === selected) || null;

  return (
    <section id="problems" className="mt-24 sm:mt-32 scroll-mt-28">
      <SectionHeading
        lead="Problem"
        accent="Statements"
        sub="Pick the problem you want to solve, then register against it. You can change your mind any time before the deadline."
      />

      {/* Filter tabs — horizontally scrollable on narrow screens */}
      <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1 mb-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {trackNames.map((name) => {
          const count =
            name === 'All'
              ? HACKATHON.problemStatements.length
              : HACKATHON.problemStatements.filter((p) => p.track === name).length;
          const active = filter === name;
          return (
            <button
              key={name}
              onClick={() => setFilter(name)}
              className={`shrink-0 py-2 px-4 rounded-full text-xs font-semibold whitespace-nowrap transition-all duration-300 border ${
                active
                  ? 'bg-cyan-500/20 text-white border-cyan-400/50 shadow-[0_0_15px_rgba(0,242,254,0.2)]'
                  : 'bg-white/[0.04] text-slate-300 border-white/10 hover:text-white hover:border-white/25'
              }`}
            >
              {name === 'All' ? 'All' : name}
              <span className="ml-1.5 text-slate-500">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Selection banner → the actual "register against this PS" action */}
      {selectedPs && (
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-cyan-500/[0.08] border border-cyan-400/30 px-4 sm:px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-cyan-300 shrink-0" />
            <span className="text-sm text-slate-200 truncate">
              Selected <span className="font-mono font-semibold text-cyan-200">{selectedPs.id}</span> · {selectedPs.title}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              to={`/register?ps=${encodeURIComponent(selectedPs.id)}`}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-[#00f2fe] to-[#8a2be2] text-slate-950 text-xs font-bold hover:-translate-y-0.5 transition-transform duration-300"
            >
              Register with this problem
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <button
              onClick={() => onSelect(null)}
              className="text-xs text-slate-400 hover:text-white px-2 py-2"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      <motion.div
        key={filter}
        variants={container}
        initial="hidden"
        animate="visible"
        className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
      >
        {list.map((ps) => {
          const isSel = ps.id === selected;
          const diff = DIFF[ps.level];
          return (
            <motion.div
              key={ps.id}
              variants={item}
              className={`group relative flex flex-col rounded-2xl p-5 bg-white/[0.03] backdrop-blur-md border transition-all duration-300 ${
                isSel
                  ? 'border-cyan-400/60 ring-1 ring-cyan-400/50 shadow-[0_8px_40px_rgba(0,242,254,0.18)]'
                  : 'border-white/10 hover:border-white/25 hover:-translate-y-1'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="font-mono text-xs font-bold tracking-wider text-cyan-300 bg-cyan-500/10 border border-cyan-400/20 rounded-md px-2 py-1">
                  {ps.id}
                </span>
                <span className={`text-[10px] font-semibold uppercase tracking-wider rounded-full border px-2.5 py-1 ${diff.cls}`}>
                  {diff.label}
                </span>
              </div>
              <span className="text-[11px] font-medium text-slate-500 mb-1">{ps.track}</span>
              <h3 className="text-base font-bold text-white tracking-tight mb-2">{ps.title}</h3>
              <p className="text-sm text-slate-400 leading-relaxed flex-1">{ps.desc}</p>
              <button
                onClick={() => onSelect(isSel ? null : ps.id)}
                aria-pressed={isSel}
                className={`mt-4 inline-flex items-center justify-center gap-2 w-full py-2.5 rounded-lg text-xs font-semibold transition-all duration-300 border ${
                  isSel
                    ? 'bg-cyan-500/20 text-cyan-100 border-cyan-400/50'
                    : 'bg-white/[0.04] text-slate-200 border-white/10 hover:border-cyan-400/40 hover:text-white'
                }`}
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
   FAQ item — accessible disclosure. Animates grid-template-rows (not height),
   keyboard operable, aria-expanded wired.
   --------------------------------------------------------------------------- */
const FaqItem: React.FC<{ q: string; a: string; open: boolean; onToggle: () => void; id: string }> = ({
  q,
  a,
  open,
  onToggle,
  id,
}) => (
  <div className="rounded-2xl bg-white/[0.03] border border-white/10 overflow-hidden transition-colors duration-300 hover:border-white/20">
    <button
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={`${id}-panel`}
      id={`${id}-trigger`}
      className="w-full flex items-center justify-between gap-4 text-left px-5 sm:px-6 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-inset"
    >
      <span className="text-sm sm:text-base font-semibold text-white">{q}</span>
      <ChevronDown
        className={`w-5 h-5 shrink-0 text-cyan-300 transition-transform duration-300 ${open ? 'rotate-180' : ''}`}
      />
    </button>
    <div
      id={`${id}-panel`}
      role="region"
      aria-labelledby={`${id}-trigger`}
      className="grid transition-[grid-template-rows] duration-300 ease-out"
      style={{ gridTemplateRows: open ? '1fr' : '0fr' }}
    >
      <div className="overflow-hidden">
        <p className="px-5 sm:px-6 pb-5 text-sm text-slate-400 leading-relaxed">{a}</p>
      </div>
    </div>
  </div>
);

/* ---------------------------------------------------------------------------
   Lightweight top bar for the hackathon page (its own, not the homepage nav).
   --------------------------------------------------------------------------- */
const HackNav: React.FC = () => (
  <header className="fixed top-4 inset-x-0 mx-auto w-[92%] max-w-6xl z-50 select-none">
    <nav className="flex items-center justify-between gap-2 px-4 sm:px-6 py-2.5 rounded-full bg-[#0b0d19]/55 backdrop-blur-xl border border-white/15 shadow-[0_8px_32px_rgba(0,0,0,0.4)]">
      <Link to="/" aria-label="Back to Infinitix home" className="flex items-center gap-2 group shrink-0">
        <ArrowLeft className="w-4 h-4 text-slate-400 group-hover:text-cyan-300 transition-colors" />
        <SnistLogo showText={false} className="[&_img]:h-7 [&_img]:sm:h-8 [&_img]:max-w-[132px] [&_img]:sm:max-w-none" />
      </Link>
      <div className="hidden sm:flex items-center gap-6 lg:gap-8">
        {[
          { label: 'Tracks', href: '#tracks' },
          { label: 'Problems', href: '#problems' },
          { label: 'Schedule', href: '#schedule' },
          { label: 'Prizes', href: '#prizes' },
          { label: 'FAQ', href: '#faq' },
        ].map((l) => (
          <a
            key={l.href}
            href={l.href}
            className="text-xs font-medium text-white/75 hover:text-cyan-300 transition-colors tracking-wide"
          >
            {l.label}
          </a>
        ))}
      </div>
      <Link
        to="/register"
        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-[#00f2fe] to-[#8a2be2] text-slate-950 text-xs font-bold tracking-wide hover:-translate-y-0.5 transition-transform duration-300 shrink-0"
      >
        Register
        <ArrowRight className="w-3.5 h-3.5" />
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

  useEffect(() => {
    document.title = `${HACKATHON.name} ${HACKATHON.edition} — The Infinitix Club`;
  }, []);

  return (
    <main className="relative min-h-screen w-full bg-[#0b0d19] text-slate-100 overflow-x-hidden selection:bg-cyan-500/30 selection:text-cyan-200">
      <VolumetricLightBeam
        isIlluminated={false}
        coreColor="#00f2fe"
        secondaryColor="#8a2be2"
        backgroundColor="#0b0d19"
        intensityMultiplier={0.7}
        spreadAngleDeg={42}
        customAngleDeg={135}
        cycleDurationSec={12}
        particleCount={70}
        twinkleRate={1}
        idleMotion
        showParticles
      />

      {/* Readability scrim: darkens the top band so hero copy never competes
          with the brightest part of the beam. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[85vh] z-[5] bg-[linear-gradient(to_bottom,rgba(11,13,25,0.9),rgba(11,13,25,0.45)_45%,transparent)]"
      />

      <HackNav />

      <div className="relative z-10 pt-28 sm:pt-32 pb-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        {/* ============================ HERO ============================ */}
        <motion.section
          initial="hidden"
          animate="visible"
          variants={container}
          className="max-w-4xl"
        >
          <motion.p variants={item} className="text-xs sm:text-sm font-semibold uppercase tracking-[0.2em] text-cyan-300/80 mb-3">
            Presented by The Infinitix Club
          </motion.p>

          <motion.h1 variants={item} className="text-4xl sm:text-6xl lg:text-7xl font-extrabold tracking-tight leading-[1.05] text-white">
            {HACKATHON.name}{' '}
            <span className="bg-gradient-to-r from-[#00f2fe] via-cyan-300 to-[#8a2be2] bg-clip-text text-transparent">
              {HACKATHON.edition}
            </span>
          </motion.h1>

          <motion.p variants={item} className="mt-5 text-base sm:text-lg text-slate-400 leading-relaxed max-w-2xl">
            {HACKATHON.tagline}
          </motion.p>

          {/* detail chips */}
          <motion.div variants={item} className="mt-7 flex flex-wrap items-center gap-3">
            {[
              { icon: Calendar, text: HACKATHON.dateLabel },
              { icon: Clock, text: HACKATHON.durationLabel },
              { icon: MapPin, text: HACKATHON.venue },
            ].map((chip) => (
              <span
                key={chip.text}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white/[0.04] border border-white/10 text-xs sm:text-sm text-slate-300"
              >
                <chip.icon className="w-4 h-4 text-cyan-300 shrink-0" />
                {chip.text}
              </span>
            ))}
          </motion.div>

          {/* countdown + CTAs */}
          <motion.div variants={item} className="mt-9">
            <p className="text-xs font-semibold uppercase tracking-widest text-slate-500 mb-3">Opening ceremony in</p>
            <Countdown target={HACKATHON.startsAt} />
          </motion.div>

          <motion.div variants={item} className="mt-8 flex flex-wrap items-center gap-3">
            <RegisterButton>Register your team</RegisterButton>
            <a
              href="#tracks"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-white/[0.04] border border-white/10 text-sm font-semibold text-slate-200 hover:text-white hover:border-white/25 transition-all duration-300"
            >
              Explore the tracks
            </a>
          </motion.div>
        </motion.section>

        {/* ============================ STATS BAND ============================ */}
        <motion.section
          variants={container}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.3 }}
          className="mt-20 sm:mt-28 grid grid-cols-2 lg:grid-cols-4 gap-px rounded-2xl overflow-hidden bg-white/10 border border-white/10"
        >
          {HACKATHON.stats.map((s) => {
            const Icon = s.icon;
            return (
              <motion.div key={s.label} variants={item} className="bg-[#0b0d19] px-5 py-7 sm:py-8 text-center">
                <Icon className="w-5 h-5 text-cyan-300 mx-auto mb-2.5" aria-hidden="true" />
                <div className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
                  {s.value}
                  {s.unit && <span className="text-lg sm:text-xl text-cyan-300 ml-0.5">{s.unit}</span>}
                </div>
                <div className="mt-1.5 text-xs sm:text-sm text-slate-400">{s.label}</div>
              </motion.div>
            );
          })}
        </motion.section>

        {/* ============================ TRACKS ============================ */}
        <section id="tracks" className="mt-24 sm:mt-32 scroll-mt-28">
          <SectionHeading lead="Problem" accent="Tracks" sub="Pick one lane and go deep. Each track ships with real datasets and a mentor who has built in that space." />
          <motion.div
            variants={container}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.15 }}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
          >
            {HACKATHON.tracks.map((t) => (
              <TrackCard key={t.title} track={t} />
            ))}
          </motion.div>
        </section>

        {/* ============================ PROBLEM STATEMENTS ============================ */}
        <ProblemStatements selected={selectedPs} onSelect={setSelectedPs} />

        {/* ============================ SCHEDULE ============================ */}
        <section id="schedule" className="mt-24 sm:mt-32 scroll-mt-28">
          <SectionHeading lead="24-Hour" accent="Timeline" sub="From opening keynote to final demos — here is how the sprint unfolds." />
          <div className="relative max-w-3xl">
            {/* vertical spine */}
            <div className="absolute left-[7px] sm:left-[11px] top-2 bottom-2 w-px bg-gradient-to-b from-cyan-400/50 via-white/15 to-purple-400/50" aria-hidden="true" />
            <motion.ol
              variants={container}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, amount: 0.1 }}
              className="space-y-6"
            >
              {HACKATHON.schedule.map((e, i) => (
                <motion.li key={i} variants={item} className="relative pl-9 sm:pl-12">
                  <span className="absolute left-0 top-1.5 w-3.5 h-3.5 sm:w-6 sm:h-6 rounded-full bg-[#0b0d19] border-2 border-cyan-400/60 sm:flex items-center justify-center">
                    <span className="hidden sm:block w-1.5 h-1.5 rounded-full bg-cyan-300" />
                  </span>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-cyan-300">{e.day}</span>
                    <span className="text-xs font-mono text-slate-500">{e.time}</span>
                  </div>
                  <h3 className="mt-1 text-base sm:text-lg font-bold text-white">{e.title}</h3>
                  <p className="mt-1 text-sm text-slate-400 leading-relaxed">{e.detail}</p>
                </motion.li>
              ))}
            </motion.ol>
          </div>
        </section>

        {/* ============================ PRIZES ============================ */}
        <section id="prizes" className="mt-24 sm:mt-32 scroll-mt-28">
          <SectionHeading lead="Prizes &" accent="Glory" sub="More than cash — the top teams walk away with interviews, credits, and a spotlight." />
          <motion.div
            variants={container}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.2 }}
            className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch"
          >
            {HACKATHON.prizes.map((p) => {
              const gold = p.tier === 'gold';
              const Icon = gold ? Trophy : p.tier === 'silver' ? Medal : Award;
              return (
                <motion.div
                  key={p.place}
                  variants={item}
                  className={`relative flex flex-col rounded-2xl border p-6 sm:p-7 backdrop-blur-md ${
                    gold
                      ? 'bg-gradient-to-b from-cyan-500/[0.12] to-purple-500/[0.08] border-cyan-400/40 shadow-[0_12px_50px_rgba(0,242,254,0.18)]'
                      : 'bg-white/[0.03] border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between mb-4">
                    <span className={`text-xs font-bold uppercase tracking-widest ${gold ? 'text-cyan-300' : 'text-slate-400'}`}>
                      {p.place} Place
                    </span>
                    <Icon className={`w-6 h-6 ${gold ? 'text-cyan-300' : 'text-slate-400'}`} />
                  </div>
                  <h3 className="text-xl font-bold text-white">{p.title}</h3>
                  <div className={`mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight ${gold ? 'bg-gradient-to-r from-[#00f2fe] to-[#8a2be2] bg-clip-text text-transparent' : 'text-white'}`}>
                    {p.amount}
                  </div>
                  <ul className="mt-5 space-y-2.5">
                    {p.perks.map((perk) => (
                      <li key={perk} className="flex items-start gap-2.5 text-sm text-slate-300">
                        <CheckCircle2 className={`w-4 h-4 mt-0.5 shrink-0 ${gold ? 'text-cyan-300' : 'text-slate-500'}`} />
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
        <section className="mt-24 sm:mt-32">
          <SectionHeading lead="Rules &" accent="Eligibility" />
          <motion.ul
            variants={container}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.2 }}
            className="grid grid-cols-1 md:grid-cols-2 gap-4"
          >
            {HACKATHON.rules.map((r, i) => (
              <motion.li
                key={i}
                variants={item}
                className="flex items-start gap-3 rounded-xl bg-white/[0.03] border border-white/10 px-5 py-4"
              >
                <Flag className="w-4 h-4 mt-0.5 shrink-0 text-cyan-300" />
                <span className="text-sm text-slate-300 leading-relaxed">{r}</span>
              </motion.li>
            ))}
          </motion.ul>
        </section>

        {/* ============================ FAQ ============================ */}
        <section id="faq" className="mt-24 sm:mt-32 scroll-mt-28">
          <SectionHeading lead="Frequently Asked" accent="Questions" />
          <div className="max-w-3xl space-y-3">
            {HACKATHON.faqs.map((f, i) => (
              <FaqItem
                key={i}
                id={`faq-${i}`}
                q={f.q}
                a={f.a}
                open={openFaq === i}
                onToggle={() => setOpenFaq((prev) => (prev === i ? null : i))}
              />
            ))}
          </div>
        </section>

        {/* ============================ SPONSORS ============================ */}
        <section className="mt-24 sm:mt-32">
          <SectionHeading lead="Our" accent="Sponsors" sub="Powered by the people backing student builders. Want to sponsor HACK-INFI? Reach out below." />
          <motion.div
            variants={container}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.3 }}
            className="grid grid-cols-1 sm:grid-cols-3 gap-5"
          >
            {HACKATHON.sponsors.map((sp) => (
              <motion.div
                key={sp.tier}
                variants={item}
                className="flex flex-col items-center justify-center text-center rounded-2xl bg-white/[0.03] border border-white/10 px-6 py-8 backdrop-blur-md"
              >
                <span className="text-[11px] font-bold uppercase tracking-widest text-cyan-300/80">{sp.tier}</span>
                <span className="mt-2 text-xl font-extrabold text-white tracking-tight">{sp.name}</span>
              </motion.div>
            ))}
          </motion.div>
        </section>

        {/* ============================ FINAL CTA ============================ */}
        <section className="mt-24 sm:mt-32">
          <div className="relative overflow-hidden rounded-3xl border border-cyan-400/25 bg-gradient-to-br from-cyan-500/[0.08] via-white/[0.02] to-purple-500/[0.08] px-6 sm:px-12 py-14 sm:py-16 text-center">
            <div className="absolute inset-0 bg-[radial-gradient(600px_circle_at_50%_0%,rgba(0,242,254,0.1),transparent_60%)]" aria-hidden="true" />
            <div className="relative z-10 max-w-2xl mx-auto">
              <Zap className="w-8 h-8 text-cyan-300 mx-auto mb-5" />
              <h2 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
                24 hours. One idea. Your shot.
              </h2>
              <p className="mt-4 text-sm sm:text-base text-slate-400 leading-relaxed">
                Grab your team and claim a spot before registrations close. Beginners welcome — we will help you find a team on the floor.
              </p>
              {selectedPs && (() => {
                const ps = HACKATHON.problemStatements.find((p) => p.id === selectedPs);
                return ps ? (
                  <div className="mt-6 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-cyan-500/10 border border-cyan-400/30 text-sm text-cyan-100">
                    <CheckCircle2 className="w-4 h-4 text-cyan-300 shrink-0" />
                    Registering for <span className="font-mono font-semibold">{ps.id}</span> · {ps.title}
                  </div>
                ) : null;
              })()}
              <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
                <a
                  href={`mailto:${HACKATHON.contactEmail}`}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-white/[0.04] border border-white/10 text-sm font-semibold text-slate-200 hover:text-white hover:border-white/25 transition-all duration-300"
                >
                  <Mail className="w-4 h-4 text-cyan-300" />
                  Ask a question
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* ============================ MINI FOOTER ============================ */}
        <footer className="mt-20 pt-8 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4">
          <Link to="/" className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-cyan-300 transition-colors">
            <ArrowLeft className="w-4 h-4" />
            Back to The Infinitix Club
          </Link>
          <p className="text-xs text-slate-500">
            &copy; The Infinitix Club - SNIST, All Rights Reserved
          </p>
        </footer>
      </div>
    </main>
  );
};

export default Hackathon;
