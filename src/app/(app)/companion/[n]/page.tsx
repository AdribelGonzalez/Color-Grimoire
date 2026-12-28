'use client';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Palette } from 'lucide-react';
import { addToPalettes, closestPencil, COMPANION_BRANDS, lacks, loadCompanion, loadPencils, savedCopy, type CompanionBrand } from '@/lib/companion';
import { signedUrl } from '@/lib/supabase';
import { ErrorNote, Loading, PageHead, useAsync, useToast } from '@/components/ui';

const KEY = 'cg-companion-brand';

export default function CompanionPalettePage({ params }: { params: Promise<{ n: string }> }) {
  const n = +use(params).n;
  const toast = useToast();
  const { data, error } = useAsync(loadCompanion);
  const pencils = useAsync(loadPencils);
  const copy = useAsync(() => savedCopy(n), [n]);
  const [brand, setBrand] = useState<CompanionBrand>('prismacolor');
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    try { const b = COMPANION_BRANDS.find((x) => x.id === localStorage.getItem(KEY)); if (b) setBrand(b.id); } catch {}
  }, []);
  const at = data?.findIndex((x) => x.n === n) ?? -1;
  const p = data?.[at];
  useEffect(() => {
    let live = true;
    setUrl(null);
    signedUrl(p?.image_path).then((u) => { if (live) setUrl(u); });
    return () => { live = false; };
  }, [p?.image_path]);

  const pick = (b: CompanionBrand) => { setBrand(b); try { localStorage.setItem(KEY, b); } catch {} };
  async function add() {
    if (!p) return;
    setBusy(true);
    try { copy.setData(await addToPalettes(p, brand)); toast('Added to my palettes'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); }
    finally { setBusy(false); }
  }

  const mine = pencils.data?.[brand];
  const prev = data?.[at - 1], next = at >= 0 ? data?.[at + 1] : undefined;
  return (
    <>
      <PageHead title={`Palette ${n}`} back={{ href: '/companion', label: 'Catalog' }} />
      <main className="wrap !gap-5">
        {error && <ErrorNote error={error} />}
        {!data && !error && <Loading what="this palette" />}
        {data && !p && <p className="empty">Not in your catalog</p>}
        {p && (
          <div className="mx-auto grid w-full max-w-[560px] gap-5">
            <div className="aspect-square overflow-hidden rounded-xl">{url && <img src={url} alt="" className="h-full w-full object-cover" />}</div>
            {p.keywords.length > 0 && <p className="sub">{p.keywords.map((k) => `#${k}`).join('  ')}</p>}
            <div className="flex items-center justify-between gap-3">
              {copy.data
                ? <Link href={`/palettes/${copy.data}`} className="btn"><Palette size={18} /> In my palettes</Link>
                : <button className="btn primary" disabled={busy || copy.loading} onClick={add}><Palette size={18} /> {busy ? 'Adding…' : 'Add to my palettes'}</button>}
              <span className="flex gap-1">
                {prev && <Link href={`/companion/${prev.n}`} replace className="p-2" style={{ color: 'var(--ink)' }} aria-label={`Palette ${prev.n}`}><ChevronLeft size={26} /></Link>}
                {next && <Link href={`/companion/${next.n}`} replace className="p-2" style={{ color: 'var(--ink)' }} aria-label={`Palette ${next.n}`}><ChevronRight size={26} /></Link>}
              </span>
            </div>
            <div className="flex gap-6" role="group" aria-label="Pencils">
              {COMPANION_BRANDS.filter((b) => p.codes[b.id]).map((b) => <button key={b.id} type="button" className="plain-pick" aria-pressed={brand === b.id} onClick={() => pick(b.id)}>{b.label}</button>)}
            </div>
            <ul className="m-0 grid list-none gap-4 p-0">
              {p.hexes.map((h, i) => {
                const c = p.codes[brand]?.[i];
                const missing = !!c && !!mine && lacks(mine, c.code);
                const near = missing && mine ? closestPencil(mine, h) : null;
                return (
                  <li key={i} className="grid grid-cols-[84px_minmax(0,1fr)] items-center gap-4">
                    <span className="h-16 rounded-xl" style={{ background: h, boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--ink) 18%, transparent)' }} />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-baseline gap-x-3">
                        <b className="font-[family-name:var(--font-display)] text-[1.9rem] leading-none" style={missing ? { opacity: 0.45 } : undefined}>{c?.code ?? '–'}</b>
                        {c?.weak && <span className="text-sm" style={{ color: 'var(--warn)' }}>weak match</span>}
                      </span>
                      {c && mine?.all.get(c.code)?.name && <span className="sub block truncate">{mine.all.get(c.code)!.name}</span>}
                      {missing && <span className="block text-sm">Don&apos;t have{near && <> · closest <b>{near.code}</b> {near.name}</>}</span>}
                      {p.exact && <span className="sub block text-xs">{h}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </main>
    </>
  );
}
