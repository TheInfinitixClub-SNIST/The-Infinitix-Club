// Gate scanner: camera QR scan (BarcodeDetector, falling back to jsQR), backup-code entry, search, colour-coded verdict,
// explicit "Confirm check-in" after the volunteer compares the person with the pass. Works on phones, tablets, laptops.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Flashlight, Search, KeyRound, CheckCircle2, AlertTriangle, XCircle, Loader2, History, RotateCcw, Users, WifiOff } from 'lucide-react';
import { api, useApi, when, signInUrl, PAY_LABEL } from '../../lib/hk.ts';
import { Btn, input, cx } from './ui.tsx';

/** `unsaved`: the server never answered, so nobody knows yet. It must never look like "checked in", and never like "not valid" either. */
type Verdict = { result: 'valid' | 'already' | 'invalid' | 'checked_in' | 'unsaved'; message: string; person?: any; method: string };
const noAnswer = (e: any) => !e.status || e.status >= 500 || e.status === 429;

const tone = {
  valid: { bg: 'bg-emerald-500/15 border-emerald-400', icon: CheckCircle2, text: 'text-emerald-200', title: 'VALID — check the person, then confirm' },
  checked_in: { bg: 'bg-emerald-500/25 border-emerald-300', icon: CheckCircle2, text: 'text-emerald-100', title: 'CHECKED IN' },
  already: { bg: 'bg-amber-400/15 border-amber-300', icon: AlertTriangle, text: 'text-amber-100', title: 'ALREADY CHECKED IN' },
  unsaved: { bg: 'bg-amber-400/20 border-amber-300', icon: WifiOff, text: 'text-amber-100', title: 'NOT SAVED YET — try again' },
  invalid: { bg: 'bg-rose-500/15 border-rose-400', icon: XCircle, text: 'text-rose-100', title: 'NOT VALID — do not admit' },
};

function useCamera(onCode: (text: string) => void, paused: boolean) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState(() => localStorage.getItem('hk_cam') || '');
  const [error, setError] = useState('');
  const [torch, setTorch] = useState<boolean | null>(null);
  const cb = useRef(onCode);
  cb.current = onCode;

  const stop = useCallback(() => {
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
    setTorch(null);
  }, [stream]);

  const start = useCallback(async (id = deviceId) => {
    setError('');
    stream?.getTracks().forEach((t) => t.stop());
    if (!navigator.mediaDevices?.getUserMedia) return setError('This browser cannot open the camera. Use Chrome or Safari, or type the backup code.');
    try {
      let s = await navigator.mediaDevices.getUserMedia({
        video: id ? { deviceId: { exact: id } } : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
        audio: false,
      });
      // A laptop's linked phone (iPhone Continuity Camera, Desk View) is the backup camera: list it last and
      // don't open it by default when the laptop has its own camera. Labels are only readable after permission.
      const isPhone = (label: string) => /iphone|ipad|continuity|desk view|android|phone/i.test(label);
      const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput')
        .sort((a, b) => Number(isPhone(a.label)) - Number(isPhone(b.label)));
      const own = all.find((d) => !isPhone(d.label));
      if (!id && own && isPhone(s.getVideoTracks()[0]?.label || '')) {
        s.getTracks().forEach((t) => t.stop());
        s = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: own.deviceId } }, audio: false });
      }
      // The phone was locked, or another app took the camera: show "Start camera" again instead of a frozen picture.
      s.getVideoTracks()[0].addEventListener('ended', () => { setStream(null); setError('The camera stopped. Tap Start camera.'); });
      setStream(s);
      setDevices(all);
      const caps: any = s.getVideoTracks()[0].getCapabilities?.() || {};
      setTorch(caps.torch ? false : null);
    } catch (e: any) {
      setError(e.name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access in the browser settings, then tap Start camera.' : e.name === 'NotFoundError' ? 'No camera found on this device. Type the backup code instead.'
        : e.name === 'NotReadableError' ? 'Another app is using the camera. Close it (WhatsApp, Camera, a video call), then tap Start camera.'
        : e.name === 'OverconstrainedError' ? 'That camera is not available any more. Tap Start camera again.' : `Camera error: ${e.message}. Type the backup code instead.`);
      if (e.name === 'OverconstrainedError') { setDeviceId(''); localStorage.removeItem('hk_cam'); } // a remembered camera that is gone
    }
  }, [deviceId, stream]);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch(() => {});
    }
  }, [stream]);
  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  // Decode loop.
  useEffect(() => {
    if (!stream || paused) return;
    let alive = true;
    const BD = (window as any).BarcodeDetector;
    const detector = BD ? new BD({ formats: ['qr_code'] }) : null;
    let jsqr: any = null;
    const canvas = document.createElement('canvas');
    const tick = async () => {
      if (!alive) return;
      const v = videoRef.current;
      if (v && v.readyState >= 2) {
        try {
          if (detector) {
            const codes = await detector.detect(v);
            if (codes[0]?.rawValue) cb.current(codes[0].rawValue);
          } else {
            jsqr ||= (await import('jsqr')).default;
            const w = 640, h = Math.round((v.videoHeight / v.videoWidth) * 640) || 480;
            canvas.width = w; canvas.height = h;
            const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
            ctx.drawImage(v, 0, 0, w, h);
            const img = ctx.getImageData(0, 0, w, h);
            const r = jsqr(img.data, w, h, { inversionAttempts: 'dontInvert' });
            if (r?.data) cb.current(r.data);
          }
        } catch { /* a bad frame: keep going */ }
      }
      setTimeout(tick, 180);
    };
    tick();
    return () => { alive = false; };
  }, [stream, paused]);

  const toggleTorch = async () => {
    const t = stream?.getVideoTracks()[0];
    if (!t || torch === null) return;
    try { await t.applyConstraints({ advanced: [{ torch: !torch } as any] }); setTorch(!torch); } catch { setTorch(null); }
  };
  const choose = (id: string) => { setDeviceId(id); localStorage.setItem('hk_cam', id); start(id); };
  return { videoRef, stream, start, stop, devices, deviceId, choose, error, torch, toggleTorch };
}

