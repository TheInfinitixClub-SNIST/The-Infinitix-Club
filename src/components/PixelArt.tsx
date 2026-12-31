import React from 'react';

/* ============================================================================
   Tiny pixel-art kit for the HACK-INFI page. Every sprite is a list of rows;
   each character is one pixel, looked up in a palette ('.' = transparent).
   Rendered as crisp SVG rects, so it scales to any size without blurring.
   ========================================================================== */

type Pal = Record<string, string>;

export const Sprite: React.FC<{ rows: string[]; pal: Pal; className?: string; style?: React.CSSProperties }> = ({
  rows,
  pal,
  className,
  style,
}) => {
  const w = Math.max(...rows.map((r) => r.length));
  const rects: React.ReactElement[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x];
      let n = 1;
      while (row[x + n] === c) n++;
      if (pal[c]) rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={n} height={1} fill={pal[c]} />);
      x += n;
    }
  });
  return (
    <svg viewBox={`0 0 ${w} ${rows.length}`} className={className} style={style} shapeRendering="crispEdges" aria-hidden="true">
      {rects}
    </svg>
  );
};

const grid = (w: number, h: number, f: (x: number, y: number) => string) =>
  Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => f(x, y)).join(''));

const inDisc = (x: number, y: number, cx: number, cy: number, r: number) => (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r;

/* ---------- sprites ---------- */

const MOON = grid(20, 20, (x, y) => {
  if (!inDisc(x, y, 10, 10, 10)) return '.';
  if (inDisc(x, y, 6, 7, 2) || inDisc(x, y, 13, 13, 2.4) || inDisc(x, y, 14, 5, 1.3) || inDisc(x, y, 7, 15, 1.2)) return 'B';
  return inDisc(x, y, 8, 8, 10) ? 'A' : 'C';
});
const MOON_PAL = { A: '#efeaff', B: '#cdc3f2', C: '#d9d1fb' };

const TREE = (() => {
  const discs: [number, number, number][] = [[12, 9, 8.5], [6, 13, 6], [18, 13, 6], [12, 15, 6]];
  const inside = (x: number, y: number) => discs.some(([cx, cy, r]) => inDisc(x, y, cx, cy, r));
  return grid(24, 30, (x, y) => {
    if (inside(x, y)) {
      const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
      if (edge) return 'c';
      if (y < 13 && (x * 3 + y * 5) % 11 === 0) return 'D';
      return y > 15 ? 'E' : 'C';
    }
    if (x >= 10 && x <= 13 && y >= 19) return x === 10 ? 't' : 'T';
    return '.';
  });
})();
const TREE_PAL = { c: '#4a2290', C: '#8b46d6', E: '#6c35b4', D: '#c592ff', T: '#3a2350', t: '#2a1a3c' };

const CLOUD = [
  '.....cccc.......',
  '...ccCCCCcc.....',
  '..cCCCCCCCCccc..',
  '.cCCCCCCCCCCCCc.',
  'cCCCCCCCCCCCCCCc',
  '.cccccccccccccc.',
];
const CLOUD_PAL = { c: '#2a2158', C: '#382c76' };

const KID = [
  '...HHHH...',
  '..HHHHHH..',
  '..HHHHHH..',
  '...HHHH...',
  '..PPPPPP..',
  '.PPPPPPPP.',
  'PPPPPPPPPP',
  'PPPPQPPPPP',
  'PPPPPPPPPP',
  '.PPPPPPPP.',
];
const LAPTOP = ['.SSSS.', '.SSSS.', 'KKKKKK'];
const BUSH = ['..gggg....', '.gGGGGgg..', 'gGGHGGGGg.', 'gGGGGGGHGg'];
const BUSH_PAL = { g: '#235f2e', G: '#2f7d3b', H: '#57b85a' };

const CAT = [
  '.W...W..........',
  '.WW.WW..........',
  '.WWWWW..........',
  'WkWWkWWWWWWWW...',
  'WWWWWWWWWWWWWW..',
  '.WWWWWWWWWWWWWWW',
  '..ss.....ss...WW',
];
const CAT_PAL = { W: '#f1eefc', k: '#2a2340', s: '#c9c3e6' };

const BUILDING = grid(64, 44, (x, y) => {
  if (y < 4) {
    const inset = 3 - y;
    if (x < inset || x > 63 - inset) return '.';
    return y === 0 ? 'R' : 'r';
  }
  if (y === 43) return 'b';
  if (x >= 28 && x <= 35 && y >= 34) return y === 34 ? 'L' : 'o';
  if (x % 16 === 0 || x === 63) return 'p';
  const wx = (x - 3) % 6;
  const wy = (y - 7) % 7;
  if (y >= 7 && y < 39 && x >= 3 && x <= 60 && wx >= 0 && wx < 3 && wy >= 0 && wy < 4) {
    const lit = (Math.floor(x / 6) * 7 + Math.floor(y / 7) * 3) % 4 !== 0;
    return lit ? (wy === 0 ? 'l' : 'L') : 'd';
  }
  return 'w';
});
const BUILDING_PAL = {
  R: '#4a3f9c', r: '#241e52', w: '#2b2566', p: '#3a3384', b: '#1a1540',
  L: '#ffd36e', l: '#fff0b8', d: '#1b1640', o: '#120e2c',
};

const SUNSET_COLORS = ['#ffe08a', '#ffc46b', '#ff9f6b', '#ff7a8a', '#e05fa8', '#b04fd8'];
const SUNSET_GAPS = new Set([17, 21, 24, 27, 29, 31]);
const SUNSET = grid(64, 32, (x, y) =>
  inDisc(x, y, 32, 32, 30) && !SUNSET_GAPS.has(y) ? String(Math.min(5, Math.floor(y / 6))) : '.',
);
const SUNSET_PAL = Object.fromEntries(SUNSET_COLORS.map((c, i) => [String(i), c]));

/* ---------- placed in a 160×120 pixel grid (the hero scene) ---------- */

const at = (x: number, y: number, w: number): React.CSSProperties => ({
  position: 'absolute',
  left: `${(x / 160) * 100}%`,
  top: `${(y / 120) * 100}%`,
  width: `${(w / 160) * 100}%`,
});

export const HeroScene: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`relative aspect-[4/3] w-full select-none ${className}`} aria-hidden="true">
    <Sprite rows={MOON} pal={MOON_PAL} style={{ ...at(118, 4, 20), filter: 'drop-shadow(0 0 18px rgba(214,200,255,.55))' }} />
    <Sprite rows={CLOUD} pal={CLOUD_PAL} style={at(18, 10, 16)} />
    <Sprite rows={CLOUD} pal={CLOUD_PAL} style={at(96, 30, 16)} />
    {/* building + sign */}
    <Sprite rows={BUILDING} pal={BUILDING_PAL} style={at(48, 44, 64)} />
    <div
      className="hk-title absolute px text-[#ffd36e] text-[9px] sm:text-[11px] leading-none px-2 py-1.5 -translate-x-1/2"
      style={{ left: '50%', top: `${(33 / 120) * 100}%`, ['--pc' as string]: '#6b55c9' }}
    >
      SNIST
    </div>
    {/* ground */}
    <div className="absolute inset-x-0 bottom-0" style={{ top: `${(86 / 120) * 100}%` }}>
      <div className="px-ground" />
      <div className="absolute inset-x-0 top-[48px] bottom-0 bg-[linear-gradient(#1a1433,transparent)]" />
    </div>
    <Sprite rows={TREE} pal={TREE_PAL} style={at(-2, 50, 38)} />
    <Sprite rows={TREE} pal={TREE_PAL} style={at(126, 52, 34)} />
    <Sprite rows={BUSH} pal={BUSH_PAL} style={at(34, 86, 14)} />
    <Sprite rows={BUSH} pal={BUSH_PAL} style={at(112, 88, 12)} />
    {/* two hackers + a glowing laptop */}
    <Sprite rows={KID} pal={{ H: '#1a1530', P: '#7a45d8', Q: '#5ff0e6' }} style={at(64, 90, 12)} />
    <Sprite rows={LAPTOP} pal={{ S: '#8ef0ff', K: '#4a4390' }} style={{ ...at(77, 96, 7), filter: 'drop-shadow(0 0 6px #8ef0ff)' }} />
    <Sprite rows={KID} pal={{ H: '#2a1d10', P: '#3d4aa8', Q: '#ffd36e' }} style={at(85, 90, 12)} />
    {/* fireflies */}
    {[[30, 70], [140, 82], [104, 64], [20, 92]].map(([x, y]) => (
      <span key={`${x}-${y}`} className="absolute w-1 h-1 bg-[#ffe27a] animate-pulse" style={{ left: `${(x / 160) * 100}%`, top: `${(y / 120) * 100}%`, boxShadow: '0 0 6px #ffe27a' }} />
    ))}
  </div>
);

