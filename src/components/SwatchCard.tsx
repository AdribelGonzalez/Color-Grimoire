'use client';
import { Picker } from './Picker';
// Swatch card → colors. One photo of your swatched card:
//   1) tap bare paper (white balance), 2) fit a grid over the swatches (or tap them one by one),
//   3) review every color next to its code, 4) save as the chart color or "how it looks on paper".
import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, Grid3x3, Hand, Minus, Plus, RotateCcw } from 'lucide-react';
import { hexToRgb, isHex } from '@/lib/color';
import { updateCatalogColor, type CatalogColor } from '@/lib/data';
import { cellRadius, correct, gridCells, sampleRegion, whiteBalance, type Pt, type Quad } from '@/lib/swatchcard';
import { supabase } from '@/lib/supabase';
import { ColorEditor } from './ColorEditor';
import { Flower } from './Flower';
import { Sheet, useToast } from './ui';

type Step = 'calibrate' | 'swatches' | 'review';
const PRESETS: [string, string][] = [['#fbfbf8', 'Bright white paper'], ['#f6ecd2', 'Cream coloring-book paper']];

export function SwatchCard({ colors, onDone }: { colors: CatalogColor[]; onDone: () => void }) {
  const toast = useToast();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [img, setImg] = useState<ImageData | null>(null);
  const [step, setStep] = useState<Step>('calibrate');
  const [papers, setPapers] = useState<{ name: string; tint_hex: string }[]>([]);
  const [paperTrue, setPaperTrue] = useState('#fbfbf8');
  const [paperPhoto, setPaperPhoto] = useState<{ rgb: [number, number, number]; p: Pt } | null>(null);
  const [tool, setTool] = useState<'grid' | 'tap'>('grid');
  const [quad, setQuad] = useState<Quad | null>(null);
  const [rows, setRows] = useState(6);
  const [cols, setCols] = useState(8);
  const [byColumn, setByColumn] = useState(false);
  const [start, setStart] = useState(0);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [taps, setTaps] = useState<Record<string, Pt>>({}); // tap mode: color id → point
  const [tapIdx, setTapIdx] = useState(0);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<CatalogColor | null>(null);
  const [target, setTarget] = useState<'chart' | 'paper'>(colors.filter((c) => !c.hex).length > colors.length / 2 ? 'chart' : 'paper');
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ kind: 'new' | keyof Quad; from?: Pt } | null>(null);

  useEffect(() => {
    supabase().from('papers').select('name, brand, tint_hex').not('tint_hex', 'is', null).order('name')
      .then(({ data }) => setPapers(((data ?? []) as { name: string; brand: string | null; tint_hex: string }[]).map((p) => ({ name: `${p.brand ? p.brand + ' ' : ''}${p.name}`, tint_hex: p.tint_hex }))));
  }, []);

  useEffect(() => {
    if (!src) return;
    const im = new Image();
    im.onload = () => {
      const c = canvasRef.current!;
      const scale = Math.min(1, 2400 / Math.max(im.naturalWidth, im.naturalHeight));
      c.width = Math.round(im.naturalWidth * scale);
      c.height = Math.round(im.naturalHeight * scale);
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(im, 0, 0, c.width, c.height);
      setImg(ctx.getImageData(0, 0, c.width, c.height));
    };
    im.src = src;
  }, [src]);

  // the canvas is re-created when coming back from Review: repaint it
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !img || step === 'review') return;
    if (c.width !== img.width || c.height !== img.height) { c.width = img.width; c.height = img.height; }
    c.getContext('2d')!.putImageData(img, 0, 0);
  }, [step, img]);

  const gains = useMemo(() => (paperPhoto ? whiteBalance(paperPhoto.rgb, hexToRgb(paperTrue)) : null), [paperPhoto, paperTrue]);

  // which point is sampled for which color
  const assignments = useMemo(() => {
    if (!img) return [] as { color: CatalogColor; p: Pt; r: number; cell: string | undefined }[];
    if (tool === 'tap') {
      return colors.filter((c) => taps[c.id]).map((c) => ({ color: c, p: taps[c.id], r: Math.max(4, img.width * 0.008), cell: undefined as string | undefined }));
    }
    if (!quad) return [];
    const radius = cellRadius(quad, rows, cols, img.width, img.height);
    const cells = gridCells(quad, rows, cols, byColumn).filter((g) => !skip.has(`${g.r}-${g.c}`));
    return cells.slice(0, Math.max(0, colors.length - start)).map((g, i) => ({ color: colors[start + i], p: g.p, r: radius, cell: `${g.r}-${g.c}` }));
  }, [img, tool, taps, colors, quad, rows, cols, byColumn, skip, start]);

  const sampled = useMemo(() => {
    if (!img) return [] as { color: CatalogColor; hex: string; p: Pt; cell?: string }[];
    return assignments.map((a) => ({ ...a, hex: overrides[a.color.id] ?? correct(sampleRegion(img, a.p.x * img.width, a.p.y * img.height, a.r), gains) }));
  }, [assignments, img, gains, overrides]);

  const pos = (e: React.PointerEvent): Pt => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const near = (a: Pt, b: Pt) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return Math.hypot((a.x - b.x) * r.width, (a.y - b.y) * r.height) < 26;
  };

  function down(e: React.PointerEvent) {
    if (!img) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = pos(e);
    if (step === 'calibrate') {
      setPaperPhoto({ rgb: sampleRegion(img, p.x * img.width, p.y * img.height, Math.max(6, img.width * 0.012)), p });
      return;
    }
    if (step !== 'swatches') return;
    if (tool === 'tap') {
      const c = colors[tapIdx];
      if (!c) return;
      setTaps((t) => ({ ...t, [c.id]: p }));
      setTapIdx((i) => Math.min(colors.length - 1, i + 1));
      return;
    }
    if (quad) {
      const handle = (['tl', 'tr', 'br', 'bl'] as const).find((k) => near(quad[k], p));
      if (handle) { drag.current = { kind: handle }; return; }
      // tap a cell to skip / unskip it (e.g. a label square or an empty spot)
      const hit = gridCells(quad, rows, cols, byColumn).find((g) => near(g.p, p));
      if (hit) { const k = `${hit.r}-${hit.c}`; setSkip((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; }); }
      return;
    }
    drag.current = { kind: 'new', from: p };
    setQuad({ tl: p, tr: p, br: p, bl: p });
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = pos(e);
    if (d.kind === 'new' && d.from) {
      const a = d.from;
      setQuad({ tl: { x: Math.min(a.x, p.x), y: Math.min(a.y, p.y) }, tr: { x: Math.max(a.x, p.x), y: Math.min(a.y, p.y) }, br: { x: Math.max(a.x, p.x), y: Math.max(a.y, p.y) }, bl: { x: Math.min(a.x, p.x), y: Math.max(a.y, p.y) } });
    } else if (d.kind !== 'new') {
      setQuad((q) => (q ? { ...q, [d.kind]: p } : q));
    }
  }
  function up() {
    if (drag.current?.kind === 'new' && quad && Math.abs(quad.br.x - quad.tl.x) < 0.03) setQuad(null);
    drag.current = null;
  }

  async function save() {
    const list = sampled.filter((s) => !excluded.has(s.color.id));
    if (!list.length) return;
    setBusy(true);
    try {
      for (const s of list) await updateCatalogColor(s.color.id, target === 'chart' ? { hex: s.hex } : { paper_hex: s.hex });
      toast(`Saved ${list.length} colors`);
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  const stepper = (label: string, v: number, set: (n: number) => void, max = 30) => (
    <div className="flex items-center gap-1">
      <span className="sub text-xs font-semibold">{label}</span>
      <button type="button" className="btn small icon" aria-label={`Fewer ${label}`} onClick={() => set(Math.max(1, v - 1))}><Minus size={14} /></button>
      <b className="w-7 text-center font-[family-name:var(--font-display)] text-xl">{v}</b>
      <button type="button" className="btn small icon" aria-label={`More ${label}`} onClick={() => set(Math.min(max, v + 1))}><Plus size={14} /></button>
    </div>
  );

  if (!colors.length) return <section className="card"><p className="empty">Add the set’s codes first (Add codes), in the order they appear on your swatch card.</p></section>;

  return (
    <section className="card grid gap-3">
      <h2>Swatch card</h2>
      {!src ? (
        <div className="grid gap-2">
          <p>Photograph your swatched card: daylight near a window, no flash, card flat and filling the frame, with some bare paper showing.</p>
          <label className="btn primary justify-self-start">
            <Camera size={18} /> Choose or take photo
            <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setSrc(URL.createObjectURL(f)); }} />
          </label>
        </div>
      ) : (
        <>
          {/* steps */}
          <div className="flex flex-wrap gap-2">
            {([['calibrate', '1 · Paper'], ['swatches', '2 · Swatches'], ['review', '3 · Review']] as const).map(([s, l]) => (
              <button key={s} type="button" className="mode" aria-pressed={step === s} onClick={() => setStep(s)}>{l}</button>
            ))}
            <label className="btn small ml-auto">
              <Camera size={14} /> New photo
              <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) { setSrc(URL.createObjectURL(f)); setPaperPhoto(null); setQuad(null); setTaps({}); setOverrides({}); } }} />
            </label>
          </div>

          {step === 'calibrate' && (
            <div className="grid gap-2">
              <p className="sub text-sm">Tap a bare spot of paper. The app corrects every color so that spot becomes the paper’s real color, which removes the yellow/blue cast from lamps and the camera.</p>
              <div className="flex flex-wrap items-center gap-2">
                <span className="sub text-xs font-semibold">The paper is:</span>
                <Picker title="The paper is" className="max-w-[260px]" value={paperTrue} onChange={setPaperTrue}
                  options={[...PRESETS.map(([h, l]) => ({ value: h, label: l, group: 'Paper tones' })), ...papers.filter((p) => !PRESETS.some(([h]) => h === p.tint_hex)).map((p) => ({ value: p.tint_hex, label: p.name, group: 'My papers' }))]} />
                {paperPhoto && <span className="chip"><b>PHOTO</b><span className="inline-block h-3 w-3 rounded-full" style={{ background: correct(paperPhoto.rgb, null), border: '1px solid var(--ink)' }} /> → <span className="inline-block h-3 w-3 rounded-full" style={{ background: paperTrue, border: '1px solid var(--ink)' }} /></span>}
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn primary" disabled={!paperPhoto} onClick={() => setStep('swatches')}>Next: swatches</button>
                <button type="button" className="btn small ghost" onClick={() => { setPaperPhoto(null); setStep('swatches'); }}>Skip calibration</button>
              </div>
            </div>
          )}

          {step === 'swatches' && (
            <div className="grid gap-2">
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className="filter" aria-pressed={tool === 'grid'} onClick={() => setTool('grid')}><Grid3x3 size={13} className="mr-1 inline" />Grid (whole card)</button>
                <button type="button" className="filter" aria-pressed={tool === 'tap'} onClick={() => setTool('tap')}><Hand size={13} className="mr-1 inline" />Tap one by one</button>
              </div>
              {tool === 'grid' ? (
                <>
                  <p className="sub text-sm">{quad ? 'Drag the 4 purple corners onto the outer corners of the swatch grid (works on tilted photos). Tap a dot to skip that spot.' : 'Drag a box around all the swatches, edge to edge.'}</p>
                  <div className="flex flex-wrap items-center gap-3">
                    {stepper('Rows', rows, setRows)}
                    {stepper('Columns', cols, setCols)}
                    <button type="button" className="filter" aria-pressed={byColumn} onClick={() => setByColumn(!byColumn)}>{byColumn ? 'Order: column by column' : 'Order: row by row'}</button>
                    <label className="flex items-center gap-1 text-sm"><span className="sub text-xs font-semibold">First swatch is</span>
                      <select className="select !w-auto !py-1" value={start} onChange={(e) => setStart(+e.target.value)}>
                        {colors.map((c, i) => <option key={c.id} value={i}>{c.code}{c.name ? ` ${c.name}` : ''}</option>)}
                      </select>
                    </label>
                    {quad && <button type="button" className="btn small ghost" onClick={() => { setQuad(null); setSkip(new Set()); }}><RotateCcw size={14} /> Redraw</button>}
                  </div>
                </>
              ) : (
                <p className="sub text-sm">Tap the center of each swatch. Now: <b>{colors[tapIdx]?.code}</b> {colors[tapIdx]?.name} ({tapIdx + 1} of {colors.length}).
                  <button type="button" className="ml-2 underline" onClick={() => setTapIdx((i) => Math.max(0, i - 1))}>back</button>
                  <button type="button" className="ml-2 underline" onClick={() => setTapIdx((i) => Math.min(colors.length - 1, i + 1))}>skip</button>
                </p>
              )}
              <button type="button" className="btn primary justify-self-start" disabled={!sampled.length} onClick={() => setStep('review')}>Review {sampled.length} colors</button>
            </div>
          )}

          {/* the photo with overlays */}
          {step !== 'review' && (
            <div className="relative mx-auto touch-none select-none" style={{ width: 'fit-content', maxWidth: '100%' }}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}>
              <canvas ref={canvasRef} className="block rounded-2xl" style={{ maxWidth: '100%', maxHeight: '62dvh', width: 'auto', border: '2.5px solid var(--ink)' }} />
              {step === 'calibrate' && paperPhoto && <Dot p={paperPhoto.p} color="#ffffff" label="paper" />}
              {step === 'swatches' && tool === 'grid' && quad && (
                <>
                  <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1 1" preserveAspectRatio="none">
                    <polygon points={`${quad.tl.x},${quad.tl.y} ${quad.tr.x},${quad.tr.y} ${quad.br.x},${quad.br.y} ${quad.bl.x},${quad.bl.y}`} fill="rgba(143,111,232,.08)" stroke="#8f6fe8" strokeWidth="0.004" strokeDasharray="0.012 0.008" />
                  </svg>
                  {gridCells(quad, rows, cols, byColumn).map((g) => {
                    const k = `${g.r}-${g.c}`;
                    const s = sampled.find((x) => x.cell === k);
                    return <Dot key={k} p={g.p} color={skip.has(k) ? 'transparent' : s?.hex ?? 'transparent'} label={skip.has(k) ? '×' : s?.color.code ?? ''} small />;
                  })}
                  {(['tl', 'tr', 'br', 'bl'] as const).map((k) => (
                    <span key={k} className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${quad[k].x * 100}%`, top: `${quad[k].y * 100}%`, border: '3px solid #fff', background: '#8f6fe8', boxShadow: '0 0 0 2px #2f2734' }} />
                  ))}
                </>
              )}
              {step === 'swatches' && tool === 'tap' && sampled.map((s) => <Dot key={s.color.id} p={s.p} color={s.hex} label={s.color.code} small />)}
            </div>
          )}

          {step === 'review' && (
            <div className="grid gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="sub text-xs font-semibold">Save as:</span>
                <button type="button" className="filter" aria-pressed={target === 'chart'} onClick={() => setTarget('chart')}>Chart color</button>
                <button type="button" className="filter" aria-pressed={target === 'paper'} onClick={() => setTarget('paper')}>How it looks on paper</button>
                <span className="sub text-xs">{target === 'chart' ? 'For sets with no published colors (Arrtx, Gansai Tambi…).' : 'Keeps the brand’s chart color and adds your real swatch next to it.'}</span>
              </div>
              <p className="sub text-sm">Left half = your swatch, right half = what’s saved now. Tap a flower to fine-tune it, or untick to leave it out.</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {sampled.map((s) => {
                  const off = excluded.has(s.color.id);
                  const current = target === 'chart' ? s.color.hex : s.color.paper_hex ?? s.color.hex;
                  return (
                    <div key={s.color.id} className="flex items-center gap-2 rounded-2xl p-1.5" style={{ border: '2px solid var(--ink)', background: 'var(--field)', opacity: off ? 0.45 : 1 }}>
                      <button type="button" onClick={() => setEditing(s.color)} aria-label={`Fine-tune ${s.color.code}`}>
                        <Flower hex={s.hex} split={isHex(current) && current !== s.hex ? current : undefined} size={44} stroke={2.5} />
                      </button>
                      <span className="min-w-0 flex-1 leading-tight">
                        <b className="block font-[family-name:var(--font-display)] text-lg">{s.color.code}</b>
                        <span className="sub block truncate text-xs">{s.hex}{s.color.name ? ` · ${s.color.name}` : ''}</span>
                      </span>
                      <input type="checkbox" checked={!off} aria-label={`Include ${s.color.code}`} onChange={() => setExcluded((x) => { const n = new Set(x); if (n.has(s.color.id)) n.delete(s.color.id); else n.add(s.color.id); return n; })} />
                    </div>
                  );
                })}
              </div>
              <button type="button" className="btn primary justify-self-start" disabled={busy} onClick={save}>
                <Check size={18} /> {busy ? 'Saving…' : `Save ${sampled.filter((s) => !excluded.has(s.color.id)).length} colors`}
              </button>
            </div>
          )}
        </>
      )}
      {editing && (
        <Sheet title={`Fine-tune ${editing.code}`} onClose={() => setEditing(null)}>
          <TuneColor initial={sampled.find((s) => s.color.id === editing.id)?.hex ?? '#cccccc'} onSave={(h) => { setOverrides((o) => ({ ...o, [editing.id]: h })); setEditing(null); }} />
        </Sheet>
      )}
    </section>
  );
}

function Dot({ p, color, label, small }: { p: Pt; color: string; label: string; small?: boolean }) {
  const size = small ? 22 : 28;
  return (
    <span className="pointer-events-none absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full text-[9px] font-bold"
      style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: size, height: size, background: color, border: '2.5px solid #fff', boxShadow: '0 0 0 2px #2f2734', color: '#2f2734' }}>
      <span className="absolute top-full mt-0.5 rounded px-0.5 whitespace-nowrap" style={{ background: 'rgba(255,255,255,.85)' }}>{label}</span>
    </span>
  );
}

function TuneColor({ initial, onSave }: { initial: string; onSave: (hex: string) => void }) {
  const [hex, setHex] = useState<string | null>(initial);
  return (
    <div className="grid gap-3">
      <ColorEditor value={hex} compareTo={initial} onChange={setHex} />
      <button type="button" className="btn primary justify-self-start" disabled={!isHex(hex)} onClick={() => isHex(hex) && onSave(hex)}>Use this color</button>
    </div>
  );
}
