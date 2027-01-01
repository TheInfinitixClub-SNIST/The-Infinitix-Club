import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { Link, useSearchParams } from 'react-router-dom';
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
  Database,
  Search,
  X,
  Menu,
} from 'lucide-react';
import { HeroScene, PixelTree, PixelCloud, PixelSunset, PixelBush, Signpost, InfinitixBadge } from '../components/PixelArt.tsx';
import PROBLEMS from '../data/problems.json';
import { EVENT } from '../data/event.ts';

/** One official problem statement (src/data/problems.json, parsed from the HACK-INFI 2027 dossier PDF). CSDP entries carry only title + core. */
export type Problem = {
  id: string; track: string; title: string; core: string;
  example?: string; problem?: string; build?: string[]; scope?: string; data?: string; judging?: string; green?: string; red?: string;
};

/* ============================================================================
   HACKATHON CONFIG — edit everything here. No database required.
   To make it live later, fetch this shape from a Supabase `hackathons` table
   the same way Events.tsx does, and fall back to this object.
   ========================================================================== */
const HACKATHON = {
  ...EVENT, // name, dates, fee, team size, contact: src/data/event.ts
  stats: [
    { icon: Clock, value: '2', unit: 'days', label: 'Event duration' },
    { icon: Trophy, value: EVENT.prizePool, unit: '', label: 'Total prize pool' },
    { icon: Users, value: '100+', unit: '', label: 'Competing teams' },
    { icon: Layers, value: '60', unit: '', label: 'Problems · 6 tracks' },
  ],
  tracks: [
    {
      icon: Database,
      title: 'Data Analysis & Management',
      blurb:
        'Entity resolution, data quality, privacy-safe sharing and lineage — messy Indian data made trustworthy.',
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
        'Courts, UPI disputes, accessibility, MSMEs, gig work and more — open-domain problems with real stakes.',
      accent: 'purple' as const,
    },
  ],
  // The 60 official problem statements (IDs DAM/GAI/HMT/SCI/CSDP/OPI-01..10).
  problemStatements: PROBLEMS as Problem[],
  schedule: [
    { date: '19 January', color: '#5ff0e6', slots: [
      ['9 – 10 AM', 'Arrival & opening', 'Arrive by college bus and meet your team. Problem statements are available in advance.'],
      ['10 AM – 12:30 PM', 'Hacking begins', 'Start building your solution.'],
      ['12:30 – 1:30 PM', 'Lunch', 'Lunch is provided on campus.'],
      ['1:30 – 6 PM', 'Afternoon build session', 'Take a snack break from 5 to 5:30 PM.'],
      ['6 PM', 'Day 1 ends', 'Head home or check in at the hostel.'],
    ] },
    { date: '20 January', color: '#b57bff', slots: [
      ['Morning', 'College buses', 'Arrive in time for the 9 AM restart.'],
      ['9 AM – 12 PM', 'Final build session', 'Finish your prototype and prepare your demo.'],
      ['12 – 1 PM', 'Lunch', 'Break for lunch before judging.'],
      ['1 – 3 PM', 'Project evaluation', 'Demonstrate your project to the judges.'],
      ['3 – 4 PM', 'Closing ceremony & awards', 'Winners are announced.'],
      ['4 – 4:30 PM', 'Snacks & departure', 'Extra time for any delays before departure.'],
    ] },
  ],
  prizes: [
    { place: '1st', title: 'Grand Champion', amount: '₹25,000', perks: ['Cash prize', 'Internship interviews', 'Cloud credits', 'Feature on our socials'], tier: 'gold' as const },
    { place: '2nd', title: 'First Runner-up', amount: '₹15,000', perks: ['Cash prize', 'Mentorship credits', 'Certificates'], tier: 'silver' as const },
    { place: '3rd', title: 'Second Runner-up', amount: '₹10,000', perks: ['Cash prize', 'Swag kit', 'Certificates'], tier: 'bronze' as const },
  ],
  rules: [
    'Teams of 3 to 4 members. Slots are limited, so register early.',
    'Open to B.Tech students; inter-college teams are welcome.',
    'All code must be written during the event. Pre-built libraries and APIs are fair game; pre-built solutions are not.',
    'Use any stack, model, or cloud. Bring your own API keys where needed.',
    'Code goes to a public (or judge-accessible) repo at freeze time.',
    'Judging: problem fit, technical depth, working demo, and originality.',
  ],
  faqs: [
    { q: 'Who can participate?', a: 'Any B.Tech student — from SNIST or another college, since HACK-INFI is inter-college. You do not need to be an AI expert — curiosity and willingness to build are enough.' },
    { q: 'Do I need a team before registering?', a: 'Yes. Teams have 3 to 4 members, and you need at least 3 to register. Short of teammates? Email us before registering.' },
    { q: 'How do teams register?', a: 'Register your team directly, pay the hackathon fee by UPI and upload your receipt. Once the organisers verify payment, each member gets an entry pass.' },
    { q: 'Is there a registration fee?', a: 'The registration form shows your team total before you pay.' },
    { q: 'What should I bring?', a: 'Your laptop, charger, student ID, and any hardware your idea needs. Food, Wi-Fi, and workspace are provided.' },
    { q: 'Do I need prior AI experience?', a: 'Not at all. Pick any problem statement that fits your team — mentors are on the floor the entire time. Many winners started as first-timers.' },
    { q: 'Do we stay on campus overnight?', a: 'Hacking ends at 6 PM on Day 1 and resumes at 9 AM on Day 2. Teams travelling 30 km or more can stay in the hostel. See the Accommodation page.' },
  ],
  sponsors: [
    { tier: 'Title Sponsor', name: 'TBA' },
    { tier: 'Powered by', name: 'The Infinitix Club' },
    { tier: 'Venue Partner', name: 'SNIST' },
  ],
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
// Phones show everything at once: fading each section in left blank gaps while scrolling and costs battery. Same for reduced motion.
const still = typeof window !== 'undefined' && window.matchMedia('(max-width: 767px), (prefers-reduced-motion: reduce)').matches;
const reveal = still
  ? ({ variants: container, initial: 'visible' } as const)
  : ({ variants: container, initial: 'hidden', whileInView: 'visible', viewport: { once: true, amount: 0.15 } } as const);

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
          <span className={`text-xs uppercase tracking-wider mt-1.5 ${C.muted}`}>{cell.l}</span>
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
   Problem statements — six domain boxes; opening one shows its problems, and you SELECT one to register against.
   --------------------------------------------------------------------------- */
const trackColor = (track: string) => TRACK_COLORS[Math.max(0, HACKATHON.tracks.findIndex((t) => t.title === track)) % TRACK_COLORS.length];

/** Full brief in a native <dialog>: full-screen sheet on phones, centred panel on desktop. Esc / backdrop / X close it. */
const ProblemBrief: React.FC<{ ps: Problem | null; selected: boolean; onClose: () => void; onSelect: () => void }> = ({ ps, selected, onClose, onSelect }) => {
  const ref = React.useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (ps && !d.open) d.showModal();
    if (!ps && d.open) d.close();
  }, [ps]);
  const color = ps ? trackColor(ps.track) : C.cyan;
  const Block: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
    <section className="mt-5">
      <h4 className="hk-px text-xs uppercase tracking-wider text-[#b57bff] mb-1.5">{title}</h4>
      <div className="text-[15px] leading-relaxed text-[#d6d1f5]">{children}</div>
    </section>
  );
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      aria-labelledby="ps-brief-title"
      className="hk m-0 sm:m-auto p-0 w-full max-w-none sm:max-w-2xl h-[100dvh] max-h-[100dvh] sm:h-auto sm:max-h-[88vh] bg-[#0f0c29] text-white border-0 sm:border-2 sm:border-[#3d2f85] backdrop:bg-black/70"
    >
      {ps && (
        <div className="flex flex-col h-full sm:max-h-[88vh]">
          <header className="flex items-start gap-3 px-4 sm:px-6 pt-4 pb-3 border-b-2 border-[#2b2160] bg-[#0f0c29]">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="hk-title text-[11px]" style={{ color }}>{ps.id}</span>
                <span className="text-xs text-[#a49fcf]">{ps.track}</span>
              </div>
              <h3 id="ps-brief-title" className="mt-1.5 text-lg sm:text-xl font-semibold leading-snug">{ps.title}</h3>
            </div>
            <button onClick={onClose} aria-label="Close" className="shrink-0 -mr-1 p-2 text-[#bdb8e0] hover:text-white"><X className="w-5 h-5" /></button>
          </header>
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 pb-6">
            <Block title="Technical core">{ps.core}</Block>
            {ps.example ? (
              <>
                <Block title="Real-world example">{ps.example}</Block>
                <Block title="Problem">{ps.problem}</Block>
                <Block title="What to build">
                  <ol className="list-decimal pl-5 space-y-1.5">{ps.build?.map((b) => <li key={b}>{b}</li>)}</ol>
                </Block>
                <Block title="Project scope">{ps.scope}</Block>
                <Block title="Data">{ps.data}</Block>
                <Block title="How judges test it">{ps.judging}</Block>
                <div className="mt-5 grid sm:grid-cols-2 gap-3">
                  <div className="border-2 border-[#2f7a52] bg-[#0e2a1c] p-3 text-sm leading-relaxed"><b className="text-[#7ee081]">Green flag · </b>{ps.green}</div>
                  <div className="border-2 border-[#7a2f45] bg-[#2a0e18] p-3 text-sm leading-relaxed"><b className="text-[#ff7a8a]">Red flag · </b>{ps.red}</div>
                </div>
              </>
            ) : (
              <p className="mt-5 text-sm text-[#bdb8e0]">The full brief, reference architecture and starter/judge packs for this problem are in the Cybersecurity &amp; Data Privacy Hackathon Playbook, shared with registered teams.</p>
            )}
          </div>
          <footer className="flex gap-3 px-4 sm:px-6 py-3 border-t-2 border-[#2b2160] bg-[#0f0c29] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button onClick={onSelect} aria-pressed={selected} className={`flex-1 inline-flex items-center justify-center gap-2 py-3 text-sm font-semibold ${selected ? 'px-btn' : 'px-ghost'}`}>
              {selected ? <><CheckCircle2 className="w-4 h-4" /> Selected</> : 'Select this problem'}
            </button>
            <Link to={`/register?ps=${encodeURIComponent(ps.id)}`} className="px-btn flex-1 inline-flex items-center justify-center gap-1.5 py-3 text-sm font-semibold">
              Register <ArrowUpRight className="w-4 h-4" />
            </Link>
          </footer>
        </div>
      )}
    </dialog>
  );
};

