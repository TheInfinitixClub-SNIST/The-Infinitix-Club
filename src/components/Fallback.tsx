// What people see when something isn't there or goes wrong: a missing page, a crashed page, no internet, maintenance.
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { WifiOff, Wrench } from 'lucide-react';
import { EVENT } from '../data/event.ts';
import { reportError, useSettings } from '../lib/hk.ts';

const Screen: React.FC<{ big: string; title: string; text: React.ReactNode; children: React.ReactNode }> = ({ big, title, text, children }) => (
  <main className="hk px-stars flex min-h-[100svh] items-center justify-center px-4 py-10 text-white">
    <div className="px w-full max-w-md p-6 text-center sm:p-8">
      <p className="hk-title text-3xl text-[#b57bff] [text-shadow:3px_3px_0_#3a2477] sm:text-4xl" aria-hidden>{big}</p>
      <h1 className="hk-px mt-6 text-2xl">{title}</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-[#bdb8e0]">{text}</p>
      <div className="mt-7 flex flex-col gap-3">{children}</div>
    </div>
  </main>
);
const solid = 'px-btn inline-flex min-h-11 items-center justify-center px-6 py-3 font-semibold';
const quiet = 'px-ghost inline-flex min-h-11 items-center justify-center px-6 py-3 text-sm font-semibold';

export const NotFound: React.FC = () => {
  useEffect(() => { document.title = 'Page not found — The Infinitix Club'; }, []);
  return (
    <Screen big="404" title="This page doesn't exist" text="The link may be old or mistyped.">
      <Link to="/hackathon" className={solid}>Go to {EVENT.name}</Link>
      <Link to="/hackathon/me" className={quiet}>My registration &amp; entry pass</Link>
      <Link to="/" className={quiet}>The Infinitix Club home</Link>
    </Screen>
  );
};

/** One broken page must not leave an empty screen. The error is reported, and nothing the student saved is affected. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { broken: boolean }> {
  declare props: { children: React.ReactNode };
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  componentDidCatch(e: Error) { reportError(`Page crashed: ${e.message}`, e.stack); }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <Screen big="OOPS" title="This page didn't load properly" text={<>Everything you already saved is safe. Reload the page. If it keeps happening, write to <a href={`mailto:${EVENT.contactEmail}`} className="break-all text-[#5ff0e6] underline">{EVENT.contactEmail}</a>.</>}>
        <button onClick={() => window.location.reload()} className={solid}>Reload the page</button>
        <a href="/hackathon" className={quiet}>Go to {EVENT.name}</a>
      </Screen>
    );
  }
}

export const OfflineBar: React.FC = () => {
  const [off, setOff] = useState(() => navigator.onLine === false);
  useEffect(() => {
    const now = () => setOff(!navigator.onLine);
    window.addEventListener('online', now);
    window.addEventListener('offline', now);
    return () => { window.removeEventListener('online', now); window.removeEventListener('offline', now); };
  }, []);
  if (!off) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-2 bg-[#ffcb47] px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-center text-sm font-semibold text-[#1a1433]">
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden /> You're offline. We'll carry on when your internet is back.
    </div>
  );
};

/** Shown on every registration page while organisers have maintenance switched on. Passes and details can still be opened. */
export const MaintenanceBar: React.FC = () => {
  const text = useSettings().data?.maintenance;
  if (!text) return null;
  return (
    <div role="status" className="mx-auto mt-4 flex max-w-5xl gap-2.5 border-2 border-[#ffcb47]/60 bg-[#ffcb47]/10 px-4 py-3 text-sm text-[#ffe7a8] max-sm:mx-3">
      <Wrench className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> <p>{text} You can still open your details and entry pass.</p>
    </div>
  );
};
