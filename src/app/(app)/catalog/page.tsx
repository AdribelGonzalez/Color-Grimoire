'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { lineLabel, loadLines, loadOwnedLines, MEDIA, setLineOwnership, type Line, type OwnedLine } from '@/lib/data';
import { fetchAll, supabase } from '@/lib/supabase';
import { ErrorNote, Loading, PageHead, PencilButton, useAsync, useToast } from '@/components/ui';
import { LineSheet } from '@/components/LineSheet';

async function loadAll() {
  const [lines, owned, counts] = await Promise.all([
    loadLines(),
    loadOwnedLines(),
    fetchAll<{ line_id: string; catalog_colors: { hex: string | null } | null }>((f, t) =>
      supabase().from('catalog_color_sets').select('line_id, catalog_colors(hex)').order('color_id').order('line_id').range(f, t) as unknown as PromiseLike<{ data: { line_id: string; catalog_colors: { hex: string | null } | null }[] | null; error: { message: string } | null }>),
  ]);
  const c = new Map<string, { n: number; missing: number }>();
  for (const r of counts) {
    const x = c.get(r.line_id) ?? { n: 0, missing: 0 };
    x.n++;
    if (!r.catalog_colors?.hex) x.missing++;
    c.set(r.line_id, x);
  }
  return { lines, owned, counts: c };
}

const STATUSES = [['owned', 'Own it'], ['incoming', 'Incoming'], ['wishlist', 'Wishlist']] as const;

export default function CatalogPage() {
  const toast = useToast();
  const { data, error, loading, reload, setData } = useAsync(loadAll);
  const [editing, setEditing] = useState<Line | 'new' | null>(null);
  const [show, setShow] = useState<'mine' | 'all'>('mine');

  const ownedBy = useMemo(() => new Map((data?.owned ?? []).map((o) => [o.line_id, o])), [data]);
  const groups = useMemo(() => {
    const lines = (data?.lines ?? []).filter((l) => show === 'all' || ownedBy.has(l.id));
    return MEDIA.map(([m, label]) => ({ m, label, lines: lines.filter((l) => l.medium === m) })).filter((g) => g.lines.length);
  }, [data, show, ownedBy]);

  async function setStatus(l: Line, s: OwnedLine['status'] | null) {
    try {
      await setLineOwnership(l.id, s);
      setData((d) => {
        if (!d) return d;
        const owned = d.owned.filter((o) => o.line_id !== l.id);
        if (s) owned.push({ id: 'tmp', line_id: l.id, status: s, owns_full_set: true, notes: null });
        return { ...d, owned };
      });
      toast(s ? `${lineLabel(l)}: ${s}` : `Removed ${lineLabel(l)} from my sets`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
    }
  }

  return (
    <>
      <PageHead back={{ href: '/stash' }} eyebrow="Shared catalog" title="My sets" lede="Mark what you own. Anyone with an account can add a set or fix a color, and every edit is kept in history.">
        <button className="btn primary" onClick={() => setEditing('new')}><Plus size={18} /> Add a set</button>
      </PageHead>
      <main className="wrap">
        <div className="flex gap-2">
          <button className="mode" aria-pressed={show === 'mine'} onClick={() => setShow('mine')}>My sets</button>
          <button className="mode" aria-pressed={show === 'all'} onClick={() => setShow('all')}>Browse all</button>
        </div>
        {loading && !data && <Loading what="the catalog" />}
        {error && <ErrorNote error={error} />}
        {data && groups.length === 0 && (
          <div className="card empty">
            <p>You haven&apos;t marked any sets yet.</p>
            <button className="btn primary" onClick={() => setShow('all')}>Browse all sets</button>
          </div>
        )}
        {groups.map((g) => (
          <section key={g.m} className="card">
            <h2 className="mb-3">{g.label}s</h2>
            <ul className="m-0 grid list-none gap-3 p-0">
              {g.lines.map((l) => {
                const o = ownedBy.get(l.id);
                const c = data!.counts.get(l.id);
                return (
                  <li key={l.id} className="grid gap-2 rounded-[18px] px-3 py-3" style={{ border: '2.5px solid var(--ink)', background: 'var(--field)' }}>
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/catalog/${l.id}`} className="min-w-0 no-underline" style={{ color: 'var(--ink)' }}>
                        <span className="block font-[family-name:var(--font-display)] text-[1.5rem] leading-none font-bold">{lineLabel(l)}</span>
                        <span className="sub">
                          {c?.n ?? 0} colors{l.set_size ? ` of ${l.set_size}` : ''}
                          {c?.missing ? ` · ${c.missing} need a swatch` : ''}
                          {l.core ? ` · ${l.core}` : ''}
                        </span>
                      </Link>
                      <PencilButton label="Edit set" onClick={() => setEditing(l)} />
                    </div>
                    {l.notes && <p className="sub text-sm">{l.notes}</p>}
                    <div className="flex flex-wrap gap-1.5">
                      {STATUSES.map(([s, label]) => (
                        <button key={s} className="filter" aria-pressed={o?.status === s} onClick={() => setStatus(l, o?.status === s ? null : s)}>{label}</button>
                      ))}
                      <Link href={`/catalog/${l.id}`} className="filter no-underline" style={{ color: 'var(--ink)' }}>Colors →</Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </main>
      {editing && <LineSheet line={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}
