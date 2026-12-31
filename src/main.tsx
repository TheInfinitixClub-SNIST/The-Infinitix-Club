import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import App from './App.tsx';
import { AdminPortal } from './pages/AdminPortal.tsx';
import './index.css';

// Hackathon pages (with the 60 problem briefs + college list) load only when visited, keeping the home page light on phones.
const Hackathon = lazy(() => import('./pages/Hackathon.tsx').then((m) => ({ default: m.Hackathon })));
const Register = lazy(() => import('./pages/Register.tsx').then((m) => ({ default: m.Register })));
const HackDashboard = lazy(() => import('./pages/HackDashboard.tsx').then((m) => ({ default: m.HackDashboard })));
const Accommodation = lazy(() => import('./pages/Accommodation.tsx').then((m) => ({ default: m.Accommodation })));

// Organiser console: its own chunk, so public visitors never download it.
const ClaudeAdmin = lazy(() => import('./pages/claude/ClaudeAdmin.tsx').then((m) => ({ default: m.ClaudeAdmin })));
const ClaudeScanner = lazy(() => import('./pages/claude/ClaudeAdmin.tsx').then((m) => ({ default: m.ClaudeScanner })));

// Netlify copies Google's sign-in parameters onto the page we return to. They're already used; keep them out of the address bar and history.
const url = new URL(window.location.href);
if (url.searchParams.get('iss') === 'https://accounts.google.com') {
  for (const k of ['iss', 'state', 'code', 'scope', 'authuser', 'hd', 'prompt']) url.searchParams.delete(k);
  window.history.replaceState(null, '', url);
}

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <Suspense fallback={<div className="min-h-screen bg-[#0b0d19]" />}>
    <Routes>
      <Route path="/" element={<App />} />
      <Route path="/hackathon" element={<Hackathon />} />
      <Route path="/hackathon/me" element={<HackDashboard />} />
      <Route path="/hackathon/accommodation" element={<Accommodation />} />
      <Route path="/register" element={<Register />} />
      <Route path="/infinite" element={<AdminPortal />} />
      <Route path="/claude" element={<ClaudeAdmin />} />
      <Route path="/claude/scanner" element={<ClaudeScanner />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  </BrowserRouter>
);
