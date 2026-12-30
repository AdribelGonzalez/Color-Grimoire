'use client';
// "Colors used" on a planned page: named sections (Wood, Quilt, Skin…), each a row of
// marker chips. Built to be screenshotted for videos: Screenshot view shows only the
// sections on a clean card, and Save image draws the same card as a crisp PNG.
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Camera, Check, CircleDashed, Download, Moon, Pencil, Plus, Printer, Sun, Trash2, X } from 'lucide-react';
import type { StashEntry } from '@/lib/data';
import { addSection, colorKey, deleteSection, loadSections, updateSection, type PageSection, type SectionColor } from '@/lib/sections';
import { printBlocked } from '@/lib/templates/pdf';
import { Flower } from './Flower';
import { ErrorNote, Loading, Sheet, useAsync, useToast } from './ui';

const IDEAS = ['Skin', 'Hair', 'Wood', 'Leaves', 'Sky', 'Background', 'Clothes', 'Flowers'];

export function ColorSections({ projectId, title, eyebrow, readOnly, pinColors, paletteColors, entries }: {
  projectId: string;
  title: string;
  eyebrow?: string;
  readOnly?: boolean;
  pinColors: SectionColor[];
  paletteColors: SectionColor[];
  entries: StashEntry[];
}) {
  const toast = useToast();
  const list = useAsync(() => loadSections(projectId), [projectId]);
  const sections = list.data ?? [];
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [picking, setPicking] = useState<PageSection | null>(null);
  const [shot, setShot] = useState(false);

  const set = (next: PageSection[]) => list.setData(next);
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); list.reload(); } };

  async function add(n = name) {
    const clean = n.trim();
    if (!clean) return;
    setName('');
    await run(async () => {
      const s = await addSection(projectId, clean, (sections.at(-1)?.sort_order ?? -1) + 1);
      set([...sections, { ...s, colors: [] }]);
      setPicking({ ...s, colors: [] });
    });
  }
  async function saveColors(s: PageSection, colors: SectionColor[]) {
    set(sections.map((x) => (x.id === s.id ? { ...x, colors } : x)));
    await run(() => updateSection(s.id, { colors }));
  }
  async function rename() {
    if (!renaming) return;
    const { id, name: n } = renaming;
    setRenaming(null);
    if (!n.trim()) return;
    set(sections.map((x) => (x.id === id ? { ...x, name: n.trim() } : x)));
    await run(() => updateSection(id, { name: n.trim() }));
  }
  async function move(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= sections.length) return;
    const next = [...sections];
    [next[i], next[j]] = [next[j], next[i]];
    const renumbered = next.map((s, k) => ({ ...s, sort_order: k }));
    set(renumbered);
    await run(() => Promise.all(renumbered.map((s) => updateSection(s.id, { sort_order: s.sort_order }))));
  }
  async function remove(s: PageSection) {
    if (!confirm(`Delete the “${s.name}” section?`)) return;
    set(sections.filter((x) => x.id !== s.id));
    await run(() => deleteSection(s.id));
  }

  if (list.loading && !list.data) return <section className="card"><Loading what="colors used" /></section>;
  if (list.error) return <section className="card"><ErrorNote error={list.error} /></section>;
  if (list.data === null) {
    return readOnly ? null : (
      <section className="card grid gap-2">
        <h2 className="text-[1.6rem]">Colors used</h2>
        <p className="note">Run update <b>017_page_color_sections.sql</b> in the Supabase SQL Editor to turn on color sections.</p>
      </section>
    );
  }
  if (readOnly && !sections.length) return null;
  const hasColors = sections.some((s) => s.colors.length);

  return (
    <section className="card grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[1.6rem]">Colors used</h2>
        </div>
        {hasColors && <button className="btn small primary" onClick={() => setShot(true)}><Camera size={15} /> Screenshot view</button>}
      </div>

      {sections.map((s, i) => (
        <div key={s.id} className="grid gap-2 rounded-2xl p-2.5" style={{ border: '2px solid var(--ink)', background: 'var(--field)' }}>
          <div className="flex flex-wrap items-center gap-1.5">
            {renaming?.id === s.id ? (
              <form className="flex flex-1 gap-1.5" onSubmit={(e) => { e.preventDefault(); rename(); }}>
                <input className="input !py-1" autoFocus value={renaming.name} onChange={(e) => setRenaming({ id: s.id, name: e.target.value })} onBlur={rename} />
                <button className="btn small icon" aria-label="Save name"><Check size={15} /></button>
              </form>
            ) : (
              <h3 className="mr-auto text-[1.35rem] leading-tight">{s.name}</h3>
            )}
            {!readOnly && renaming?.id !== s.id && (
              <>
                <button className="btn small" onClick={() => setPicking(s)}><Plus size={14} /> Colors</button>
                <button className="btn small icon" aria-label={`Rename ${s.name}`} onClick={() => setRenaming({ id: s.id, name: s.name })}><Pencil size={14} /></button>
                <button className="btn small icon" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={14} /></button>
                <button className="btn small icon" aria-label="Move down" disabled={i === sections.length - 1} onClick={() => move(i, 1)}><ArrowDown size={14} /></button>
                <button className="btn small icon" aria-label={`Delete ${s.name}`} onClick={() => remove(s)}><Trash2 size={14} /></button>
              </>
            )}
          </div>
          {s.colors.length ? (
            <div className="flex flex-wrap gap-1.5">
              {s.colors.map((c) => (
                <ColorChip key={colorKey(c)} c={c} onRemove={readOnly ? undefined : () => saveColors(s, s.colors.filter((x) => colorKey(x) !== colorKey(c)))} />
              ))}
            </div>
          ) : <p className="sub">No colors yet.</p>}
        </div>
      ))}

      {!readOnly && (
        <div className="grid gap-2">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <input className="input" placeholder="New section, like Wood or Quilt" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn" disabled={!name.trim()}><Plus size={16} /> Add</button>
          </form>
          {sections.length === 0 && (
            <div className="flex flex-wrap gap-1.5">
              {IDEAS.map((n) => <button key={n} className="filter" onClick={() => add(n)}>{n}</button>)}
            </div>
          )}
        </div>
      )}

      {picking && (
        <PickColors
          section={picking}
          pinColors={pinColors}
          paletteColors={paletteColors}
          entries={entries}
          onClose={() => setPicking(null)}
          onDone={(colors) => { const s = sections.find((x) => x.id === picking.id) ?? picking; setPicking(null); saveColors(s, colors); }}
        />
      )}
      {shot && <ScreenshotView title={title} eyebrow={eyebrow} sections={sections.filter((s) => s.colors.length)} onClose={() => setShot(false)} />}
    </section>
  );
}

