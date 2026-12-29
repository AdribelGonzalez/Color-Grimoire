'use client';
// Just color: no lists, no choosing. A page of mine, already colored in with one of my palettes, and one small
// step at a time: the parts of this step (and of the ones done) in full color, the rest faint.
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Dices, MapPin } from 'lucide-react';
import { loadLineArt, renderFills, type LineArt } from '@/lib/fill';
import { colorParts, loadJustColor, partFills, pick, savedSpot, saveSpot, saveToPlanner, type ColoredPart, type Marker } from '@/lib/justColor';
import { signedUrl } from '@/lib/supabase';
import { ErrorNote, Loading, PageHead, useAsync, useToast } from '@/components/ui';

export default function JustColorPage() {
  const { data, error, loading } = useAsync(loadJustColor);
  const router = useRouter();
  const toast = useToast();
  const [now, setNow] = useState<{ page: string; palette: string } | null>(null);
  const [step, setStep] = useState(-1); // -1 = just looking, not started
  const [saving, setSaving] = useState(false);

  const show = (n: { page: string; palette: string }, s: number) => { setNow(n); setStep(s); saveSpot({ ...n, step: s }); };
  const another = () => {
    const p = data && pick(data.pages, data.palettes, now ?? undefined);
    if (p) show({ page: p.page.id, palette: p.palette.id }, -1);
  };
  useEffect(() => {
    if (!data) return;
    const s = savedSpot();
    const page = s && data.pages.find((p) => p.id === s.page);
    if (s && page && data.palettes.some((p) => p.id === s.palette)) show({ page: s.page, palette: s.palette }, Math.min(s.step, page.plan.steps.length - 1));
    else another();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const page = data?.pages.find((p) => p.id === now?.page), palette = data?.palettes.find((p) => p.id === now?.palette);
  const parts = useMemo(() => (page && palette ? colorParts(page.plan, palette.colors).parts : []), [page, palette]);

  // the picture, and the areas in it
  const [pic, setPic] = useState<{ path: string; url: string; art: LineArt } | null>(null);
  const [bad, setBad] = useState(false);
  const path = page?.image_path;
  useEffect(() => {
    if (!path) return;
    let live = true;
    setBad(false);
    (async () => {
      const url = await signedUrl(path);
      if (!url) throw new Error('no picture');
      const art = await loadLineArt(url);
      if (live) setPic({ path, url, art });
    })().catch(() => { if (live) setBad(true); });
    return () => { live = false; };
  }, [path]);
  const ready = pic && pic.path === path ? pic : null;

  const faint = useRef<HTMLCanvasElement>(null), full = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ready || !faint.current || !full.current) return;
    renderFills(ready.art, partFills(ready.art, parts), faint.current);
    renderFills(ready.art, partFills(ready.art, step < 0 ? parts : parts.filter((p) => p.step <= step)), full.current);
  }, [ready, parts, step]);

  async function keep() {
    if (!ready || !page || !palette) return;
    setSaving(true);
    try {
      const id = await saveToPlanner(ready.art, page, palette, parts);
      saveSpot(null);
      router.push(`/planner/${id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save the page');
      setSaving(false);
    }
  }

  const steps = page?.plan.steps ?? [], at = Math.max(0, step), last = step === steps.length - 1;
  return (
    <>
      <PageHead title="Just color" back={{ href: '/' }} />
      <main className="wrap">
        {loading && !data && <Loading />}
        {error && <ErrorNote error={error} />}
        {data && !(data.pages.length && data.palettes.length) && <p className="sub">{data.pages.length ? 'No palettes with 6 colors yet' : 'No pages ready yet'}</p>}
        {page && palette && (
          <div className="mx-auto grid w-full max-w-[560px] gap-3">
            <div className="relative overflow-hidden rounded-2xl" style={{ background: '#fff', minHeight: ready ? undefined : 320 }}>
              {ready ? (
                <>
                  <img src={ready.url} alt={page.books?.title ?? 'Page'} className="block w-full" />
                  <canvas ref={faint} className="pointer-events-none absolute inset-0 h-full w-full" style={{ mixBlendMode: 'multiply', opacity: step < 0 ? 0 : 0.18 }} />
                  <canvas ref={full} className="pointer-events-none absolute inset-0 h-full w-full" style={{ mixBlendMode: 'multiply' }} />
                </>
              ) : <div className="absolute inset-0 grid place-items-center text-sm" style={{ color: '#6b6076' }}>{bad ? 'Could not open this page' : 'Coloring…'}</div>}
            </div>

            <section className="card grid gap-3" aria-live="polite">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-[1.7rem] leading-none">{steps[at]}</h2>
                <span className="sub text-sm">{at + 1} of {steps.length}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {step < 0 ? (
                  <>
                    <button className="btn primary" disabled={!ready} onClick={() => show(now!, 0)}>Start</button>
                    <button className="btn" onClick={another}><Dices size={18} /> Another one</button>
                  </>
                ) : (
                  <>
                    <button className="btn icon" aria-label="Back" onClick={() => show(now!, step - 1)}><ArrowLeft size={18} /></button>
                    {last
                      ? <button className="btn primary" onClick={another}><Check size={18} /> Finished</button>
                      : <button className="btn primary" onClick={() => show(now!, step + 1)}>Next <ArrowRight size={18} /></button>}
                    <button className="btn icon" aria-label="Save to planner" title="Save to planner" disabled={saving || !ready} onClick={keep}><MapPin size={18} /></button>
                  </>
                )}
              </div>
              <ul className="grid gap-2">
                {byMarker(parts.filter((p) => p.step === at)).map((g) => (
                  <li key={g.key} className="flex items-center justify-between gap-3">
                    <span className="min-w-0">{g.names.join(', ')}</span>
                    <span className="flex shrink-0 items-center gap-2">
                      {g.base ? <><Dot m={g.base} />{g.shade && <Dot m={g.shade} />}</> : <span className="sub text-sm">paper</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <p className="sub text-center text-sm">{palette.name}</p>
          </div>
        )}
      </main>
    </>
  );
}

/** One line per marker, so each one is picked up once per step. */
function byMarker(parts: ColoredPart[]) {
  const out = new Map<string, { key: string; names: string[]; base: Marker | null; shade: Marker | null }>();
  for (const p of parts) {
    const key = `${p.base?.code ?? 'paper'}|${p.shade?.code ?? ''}`, g = out.get(key);
    if (g) g.names.push(g.names.length ? p.name.charAt(0).toLowerCase() + p.name.slice(1) : p.name);
    else out.set(key, { key, names: [p.name], base: p.base, shade: p.shade });
  }
  return [...out.values()];
}

function Dot({ m }: { m: Marker }) {
  return (
    <span className="flex items-center gap-1 text-sm font-semibold">
      <span className="inline-block h-6 w-6 rounded-full" style={{ background: m.hex, border: '2px solid var(--ink)' }} />{m.code}
    </span>
  );
}
