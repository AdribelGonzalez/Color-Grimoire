'use client';
// Shading for one color of a palette: its lighter and darker markers as a ramp, and the color-theory
// highlight and shadow. Tap one to add it to the palette (it goes right after the color).
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, Moon, Sun } from 'lucide-react';
import type { StashEntry } from '@/lib/data';
import type { Indexed } from '@/lib/match';
import type { BlendLine } from '@/lib/ohuhu';
import { blendLines, shadingFor } from '@/lib/shading';
import { loadToneEdits, type Tone } from '@/lib/undertone';
import { Flower } from './Flower';

export function ShadingStrip({ hex, label, self, pool, prefer, has, onAdd }: {
  hex: string;
  label: string;
  /** the color as a marker of mine (null when it's only a hex) */
  self: StashEntry | null;
  /** the colors to shade with */
  pool: Indexed[];
  prefer?: (e: StashEntry) => boolean;
  /** already in the palette */
  has: (e: StashEntry) => boolean;
  /** add these; order: every color the strip offers, light to dark, so they land in order */
  onAdd: (es: StashEntry[], order: string[]) => void;
}) {
  const [ctx, setCtx] = useState<{ blends: BlendLine[]; edits: Map<string, Tone> } | null>(null);
  useEffect(() => {
    let on = true;
    Promise.all([blendLines().catch(() => []), loadToneEdits().catch(() => new Map<string, Tone>())])
      .then(([blends, edits]) => on && setCtx({ blends, edits }));
    return () => { on = false; };
  }, []);
  const sh = useMemo(() => (ctx ? shadingFor(pool, hex, self, { ...ctx, prefer }) : null), [ctx, pool, hex, self, prefer]);
  const order = useMemo(() => {
    if (!sh) return [];
    const L = new Map(pool.map((x) => [x.e.key, x.lab[0]]));
    const all = [...sh.lighter, ...sh.darker, sh.highlight, sh.shadow].filter((e): e is StashEntry => !!e);
    return [...new Set(all.map((e) => e.key))].sort((a, b) => (L.get(b) ?? 0) - (L.get(a) ?? 0));
  }, [sh, pool]);

  if (!sh) return <div className="shade-strip"><p className="sub text-sm">Finding shades…</p></div>;
  const ramp = [...sh.lighter, ...sh.darker];
  const missing = ramp.filter((e) => !has(e));
  const pick = (e: StashEntry, note?: ReactNode) => {
    const added = has(e);
    return (
      <button type="button" className="shade-pick" disabled={added} onClick={() => onAdd([e], order)}
        aria-label={`${added ? 'Already in the palette' : 'Add'}: ${e.code || e.name}${e.name && e.code ? ' ' + e.name : ''}`} title={e.name || e.code}>
        <span className="relative">
          <Flower hex={e.hex} size={34} stroke={2} tilt={e.key} />
          {added && <span className="shade-check"><Check size={10} strokeWidth={3.5} /></span>}
        </span>
        <b>{e.code || e.name}</b>
        {note && <small>{note}</small>}
      </button>
    );
  };
  return (
    <div className="shade-strip">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="sub text-xs font-semibold">Lighter and darker</span>
        {missing.length > 1 && <button type="button" className="link-btn text-sm" onClick={() => onAdd(missing, order)}>Add the whole ramp</button>}
      </div>
      {ramp.length ? (
        <ul className="shade-ramp">
          {sh.lighter.map((e) => <li key={e.key}>{pick(e)}</li>)}
          <li><span className="shade-pick shade-self" title={label}><Flower hex={hex} size={34} stroke={2} face tilt={hex} /><b>{label}</b></span></li>
          {sh.darker.map((e) => <li key={e.key}>{pick(e)}</li>)}
        </ul>
      ) : (
        <p className="sub text-sm">No lighter or darker color of this kind in your supplies.</p>
      )}
      {(sh.highlight || sh.shadow) && (
        <>
          <span className="sub text-xs font-semibold">Color-theory picks</span>
          <div className="flex flex-wrap gap-1">
            {sh.highlight && pick(sh.highlight, <><Sun size={9} className="inline" /> highlight, warmer</>)}
            {sh.shadow && pick(sh.shadow, <><Moon size={9} className="inline" /> shadow, cooler</>)}
          </div>
        </>
      )}
    </div>
  );
}
