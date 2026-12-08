import React from 'react';
import { motion } from 'motion/react';
import {
  Code2,
  Table2,
  GitBranch,
  Linkedin,
  FolderGit2,
  Briefcase,
  Users2,
  Sparkles,
  Hammer,
  Boxes,
  GraduationCap,
  BadgeCheck,
} from 'lucide-react';

/* Content below is drawn from the club's own SOP (AY 2026–27) and Annual
   Report — real objectives and value proposition, not placeholder copy. */

const FOCUS = [
  { icon: Code2, text: 'Python programming fundamentals' },
  { icon: Table2, text: 'Pandas & hands-on data analysis' },
  { icon: GitBranch, text: 'Git & GitHub workflows' },
  { icon: Linkedin, text: 'LinkedIn & professional branding' },
  { icon: FolderGit2, text: 'Project-based learning' },
  { icon: Briefcase, text: 'Internship, hackathon & placement prep' },
  { icon: Users2, text: 'Teamwork, leadership & innovation' },
];

const VALUE = [
  { icon: Hammer, text: 'Hands-on learning experience' },
  { icon: Sparkles, text: 'Real-world project exposure' },
  { icon: Boxes, text: 'Industry-relevant tools & technologies' },
  { icon: GraduationCap, text: 'Mentorship from seniors' },
  { icon: BadgeCheck, text: 'Portfolio & GitHub development' },
];

const container = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.08 } },
};
const item = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.55, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] } },
};

interface PanelProps {
  title: string;
  accent: 'cyan' | 'purple';
  items: { icon: React.ComponentType<{ className?: string }>; text: string }[];
}

const Panel: React.FC<PanelProps> = ({ title, accent, items }) => {
  const isCyan = accent === 'cyan';
  return (
    <motion.div
      variants={item}
      className={`relative rounded-2xl bg-white/[0.03] backdrop-blur-md border border-white/10 p-6 sm:p-7 transition-colors duration-300 ${
        isCyan ? 'hover:border-cyan-400/40' : 'hover:border-purple-400/40'
      }`}
    >
      <h3 className="text-lg font-bold text-white tracking-tight mb-5">{title}</h3>
      <ul className="space-y-3.5">
        {items.map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-center gap-3">
            <span
              className={`shrink-0 w-9 h-9 rounded-lg flex items-center justify-center border ${
                isCyan
                  ? 'bg-cyan-500/10 text-cyan-300 border-cyan-400/25'
                  : 'bg-purple-500/10 text-purple-300 border-purple-400/25'
              }`}
            >
              <Icon className="w-4 h-4" />
            </span>
            <span className="text-sm text-slate-200 leading-snug">{text}</span>
          </li>
        ))}
      </ul>
    </motion.div>
  );
};

export const AboutClub: React.FC = () => {
  return (
    <section id="about" className="relative w-full max-w-7xl mx-auto my-16 sm:my-24 px-4 sm:px-6 lg:px-8">
      <motion.div
        variants={container}
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, amount: 0.15 }}
      >
        <motion.div variants={item} className="max-w-3xl mb-10 sm:mb-12">
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight">
            About{' '}
            <span className="bg-gradient-to-r from-[#00f2fe] via-cyan-300 to-[#8a2be2] bg-clip-text text-transparent">
              The Infinitix Club
            </span>
          </h2>
          <p className="mt-4 text-sm sm:text-base text-slate-300 leading-relaxed">
            The Infinitix Club (TIC) is the official{' '}
            <span className="text-white font-semibold">CSE &ndash; Data Science student community</span> at Sreenidhi
            Institute of Science and Technology. We build a community of skilled, industry-ready students through
            practical learning, mentorship, innovation and collaboration &mdash;{' '}
            <span className="text-cyan-300 font-medium italic">igniting insights from data</span>.
          </p>
          <p className="mt-3 text-sm sm:text-base text-slate-400 leading-relaxed">
            Spanning the Data Science, CSE, ECE and IT branches, Infinitix brings together a working body and a growing
            base of student members &mdash; our <span className="text-white font-medium">Groots</span> &mdash; across all years.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
          <Panel title="What we focus on" accent="cyan" items={FOCUS} />
          <Panel title="What you get" accent="purple" items={VALUE} />
        </div>
      </motion.div>
    </section>
  );
};