function ColorChip({ c, onRemove }: { c: SectionColor; onRemove?: () => void }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full py-0.5 pr-1 pl-1.5" style={{ border: '2px solid var(--ink)', background: 'var(--card)' }} title={[c.name, c.line].filter(Boolean).join(' · ') || undefined}>
      <span className="inline-block h-4 w-4 rounded-full" style={{ background: c.hex, border: '1.5px solid var(--ink)' }} />
      <b className="font-[family-name:var(--font-display)] text-[1.05rem] leading-none tracking-wide">{c.code}</b>
      {onRemove ? (
        <button className="grid h-5 w-5 place-items-center rounded-full" style={{ color: 'var(--ink-soft)' }} aria-label={`Remove ${c.code}`} onClick={onRemove}><X size={13} /></button>
      ) : <span className="w-1" />}
    </span>
  );
}

/* ---------- pick markers for one section ---------- */
const fromEntry = (e: StashEntry): SectionColor => ({ hex: e.hex!, code: e.code || e.name, name: e.name || null, line: `${e.brand} ${e.line}`.trim() || null });

function PickColors({ section, pinColors, paletteColors, entries, onClose, onDone }: {
  section: PageSection; pinColors: SectionColor[]; paletteColors: SectionColor[]; entries: StashEntry[];
  onClose: () => void; onDone: (colors: SectionColor[]) => void;
}) {
  const [chosen, setChosen] = useState<SectionColor[]>(section.colors);
  const [q, setQ] = useState('');
  const keys = new Set(chosen.map(colorKey));
  const toggle = (c: SectionColor) => setChosen((cur) => (cur.some((x) => colorKey(x) === colorKey(c)) ? cur.filter((x) => colorKey(x) !== colorKey(c)) : [...cur, c]));
  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    return entries.filter((e) => !s || [e.code, e.altCode, e.name, e.brand, e.line, ...e.tags].some((v) => v?.toLowerCase().includes(s))).slice(0, 160);
  }, [entries, q]);

  const Tile = ({ c, tilt }: { c: SectionColor; tilt?: string }) => {
    const on = keys.has(colorKey(c));
    return (
      <button className="swatch-btn relative" aria-pressed={on} style={on ? { borderColor: 'var(--ink)', background: 'var(--lav-soft)' } : undefined} onClick={() => toggle(c)}>
        <Flower hex={c.hex} size={34} stroke={2.5} tilt={tilt} />
        <b className="!text-[.95rem]">{c.code}</b>
        {on && <span className="absolute top-0.5 right-0.5 grid h-4 w-4 place-items-center rounded-full" style={{ background: 'var(--ink)', color: 'var(--on-ink)' }}><Check size={11} /></span>}
      </button>
    );
  };

  return (
    <Sheet title={`Colors for “${section.name}”`} onClose={onClose}>
      <div className="grid gap-3">
        {chosen.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {chosen.map((c) => <ColorChip key={colorKey(c)} c={c} onRemove={() => toggle(c)} />)}
          </div>
        )}
        {pinColors.length > 0 && (
          <div className="grid gap-1">
            <h3 className="text-[1.2rem]">On this page</h3>
            <div className="grid grid-cols-5 gap-1 sm:grid-cols-7">{pinColors.map((c) => <Tile key={colorKey(c)} c={c} />)}</div>
          </div>
        )}
        {paletteColors.length > 0 && (
          <div className="grid gap-1">
            <h3 className="text-[1.2rem]">From the palette</h3>
            <div className="grid grid-cols-5 gap-1 sm:grid-cols-7">{paletteColors.map((c) => <Tile key={colorKey(c)} c={c} />)}</div>
          </div>
        )}
        <div className="grid gap-1">
          <h3 className="text-[1.2rem]">My stash</h3>
          <input className="input" type="search" placeholder="Search code, name, tag" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="grid max-h-[40dvh] grid-cols-5 gap-1 overflow-auto sm:grid-cols-7">
            {found.map((e) => <Tile key={e.key} c={fromEntry(e)} tilt={e.key} />)}
          </div>
        </div>
        <div className="sticky bottom-0 flex gap-2 pt-1" style={{ background: 'var(--card)' }}>
          <button className="btn primary" onClick={() => onDone(chosen)}><Check size={16} /> Done · {chosen.length} {chosen.length === 1 ? 'color' : 'colors'}</button>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Sheet>
  );
}

