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

async function standalone(svg: string, wPt: number, hPt: number): Promise<string> {
  const urls = [...new Set([...svg.matchAll(/href="((?:https?:|blob:)[^"]+)"/g)].map((m) => m[1]))];
  for (const u of urls) {
    try { svg = svg.split(`href="${u}"`).join(`href="${await dataOf(unesc(u))}"`); } catch { /* leave it out */ }
  }
  return svg.replace(/^<svg\b([^>]*)>/, (_m, a: string) => `<svg${a.replace(/\s(width|height|style|class)="[^"]*"/g, '')} width="${wPt}" height="${hPt}">`);
}

interface Txt { m: DOMMatrix; str: string; x: number; y: number; font: string; fam: string; w: string; anchor: string; fill: string; central: boolean }
/** iOS won't use web fonts inside an SVG drawn as a picture, so the text is lifted out of the SVG and
 *  written onto the canvas with the page's own (loaded) fonts, in exactly the same place. */
function liftText(svg: string): { rest: string; texts: Txt[] } {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:-20000px;top:0;opacity:0;pointer-events:none;';
  box.innerHTML = svg;
  document.body.appendChild(box);
  try {
    const root = box.querySelector('svg')!;
    const inv = root.getScreenCTM()!.inverse();
    const texts: Txt[] = [];
    root.querySelectorAll('text').forEach((t) => {
      const ctm = t.getScreenCTM();
      if (ctm && t.textContent) {
        const fam = t.getAttribute('font-family') ?? 'Quicksand', w = t.getAttribute('font-weight') ?? '500', size = +(t.getAttribute('font-size') ?? 10), it = t.getAttribute('font-style') === 'italic' ? 'italic ' : '';
        texts.push({
          m: inv.multiply(ctm), str: t.textContent, x: +(t.getAttribute('x') ?? 0), y: +(t.getAttribute('y') ?? 0),
          font: `${it}${w} ${size}px "${fam}", sans-serif`, fam, w: it + w, anchor: t.getAttribute('text-anchor') ?? 'start',
          fill: t.getAttribute('fill') ?? '#000', central: t.getAttribute('dominant-baseline') === 'central',
        });
      }
      t.remove();
    });
    return { rest: new XMLSerializer().serializeToString(root), texts };
  } finally { box.remove(); }
}

interface Jpeg { bytes: Uint8Array; w: number; h: number }
async function toJpeg(cv: HTMLCanvasElement): Promise<Jpeg> {
  const blob = await new Promise<Blob>((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('canvas'))), 'image/jpeg', 0.92));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w: cv.width, h: cv.height };
}

async function jpeg(svg: string, wPt: number, hPt: number, dpi: number): Promise<Jpeg> {
  const { rest, texts } = liftText(svg);
  await Promise.all([...new Set(texts.map((t) => `${t.w} 20px "${t.fam}"`))].map((f) => document.fonts.load(f).catch(() => null)));
  const url = URL.createObjectURL(new Blob([rest], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = dpi / 72, w = Math.round(wPt * k), h = Math.round(hPt * k);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    for (const t of texts) {
      const m = t.m;
      g.setTransform(k * m.a, k * m.b, k * m.c, k * m.d, k * m.e, k * m.f);
      g.font = t.font;
      g.fillStyle = t.fill;
      g.textAlign = t.anchor === 'middle' ? 'center' : t.anchor === 'end' ? 'right' : 'left';
      g.textBaseline = t.central ? 'middle' : 'alphabetic';
      g.fillText(t.str, t.x, t.y);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    return await toJpeg(cv);
  } finally { URL.revokeObjectURL(url); }
}

/** One PDF page per sheet, each the sheet as a picture at full page size. */
export async function sheetsPdf(svgs: string[], wPt: number, hPt: number, dpi = 200): Promise<Blob> {
  const pages: Jpeg[] = [];
  for (const s of svgs) pages.push(await jpeg(await standalone(s, wPt, hPt), wPt, hPt, dpi));
  return pdfOf(pages, wPt, hPt);
}

/** One PDF page per drawing; each draws in CSS pixels (96 = 1 inch) on a white sheet. */
export async function drawnPdf(draws: ((g: CanvasRenderingContext2D) => void)[], wPt: number, hPt: number, dpi = 300): Promise<Blob> {
  const pages: Jpeg[] = [];
  for (const draw of draws) {
    const cv = document.createElement('canvas');
    cv.width = Math.round((wPt / 72) * dpi); cv.height = Math.round((hPt / 72) * dpi);
    const g = cv.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    g.scale(dpi / 96, dpi / 96);
    g.imageSmoothingQuality = 'high';
    draw(g);
    pages.push(await toJpeg(cv));
    cv.width = cv.height = 0; // iOS keeps canvas memory until it's emptied
  }
  return pdfOf(pages, wPt, hPt);
}

function pdfOf(pages: Jpeg[], wPt: number, hPt: number): Blob {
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
