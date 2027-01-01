import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

// WhatsApp, Instagram and Google read a page's HTML without running it, so every shared link used to show only the club's
// name. These pages get a copy of index.html with their own title, text and picture (served by public/_redirects).
const SITE = 'https://theinfinitixclub.netlify.app';
const SHARE = [
  { file: 'hackathon', url: '/hackathon', title: "HACK-INFI '27 · January 19–20 at SNIST, Hyderabad", text: 'Two days to build a working prototype with your team. Teams of 3–4, ₹50K prize pool, limited slots.' },
  { file: 'register', url: '/register', title: "Register for HACK-INFI '27 · January 19–20, SNIST", text: 'Register your team of 3–4 for the two-day hackathon at SNIST, Hyderabad. ₹50K prize pool, limited slots.' },
  { file: 'accommodation', url: '/hackathon/accommodation', title: "Accommodation · HACK-INFI '27", text: 'Coming from 30 km or more away? Book a hostel stay for your team, with dinner and breakfast included.' },
];
const sharePages = (): Plugin => ({
  name: 'share-pages',
  apply: 'build',
  closeBundle() {
    const html = fs.readFileSync('dist/index.html', 'utf8');
    fs.mkdirSync('dist/share', { recursive: true });
    for (const p of SHARE) {
      const swap = (s: string, re: RegExp, to: string) => {
        if (!re.test(s)) throw new Error(`share-pages: index.html no longer has ${re}`);
        return s.replace(re, () => to);
      };
      let out = swap(html, /<title>.*?<\/title>/, `<title>${p.title}</title>`);
      out = swap(out, /<meta name="description"[^>]*>/, `<meta name="description" content="${p.text}" />`);
      out = swap(out, /<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${p.text}" />`);
      out = swap(out, /<meta property="og:title"[^>]*>/, [
        `<meta property="og:title" content="${p.title}" />`,
        `<meta property="og:url" content="${SITE}${p.url}" />`,
        `<link rel="canonical" href="${SITE}${p.url}" />`,
        `<meta property="og:image" content="${SITE}/hack-infi-27.png" />`,
        '<meta property="og:image:width" content="1200" />',
        '<meta property="og:image:height" content="630" />',
        `<meta property="og:image:alt" content="HACK-INFI '27, January 19–20, 2027, SNIST, Hyderabad" />`,
      ].join('\n    '));
      fs.writeFileSync(`dist/share/${p.file}.html`, out);
    }
  },
});

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), sharePages()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      // Local API (npm run server:dev). In production Netlify proxies /api/* to the Render service.
      proxy: { '/api': { target: 'http://localhost:8787', xfwd: true } },
    },
  };
});
