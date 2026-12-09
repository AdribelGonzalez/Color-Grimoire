// Minimal service worker: makes the app installable and keeps the shell
// (fonts, icons, built assets) cached. Data always comes live from Supabase.
// It also catches things shared to the app from Android's Share menu (see manifest.ts).
const CACHE = 'grimoire-v1';
const SHARE = 'grimoire-share';
self.addEventListener('install', (e) => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SHARE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname === '/share/in') { e.respondWith(takeShare(e.request)); return; }
  if (e.request.method !== 'GET') return;
  const cacheable = url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.host.includes('fonts.g');
  if (!cacheable) return;
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok || res.type === 'opaque') c.put(e.request, res.clone());
      return res;
    }),
  );
});

// Something shared from another app: pictures, and/or a link with its title and text. Keep it on the phone
// (the pictures never go through the server) and open /share, which saves it to my Inspiration board.
async function takeShare(req) {
  const to = (q) => Response.redirect(new URL('/share?' + q, self.location.origin).href, 303);
  try {
    const form = await req.formData();
    await caches.delete(SHARE);
    const c = await caches.open(SHARE);
    const files = form.getAll('images').filter((f) => f && typeof f !== 'string' && f.size > 0).slice(0, 12);
    await Promise.all(files.map((f, i) => c.put('/share/file/' + i, new Response(f, {
      headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-Name': encodeURIComponent(f.name || '') },
    }))));
    const str = (k) => { const v = form.get(k); return typeof v === 'string' ? v : ''; };
    await c.put('/share/meta', new Response(JSON.stringify({ title: str('title'), text: str('text'), url: str('url'), count: files.length }), {
      headers: { 'Content-Type': 'application/json' },
    }));
    return to('got=' + Date.now());
  } catch {
    return to('failed=1');
  }
}
