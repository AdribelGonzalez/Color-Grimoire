'use client';
// Print view for a book page or a planned page: the line art fills the sheet.
// Optional: color pins on the art, plus a legend page listing every marker.
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { loadLineArt, renderFills } from '@/lib/fill';
import { Printer } from 'lucide-react';
import { isDark } from '@/lib/color';
import { signedUrl, supabase } from '@/lib/supabase';
import { BackButton, ErrorNote, useAsync } from '@/components/ui';

interface Pin { hex: string; label: string; x: number; y: number; fill?: boolean }

async function load(kind: string, id: string) {
  const sb = supabase();
  if (kind === 'page') {
    const { data, error } = await sb.from('book_pages').select('image_path, page_number, books(title)').eq('id', id).maybeSingle();
    if (error || !data) throw new Error(error?.message ?? 'Page not found');
    const d = data as unknown as { image_path: string; page_number: number | null; books: { title: string } | null };
    return { title: `${d.books?.title ?? 'Page'}${d.page_number ? ` · p.${d.page_number}` : ''}`, img: await signedUrl(d.image_path), pins: [] as Pin[] };
  }
  const { data, error } = await sb.from('projects').select('title, image_path').eq('id', id).maybeSingle();
  if (error || !data) throw new Error(error?.message ?? 'Page not found');
  const { data: pins } = await sb.from('project_pins').select('hex, label, x, y, fill').eq('project_id', id);
  return { title: data.title as string, img: await signedUrl(data.image_path as string | null), pins: ((pins ?? []) as Pin[]).map((p) => ({ ...p, x: +p.x, y: +p.y })) };
}

export default function PrintPage() {
  const { kind, id } = useParams<{ kind: string; id: string }>();
  const { data, error } = useAsync(() => load(kind, id), [kind, id]);
  const [withPins, setWithPins] = useState(false);
  const [legend, setLegend] = useState(true);
  const [size, setSize] = useState<'letter' | 'a4'>('letter');
  const [withFills, setWithFills] = useState(true);
  const fillRef = useRef<HTMLCanvasElement>(null);
  const fills = (data?.pins ?? []).filter((p) => p.fill);
  useEffect(() => {
    if (!data?.img || !fills.length || !fillRef.current) return;
    const canvas = fillRef.current;
    loadLineArt(data.img).then((art) => renderFills(art, fills.map((f) => ({ x: f.x, y: f.y, hex: f.hex })), canvas)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, withFills]);
  const hasPins = !!data?.pins.length;
  const legendRows = data ? [...new Map(data.pins.map((p) => [p.label + p.hex, p])).values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })) : [];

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
          <button className="btn primary" disabled={!data?.img} onClick={() => window.print()}><Printer size={18} /> Print</button>
          <button className="mode" aria-pressed={size === 'letter'} onClick={() => setSize('letter')}>Letter</button>
          <button className="mode" aria-pressed={size === 'a4'} onClick={() => setSize('a4')}>A4</button>
        </div>
        {hasPins && (
          <div className="flex flex-wrap gap-2">
            {fills.length > 0 && <label className="flex items-center gap-2"><input type="checkbox" checked={withFills} onChange={(e) => setWithFills(e.target.checked)} /> Show filled colors</label>}
            <label className="flex items-center gap-2"><input type="checkbox" checked={withPins} onChange={(e) => setWithPins(e.target.checked)} /> Show color pins on the art</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={legend} onChange={(e) => setLegend(e.target.checked)} /> Add a legend page</label>
          </div>
        )}
        <p className="sub text-sm">Tip: in the print dialog, turn off headers/footers and set scale to “Fit”. On iPad, Print opens the share sheet’s printer options.</p>
        {error && <ErrorNote error={error} />}
      </div>

      {data?.img && (
        <div className="print-sheet">
          <div className="print-art">
            <img src={data.img} alt={data.title} />
            {fills.length > 0 && withFills && (
              <canvas ref={fillRef} className="pointer-events-none absolute inset-0" style={{ width: '100%', height: '100%', mixBlendMode: 'multiply', printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }} />
            )}
            {withPins && data.pins.map((p, i) => (
              <span key={i} className="absolute -translate-x-1/2 -translate-y-full rounded-full px-1.5 text-[11px] leading-[18px] font-bold whitespace-nowrap"
                style={{ left: `${p.x}%`, top: `${p.y}%`, background: p.hex, color: isDark(p.hex) ? '#fff' : '#2f2734', border: '2px solid #2f2734', printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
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
                <li key={p.label + p.hex} className="flex items-center gap-2 text-lg">
                  <span className="inline-block h-7 w-7 rounded-full" style={{ background: p.hex, border: '2px solid #2f2734', printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }} />
                  <b>{p.label}</b> <span className="text-sm opacity-70">{p.hex}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
