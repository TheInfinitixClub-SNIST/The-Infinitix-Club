import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import App from './App.tsx';
import { AdminPortal } from './pages/AdminPortal.tsx';
import { Hackathon } from './pages/Hackathon.tsx';
import { Register } from './pages/Register.tsx';
import { HackDashboard } from './pages/HackDashboard.tsx';
import './index.css';

// Organiser console: its own chunk, so public visitors never download it.
const ClaudeAdmin = lazy(() => import('./pages/claude/ClaudeAdmin.tsx').then((m) => ({ default: m.ClaudeAdmin })));
const ClaudeScanner = lazy(() => import('./pages/claude/ClaudeAdmin.tsx').then((m) => ({ default: m.ClaudeScanner })));

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <Suspense fallback={<div className="min-h-screen bg-[#0b0d19]" />}>
    <Routes>
      <Route path="/" element={<App />} />
      <Route path="/hackathon" element={<Hackathon />} />
      <Route path="/hackathon/me" element={<HackDashboard />} />
      <Route path="/register" element={<Register />} />
      <Route path="/infinite" element={<AdminPortal />} />
      <Route path="/claude" element={<ClaudeAdmin />} />
      <Route path="/claude/scanner" element={<ClaudeScanner />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  </BrowserRouter>
);
