import React from 'react';
import { motion } from 'motion/react';

/* ============================================================================
   "Moments" — a gallery of real Infinitix events.
   Photos are served straight from the club's Google Drive (same approach the
   team photos use), so nothing needs to be downloaded or bundled. To add or
   change a photo: share it "Anyone with the link" in Drive and drop its file
   ID here.
   ========================================================================== */
const driveImg = (id: string) => `https://drive.google.com/thumbnail?id=${id}&sz=w1600`;

interface Moment {
  id: string; // Google Drive file ID
  title: string;
  tag: string;
  date: string;
  accent?: 'cyan' | 'purple';
  featured?: boolean;
}

const MOMENTS: Moment[] = [
  { id: '18aFgklhKJJnZt7wjmGBpDarX4UMiiF0i', title: 'Hack-The-Matrix', tag: 'Hackathon', date: 'December 2026', accent: 'cyan', featured: true },
  { id: '1I-YnZP-JT2pPopMPr9AeGTK_t5AnZnVL', title: 'Industrial Visit — ITC Kohenur', tag: 'Industry', date: 'August 2026', accent: 'purple' },
  { id: '1gORX0hXjHpAIrmRYLw7cW7M9BYPHcjej', title: 'Pandas Workshop', tag: 'Workshop', date: 'September 2026', accent: 'cyan' },
  { id: '1_pg0X85XQsf7JlUlG0cbnbT1BJZxdheD', title: 'Python Bootcamp', tag: 'Workshop', date: 'July 2026', accent: 'purple' },
  { id: '1gXN6Cl-ICS8mzTqQb0Pcbyg2id9cS1fM', title: 'Project Expo', tag: 'Showcase', date: 'June 2025', accent: 'cyan' },
  { id: '1r7UKuB30lpw9Tev11iCwMMiHh8sm00h9', title: 'Club Fun Session', tag: 'Community', date: 'October 2026', accent: 'purple' },
];

const container = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
};
const item = {
  hidden: { opacity: 0, y: 24 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] } },
};

const MomentCard: React.FC<{ moment: Moment }> = ({ moment }) => {
  const isCyan = moment.accent === 'cyan';
  return (
    <motion.div
      variants={item}
      className={`group relative overflow-hidden rounded-2xl border border-white/10 bg-slate-900/60 ${
        moment.featured ? 'sm:col-span-2 sm:row-span-2' : ''
      } ${isCyan ? 'hover:border-cyan-400/40' : 'hover:border-purple-400/40'} transition-colors duration-500`}
    >
      <div className={`${moment.featured ? 'aspect-[16/10] sm:h-full' : 'aspect-[4/3]'} w-full`}>
        <img
          src={driveImg(moment.id)}
          alt={`${moment.title} — The Infinitix Club`}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
        />
      </div>
      {/* cinematic gradient so captions stay readable over any photo */}
      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/15 to-transparent pointer-events-none" />
      <div className="absolute top-3 left-3">
        <span
          className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border backdrop-blur-sm ${
            isCyan ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/30' : 'bg-purple-500/15 text-purple-200 border-purple-400/30'
          }`}
        >
          {moment.tag}
        </span>
      </div>
      <div className="absolute bottom-0 inset-x-0 p-4 sm:p-5">
        <h3 className={`font-bold text-white tracking-tight ${moment.featured ? 'text-xl sm:text-2xl' : 'text-base'}`}>
          {moment.title}
        </h3>
        <p className="text-xs text-slate-300 mt-0.5">{moment.date}</p>
      </div>
    </motion.div>
  );
};

export const EventGallery: React.FC = () => {
  return (
    <section id="moments" className="relative w-full max-w-7xl mx-auto my-16 sm:my-24 px-4 sm:px-6 lg:px-8">
      <div className="text-center max-w-3xl mx-auto mb-10 sm:mb-14">
        <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight">
          Moments from our{' '}
          <span className="bg-gradient-to-r from-[#00f2fe] via-cyan-300 to-[#8a2be2] bg-clip-text text-transparent">
            Journey
          </span>
        </h2>
        <p className="mt-4 text-sm sm:text-base text-slate-400 leading-relaxed">
          Hackathons, workshops, industry visits, and the fun in between — a look at life at The Infinitix Club.
        </p>
      </div>

      <motion.div
        variants={container}
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, amount: 0.15 }}
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 auto-rows-[1fr]"
      >
        {MOMENTS.map((m) => (
          <MomentCard key={m.id} moment={m} />
        ))}
      </motion.div>
    </section>
  );
};