const ProblemStatements: React.FC<{ selected: string | null; onSelect: (id: string | null) => void }> = ({ selected, onSelect }) => {
  const all = HACKATHON.problemStatements;
  const domains = HACKATHON.tracks.map((t, i) => {
    const problems = all.filter((p) => p.track === t.title);
    return { ...t, problems, color: TRACK_COLORS[i % TRACK_COLORS.length], code: problems[0]?.id.split('-')[0] };
  });
  // The open domain lives in the address (?domain=GAI), so the phone's back button returns to the six boxes and a domain can be shared.
  const [params, setParams] = useSearchParams();
  const domain = domains.find((d) => d.code === params.get('domain')) || null;
  const openDomain = (code?: string) => setParams((prev) => { const n = new URLSearchParams(prev); if (code) n.set('domain', code); else n.delete('domain'); return n; }, { preventScrollReset: true });
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Problem | null>(null);
  const q = query.trim().toLowerCase();
  const list = domain ? domain.problems : q ? all.filter((p) => `${p.id} ${p.title} ${p.core} ${p.problem || ''}`.toLowerCase().includes(q)) : [];
  const selectedPs = all.find((p) => p.id === selected) || null;

  // Opening or closing a domain changes the section's height: bring its top back into view, and tell screen readers where they are.
  const headRef = React.useRef<HTMLHeadingElement>(null);
  const shown = React.useRef<string | undefined>(undefined);
  useEffect(() => {
    if (shown.current === domain?.code) return;
    shown.current = domain?.code;
    setOpen(null);
    document.getElementById('problems')?.scrollIntoView();
    headRef.current?.focus({ preventScroll: true });
  }, [domain?.code]);

  const allDomains = (
    <button onClick={() => openDomain()} className="px-ghost inline-flex min-h-11 items-center gap-2 px-4 text-sm font-semibold">
      <ArrowLeft className="w-4 h-4" /> All domains
    </button>
  );

  return (
    <section id="problems" className="mt-24 sm:mt-28">
      <SectionHeading
        icon={ListChecks}
        lead="Problem"
        accent="Statements"
        sub={`${all.length} official problems across ${HACKATHON.tracks.length} domains. ${domain ? 'Open a problem for the full brief, or select it to register with it.' : 'Choose a domain to see its problems.'}`}
      />

      {domain ? (
        <div className="mb-6 flex flex-col items-start gap-5">
          {allDomains}
          <h3 ref={headRef} tabIndex={-1} className="flex items-center gap-3 text-xl sm:text-2xl font-semibold leading-tight text-white outline-none">
            <domain.icon className="w-7 h-7 shrink-0" style={{ color: domain.color }} />
            <span>{domain.title} <span className={`whitespace-nowrap text-base font-normal ${C.muted}`}>{domain.problems.length} problems</span></span>
          </h3>
        </div>
      ) : (
        <label className="relative block mb-6">
          <span className="sr-only">Search all problem statements</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8f89bf]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search all 60: UPI, flood…"
            className="w-full bg-[#0c0a1f] border-2 border-[#3d2f85] pl-10 pr-3.5 py-3 text-base text-white placeholder:text-[#8f89bf] focus:outline-none focus:border-[#9b6cff]"
          />
        </label>
      )}

      {!domain && !q ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {domains.map((d) => (
            <button key={d.code} onClick={() => openDomain(d.code)} className="px px-hover flex min-h-44 sm:min-h-52 flex-col items-start p-4 sm:p-6 text-left">
              <span className="flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center" style={{ color: d.color, backgroundColor: `${d.color}1a` }}>
                <d.icon className="h-7 w-7 sm:h-8 sm:w-8" />
              </span>
              <span className="mt-4 text-base sm:text-2xl font-semibold leading-snug text-white">{d.title}</span>
              <span className={`mt-auto flex w-full items-center justify-between gap-1 whitespace-nowrap pt-4 text-xs sm:text-sm ${C.muted}`}>{d.problems.length} problems <ChevronRight className="h-5 w-5 shrink-0" style={{ color: d.color }} /></span>
            </button>
          ))}
        </div>
      ) : list.length === 0 ? (
        <p className={`px p-6 text-center text-sm ${C.muted}`}>No problem matches “{query}”. Try an ID like DAM-04 or a word like “hospital”.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {list.map((ps) => {
            const isSel = ps.id === selected;
            const color = trackColor(ps.track);
            return (
              <article key={ps.id} className={`px flex flex-col p-4 sm:p-5 ${isSel ? '' : 'px-hover'}`} style={isSel ? pc('#5ff0e6') : undefined}>
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="hk-title text-[11px]" style={{ color }}>{ps.id}</span>
                  {isSel && <span className="inline-flex items-center gap-1 text-xs text-[#5ff0e6]"><CheckCircle2 className="w-3.5 h-3.5" /> Selected</span>}
                </div>
                {!domain && <span className={`text-xs mb-1 ${C.muted}`}>{ps.track}</span>}
                <h3 className="text-base sm:text-lg font-semibold text-white leading-snug mb-2">{ps.title}</h3>
                <p className="text-xs text-[#a49fcf] mb-2">{ps.core}</p>
                {ps.problem && <p className={`text-sm leading-relaxed line-clamp-3 ${C.muted}`}>{ps.problem}</p>}
                <div className="mt-auto pt-4 grid grid-cols-2 gap-2.5">
                  <button onClick={() => setOpen(ps)} className="px-ghost inline-flex items-center justify-center py-2.5 text-sm font-semibold">
                    Full brief
                  </button>
                  <button
                    onClick={() => onSelect(isSel ? null : ps.id)}
                    aria-pressed={isSel}
                    className={`inline-flex items-center justify-center gap-1.5 py-2.5 text-sm font-semibold ${isSel ? 'px-btn' : 'px-ghost'}`}
                  >
                    {isSel ? <><CheckCircle2 className="w-4 h-4" /> Selected</> : 'Select'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {domain && <div className="mt-7">{allDomains}</div>}

      {/* Selection bar: pinned to the bottom of the screen so it stays reachable while scrolling the cards. */}
      {selectedPs && !open && (
        <div className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 pointer-events-none">
          <div className="pointer-events-auto mx-auto max-w-3xl px flex items-center gap-3 px-3.5 py-2.5" style={{ ...pc('#2f9e98'), backgroundColor: '#0f2430' }}>
            <CheckCircle2 className="w-4 h-4 text-[#5ff0e6] shrink-0" />
            <span className="min-w-0 flex-1 text-sm text-[#ece8ff] truncate">
              <span className="font-semibold text-[#5ff0e6]">{selectedPs.id}</span> · {selectedPs.title}
            </span>
            <button onClick={() => onSelect(null)} aria-label="Clear selection" className={`shrink-0 p-1.5 ${C.muted} hover:text-white`}><X className="w-4 h-4" /></button>
            <Link to={`/register?ps=${encodeURIComponent(selectedPs.id)}`} className="px-btn shrink-0 inline-flex items-center gap-1 px-3.5 py-2 text-sm font-semibold">
              Register <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}

      <ProblemBrief
        ps={open}
        selected={!!open && open.id === selected}
        onClose={() => setOpen(null)}
        onSelect={() => open && onSelect(open.id === selected ? null : open.id)}
      />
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
const NAV = [
  { label: 'Tracks', href: '#tracks' },
  { label: 'Problems', href: '#problems' },
  { label: 'Timeline', href: '#schedule' },
  { label: 'Prizes', href: '#prizes' },
  { label: 'FAQ', href: '#faq' },
];
const HackNav: React.FC = () => {
  const [menu, setMenu] = useState(false);
  return (
  <header className="fixed top-3 inset-x-0 mx-auto w-[94%] max-w-6xl z-50 select-none">
    {/* Solid on phones: blurring what scrolls underneath is slow on cheaper ones. */}
    <nav className="px flex items-center justify-between gap-2 px-3 sm:px-5 py-1.5 !bg-[#0c0a1f] lg:py-2 lg:!bg-[#0c0a1f]/85 lg:backdrop-blur-md" onKeyDown={(e) => e.key === 'Escape' && setMenu(false)}>
      <Link to="/" aria-label="Back to Infinitix home" className="min-h-11 flex items-center gap-2 shrink-0 group">
        <ArrowLeft className="w-4 h-4 text-[#a49fcf] group-hover:text-[#5ff0e6] transition-colors" />
        <InfinitixBadge />
      </Link>
      <div className="hidden lg:flex items-center gap-6 xl:gap-8">
        {NAV.map((l) => (
          <a key={l.href} href={l.href} className="text-sm text-[#d6d1f5] hover:text-[#b57bff] transition-colors">
            {l.label}
          </a>
        ))}
        <Link to="/hackathon/accommodation" className="text-sm text-[#d6d1f5] hover:text-[#b57bff] transition-colors">Accommodation</Link>
      </div>
      <div className="flex shrink-0 items-center gap-2.5">
        <Link to="/register" className="px-ghost inline-flex min-h-10 items-center gap-1.5 px-3.5 text-sm font-semibold" style={pc('#b57bff')}>
          Register <ArrowUpRight className="w-3.5 h-3.5" />
        </Link>
        <button type="button" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-controls="hack-menu" aria-label={menu ? 'Close menu' : 'Open menu'} className="-mr-1.5 flex h-11 w-11 items-center justify-center lg:hidden">
          {menu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
    </nav>
    {menu && (
      <div id="hack-menu" className="px mt-3 grid grid-cols-2 gap-x-2 p-2 lg:hidden" style={{ ...pc('#5b45b8'), backgroundColor: '#0f0c26' }}>
        {NAV.map((l) => <a key={l.href} href={l.href} onClick={() => setMenu(false)} className="hk-px flex min-h-12 items-center px-3 text-base text-[#ece8ff]">{l.label}</a>)}
        <Link to="/hackathon/accommodation" className="hk-px flex min-h-12 items-center px-3 text-base text-[#ece8ff]">Accommodation</Link>
        <Link to="/hackathon/me" className="hk-px col-span-2 flex min-h-12 items-center border-t-2 border-dashed border-[#3d2f85] px-3 text-base text-[#5ff0e6]">My registration &amp; entry pass</Link>
      </div>
    )}
  </header>
  );
};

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
    ...(live && { name: live.name, edition: live.edition, tagline: live.tagline && !/24[- ]hour/i.test(live.tagline) ? live.tagline : HACKATHON.tagline, dateLabel: live.dateLabel, startsAt: live.startsAt, venue: live.venue, contactEmail: live.contactEmail }),
    rules: live?.rules?.length ? live.rules : HACKATHON.rules,
  };

  useEffect(() => {
    fetch('/api/public/settings').then((r) => (r.ok ? r.json() : null)).then((settings) => {
      setLive(settings?.dateLabel === 'January 9–10, 2027'
        ? { ...settings, dateLabel: HACKATHON.dateLabel, startsAt: HACKATHON.startsAt }
        : settings);
    }).catch(() => {});
    // The page is lazy-loaded, so the browser's own #anchor jump fires before the section exists.
    if (window.location.hash) requestAnimationFrame(() => document.querySelector(window.location.hash)?.scrollIntoView());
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
          <motion.div initial={still ? 'visible' : 'hidden'} animate="visible" variants={container}>
            <motion.p variants={item} className="hk-px text-sm sm:text-base font-semibold uppercase tracking-[0.18em] text-[#b57bff] mb-4">
              The Infinitix Club presents
            </motion.p>
            <motion.h1 variants={item} className="hk-title whitespace-nowrap text-[32px] leading-[1.25] sm:text-[40px] sm:leading-[1.2] lg:text-[34px] xl:text-[44px] text-white [text-shadow:4px_4px_0_#3a2477]">
              {H.name}
              {/* one line from sm up; phones are too narrow, so '27 wraps there */}
              <br className="sm:hidden" />
              {/* a margin, not a space: the pixel font draws a space as a full-width cell, leaving a big gap */}
              <span className="text-[#b57bff] sm:ml-[0.2em]">'{String(H.edition).slice(2)}</span>
            </motion.h1>
            <motion.p variants={item} className={`mt-6 text-base sm:text-lg leading-relaxed max-w-xl ${C.muted}`}>
              {H.tagline}
            </motion.p>

            <motion.div variants={item} className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm sm:text-base text-[#ece8ff]">
              {[
                { icon: Calendar, text: H.dateLabel },
                { icon: Clock, text: live?.timeLabel && !/09:00|Reporting 8:00 AM/.test(live.timeLabel) ? live.timeLabel : HACKATHON.timeLabel },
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
            <motion.p variants={item} className="mt-4 text-sm font-semibold text-[#ffcb47]">
              Limited slots · Teams of {live?.teamMin ?? HACKATHON.teamMin}–{live?.teamMax ?? HACKATHON.teamMax} · ₹{(live?.fee ?? HACKATHON.fee).toLocaleString('en-IN')} per {!live || live.feeMode === 'per_team' ? 'team' : 'person'}
            </motion.p>
            <motion.p variants={item} className={`mt-2 text-sm ${C.muted}`}>
              Already registered? <Link to="/hackathon/me" className="text-[#5ff0e6] hover:underline">See your status &amp; entry pass</Link>
              <br />
              Coming from far away? <Link to="/hackathon/accommodation" className="text-[#5ff0e6] hover:underline">Accommodation</Link>
            </motion.p>
          </motion.div>

          <motion.div initial={still ? false : { opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: EASE, delay: 0.2 }}>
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
          <SectionHeading icon={CalendarDays} lead="Two-Day" accent="Timeline" sub={H.dateLabel + ' · All times in IST'} />
          <motion.div {...reveal} className="grid gap-7 lg:grid-cols-2">
            {HACKATHON.schedule.map(({ date, color, slots }, day) => (
              <motion.article key={date} variants={item} className="px p-5 sm:p-7" style={pc(color)}>
                <h3 className="flex items-center justify-between border-b-2 border-dashed border-[#453981] pb-5">
                  <span className="hk-title text-base" style={{ color }}>Day {day + 1}</span>
                  <span className="font-sans text-lg sm:text-xl font-semibold tabular-nums text-white">{date}</span>
                </h3>
                <ol className="mt-6">
                  {slots.map(([time, title, detail], i) => (
                    <li key={time} className="relative grid gap-1 pl-6 pb-6 last:pb-0 sm:grid-cols-[9.5rem_1fr]">
                      {i < slots.length - 1 && <span aria-hidden className="absolute left-1 top-2 h-full w-0.5 bg-[#51428d]" />}
                      <span aria-hidden className="absolute top-1.5 size-2.5 left-0" style={{ background: color }} />
                      <span className="font-bold tabular-nums" style={{ color }}>{time}</span>
                      <div>
                        <h4 className="font-bold text-white">{title}</h4>
                        <p className="mt-1 text-sm leading-relaxed text-[#c9c1ee]">{detail}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </motion.article>
            ))}
          </motion.div>
          <div className="px mt-7 grid gap-5 p-5 sm:p-7 md:grid-cols-2 text-sm leading-relaxed text-[#d6d1f5]" style={pc('#5b45b8')}>
            <div><h3 className="mb-2 text-base font-bold text-[#5ff0e6]">College buses</h3>
              A participant poll will help select 3–4 routes. Approval for buses to wait if the closing programme runs late is pending.
            </div>
            <div><h3 className="mb-2 text-base font-bold text-[#b57bff]">Overnight stay</h3>
              Students travelling 30 km or more can stay in separate hostel accommodation for boys and girls. Dinner and breakfast are included.{' '}
              <Link to="/hackathon/accommodation" className="text-[#5ff0e6] underline whitespace-nowrap">Accommodation details →</Link>
            </div>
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
                <FaqItem key={i} id={`faq-${i}`} q={f.q} a={f.q === 'Is there a registration fee?' ? `Registration costs ₹${(live?.fee ?? H.fee).toLocaleString('en-IN')} per ${!live || live.feeMode === 'per_team' ? 'team' : 'person'}. ${f.a}` : f.a} open={openFaq === i} onToggle={() => setOpenFaq((prev) => (prev === i ? null : i))} />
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
              Grab your team and claim a spot before registrations close. Slots are limited, and beginners are welcome.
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
          <div className="flex flex-wrap justify-center">
            {([['/terms', 'Terms'], ['/privacy', 'Privacy policy'], ['/privacy#cookies', 'Cookies']] as const).map(([to, text]) => (
              <Link key={to} to={to} className="inline-flex min-h-11 items-center px-3 text-sm text-[#a49fcf] underline hover:text-[#5ff0e6] transition-colors">{text}</Link>
            ))}
          </div>
          <p className="text-xs text-[#a49fcf]">&copy; The Infinitix Club - SNIST, All Rights Reserved</p>
        </div>
      </footer>
    </main>
  );
};

export default Hackathon;
