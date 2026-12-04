// The print sheets as a PDF file, made on the device. The home-screen app on iPhone/iPad can't call
// window.print() (it silently does nothing), so there the sheets go out as a PDF through the share sheet,
// which has Print and Save to Files.

/** True in the home-screen app on iPhone / iPad, where window.print() does nothing. */
export function printBlocked(): boolean {
  if (typeof window === 'undefined') return false;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
  return ios && !!standalone;
}

const unesc = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const toDataUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(b); });
const dataCache = new Map<string, Promise<string>>();
function dataOf(url: string): Promise<string> {
  let p = dataCache.get(url);
  if (!p) {
    p = fetch(url).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); }).then(toDataUrl);
    p.catch(() => dataCache.delete(url));
    dataCache.set(url, p);
  }
  return p;
}

/** The page's Google Fonts (latin only), inlined, so the SVG drawn as a picture keeps its fonts. */
let fontCss: Promise<string> | null = null;
function fonts(): Promise<string> {
  if (!fontCss) {
    fontCss = (async () => {
      const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href*="fonts.googleapis.com"]')];
      let out = '';
      for (const l of links) {
        const css = await (await fetch(l.href)).text();
        const blocks = css.split('/*').map((b) => b.trim()).filter((b) => b.startsWith('latin */'));
        for (const b of blocks) {
          const face = b.slice(b.indexOf('@font-face'));
          const m = face.match(/url\((https:[^)]+)\)/);
          if (!m) continue;
          try { out += face.replace(m[1], await dataOf(m[1])) + '\n'; } catch { /* skip that font */ }
        }
      }
      return out;
    })().catch(() => '');
  }
  return fontCss;
}

async function standalone(svg: string, wPt: number, hPt: number): Promise<string> {
  const urls = [...new Set([...svg.matchAll(/href="((?:https?:|blob:)[^"]+)"/g)].map((m) => m[1]))];
  for (const u of urls) {
    try { svg = svg.split(`href="${u}"`).join(`href="${await dataOf(unesc(u))}"`); } catch { /* leave it out */ }
  }
  const css = await fonts();
  return svg.replace(/^<svg\b([^>]*)>/, (_m, a: string) =>
    `<svg${a.replace(/\s(width|height|style)="[^"]*"/g, '')} width="${wPt}" height="${hPt}"><style>${css}</style>`);
}

async function jpeg(svg: string, wPt: number, hPt: number, dpi: number): Promise<{ bytes: Uint8Array; w: number; h: number }> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    await new Promise((r) => setTimeout(r, 120)); // Safari lays out the SVG's fonts a moment after decode
    const k = dpi / 72, w = Math.round(wPt * k), h = Math.round(hPt * k);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob>((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('canvas'))), 'image/jpeg', 0.92));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), w, h };
  } finally { URL.revokeObjectURL(url); }
}

/** One PDF page per sheet, each the sheet as a picture at full page size. */
export async function sheetsPdf(svgs: string[], wPt: number, hPt: number, dpi = 200): Promise<Blob> {
  const pages = [];
  for (const s of svgs) pages.push(await jpeg(await standalone(s, wPt, hPt), wPt, hPt, dpi));
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offs: number[] = [];
  let len = 0;
  const put = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n: number, body: (string | Uint8Array)[]) => { offs[n] = len; put(`${n} 0 obj\n`); body.forEach(put); put('\nendobj\n'); };
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const N = pages.length, kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
  obj(2, [`<< /Type /Pages /Kids [${kids}] /Count ${N} >>`]);
  pages.forEach((p, i) => {
    const pg = 3 + i * 3, im = pg + 1, ct = pg + 2;
    obj(pg, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${ct} 0 R >>`]);
    obj(im, [`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`, p.bytes, '\nendstream']);
    const draw = `q ${wPt} 0 0 ${hPt} 0 0 cm /Im0 Do Q`;
    obj(ct, [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]);
  });
  const xref = len, total = 3 + N * 3;
  put(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let n = 1; n < total; n++) put(`${String(offs[n]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
