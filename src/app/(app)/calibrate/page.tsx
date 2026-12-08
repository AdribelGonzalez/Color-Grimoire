'use client';
// Color matching: the whole set as a grid of swatches; tap one to match it (then Next walks the set).
// One color at a time: fix the chart color for everyone (from a photo), or my own screen tweak on top.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { loadChartEdits, loadStash, saveChartHex, saveMyHex, type StashEntry } from '@/lib/data';
import { isHex } from '@/lib/color';
import { setsOf } from '@/components/SetChooser';
import { ColorMatch } from '@/components/ColorMatch';
import { ColorEditor } from '@/components/ColorEditor';
import { ErrorNote, Loading, PageHead, Sheet, useAsync, useToast } from '@/components/ui';

const LAST = 'cg-calibrate-set';
export default function CalibratePage() {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(async () => {
    const [st, edits] = await Promise.all([loadStash(), loadChartEdits()]);
    return { ...st, edits };
  });
  const [set, setSet] = useState<string | null>(null);
  const [mode, setMode] = useState<'chart' | 'screen'>('chart');
  const [todo, setTodo] = useState(true);
  const [idx, setIdx] = useState(0);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Record<string, string | null>>({});
  const [open, setOpen] = useState(false);

  const sets = useMemo(() => [...new Set((data?.entries ?? []).filter((e) => e.status !== 'wishlist').flatMap(setsOf))].filter(Boolean).sort(), [data]);
  useEffect(() => {
    if (set || !sets.length) return;
    let last: string | null = null;
    try { last = localStorage.getItem(LAST); } catch {}
    setSet(last && sets.includes(last) ? last : sets.find((s) => /honolulu|oahu/i.test(s)) ?? sets[0]);
  }, [sets, set]);

  const sk = (e: StashEntry) => mode + ':' + e.key;
  const chartOf = (e: StashEntry) => ('chart:' + e.key) in saved ? saved['chart:' + e.key] : e.officialHex;
  const chartDone = (e: StashEntry) => {
    if (('chart:' + e.key) in saved) return saved['chart:' + e.key];
    const before = e.catalogColorId ? data?.edits.get(e.catalogColorId) : undefined;
    return before?.some((h) => h !== e.officialHex?.toLowerCase()) ? e.officialHex : null;
  };
  const mine = (e: StashEntry) => (mode === 'chart' ? chartDone(e) : sk(e) in saved ? saved[sk(e)] : e.myHex);
  const all = useMemo(() => (data?.entries ?? []).filter((e) => setsOf(e).includes(set ?? '') && e.status !== 'wishlist'), [data, set]);
  // the to-do list is fixed when the set or filter changes, so saving doesn't make colors jump
  const list = useMemo(
    () => (todo ? all.filter((e) => !mine(e)) : all),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, todo, mode],
  );
  const done = all.filter((e) => mine(e)).length;
  const entry = list[Math.min(idx, list.length - 1)] ?? null;
  const base = entry ? chartOf(entry) : null;
  const current = entry ? (mode === 'chart' ? base : mine(entry) ?? base) : null;

  useEffect(() => {
    setDraft(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.key, mode]);

  function pickSet(s: string) {
    setSet(s);
    setIdx(0);
    try { localStorage.setItem(LAST, s); } catch {}
  }
  function go(d: number) {
    setIdx((i) => Math.max(0, Math.min(list.length - 1, i + d)));
  }
  async function save(hex: string | null) {
    if (!entry) return;
    setBusy(true);
    try {
      if (mode === 'chart') { if (hex) await saveChartHex(entry, hex); }
      else await saveMyHex(entry, hex);
      setSaved((s) => ({ ...s, [sk(entry)]: hex }));
      if (hex) {
        if (idx < list.length - 1) go(1);
        else { toast('Set done'); setOpen(false); }
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Loading what="your sets" />;
  if (error) return <ErrorNote error={error} />;

  return (
    <>
      <PageHead eyebrow="More" title="Color matching" back={{ href: '/more' }} />
      <main className="wrap grid gap-4">
        <div className="scroll-x">
          {sets.map((s) => (
            <button key={s} type="button" className="filter" aria-pressed={s === set} onClick={() => pickSet(s)}>{s}</button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button type="button" className="filter" aria-pressed={mode === 'chart'} onClick={() => { setMode('chart'); setIdx(0); }}>Chart color</button>
          <button type="button" className="filter" aria-pressed={mode === 'screen'} onClick={() => { setMode('screen'); setIdx(0); }}>My screen</button>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" className="filter" aria-pressed={todo} onClick={() => { setTodo(true); setIdx(0); reload(); }}>To do</button>
          <button type="button" className="filter" aria-pressed={!todo} onClick={() => { setTodo(false); setIdx(0); }}>All</button>
          <span className="sub ml-auto text-sm">{done}/{all.length}</span>
        </div>

        {!list.length ? (
          <p className="sub text-center">{all.length ? 'All matched' : 'No colors'}</p>
        ) : (
          <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-x-1.5 gap-y-2 p-0">
            {list.map((e, i) => {
              const chart = chartOf(e), my = mode === 'screen' ? mine(e) : null, ok = !!mine(e);
              return (
                <li key={e.key}>
                  <button type="button" className="grid w-full gap-0.5 text-center" onClick={() => { setIdx(i); setOpen(true); }} aria-label={`${e.code}${ok ? ', matched' : ''}`}>
                    <span className="flex h-11 overflow-hidden rounded-md" style={{ border: '1.5px solid var(--ink)' }}>
                      <span className="flex-1" style={{ background: chart ?? 'transparent' }} />
                      {my && <span className="flex-1" style={{ background: my }} />}
                    </span>
                    <span className="text-xs leading-tight font-semibold">{e.code}{ok ? ' ✓' : ''}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {open && entry && (
          <Sheet title={set ?? ''} onClose={() => setOpen(false)}>
            <section className="grid gap-3">
              <div className="flex items-center gap-2">
                <button type="button" className="btn small ghost" aria-label="Previous" disabled={idx === 0} onClick={() => go(-1)}><ChevronLeft size={18} /></button>
                <div className="min-w-0 flex-1 text-center">
                  <b style={{ fontFamily: 'var(--font-display)', fontSize: '1.4rem' }}>{entry.code}</b>
                  {entry.name && <span className="sub"> {entry.name}</span>}
                  <div className="sub text-xs">{Math.min(idx, list.length - 1) + 1} / {list.length}{mine(entry) ? ' · ✓' : ''}</div>
                </div>
                <button type="button" className="btn small ghost" aria-label="Next" disabled={idx >= list.length - 1} onClick={() => go(1)}><ChevronRight size={18} /></button>
              </div>

              {mode === 'chart' ? (
                <ColorMatch key={entry.key} draft={draft} current={current} onChange={setDraft} />
              ) : (
                <ColorEditor value={draft} compareTo={base} onChange={setDraft} rgb />
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn primary" disabled={busy || !isHex(draft)} onClick={() => save(draft)}><Check size={18} /> Save</button>
                {current && draft !== current && <button type="button" className="btn small ghost" onClick={() => setDraft(current)}><RotateCcw size={16} /></button>}
                {mode === 'screen' && mine(entry) && <button type="button" className="btn small ghost ml-auto" disabled={busy} onClick={() => save(null)}>Reset</button>}
              </div>
            </section>
          </Sheet>
        )}
      </main>
    </>
  );
}
