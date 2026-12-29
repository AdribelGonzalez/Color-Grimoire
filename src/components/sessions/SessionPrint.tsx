'use client';
// Printing a session: each page of the board becomes one letter page, just as it's arranged.
import { useEffect, useState } from 'react';
import { PrintOut } from '@/components/templates/PrintSheet';
import { FONTS, ratio, esc } from '@/lib/templates/draw';
import { printBlocked, sheetsPdf } from '@/lib/templates/pdf';
import { PAGE_H, PAGE_W } from '@/lib/sessionBoard';

const PAD = 8;
/** My notes, wrapped into a w × h box (points), as big as they fit; too long at the smallest size ends in “…”.
 *  bw: just the outline and the text. */
export function notesBody(text: string, w: number, h: number, bw = false): string {
  const f = FONTS.Gaegu, wide = w - PAD * 2;
  const wrap = (size: number) => {
    const out: string[] = [], fits = (s: string) => ratio(s, f) * size <= wide;
    for (const para of text.split(/\r?\n/)) {
      let line = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const more = line ? `${line} ${word}` : word;
        if (fits(more)) { line = more; continue; }
        if (line) out.push(line);
        line = word;
        while (!fits(line) && line.length > 1) { // one long word (a link): cut it where the box ends
          let n = line.length - 1;
          while (n > 1 && !fits(line.slice(0, n))) n--;
          out.push(line.slice(0, n));
          line = line.slice(n);
        }
      }
      out.push(line);
    }
    return out;
  };
  let size = 18, lines = wrap(size);
  while (size > 8 && lines.length * size * 1.2 > h - PAD * 2) lines = wrap(--size);
  const max = Math.max(1, Math.floor((h - PAD * 2) / (size * 1.2)));
  if (lines.length > max) { lines = lines.slice(0, max); lines[max - 1] += '…'; }
  return `<rect x="3" y="3" width="${w - 6}" height="${h - 6}" rx="8" fill="${bw ? 'none' : '#fffdf4'}" stroke="#000" stroke-width="0.8"/>`
    + lines.map((l, i) => (l ? `<text x="${PAD}" y="${(PAD + size * (0.95 + i * 1.2)).toFixed(2)}" font-family="${f.fam}" font-weight="${f.w}" font-size="${size}" fill="#000">${esc(l)}</text>` : '')).join('');
}

/** svgs: one drawing per page, already in the picked version. ready: false while photos are still loading. */
export function SessionPrint({ name, svgs, ready, bw, onBw, onClose }: { name: string; svgs: string[]; ready: boolean; bw: boolean; onBw: (v: boolean) => void; onClose: () => void }) {
  // the iPhone/iPad home-screen app can't print from a page, so there the pages go out as a PDF
  const [ios] = useState(printBlocked);
  const [pdf, setPdf] = useState<File | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const file = `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Coloring session'}${bw ? ' (black and white)' : ''}`;
  useEffect(() => {
    setPdf(null); setFailed(false); // never the other version's file
    if (!ios || !ready) return;
    let live = true;
    const t = setTimeout(() => {
      sheetsPdf(svgs, PAGE_W, PAGE_H).then((b) => { if (live) setPdf(new File([b], `${file}.pdf`, { type: 'application/pdf' })); }).catch(() => { if (live) setFailed(true); });
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [ios, ready, svgs, file]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const share = () => {
    if (!pdf) return;
    if (navigator.canShare?.({ files: [pdf] })) { navigator.share({ files: [pdf] }).catch(() => { /* share sheet closed */ }); return; }
    const u = URL.createObjectURL(pdf);
    window.open(u, '_blank') ?? (window.location.href = u);
  };
  const save = async () => {
    setSaving(true); setFailed(false);
    try {
      const u = URL.createObjectURL(await sheetsPdf(svgs, PAGE_W, PAGE_H, 300));
      const a = document.createElement('a');
      a.href = u; a.download = `${file}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 60000);
    } catch { setFailed(true); }
    setSaving(false);
  };
  const print = () => {
    const keep = document.title;
    document.title = file; // the name a saved PDF gets
    window.addEventListener('afterprint', () => { document.title = keep; }, { once: true });
    window.print();
  };
  return (
    <>
      <div className="tp-pv sb-pv" role="dialog" aria-modal="true" aria-label="Print this session">
        <div className="tp-pvbar">
          <button className="btn small" onClick={onClose}>← Back</button>
          <div className="tp-opts" role="group" aria-label="Print in">
            <button className="mode" aria-pressed={!bw} onClick={() => onBw(false)}>Full color</button>
            <button className="mode" aria-pressed={bw} onClick={() => onBw(true)}>Black &amp; white</button>
            <span className="sub text-sm">{svgs.length === 1 ? '1 letter page' : `${svgs.length} letter pages`}</span>
          </div>
          {ios
            ? <button className="btn primary" disabled={!pdf} onClick={share}>{failed ? 'PDF failed' : pdf ? '🖨 Print / Save PDF' : 'Making PDF…'}</button>
            : (
              <div className="tp-opts">
                <button className="btn" disabled={!ready || saving} onClick={save}>{saving ? 'Making PDF…' : failed ? 'PDF failed, try again' : '⤓ Save PDF'}</button>
                <button className="btn primary" disabled={!ready} onClick={print}>{ready ? '🖨 Print' : 'Loading photos…'}</button>
              </div>
            )}
        </div>
        <div className="sb-pvpages">{svgs.map((s, i) => <div key={i} dangerouslySetInnerHTML={{ __html: s }} />)}</div>
      </div>
      <PrintOut svgs={svgs} paper="letter" />
    </>
  );
}
