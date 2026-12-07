'use client';
// Search inside the page planner: a code, name, mood, tag… Tap a result and it goes where it belongs:
// a color becomes the brush, a palette becomes the page's palette, a blend the brush, inspiration joins the page.
import { useMemo, useState } from 'react';
import { hexToLab, isHex } from '@/lib/color';
import { loadTagIndex, searchAll, type TagIndex } from '@/lib/tags';
import type { StashEntry } from '@/lib/data';
import type { PinBlend } from '@/lib/pinBlend';
import { Flower } from './Flower';
import { Thumb } from './Thumb';
import { SearchBox } from './SearchBox';

export function PlanSearch({ onColor, onPalette, onBlend, onInspiration }: {
  onColor: (e: StashEntry) => void;
  onPalette: (id: string) => void;
  onBlend: (b: PinBlend) => void;
  onInspiration: (id: string) => void;
}) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState<TagIndex | null>(null);
  const [loading, setLoading] = useState(false);
  const typing = (v: string) => {
    setQ(v);
    if (!idx && !loading && v.trim()) { setLoading(true); loadTagIndex().then(setIdx).finally(() => setLoading(false)); }
  };
  const hit = useMemo(() => (idx && q.trim() ? searchAll(idx, q) : null), [idx, q]);
  const none = hit && !hit.colors.length && !hit.palettes.length && !hit.blends.length && !hit.inspiration.length;
  const blendOf = (b: TagIndex['blends'][number]): PinBlend => {
    const colors = (b.colors ?? []).filter((c): c is { hex: string; code?: string; name?: string; key?: string | null } => !!c && isHex(c.hex))
      .map((c) => ({ code: c.code ?? '', hex: c.hex.toLowerCase(), name: c.name ?? '', key: c.key ?? null }));
    if (colors.length > 1 && hexToLab(colors[0].hex)[0] < hexToLab(colors[colors.length - 1].hex)[0]) colors.reverse();
    return { id: b.id, name: b.name, aim: null, colors };
  };
  return (
    <section className="card grid gap-2 !p-3">
      <SearchBox value={q} onChange={typing} />
      {loading && <p className="sub text-sm">…</p>}
      {none && <p className="sub text-sm">Nothing found</p>}
      {hit && (
        <div className="grid gap-2">
          {hit.colors.length > 0 && (
            <div className="scroll-x !gap-2">
              {hit.colors.slice(0, 24).map((e) => (
                <button key={e.key} type="button" className="grid w-[58px] justify-items-center gap-0.5" onClick={() => onColor(e)} title={e.name}>
                  <Flower hex={e.hex} size={38} stroke={2} />
                  <b className="font-[family-name:var(--font-display)] text-sm leading-none">{e.code || e.name}</b>
                </button>
              ))}
            </div>
          )}
          {hit.palettes.slice(0, 6).map((p) => (
            <button key={p.id} type="button" className="grid gap-1 rounded-xl p-1.5 text-left" style={{ border: '2px solid var(--ink)' }} onClick={() => onPalette(p.id)}>
              <b className="font-[family-name:var(--font-display)] leading-none">{p.name}</b>
              <span className="flex h-4 overflow-hidden rounded-full" style={{ border: '1.5px solid var(--ink)' }}>{p.palette_colors.slice(0, 12).map((c) => <i key={c.id} className="flex-1" style={{ background: c.hex }} />)}</span>
            </button>
          ))}
          {hit.blends.slice(0, 6).map((b) => {
            const pb = blendOf(b);
            return pb.colors.length ? (
              <button key={b.id} type="button" className="grid gap-1 rounded-xl p-1.5 text-left" style={{ border: '2px solid var(--ink)' }} onClick={() => onBlend(pb)}>
                <b className="font-[family-name:var(--font-display)] leading-none">{b.name}</b>
                <span className="flex h-4 overflow-hidden rounded-full" style={{ border: '1.5px solid var(--ink)' }}>{pb.colors.map((c, i) => <i key={i} className="flex-1" style={{ background: c.hex }} />)}</span>
              </button>
            ) : null;
          })}
          {hit.inspiration.length > 0 && (
            <div className="scroll-x !gap-2">
              {hit.inspiration.slice(0, 20).map((it) => (
                <button key={it.id} type="button" className="w-[72px]" onClick={() => onInspiration(it.id)} aria-label="Add to this page">
                  <Thumb path={it.thumb_path ?? it.image_path} ratio="aspect-[3/4]" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
