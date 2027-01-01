import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { ErrorBoundary, NotFound, OfflineBar } from './components/Fallback.tsx';
import { reportError } from './lib/hk.ts';
import './index.css';

// Every page is its own download: a student opening /register on mobile data shouldn't fetch the club site and admin panel.
const App = lazy(() => import('./App.tsx'));
const AdminPortal = lazy(() => import('./pages/AdminPortal.tsx').then((m) => ({ default: m.AdminPortal })));
// Hackathon pages (with the 60 problem briefs + college list) load only when visited, keeping the home page light on phones.
const Hackathon = lazy(() => import('./pages/Hackathon.tsx').then((m) => ({ default: m.Hackathon })));
const Register = lazy(() => import('./pages/Register.tsx').then((m) => ({ default: m.Register })));
const HackDashboard = lazy(() => import('./pages/HackDashboard.tsx').then((m) => ({ default: m.HackDashboard })));
const Accommodation = lazy(() => import('./pages/Accommodation.tsx').then((m) => ({ default: m.Accommodation })));
const Privacy = lazy(() => import('./pages/Privacy.tsx').then((m) => ({ default: m.Privacy })));
const Terms = lazy(() => import('./pages/Terms.tsx').then((m) => ({ default: m.Terms })));

// Organiser console: its own chunk, so public visitors never download it.
const ClaudeAdmin = lazy(() => import('./pages/claude/ClaudeAdmin.tsx').then((m) => ({ default: m.ClaudeAdmin })));
const ClaudeScanner = lazy(() => import('./pages/claude/ClaudeAdmin.tsx').then((m) => ({ default: m.ClaudeScanner })));

// A tab left open while we publish asks for page files that no longer exist: reload once to get the new ones.
window.addEventListener('vite:preloadError', () => {
  const last = Number(sessionStorage.getItem('hk-reload') || 0);
  if (Date.now() - last < 30_000) return; // still failing after a reload: it's the connection, so don't loop
  sessionStorage.setItem('hk-reload', String(Date.now()));
  window.location.reload();
});

// Netlify copies Google's sign-in parameters onto the page we return to. They're already used; keep them out of the address bar and history.
const url = new URL(window.location.href);
if (url.searchParams.get('iss') === 'https://accounts.google.com') {
  for (const k of ['iss', 'state', 'code', 'scope', 'authuser', 'hd', 'prompt']) url.searchParams.delete(k);
  window.history.replaceState(null, '', url);
}

// Errors outside React (a button's code, a promise). Browser extensions and lost connections are not ours to fix.
window.addEventListener('error', (e) => { if (e.filename?.startsWith(location.origin)) reportError(e.message, e.error?.stack); });
window.addEventListener('unhandledrejection', (e) => { if (e.reason instanceof Error && !('status' in e.reason) && !/fetch|network|abort|dynamically imported/i.test(e.reason.message)) reportError(e.reason.message, e.reason.stack); });

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <OfflineBar />
    <ErrorBoundary>
    <Suspense fallback={<div className="min-h-screen bg-[#0b0d19]" />}>
    <Routes>
      <Route path="/" element={<App />} />
      <Route path="/hackathon" element={<Hackathon />} />
      <Route path="/hackathon/me" element={<HackDashboard />} />
      <Route path="/hackathon/accommodation" element={<Accommodation />} />
      <Route path="/register" element={<Register />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/infinite"element={<AdminPortal />} />
      <Route path="/claude" element={<ClaudeAdmin />} />
      <Route path="/claude/scanner" element={<ClaudeScanner />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
    </Suspense>
    </ErrorBoundary>
  </BrowserRouter>
);
