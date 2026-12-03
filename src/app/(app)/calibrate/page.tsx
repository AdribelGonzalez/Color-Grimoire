'use client';
// Color matching: go through a set one color at a time and keep my own hex for each.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { loadStash, saveMyHex, type StashEntry } from '@/lib/data';
import { isHex } from '@/lib/color';
import { setsOf } from '@/components/SetChooser';
import { ColorMatch } from '@/components/ColorMatch';
import { ErrorNote, Loading, PageHead, useAsync, useToast } from '@/components/ui';

const LAST = 'cg-calibrate-set';
export default function CalibratePage() {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(loadStash);
  const [set, setSet] = useState<string | null>(null);
  const [todo, setTodo] = useState(true);
  const [idx, setIdx] = useState(0);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Record<string, string | null>>({});

  const sets = useMemo(() => [...new Set((data?.entries ?? []).filter((e) => e.status !== 'wishlist').flatMap(setsOf))].filter(Boolean).sort(), [data]);
  useEffect(() => {
    if (set || !sets.length) return;
    let last: string | null = null;
    try { last = localStorage.getItem(LAST); } catch {}
    setSet(last && sets.includes(last) ? last : sets.find((s) => /honolulu|oahu/i.test(s)) ?? sets[0]);
  }, [sets, set]);

  const mine = (e: StashEntry) => (e.key in saved ? saved[e.key] : e.myHex);
  const all = useMemo(() => (data?.entries ?? []).filter((e) => setsOf(e).includes(set ?? '') && e.status !== 'wishlist'), [data, set]);
  // the to-do list is fixed when the set or filter changes, so saving doesn't make colors jump
  const list = useMemo(
    () => (todo ? all.filter((e) => !mine(e)) : all),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, todo],
  );
  const done = all.filter((e) => mine(e)).length;
  const entry = list[Math.min(idx, list.length - 1)] ?? null;
  const current = entry ? mine(entry) ?? (isHex(entry.paperHex) ? entry.paperHex : entry.officialHex) : null;

  useEffect(() => {
    setDraft(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.key]);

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
      await saveMyHex(entry, hex);
      setSaved((s) => ({ ...s, [entry.key]: hex }));
      if (hex) {
        if (idx < list.length - 1) go(1);
        else toast('Set done');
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
          <button type="button" className="filter" aria-pressed={todo} onClick={() => { setTodo(true); setIdx(0); reload(); }}>To do</button>
          <button type="button" className="filter" aria-pressed={!todo} onClick={() => { setTodo(false); setIdx(0); }}>All</button>
          <span className="sub ml-auto text-sm">{done}/{all.length}</span>
        </div>

        {!entry ? (
          <p className="sub text-center">{all.length ? 'All matched' : 'No colors'}</p>
        ) : (
          <section className="card grid gap-3">
            <div className="flex items-center gap-2">
              <button type="button" className="btn small ghost" aria-label="Previous" disabled={idx === 0} onClick={() => go(-1)}><ChevronLeft size={18} /></button>
              <div className="min-w-0 flex-1 text-center">
                <b style={{ fontFamily: 'var(--font-display)', fontSize: '1.4rem' }}>{entry.code}</b>
                {entry.name && <span className="sub"> {entry.name}</span>}
                <div className="sub text-xs">{Math.min(idx, list.length - 1) + 1} / {list.length}{mine(entry) ? ' · ✓' : ''}</div>
              </div>
              <button type="button" className="btn small ghost" aria-label="Next" disabled={idx >= list.length - 1} onClick={() => go(1)}><ChevronRight size={18} /></button>
            </div>

            <ColorMatch key={entry.key} draft={draft} current={current} onChange={setDraft} />

            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn primary" disabled={busy || !isHex(draft)} onClick={() => save(draft)}><Check size={18} /> Save</button>
              {current && draft !== current && <button type="button" className="btn small ghost" onClick={() => setDraft(current)}><RotateCcw size={16} /></button>}
              {mine(entry) && <button type="button" className="btn small ghost ml-auto" disabled={busy} onClick={() => save(null)}>Use chart color</button>}
            </div>
          </section>
        )}
      </main>
    </>
  );
}
