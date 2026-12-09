// Android's Share menu posts here (see manifest.ts). Normally the service worker (public/sw.js) catches it
// first and keeps the pictures on the phone. If it didn't (it wasn't running yet), the link and text still
// come through, and /share says the pictures didn't so I can share them again.
import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const str = (k: string) => { const v = form?.get(k); return typeof v === 'string' ? v.slice(0, 2000) : ''; };
  const lost = form ? form.getAll('images').filter((f) => typeof f !== 'string').length : 0;
  const to = new URL('/share', req.url);
  for (const k of ['title', 'text', 'url']) if (str(k)) to.searchParams.set(k, str(k));
  if (lost) to.searchParams.set('lost', String(lost));
  return NextResponse.redirect(to, 303);
}
