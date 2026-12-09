'use client';
// From a color's sheet straight into palettes: build a palette around it (the generator, with it locked as
// the main color), start a new palette with it, or add it to one I already have.
import { useState } from 'react';
import Link from 'next/link';
import { Check, Dices, Palette as PaletteIcon, Plus } from 'lucide-react';
import { addToPalette, loadPalettes, type Palette } from '@/lib/palettes';
import type { StashEntry } from '@/lib/data';
import { Flower } from './Flower';
import { useToast } from './ui';

export function PaletteActions({ entry }: { entry: StashEntry }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Palette[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const label = entry.code || entry.name;
  const has = (p: Palette) => added.includes(p.id) || p.palette_colors.some((c) => c.source_key === entry.key || (!!c.label && c.label === label));

  function toggle() {
    setOpen(!open);
    if (!list) loadPalettes().then(setList).catch((e) => setErr(e instanceof Error ? e.message : 'Could not open your palettes'));
  }
  async function add(p: Palette) {
    setBusy(p.id);
    try {
      await addToPalette(p.id, { hex: entry.hex!, label, source_key: entry.key });
      setAdded((a) => [...a, p.id]);
      toast(`Added ${label} to ${p.name} ✓`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not add it'); }
    setBusy(null);
  }

  return (
    <div className="mb-4 grid gap-2">
      <div className="flex flex-wrap justify-center gap-2">
        <Link className="btn small" href={`/palettes/new?mode=gen&key=${encodeURIComponent(entry.key)}&hex=${encodeURIComponent(entry.hex!)}`}><Dices size={15} /> Build around it</Link>
        <Link className="btn small" href={`/palettes/new?keys=${encodeURIComponent(entry.key)}`}><Plus size={15} /> Start a palette</Link>
        <button type="button" className="btn small" aria-expanded={open} onClick={toggle}><PaletteIcon size={15} /> Add to a palette</button>
      </div>
      {open && (
        <div className="grid max-h-72 gap-1 overflow-y-auto rounded-2xl p-2" style={{ border: '2px solid var(--ink)', background: 'var(--card)' }}>
          {err ? <p className="sub text-sm">{err}</p> : !list ? <p className="sub text-sm">Opening your palettes…</p> : !list.length ? <p className="sub text-sm">No palettes yet. Use Start a palette.</p> : list.map((p) => {
            const already = has(p);
            return (
              <button key={p.id} type="button" className="flex items-center gap-2 rounded-xl px-2 py-1 text-left" disabled={already || busy === p.id} onClick={() => add(p)}
                style={{ opacity: already ? 0.6 : 1 }} title={already ? `${label} is already in it` : `Add ${label} to ${p.name}`}>
                <span className="flex shrink-0 -space-x-1.5">{p.palette_colors.slice(0, 6).map((c, i) => <Flower key={i} hex={c.hex} size={20} stroke={2} />)}</span>
                <b className="min-w-0 flex-1 truncate font-[family-name:var(--font-display)]">{p.name}</b>
                {already ? <Check size={16} aria-label="Already in it" /> : <Plus size={16} aria-hidden />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
