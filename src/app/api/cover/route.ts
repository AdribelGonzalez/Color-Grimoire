// Fetches a book cover from the internet for the app (browsers can't, because of CORS).
// POST { url } — a link to an image OR to a web page (shop, publisher, Amazon…): for a page we use
//                its share image (og:image), which is the cover on book pages.
// POST { isbn, page } — "find it for me": tries Open Library, Google Books, then the book's page.
// Returns the image bytes; the app shrinks it on the phone before storing it.
// Signed-in users only; refuses private/internal addresses; 10 s timeout; 10 MB cap.
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export const runtime = 'nodejs';
export const maxDuration = 30;

const MAX_BYTES = 10 * 1024 * 1024;
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

function privateIp(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith('::ffff:')) return privateIp(v.slice(7));
    return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb');
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function assertPublic(u: URL) {
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only web links (https://…) work here.');
  if (u.username || u.password) throw new Error('That link is not allowed.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('That link is not allowed.');
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => privateIp(a.address))) throw new Error('That link is not allowed.');
}

/** fetch with manual redirects (each hop re-checked), a timeout and a size cap */
async function safeFetch(raw: string, accept: string): Promise<{ type: string; body: Buffer; url: string } | null> {
  let url = new URL(raw);
  for (let hop = 0; hop < 5; hop++) {
    await assertPublic(url);
    const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'en-US,en;q=0.9' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { url = new URL(r.headers.get('location')!, url); continue; }
    if (!r.ok || !r.body) return null;
    if (Number(r.headers.get('content-length') ?? 0) > MAX_BYTES) throw new Error('That image is too big.');
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) { await reader.cancel(); throw new Error('That image is too big.'); }
      chunks.push(value);
    }
    return { type: (r.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase(), body: Buffer.concat(chunks), url: url.toString() };
  }
  throw new Error('Too many redirects.');
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\\u002F/g, '/').replace(/\\\//g, '/');

/** the cover image a web page advertises (og:image, twitter:image, Amazon's main image…) */
function imageFromHtml(html: string, base: string): string | null {
  const meta = (attr: string) => {
    const a = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${attr}["'][^>]*content=["']([^"']+)["']`, 'i'))
      ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${attr}["']`, 'i'));
    return a?.[1];
  };
  const found =
    html.match(/data-old-hires=["']([^"']+)["']/i)?.[1] || // Amazon product image
    html.match(/"hiRes":"(https:[^"]+)"/)?.[1] ||
    meta('og:image:secure_url') || meta('og:image') || meta('twitter:image') || meta('twitter:image:src') ||
    html.match(/<link[^>]+rel=["']image_src["'][^>]*href=["']([^"']+)["']/i)?.[1];
  if (!found) return null;
  try { return new URL(decode(found), base).toString(); } catch { return null; }
}

const isImage = (t: string) => t.startsWith('image/') && t !== 'image/svg+xml';

async function fromLink(link: string): Promise<{ type: string; body: Buffer } | null> {
  const res = await safeFetch(link, 'image/avif,image/webp,image/png,image/jpeg,text/html;q=0.9,*/*;q=0.5');
  if (!res) return null;
  if (isImage(res.type)) return res;
  if (res.type.includes('html')) {
    const img = imageFromHtml(res.body.toString('utf8'), res.url);
    if (!img) return null;
    const pic = await safeFetch(img, 'image/*');
    return pic && isImage(pic.type) ? pic : null;
  }
  return null;
}

async function fromIsbn(isbn: string): Promise<{ type: string; body: Buffer } | null> {
  // Open Library: 404 when it has no cover (default=false)
  const ol = await safeFetch(`https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`, 'image/*').catch(() => null);
  if (ol && isImage(ol.type) && ol.body.length > 2000) return ol;
  // Google Books
  const gb = await safeFetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`, 'application/json').catch(() => null);
  if (gb) {
    try {
      const links = JSON.parse(gb.body.toString('utf8')).items?.[0]?.volumeInfo?.imageLinks;
      const src: string | undefined = links?.extraLarge || links?.large || links?.medium || links?.thumbnail;
      if (src) {
        const pic = await safeFetch(src.replace(/^http:/, 'https:').replace('&edge=curl', ''), 'image/*');
        if (pic && isImage(pic.type) && pic.body.length > 2000) return pic;
      }
    } catch { /* fall through */ }
  }
  return null;
}

export async function POST(req: Request) {
  const store = await cookies();
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => store.getAll(), setAll: () => {} },
  });
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { url?: string; isbn?: string; page?: string } | null;
  try {
    let pic: { type: string; body: Buffer } | null = null;
    if (body?.url) {
      let link: URL;
      try { link = new URL(body.url.trim()); } catch { return NextResponse.json({ error: "That doesn't look like a link." }, { status: 400 }); }
      pic = await fromLink(link.toString());
      if (!pic) return NextResponse.json({ error: 'No picture found at that link. Try opening the image itself and copying its address.' }, { status: 404 });
    } else {
      const isbn = (body?.isbn ?? '').replace(/[^0-9X]/gi, '');
      if (isbn.length === 10 || isbn.length === 13) pic = await fromIsbn(isbn);
      if (!pic && body?.page) pic = await fromLink(body.page).catch(() => null);
      if (!pic) return NextResponse.json({ error: 'No cover found. Paste a link to the cover instead.' }, { status: 404 });
    }
    return new NextResponse(new Uint8Array(pic.body), { headers: { 'Content-Type': pic.type, 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not get that picture' }, { status: 400 });
  }
}
