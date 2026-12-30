'use client';
// Print view for a book page or a planned page: the line art fills the sheet.
// Optional: color pins on the art, plus a legend page listing every marker (a blend as a group, under its name).
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { withTextures } from '@/lib/patternFill';
import { loadLineArt, renderFills } from '@/lib/fill';
import { cleanLines, pathOf, withLines, type PlanLine } from '@/lib/drawnLines';
import { Printer } from 'lucide-react';
import { isDark } from '@/lib/color';
import { blendCss, cleanBlend, fillSpec, legendOf, needsBlendUpdate, usedColors, type PinBlend } from '@/lib/pinBlend';
import { signedUrl, supabase } from '@/lib/supabase';
import { usePrint } from '@/lib/usePrint';
import { pagePdf } from '@/lib/pagePdf';
import { BackButton, ErrorNote, useAsync } from '@/components/ui';

interface Pin { hex: string; label: string; x: number; y: number; fill?: boolean; blend?: PinBlend | null }
const PRINT_EXACT = { printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' } as const;

async function load(kind: string, id: string) {
  const sb = supabase();
  if (kind === 'page') {
    const { data, error } = await sb.from('book_pages').select('image_path, page_number, books(title)').eq('id', id).maybeSingle();
    if (error || !data) throw new Error(error?.message ?? 'Page not found');
    const d = data as unknown as { image_path: string; page_number: number | null; books: { title: string } | null };
    return { title: `${d.books?.title ?? 'Page'}${d.page_number ? ` · p.${d.page_number}` : ''}`, img: await signedUrl(d.image_path), pins: [] as Pin[], lines: [] as PlanLine[] };
  }
  const { data, error } = await sb.from('projects').select('title, image_path').eq('id', id).maybeSingle();
  if (error || !data) throw new Error(error?.message ?? 'Page not found');
  // blends need update 027; before it, the pins without them
  const pinsOf = (cols: string) => sb.from('project_pins').select(cols).eq('project_id', id).order('created_at');
  let res = await pinsOf('hex, label, x, y, fill, blend');
  if (res.error && needsBlendUpdate(res.error.message)) res = await pinsOf('hex, label, x, y, fill');
  const pins = (res.data ?? []) as unknown as Pin[];
  // lines I drew on the page (update 033; none before it): they keep fills apart, as in the planner
  const drawn = await sb.from('projects').select('lines').eq('id', id).maybeSingle();
  const lines = drawn.error ? [] : cleanLines((drawn.data as { lines?: unknown } | null)?.lines);
  return { title: data.title as string, img: await signedUrl(data.image_path as string | null), pins: pins.map((p) => ({ ...p, x: +p.x, y: +p.y, blend: cleanBlend(p.blend) })), lines };
}

/** A blend tag's edge: its colors in use, light to dark. */
const edge = (b: PinBlend) => { const h = usedColors(b).map((c) => c.hex); return blendCss(h.length > 1 ? h : [h[0], h[0]]); };

export default function PrintPage() {
  const { kind, id } = useParams<{ kind: string; id: string }>();
  const { data, error } = useAsync(() => load(kind, id), [kind, id]);
  const [withPins, setWithPins] = useState(false);
  const [legend, setLegend] = useState(true);
  const [size, setSize] = useState<'letter' | 'a4'>('letter');
  const [withFills, setWithFills] = useState(true);
  // my drawn lines are left off the print unless asked for (then as light gray guides): on the sheet I color,
  // a dark line through the water would end up in the finished piece
  const [printLines, setPrintLines] = useState(false);
  const fillRef = useRef<HTMLCanvasElement>(null);
  const fills = (data?.pins ?? []).filter((p) => p.fill);
  useEffect(() => {
    if (!data?.img || !fills.length || !fillRef.current) return;
    const canvas = fillRef.current;
    loadLineArt(data.img).then(async (raw) => { const art = withLines(raw, data.lines); renderFills(art, await withTextures(art, fills.map((f) => fillSpec(f))), canvas); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, withFills]);
  const hasPins = !!data?.pins.length;
  const hasLines = !!data?.lines.length;
  const items = data ? legendOf(data.pins) : [];
  const legendRows = items.flatMap((l) => (l.kind === 'color' ? [l] : [])).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  const legendBlends = items.flatMap((l) => (l.kind === 'blend' ? [l] : []));

  const pr = usePrint(data?.title ?? 'Page', data?.img ? () => pagePdf({
    title: data.title, img: data.img!, size, pins: data.pins, lines: data.lines,
    fills: withFills, tags: withPins, guides: printLines, legend: hasPins && legend ? { colors: legendRows, blends: legendBlends } : null,
  }) : null, [data, size, withFills, withPins, printLines, legend]);

  return (
    <div className="print-root">
      <style>{`
        @page { size: ${size === 'a4' ? 'A4' : 'letter'} portrait; margin: 0.25in; }
        @media print {
          .no-print { display: none !important; }
          body { background: #fff !important; }
          .print-sheet { height: calc(${size === 'a4' ? '297mm' : '11in'} - 0.5in); box-shadow: none !important; border: 0 !important; margin: 0 !important; page-break-after: always; break-after: page; }
          .print-sheet:last-child { page-break-after: auto; break-after: auto; }
        }
        .print-sheet { background: #fff; color: #2f2734; margin: 0 auto 24px; width: min(100%, 8in); aspect-ratio: ${size === 'a4' ? '210 / 297' : '8.5 / 11'}; display: grid; place-items: center; position: relative; box-shadow: 0 6px 0 var(--shadow); border: 3px solid var(--ink); border-radius: 6px; overflow: hidden; }
        .print-art { position: relative; max-width: 100%; max-height: 100%; }
        .print-art img { display: block; max-width: 100%; max-height: calc(${size === 'a4' ? '297mm' : '11in'} - 0.5in); object-fit: contain; }
      `}</style>
      <div className="no-print wrap !gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <BackButton fallback="/books" />
          <button className="btn primary" disabled={!data?.img || pr.busy} onClick={pr.print}><Printer size={18} /> {pr.failed ? 'Try again' : pr.busy && data ? 'Preparing…' : 'Print'}</button>
          <button className="mode" aria-pressed={size === 'letter'} onClick={() => setSize('letter')}>Letter</button>
          <button className="mode" aria-pressed={size === 'a4'} onClick={() => setSize('a4')}>A4</button>
        </div>
        {(hasPins || hasLines) && (
          <div className="flex flex-wrap gap-2">
            {fills.length > 0 && <label className="flex items-center gap-2"><input type="checkbox" checked={withFills} onChange={(e) => setWithFills(e.target.checked)} /> Show filled colors</label>}
            {hasPins && <label className="flex items-center gap-2"><input type="checkbox" checked={withPins} onChange={(e) => setWithPins(e.target.checked)} /> Show color pins on the art</label>}
            {hasPins && <label className="flex items-center gap-2"><input type="checkbox" checked={legend} onChange={(e) => setLegend(e.target.checked)} /> Add a legend page</label>}
            {hasLines && <label className="flex items-center gap-2"><input type="checkbox" checked={printLines} onChange={(e) => setPrintLines(e.target.checked)} /> Print my drawn lines (light gray)</label>}
          </div>
        )}
        {error && <ErrorNote error={error} />}
      </div>

      {data?.img && (
        <div className="print-sheet">
          <div className="print-art">
            <img src={data.img} alt={data.title} />
            {fills.length > 0 && withFills && (
              <canvas ref={fillRef} className="pointer-events-none absolute inset-0" style={{ width: '100%', height: '100%', mixBlendMode: 'multiply', printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }} />
            )}
            {printLines && hasLines && (
              <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
                {data.lines.map((l) => (
                  <path key={l.id} d={pathOf(l, 1, 1)} fill="none" stroke="#9a93a0" strokeWidth={1.3} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" style={PRINT_EXACT} />
                ))}
              </svg>
            )}
            {withPins && data.pins.filter((p) => p.x >= 0).map((p, i) => p.blend ? (
              // a blend: its name, then each marker its area uses, in a gradient edge
              // near the left or right edge it hangs inward, so the long tag isn't cut off
              <span key={i} className="absolute inline-flex items-center gap-1 rounded-full px-1.5 text-[11px] leading-[16px] font-bold whitespace-nowrap"
                style={{ left: `${p.x}%`, top: `${p.y}%`, translate: `${p.x < 18 ? '-12px' : p.x > 82 ? 'calc(12px - 100%)' : '-50%'} -100%`, color: '#2f2734', border: '2.5px solid transparent', background: `linear-gradient(#fff, #fff) padding-box, ${edge(p.blend)} border-box`, ...PRINT_EXACT }}>
                {p.blend.name}
                {usedColors(p.blend).map((c, j) => (
                  <span key={j} className="inline-flex items-center gap-[2px] font-semibold">
                    <i className="inline-block h-2 w-2 rounded-full" style={{ background: c.hex, boxShadow: '0 0 0 1px #2f2734', ...PRINT_EXACT }} />{c.code || c.name}
                  </span>
                ))}
              </span>
            ) : (
              <span key={i} className="absolute -translate-x-1/2 -translate-y-full rounded-full px-1.5 text-[11px] leading-[18px] font-bold whitespace-nowrap"
                style={{ left: `${p.x}%`, top: `${p.y}%`, background: p.hex, color: isDark(p.hex) ? '#fff' : '#2f2734', border: '2px solid #2f2734', ...PRINT_EXACT }}>
                {p.label}
              </span>
            ))}
          </div>
        </div>
      )}
      {data && hasPins && legend && (
        <div className="print-sheet !place-items-start p-8">
          <div className="w-full">
            <h1 className="mb-4 text-3xl">{data.title}: colors</h1>
            <ul className="m-0 grid list-none grid-cols-2 gap-x-6 gap-y-2 p-0">
              {legendRows.map((p) => (
                <li key={p.key} className="flex items-center gap-2 text-lg">
                  <span className="inline-block h-7 w-7 rounded-full" style={{ background: p.hex, border: '2px solid #2f2734', ...PRINT_EXACT }} />
                  <b>{p.label}</b> <span className="text-sm opacity-70">{p.hex}</span>
                </li>
              ))}
              {legendBlends.map((b) => (
                // a blend: its name and gradient, with its markers together underneath
                <li key={b.key} className="col-span-2 grid gap-2 rounded-2xl px-3 py-2" style={{ border: '2px solid #2f2734', breakInside: 'avoid' }}>
                  <div className="flex items-center gap-3 text-lg">
                    <span className="inline-block h-5 w-24 shrink-0 rounded-full" style={{ background: blendCss(b.colors.map((c) => c.hex)), border: '2px solid #2f2734', ...PRINT_EXACT }} />
                    <b>{b.name}</b> <span className="text-sm opacity-70">blend{b.count > 1 ? ` · ${b.count} areas` : ''}</span>
                  </div>
                  <div className="flex flex-wrap gap-x-6 gap-y-2">
                    {b.colors.map((c) => (
                      <span key={c.code + c.hex} className="flex items-center gap-2 text-lg">
                        <span className="inline-block h-7 w-7 rounded-full" style={{ background: c.hex, border: '2px solid #2f2734', ...PRINT_EXACT }} />
                        <b>{c.code || c.name}</b> <span className="text-sm opacity-70">{c.hex}</span>
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
