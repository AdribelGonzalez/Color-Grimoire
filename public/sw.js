// Minimal service worker: makes the app installable and keeps the shell
// (fonts, icons, built assets) cached. Data comes live from Supabase (lib/store keeps what each tab showed last).
// Pictures are kept too, by their path: their links change every day, the pictures don't.
// It also catches things shared to the app from Android's Share menu (see manifest.ts).
const CACHE = 'grimoire-v1';
const SHARE = 'grimoire-share';
const PICS = 'grimoire-pics'; // lib/supabase drops a picture from here when it's replaced or deleted
const MAX_PICS = 500;
self.addEventListener('install', (e) => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SHARE && k !== PICS).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname === '/share/in') { e.respondWith(takeShare(e.request)); return; }
  if (e.request.method !== 'GET') return;
  if (url.pathname.startsWith('/storage/v1/object/sign/grimoire/')) { e.respondWith(picture(e, url)); return; }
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

async function picture(e, url) {
  const key = url.origin + url.pathname;
  const c = await caches.open(PICS).catch(() => null);
  const hit = c && await c.match(key).catch(() => null);
  if (hit) return hit;
  let res;
  try { res = await fetch(url.href, { mode: 'cors', credentials: 'omit' }); } catch { return fetch(e.request); }
  if (c && res.ok) e.waitUntil(keepPicture(c, key, res.clone()));
  return res;
}
let kept = 0;
async function keepPicture(c, key, res) {
  try {
    await c.put(key, res);
    if (kept++ % 25 === 0) await trim(c, MAX_PICS);
  } catch { await trim(c, MAX_PICS / 2).catch(() => {}); } // no room left: let the oldest go
}
async function trim(c, max) {
  const keys = await c.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => c.delete(k)));
}

// Something shared from another app: pictures, and/or a link with its title and text. Keep it on the phone
// (the pictures never go through the server) and open /share, which saves it to my Inspiration board.
// Whatever goes wrong is named in ?why=, so /share can show it: this only runs on the phone.
const why = (e) => (e && (e.name || e.message) ? [e.name, e.message].filter(Boolean).join(': ') : String(e)).slice(0, 200);

// The whole share is read into memory first: some phones hand over a picture that can't be read a second time,
// or later on. If that fails, let the browser read it its own way.
async function readForm(req) {
  const spare = req.clone();
  try {
    return await new Response(await req.arrayBuffer(), { headers: { 'Content-Type': req.headers.get('Content-Type') || '' } }).formData();
  } catch (first) {
    try { return await spare.formData(); } catch (second) { throw new Error(why(first) + ' / ' + why(second)); }
  }
}

async function takeShare(req) {
  const to = (q) => Response.redirect(new URL('/share?' + new URLSearchParams(q), self.location.origin).href, 303);
  const said = {};
  try {
    const form = await readForm(req);
    for (const k of ['title', 'text', 'url']) { const v = form.get(k); said[k] = typeof v === 'string' ? v : ''; }
    const files = form.getAll('images').filter((f) => f && typeof f !== 'string' && (f.size > 0 || f.name)).slice(0, 12); // no name and no size: no picture was sent
    await caches.delete(SHARE);
    const c = await caches.open(SHARE);
    // one picture that can't be read doesn't lose the others, or the link
    let count = 0, lost = 0, reason = '';
    for (const f of files) {
      try {
        const bytes = await f.arrayBuffer();
        if (!bytes.byteLength) throw new Error('the picture arrived empty');
        await c.put('/share/file/' + count, new Response(bytes, {
          headers: { 'Content-Type': f.type || 'image/jpeg', 'X-Name': encodeURIComponent(f.name || '') },
        }));
        count++;
      } catch (e) { lost++; reason = why(e); }
    }
    await c.put('/share/meta', new Response(JSON.stringify({ ...said, count }), {
      headers: { 'Content-Type': 'application/json' },
    }));
    return to({ got: Date.now(), ...(lost ? { lost, why: reason } : {}) });
  } catch (e) {
    const kept = Object.fromEntries(Object.entries(said).filter(([, v]) => v).map(([k, v]) => [k, v.slice(0, 1000)]));
    return to({ failed: 1, why: why(e), ...kept });
  }
}