export const PixelTree: React.FC<{ className?: string }> = ({ className }) => <Sprite rows={TREE} pal={TREE_PAL} className={className} />;
export const PixelCloud: React.FC<{ className?: string }> = ({ className }) => <Sprite rows={CLOUD} pal={CLOUD_PAL} className={className} />;
export const PixelCat: React.FC<{ className?: string }> = ({ className }) => <Sprite rows={CAT} pal={CAT_PAL} className={className} />;
export const PixelBush: React.FC<{ className?: string }> = ({ className }) => <Sprite rows={BUSH} pal={BUSH_PAL} className={className} />;
export const PixelSunset: React.FC<{ className?: string }> = ({ className }) => (
  <Sprite rows={SUNSET} pal={SUNSET_PAL} className={className} style={{ filter: 'drop-shadow(0 0 30px rgba(255,122,138,.35))' }} />
);

/* Infinitix symbol on a white pixel chip (same logo file as the homepage
   navbar) — its black arrow vanishes on a dark background otherwise. */
export const InfinitixBadge: React.FC<{ showText?: boolean }> = ({ showText = true }) => (
  <span className="flex items-center gap-2.5">
    <span className="px flex items-center px-2 py-1" style={{ backgroundColor: '#fff', ['--pc' as string]: '#b57bff' }}>
      <img src="/infinitix_logo_1.webp" width={260} height={121} alt="The Infinitix Club" className="h-6 sm:h-7 w-auto" />
    </span>
    {showText && <span className="hk-px hidden sm:inline text-lg font-semibold text-white">Infinitix</span>}
  </span>
);

/* Signpost pointing to SNIST, with a sleeping cat. */
export const Signpost: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`relative w-40 h-48 select-none ${className}`} aria-hidden="true">
    <div className="absolute left-[54px] top-6 bottom-6 w-3 bg-[#4a3470]" />
    <div className="absolute left-6 top-8 px hk-title text-[10px] text-[#ece8ff] px-3 py-2 -rotate-6" style={{ ['--pc' as string]: '#9b6cff' }}>
      SNIST &gt;
    </div>
    <span className="absolute right-6 top-20 text-[#b79bff] text-xs animate-pulse">z</span>
    <span className="absolute right-3 top-14 text-[#b79bff] text-sm animate-pulse [animation-delay:400ms]">Z</span>
    <PixelCat className="absolute right-0 bottom-6 w-16" />
    <div className="absolute inset-x-0 bottom-0 px-ground !h-6 !bg-[length:64px_24px]" />
  </div>
);
