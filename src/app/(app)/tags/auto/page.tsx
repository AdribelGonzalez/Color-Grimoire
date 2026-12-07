'use client';
// Auto-tag book pages: Claude suggests tags per page, I check them, then save.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ClipboardPaste, Download, Layers, Sparkles, Square, X } from 'lucide-react';
import { exportSheets, loadPending, missingBroad, loadTagPages, pageLabel, parsePasted, savePending, shareFiles, snapTags, suggestTags, type Pending, type TagPage } from '@/lib/autotag';
import { knownTags, setTags } from '@/lib/tags';
import { Thumb } from '@/components/Thumb';
import { TagInput } from '@/components/TagInput';
import { ErrorNote, Loading, PageHead, Sheet, Toggle, useAsync, useToast } from '@/components/ui';

const BATCH = 5;
const PARALLEL = 2;

export default function AutoTagPage() {
  const { data: pages, error, loading, reload } = useAsync(loadTagPages);
  const toast = useToast();
  const [which, setWhich] = useState<'untagged' | 'all'>('untagged');
  const [pending, setPending] = useState<Pending>({});
  const [off, setOff] = useState<Set<string>>(new Set());
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const stop = useRef(false);
  const [ready, setReady] = useState(false);
  const [exp, setExp] = useState<{ done: number; total: number } | null>(null);
  const [paste, setPaste] = useState<string | null>(null);

  useEffect(() => {
    setPending(loadPending());
    fetch('/api/tag-pages').then((r) => r.json()).then((j: { ready?: boolean }) => setReady(!!j.ready)).catch(() => {});
  }, []);

  async function exportPages() {
    const list = [...pool];
    setExp({ done: 0, total: list.length });
    try {
      const files = await exportSheets(list, (done) => setExp({ done, total: list.length }));
      setExp(null);
      await shareFiles(files);
    } catch (e) {
      setExp(null);
      toast(e instanceof Error ? e.message : 'Could not export');
    }
  }

  async function loadPaste() {
    const known = (await knownTags()).map(([t]) => t);
    const { found, missed } = parsePasted(paste ?? '', pages ?? [], known);
    const n = Object.keys(found).length;
    if (n) update((p) => ({ ...p, ...found }));
    toast(n ? `${n} page${n === 1 ? '' : 's'} to review${missed ? `, ${missed} not found` : ''}` : 'No pages found');
    if (n) setPaste(null);
  }
  async function addBroad() {
    const known = (await knownTags()).map(([t]) => t);
    const found = missingBroad((pages ?? []).filter((p) => !pending[p.id]), known);
    const n = Object.keys(found).length;
    if (n) update((p) => ({ ...p, ...found }));
    toast(n ? `${n} page${n === 1 ? '' : 's'} to review` : 'All set');
  }
  const update = (fn: (p: Pending) => Pending) => setPending((p) => { const n = fn(p); savePending(n); return n; });

  const byId = useMemo(() => new Map((pages ?? []).map((p) => [p.id, p])), [pages]);
  const untagged = (pages ?? []).filter((p) => !p.tags.length);
  const pool = (which === 'untagged' ? untagged : pages ?? []).filter((p) => !pending[p.id]);
  const review = Object.keys(pending).map((id) => byId.get(id)).filter((p): p is TagPage => !!p);
  const chosen = review.filter((p) => !off.has(p.id));
  const asks = review.filter((p) => pending[p.id].ask).length;
  const [onlyAsks, setOnlyAsks] = useState(false);
  const shown = onlyAsks && asks ? review.filter((p) => pending[p.id].ask) : review;

  async function start() {
    const queue = [...pool];
    if (!queue.length) return;
    stop.current = false;
    const known = (await knownTags()).map(([t]) => t);
    // pages I tagged myself teach Claude my style
    const examples = (pages ?? []).filter((p) => p.tags.length >= 2 && !pending[p.id]).slice(-40).map((p) => p.tags);
    const total = queue.length;
    let done = 0;
    let failed: string | null = null;
    setRun({ done, total });
    const worker = async () => {
      while (queue.length && !stop.current) {
        const batch = queue.splice(0, BATCH);
        try {
          const got = await suggestTags(batch, known, examples);
          update((p) => {
            const n = { ...p };
            batch.forEach((pg, i) => { if (got[i]?.tags.length) n[pg.id] = { tags: snapTags([...pg.tags, ...got[i].tags], known), ask: got[i].unsure }; });
            return n;
          });
        } catch (e) {
          failed = e instanceof Error ? e.message : String(e);
          if (/set up|not valid|sign in/i.test(failed)) stop.current = true;
        }
        done += batch.length;
        setRun({ done, total });
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    setRun(null);
    if (failed) toast(failed);
  }

  const drop = (ids: string[]) => {
    update((p) => { const n = { ...p }; for (const id of ids) delete n[id]; return n; });
    setOff((o) => { const n = new Set(o); for (const id of ids) n.delete(id); return n; });
  };

  async function saveAll() {
    setSaving(true);
    const saved: string[] = [];
    try {
      for (const p of chosen) {
        await setTags('book_pages', p.id, pending[p.id].tags);
        saved.push(p.id);
      }
      toast(`Saved ${saved.length} page${saved.length === 1 ? '' : 's'}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
    } finally {
      drop(saved);
      setSaving(false);
      reload();
    }
  }

  return (
    <>
      <PageHead back={{ href: '/tags', label: 'Moods' }} eyebrow="Moods" title="Auto-tag pages" />
      <main className="wrap grid gap-4">
        {loading && !pages && <Loading what="your pages" />}
        {error && <ErrorNote error={error} />}

        {pages && (
          <section className="card grid gap-3">
            <Toggle label="Pages" value={which} onChange={setWhich}
              options={[['untagged', `Untagged (${untagged.length})`], ['all', `All (${pages.length})`]]} />
            {run ? (
              <div className="flex flex-wrap items-center gap-3">
                <b>Suggesting… {run.done} / {run.total}</b>
                <button className="btn small" onClick={() => { stop.current = true; }}>Stop</button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button className="btn" disabled={!pool.length || !!exp} onClick={exportPages}>
                  <Download size={18} /> {exp ? `${exp.done} / ${exp.total}` : `Export${pool.length ? ` (${pool.length})` : ''}`}
                </button>
                <button className="btn" onClick={() => setPaste('')}><ClipboardPaste size={18} /> Paste tags</button>
                <button className="btn" onClick={addBroad}><Layers size={18} /> Broad tags</button>
                {ready && (
                  <button className="btn primary" disabled={!pool.length} onClick={start}>
                    <Sparkles size={18} /> Suggest tags
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {review.length > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto">To review ({review.length})</h2>
              {asks > 0 && <button className="filter" aria-pressed={onlyAsks} onClick={() => setOnlyAsks(!onlyAsks)}>? {asks}</button>}
              <button className="btn small" onClick={() => setOff(off.size ? new Set() : new Set(review.map((p) => p.id)))}>
                {off.size ? 'All' : 'None'}
              </button>
              <button className="btn small" onClick={() => drop(review.map((p) => p.id))}>Discard</button>
              <button className="btn primary" disabled={!chosen.length || saving} onClick={saveAll}>
                <Check size={18} /> {saving ? 'Saving…' : `Save ${chosen.length}`}
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {shown.map((p) => {
                const on = !off.has(p.id);
                return (
                  <div key={p.id} className="card grid grid-cols-[6rem_1fr] gap-3 !p-3" style={{ opacity: on ? 1 : 0.5 }}>
                    <div className="grid content-start gap-2">
                      <Thumb path={p.image_path} />
                      <div className="flex gap-1">
                        <button className="btn small icon" aria-label={on ? 'Leave out' : 'Include'} aria-pressed={on}
                          onClick={() => setOff((o) => { const n = new Set(o); if (on) n.add(p.id); else n.delete(p.id); return n; })}>
                          {on ? <Check size={16} /> : <Square size={16} />}
                        </button>
                        <button className="btn small icon" aria-label="Discard" onClick={() => drop([p.id])}><X size={16} /></button>
                      </div>
                    </div>
                    <div className="grid min-w-0 content-start gap-2">
                      <b className="truncate text-sm">{pageLabel(p) || 'Page'}</b>
                      {pending[p.id].ask && <span className="text-sm" style={{ color: 'var(--ink-soft)' }}>? {pending[p.id].ask}</span>}
                      <TagInput value={pending[p.id].tags} onChange={(v) => update((x) => ({ ...x, [p.id]: { ...x[p.id], tags: v } }))} />
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </main>
      {paste != null && (
        <Sheet title="Paste tags" onClose={() => setPaste(null)}>
          <div className="grid gap-3">
            <textarea className="textarea font-mono text-sm" rows={10} value={paste} onChange={(e) => setPaste(e.target.value)} autoFocus />
            <button className="btn primary justify-self-start" disabled={!paste.trim()} onClick={loadPaste}><Check size={18} /> Review</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