/* ---------- screenshot view + PNG ---------- */
const THEMES = {
  day: { ground: '#f1ecff', card: '#fffbf3', ink: '#2f2734', soft: '#6b6076', chip: '#ffffff', line: '#d6cbfa', accent: '#8f6fe8' },
  night: { ground: '#1d1729', card: '#2a2140', ink: '#f1e6cc', soft: '#b9abcf', chip: '#221a35', line: '#4a3c66', accent: '#f2c66d' },
} as const;
type ThemeName = keyof typeof THEMES;

/** What the card shows: named groups of marker chips (page sections, or a palette's sets). */
export type CardSection = { id: string; name: string; colors: SectionColor[] };

/** Full-screen card of marker chips: screenshot it, save it as a PNG, or print it.
 *  "Blank dots" leaves every dot empty so the printout becomes a swatch card to color in. */
export function ScreenshotView({ title, eyebrow, sections, onClose, startBlank = false }: { title: string; eyebrow?: string; sections: CardSection[]; onClose: () => void; startBlank?: boolean }) {
  const toast = useToast();
  const [theme, setTheme] = useState<ThemeName>('day');
  const [blank, setBlank] = useState(startBlank);
  const [showTitle, setShowTitle] = useState(true);
  const [controls, setControls] = useState(true);
  const [busy, setBusy] = useState(false);
  const t = THEMES[theme];

  async function save(theme: ThemeName) {
    setBusy(true);
    try {
      const blob = await drawSections({ title: showTitle ? title : null, eyebrow: showTitle ? eyebrow ?? null : null, sections, theme, blank });
      const file = new File([blob], `${(title || 'colors').replace(/[^\w-]+/g, '-').toLowerCase()}-colors.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title }); } catch { /* share sheet closed */ }
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        toast('Image saved');
      }
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not make the image'); } finally { setBusy(false); }
  }

  return (
    <div id="print-card" className="fixed inset-0 z-50 overflow-auto" style={{ background: t.ground }} onClick={() => !controls && setControls(true)}>
      <style>{`
        @page { margin: 0.4in; }
        @media print {
          body * { visibility: hidden !important; }
          #print-card, #print-card * { visibility: visible !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
          #print-card { position: absolute !important; inset: 0 auto auto 0 !important; width: 100%; overflow: visible !important; background: #fff !important; }
          #print-card .no-print { display: none !important; }
        }
      `}</style>
      <div className="mx-auto grid min-h-full max-w-[560px] content-center gap-4 p-4" style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 16px)', paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}>
        <div className="grid gap-0 rounded-[22px] px-5 py-4" style={{ background: t.card, border: `3px solid ${t.ink}`, color: t.ink }}>
          {showTitle && (
            <div className="mb-2">
              {eyebrow && <div className="font-[family-name:var(--font-display)] text-[1rem] font-bold tracking-wider uppercase" style={{ color: t.accent }}>{eyebrow}</div>}
              <div className="font-[family-name:var(--font-display)] text-[1.9rem] leading-tight font-bold">{title}</div>
            </div>
          )}
          {sections.map((s, i) => (
            <div key={s.id} className="grid gap-2 py-3" style={i ? { borderTop: `2px dashed ${t.line}` } : undefined}>
              <div className="font-[family-name:var(--font-display)] text-[1.45rem] leading-none font-bold">{s.name}</div>
              <div className="flex flex-wrap gap-1.5">
                {s.colors.map((c) => (
                  <span key={colorKey(c)} className="inline-flex items-center gap-1.5 rounded-full py-[3px] pr-2.5 pl-1.5" style={{ border: `2px solid ${t.ink}`, background: t.chip }}>
                    <span className={`inline-block rounded-full ${blank ? 'h-7 w-7' : 'h-[18px] w-[18px]'}`} style={{ background: blank ? t.chip : c.hex, border: `1.5px solid ${t.ink}` }} />
                    <b className="font-[family-name:var(--font-body)] text-[.95rem] leading-none font-semibold">{c.code}</b>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
        {controls ? (
          <div className="no-print flex flex-wrap justify-center gap-2" onClick={(e) => e.stopPropagation()}>
            <button className="btn small" aria-pressed={blank} onClick={() => setBlank(!blank)} title="Empty dots to swatch your markers on paper"><CircleDashed size={15} /> {blank ? 'Show colors' : 'Blank dots'}</button>
            <button className="btn small" disabled={busy} onClick={() => { if (printBlocked()) { save('day'); return; } if (theme === 'night') setTheme('day'); setTimeout(() => window.print(), 60); }}><Printer size={15} /> Print</button>
            <button className="btn small" onClick={() => setTheme(theme === 'day' ? 'night' : 'day')}>{theme === 'day' ? <Moon size={15} /> : <Sun size={15} />} {theme === 'day' ? 'Night' : 'Day'}</button>
            <button className="btn small" onClick={() => setShowTitle(!showTitle)}>{showTitle ? 'Hide title' : 'Show title'}</button>
            <button className="btn small primary" disabled={busy} onClick={() => save(theme)}><Download size={15} /> {busy ? 'Drawing…' : 'Save image'}</button>
            <button className="btn small" onClick={() => setControls(false)}>Hide buttons</button>
            <button className="btn small" onClick={onClose}><X size={15} /> Close</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Draws the sections card as a 1080px-wide PNG (fits a vertical video frame). */
async function drawSections({ title, eyebrow, sections, theme, blank }: { title: string | null; eyebrow: string | null; sections: CardSection[]; theme: ThemeName; blank?: boolean }): Promise<Blob> {
  const t = THEMES[theme];
  await document.fonts?.ready;
  const display = '"Gaegu", "Chalkboard SE", "Comic Sans MS", cursive';
  const body = '"Mali", "Chalkboard SE", "Trebuchet MS", system-ui, sans-serif';
  const W = 1080, M = 40, P = 56; // outer margin, inner padding
  const chipH = 66, chipGap = 16, dotR = 19, codeFont = `600 34px ${body}`;
  const inner = W - 2 * (M + P);
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d')!;

  // lay out first, to know the height
  ctx.font = codeFont;
  type Row = { x: number; y: number; c: SectionColor; w: number };
  const blocks: { name: string; y: number; chips: Row[] }[] = [];
  let y = M + P;
  if (title) {
    if (eyebrow) y += 40;
    y += 80;
  }
  sections.forEach((s, i) => {
    if (i || title) y += 34; // divider space
    const nameY = y;
    y += 62;
    let x = 0;
    const chips: Row[] = [];
    for (const c of s.colors) {
      const w = 12 + dotR * 2 + 14 + ctx.measureText(c.code).width + 26;
      if (x && x + w > inner) { x = 0; y += chipH + chipGap; }
      chips.push({ x, y, c, w });
      x += w + chipGap;
    }
    y += chipH;
    blocks.push({ name: s.name, y: nameY, chips });
  });
  const H = y + P + M;
  cv.width = W; cv.height = H;

  const rr = (x: number, y: number, w: number, h: number, r: number) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
  ctx.fillStyle = t.ground; ctx.fillRect(0, 0, W, H);
  rr(M, M, W - 2 * M, H - 2 * M, 44); ctx.fillStyle = t.card; ctx.fill();
  ctx.lineWidth = 6; ctx.strokeStyle = t.ink; ctx.stroke();

  const left = M + P;
  ctx.textBaseline = 'alphabetic';
  let ty = M + P;
  if (title) {
    if (eyebrow) {
      ctx.font = `700 34px ${display}`; ctx.fillStyle = t.accent;
      ctx.fillText(fit(ctx, eyebrow.toUpperCase(), inner), left, ty + 30); ty += 40;
    }
    ctx.font = `700 66px ${display}`; ctx.fillStyle = t.ink;
    ctx.fillText(fit(ctx, title, inner), left, ty + 60);
  }
  blocks.forEach((b, i) => {
    if (i || title) {
      ctx.save(); ctx.strokeStyle = t.line; ctx.lineWidth = 4; ctx.setLineDash([14, 10]);
      ctx.beginPath(); ctx.moveTo(left, b.y - 17); ctx.lineTo(W - left, b.y - 17); ctx.stroke(); ctx.restore();
    }
    ctx.font = `700 52px ${display}`; ctx.fillStyle = t.ink;
    ctx.fillText(fit(ctx, b.name, inner), left, b.y + 44);
    for (const r of b.chips) {
      const cx = left + r.x, cy = r.y;
      rr(cx, cy, r.w, chipH, chipH / 2); ctx.fillStyle = t.chip; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = t.ink; ctx.stroke();
      ctx.beginPath(); ctx.arc(cx + 12 + dotR, cy + chipH / 2, dotR, 0, Math.PI * 2);
      ctx.fillStyle = blank ? t.chip : r.c.hex; ctx.fill(); ctx.lineWidth = 3; ctx.stroke();
      ctx.font = codeFont; ctx.fillStyle = t.ink; ctx.textBaseline = 'middle';
      ctx.fillText(r.c.code, cx + 12 + dotR * 2 + 14, cy + chipH / 2 + 2);
      ctx.textBaseline = 'alphabetic';
    }
  });
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the image'))), 'image/png'));
}

function fit(ctx: CanvasRenderingContext2D, s: string, max: number) {
  if (ctx.measureText(s).width <= max) return s;
  while (s.length > 1 && ctx.measureText(s + '…').width > max) s = s.slice(0, -1);
  return s + '…';
}