const PersonCard: React.FC<{ v: Verdict }> = ({ v }) => {
  const p = v.person;
  const t = tone[v.result];
  const Icon = t.icon;
  return (
    <div className={cx('rounded-2xl border-2 p-5', t.bg)} role="status" aria-live="assertive">
      <div className={cx('flex items-center gap-2 text-lg font-bold tracking-wide', t.text)}><Icon className="h-6 w-6" /> {t.title}</div>
      <p className={cx('mt-1 text-sm', t.text)}>{v.message}</p>
      {p && (
        <div className="mt-4 flex gap-4">
          {p.picture
            ? <img src={p.picture} alt="" referrerPolicy="no-referrer" className="h-20 w-20 shrink-0 rounded-xl object-cover" />
            : <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-white/10 text-2xl font-bold text-white">{p.name?.split(' ').map((x: string) => x[0]).slice(0, 2).join('')}</div>}
          <div className="min-w-0 text-sm">
            <div className="text-xl font-semibold text-white">{p.name}</div>
            <div className="text-slate-300">{p.college}</div>
            <div className="mt-1 text-slate-300">Team <b className="text-white">{p.team_name || '—'}</b> · <span className="font-mono">{p.ref}</span>{p.position === 0 && ' · Leader'}</div>
            <div className="mt-1 text-xs text-slate-400">Payment {PAY_LABEL[p.payment_status]} · Pass {p.pass_status}{p.checked_in_at && <> · In at {when(p.checked_in_at)} ({p.checked_in_gate}, {p.checked_in_by})</>}</div>
          </div>
        </div>
      )}
      {v.result === 'valid' && <p className="mt-3 text-xs text-emerald-200/80">A valid QR is not proof of identity — match the name with their college ID before confirming.</p>}
    </div>
  );
};

export const Scanner: React.FC<{ demo: string; standalone?: boolean }> = ({ demo, standalone }) => {
  const [problem, setProblem] = useState<{ text: string; q: string; signIn: boolean } | null>(null);
  const [gate, setGate] = useState(() => localStorage.getItem('hk_gate') || 'Main gate');
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Verdict[] | null>(null);
  const [history, setHistory] = useState<{ at: string; name: string; result: string }[]>(() => JSON.parse(sessionStorage.getItem('hk_scan_hist') || '[]'));
  const last = useRef({ text: '', at: 0 });
  const stats = useApi(`/admin/attendance?demo=${demo}`, []);
  useEffect(() => { const t = setInterval(stats.reload, 20000); return () => clearInterval(t); }, [stats.reload]);
  useEffect(() => localStorage.setItem('hk_gate', gate), [gate]);

  const record = (name: string, result: string) => {
    const h = [{ at: new Date().toISOString(), name, result }, ...history].slice(0, 30);
    setHistory(h);
    sessionStorage.setItem('hk_scan_hist', JSON.stringify(h));
  };

  const lookup = useCallback(async (q: string) => {
    setBusy(true);
    setMatches(null);
    try {
      const out = await api(`/admin/gate/lookup?demo=${demo}&q=${encodeURIComponent(q)}`);
      if (out.method === 'search') setMatches(out.matches.map((m: any) => ({ ...m, method: 'search' })));
      else {
        setVerdict(out);
        record(out.person?.name || 'Unknown pass', out.result);
        if (navigator.vibrate) navigator.vibrate(out.result === 'valid' ? 80 : [60, 60, 60]);
      }
      setProblem(null);
    } catch (e: any) {
      last.current = { text: '', at: 0 }; // the same pass may be scanned again straight away
      setProblem({ text: e.status === 401 ? 'You have been signed out.' : noAnswer(e) ? 'No answer from the server. This pass was NOT checked.' : e.message, q: e.status === 401 ? '' : q, signIn: e.status === 401 });
      if (navigator.vibrate) navigator.vibrate([60, 60, 60]);
    } finally {
      setBusy(false);
    }
  }, [demo, history]); // eslint-disable-line react-hooks/exhaustive-deps

  const onCode = useCallback((text: string) => {
    const now = Date.now();
    if (text === last.current.text && now - last.current.at < 4000) return;
    last.current = { text, at: now };
    if (!text.startsWith('HKPASS:')) { setVerdict({ result: 'invalid', message: "This QR isn't a HACK-INFI entry pass (it may be a payment QR).", method: 'qr' }); return; }
    lookup(text);
  }, [lookup]);

  const cam = useCamera(onCode, !!verdict || busy);

  const confirm = async () => {
    if (!verdict?.person) return;
    setBusy(true);
    try {
      // Safe to repeat: one pass has one check-in, whoever asks and however often.
      await api('/admin/gate/checkin', { method: 'POST', retry: true, signal: AbortSignal.timeout?.(20_000), body: { passId: verdict.person.pass_id, gate, method: verdict.method } });
      setVerdict({ ...verdict, result: 'checked_in', message: `Welcome in, ${verdict.person.name.split(' ')[0]}!` });
      record(verdict.person.name, 'checked_in');
      stats.reload();
      setTimeout(() => setVerdict((v) => (v?.result === 'checked_in' ? null : v)), 1800);
    } catch (e: any) {
      if (noAnswer(e) || e.status === 401) {
        setVerdict({ ...verdict, result: 'unsaved', message: e.status === 401 ? 'You have been signed out. Sign in again, then scan this pass once more.' : 'The pass is valid, but the check-in did not reach the server. Stay on this screen and press Try again. No internet? Write the name on paper and check them in later.' });
        record(verdict.person.name, 'unsaved');
      } else setVerdict({ ...verdict, result: e.data?.result === 'already' ? 'already' : 'invalid', message: e.message, person: e.data?.person || verdict.person }); // a second gate got there first: show which one
    } finally {
      setBusy(false);
    }
  };
  const reset = () => { setVerdict(null); setCode(''); setMatches(null); last.current = { text: '', at: 0 }; };

  return (
    <div className={cx('mx-auto grid max-w-6xl gap-5 lg:grid-cols-[1.1fr_1fr]', standalone && 'p-3 sm:p-6')}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-white/10 p-0.5" role="group" aria-label="Your gate">
            {['Gate 1', 'Gate 2'].map((g) => <button key={g} type="button" aria-pressed={gate === g} onClick={() => setGate(g)} className={cx('min-h-10 rounded-md px-3 text-sm', gate === g ? 'bg-cyan-300 font-semibold text-[#04212a]' : 'text-slate-300')}>{g}</button>)}
          </div>
          <input className={cx(input, '!w-32 py-1.5')} value={gate} maxLength={40} onChange={(e) => setGate(e.target.value)} aria-label="Gate name" />
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs text-slate-300"><Users className="h-3.5 w-3.5 text-cyan-300" /> {stats.data ? `${stats.data.checkedIn} / ${stats.data.total} in` : '…'}</span>
        </div>
        <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-white/10 bg-black">
          <video ref={cam.videoRef} playsInline muted className={cx('h-full w-full object-cover', !cam.stream && 'hidden')} />
          {cam.stream && !verdict && <div className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-cyan-300/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />}
          {!cam.stream && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <Camera className="h-10 w-10 text-slate-500" />
              {cam.error ? <p className="text-sm text-rose-200">{cam.error}</p> : <p className="text-sm text-slate-400">Point the camera at the entry pass QR.</p>}
              <Btn variant="primary" onClick={() => cam.start()}>Start camera</Btn>
            </div>
          )}
          {busy && <div className="absolute inset-0 flex items-center justify-center bg-black/40"><Loader2 className="h-8 w-8 animate-spin text-white" /></div>}
        </div>
        {cam.stream && (
          <div className="flex flex-wrap items-center gap-2">
            {cam.devices.length > 1 && (
              <select className={cx(input, 'w-auto py-1.5')} value={cam.deviceId} onChange={(e) => cam.choose(e.target.value)} aria-label="Camera">
                <option value="">Auto (phone: rear · laptop: built-in)</option>
                {cam.devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}
              </select>
            )}
            {cam.torch !== null && <Btn size="sm" onClick={cam.toggleTorch}><Flashlight className="h-4 w-4" /> {cam.torch ? 'Torch off' : 'Torch on'}</Btn>}
            <Btn size="sm" variant="subtle" onClick={cam.stop}><CameraOff className="h-4 w-4" /> Stop</Btn>
          </div>
        )}
      </div>

      <div className="space-y-4">
        {problem && !verdict && (
          <div className="rounded-2xl border-2 border-amber-300 bg-amber-400/15 p-4 text-amber-100" role="alert">
            <p className="flex items-start gap-2 font-semibold"><WifiOff className="mt-0.5 h-5 w-5 shrink-0" /> {problem.text}</p>
            <div className="mt-3 flex gap-2">
              {problem.signIn ? <a className="inline-flex min-h-11 items-center rounded-lg bg-white px-4 text-sm font-semibold text-slate-900" href={signInUrl('/claude/scanner')}>Sign in again</a>
                : <Btn variant="primary" busy={busy} onClick={() => lookup(problem.q)}>Try again</Btn>}
              <Btn onClick={() => setProblem(null)}>Close</Btn>
            </div>
          </div>
        )}
        {verdict ? (
          <>
            <PersonCard v={verdict} />
            <div className="grid grid-cols-2 gap-2">
              {['valid', 'unsaved'].includes(verdict.result) && <Btn variant="success" className="col-span-2 py-3 text-base" busy={busy} onClick={confirm}><CheckCircle2 className="h-5 w-5" /> {busy ? 'Saving…' : verdict.result === 'unsaved' ? 'Try again' : 'Confirm check-in'}</Btn>}
              <Btn className="col-span-2 py-2.5" onClick={reset}><RotateCcw className="h-4 w-4" /> Scan next</Btn>
            </div>
          </>
        ) : (
          <>
            <form className="rounded-xl border border-white/[0.08] bg-[#11142a] p-4" onSubmit={(e) => { e.preventDefault(); if (code.trim()) lookup(code); }}>
              <label htmlFor="code" className="mb-2 flex items-center gap-2 text-sm font-medium text-white"><KeyRound className="h-4 w-4 text-cyan-300" /> Backup code</label>
              <div className="flex gap-2">
                <input id="code" className={cx(input, 'font-mono text-lg uppercase tracking-[0.3em]')} maxLength={9} placeholder="K7M9X2P4" autoComplete="off" autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
                <Btn variant="primary" disabled={code.replace(/\s/g, '').length < 8}>Verify</Btn>
              </div>
            </form>
            <form className="rounded-xl border border-white/[0.08] bg-[#11142a] p-4" onSubmit={(e) => { e.preventDefault(); if (query.trim().length >= 3) lookup(query); }}>
              <label htmlFor="who" className="mb-2 flex items-center gap-2 text-sm font-medium text-white"><Search className="h-4 w-4 text-cyan-300" /> Find by name, phone, team or ID</label>
              <div className="flex gap-2">
                <input id="who" className={input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="At least 3 characters" />
                <Btn disabled={query.trim().length < 3}>Search</Btn>
              </div>
              {matches && (
                <ul className="mt-3 divide-y divide-white/[0.06]">
                  {matches.length === 0 && <li className="py-2 text-xs text-slate-500">No match.</li>}
                  {matches.map((m) => (
                    <li key={m.person.pass_id}>
                      <button className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm hover:bg-white/[0.03]" onClick={() => { setVerdict(m); setMatches(null); }}>
                        <span><span className="text-white">{m.person.name}</span> <span className="text-xs text-slate-500">{m.person.team_name} · {m.person.ref}</span></span>
                        <span className={cx('text-xs', m.result === 'valid' ? 'text-emerald-300' : m.result === 'already' ? 'text-amber-300' : 'text-rose-300')}>{m.result}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </form>
          </>
        )}
        <div className="rounded-xl border border-white/[0.08] bg-[#11142a] p-4">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-medium text-white"><History className="h-4 w-4 text-slate-400" /> This device's scans</h3>
          {history.length === 0 ? <p className="text-xs text-slate-500">Nothing scanned yet.</p> : (
            <ul className="max-h-48 space-y-1 overflow-y-auto text-xs">
              {history.map((h, i) => <li key={i} className="flex justify-between gap-2"><span className="text-slate-300">{h.name}</span><span className={h.result === 'checked_in' || h.result === 'valid' ? 'text-emerald-300' : ['already', 'unsaved'].includes(h.result) ? 'text-amber-300' : 'text-rose-300'}>{h.result.replace('_', ' ')} · {when(h.at)}</span></li>)}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
