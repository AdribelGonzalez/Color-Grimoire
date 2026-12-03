'use client';
// Inspiration screenshots of finished pages. Two places use this:
//  • Planner → Inspiration tab: my whole board (things I may color someday, any book or none)
//  • a planned page: the inspiration for THAT page (add new screenshots, or pull from the board)
// Uploads are compressed on the phone (viewing copy + tiny grid preview) before they're stored.
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { Check, ImagePlus, Link2Off, MapPin, Palette as PaletteIcon, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { addInspiration, copyInspiration, loadFriendInspirations, deleteInspiration, kb, loadInspirations, setInspirationProject, updateInspiration, type Inspiration } from '@/lib/inspiration';
import { useProjectOptions } from '@/lib/projects';
import { CATEGORIES, categoryLabel, tagSuggestions } from '@/lib/tags';
import { Thumb } from './Thumb';
import { FromTag, MineOrShared, ShareSwitch } from './Share';
import { Picker } from './Picker';
import { Lightbox } from './Lightbox';
import { ErrorNote, Loading, Sheet, useAsync, useToast } from './ui';
import { TagInput } from './TagInput';

const caption = (it: Inspiration) => it.note || it.source || (it.books ? it.books.title : 'Inspiration');
const paletteHref = (it: Inspiration) =>
  `/palettes/new?image=${encodeURIComponent(it.image_path)}${it.note ? `&name=${encodeURIComponent(it.note.slice(0, 60))}` : ''}`;

export function InspirationBoard({ projectId, readOnly, onCount }: { projectId?: string; readOnly?: boolean; onCount?: (n: number) => void }) {
  const toast = useToast();
  const mineList = useAsync(async () => { const r = await loadInspirations({ projectId }); onCount?.(r.length); return r; }, [projectId]);
  // the board can also show what my friend shared from theirs
  const friends = useAsync(async () => (projectId ? [] : loadFriendInspirations()), [projectId]);
  const [whose, setWhose] = useState<'mine' | 'shared'>('mine');
  const theirs = whose === 'shared';
  const list = theirs ? friends : mineList;
  const ro = readOnly || theirs;
  async function saveToMine(it: Inspiration) {
    try { toast('Copying…'); await copyInspiration(it); toast('Saved to your board'); mineList.reload(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not copy'); }
  }
  const [lb, setLb] = useState<number | null>(null);
  const [editing, setEditing] = useState<Inspiration | null>(null);
  const [picking, setPicking] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const onPage = !!projectId;
  const [cat, setCat] = useState<string | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<string[] | null>(null);
  const all = (list.data ?? []) as (Inspiration & { owner_name?: string })[];
  const boardTags = useMemo(() => [...new Set(all.flatMap((it) => it.tags ?? []))].sort(), [all]);
  const items = all.filter((it) => (!cat || it.category === cat) && (!tag || (it.tags ?? []).includes(tag)));

  async function upload(files: File[]) {
    if (!files.length) return;
    setProgress({ done: 0, total: files.length });
    let before = 0, after = 0, ok = 0;
    const ids: string[] = [];
    for (const [i, f] of files.entries()) {
      try {
        const r = await addInspiration(f, { project_id: projectId ?? null, category: cat ?? undefined, tags: tag ? [tag] : undefined });
        before += r.original; after += r.stored; ok++; ids.push(r.id);
      } catch (e) {
        toast(`${f.name}: ${e instanceof Error ? e.message : 'could not upload'}`);
      }
      setProgress({ done: i + 1, total: files.length });
    }
    setProgress(null);
    if (ok) toast(`Saved ${ok} · ${kb(before)} → ${kb(after)}`);
    mineList.reload();
    if (ids.length) setJustAdded(ids);
  }

  async function remove(it: Inspiration) {
    if (!confirm('Delete this inspiration screenshot everywhere?')) return;
    try { await deleteInspiration(it); setLb(null); toast('Deleted'); mineList.reload(); } catch (e) { toast(e instanceof Error ? e.message : 'Could not delete'); }
  }
  async function detach(it: Inspiration) {
    try { await setInspirationProject(it.id, null); setLb(null); toast('Removed from this page (still on your board)'); mineList.reload(); } catch (e) { toast(e instanceof Error ? e.message : 'Could not remove'); }
  }

  const addButtons = !ro && (
    <div className="flex flex-wrap gap-2">
      <button className={`btn ${onPage ? 'small' : ''} primary`} disabled={!!progress} onClick={() => input.current?.click()}>
        <ImagePlus size={onPage ? 15 : 18} /> {progress ? `Compressing ${Math.min(progress.done + 1, progress.total)} / ${progress.total}…` : 'Add screenshots'}
      </button>
      {onPage && <button className="btn small" onClick={() => setPicking(true)}><Sparkles size={15} /> From my board</button>}
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; upload(fs); }} />
    </div>
  );

  return (
    <section className={onPage ? 'card grid gap-3' : 'grid gap-4'}>
      {onPage ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[1.6rem]">Inspiration</h2>
            <p className="sub text-xs">Finished versions of this page you&apos;d like to follow.</p>
          </div>
          {addButtons}
        </div>
      ) : (
        <div className="card flex flex-wrap items-center justify-between gap-3 !py-3">
          <p className="sub text-sm">Pages you love but haven&apos;t planned yet, even from books you don&apos;t own. Inspiration you add while planning a page shows here too. Stored small, still sharp.</p>
          {addButtons}
        </div>
      )}

      {!onPage && ((friends.data?.length ?? 0) > 0 || theirs) && (
        <MineOrShared value={whose} onChange={(v) => { setWhose(v); setCat(null); setTag(null); setLb(null); }} count={friends.data?.length} labels={['My board', "Friends' inspiration"]} />
      )}
      {!onPage && all.length > 0 && (
        <div className="grid gap-2">
          <div className="scroll-x">
            <button className="filter" aria-pressed={!cat} onClick={() => setCat(null)}>All ({all.length})</button>
            {CATEGORIES.map(([c, l]) => {
              const n = all.filter((it) => it.category === c).length;
              return n ? <button key={c} className="filter" aria-pressed={cat === c} onClick={() => setCat(cat === c ? null : c)}>{l} ({n})</button> : null;
            })}
          </div>
          {boardTags.length > 0 && (
            <div className="scroll-x">
              {boardTags.map((t) => <button key={t} className="filter" aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>#{t}</button>)}
            </div>
          )}
          {!theirs && (cat || tag) && <p className="sub text-xs">New screenshots get {[cat && categoryLabel(cat), tag && `#${tag}`].filter(Boolean).join(' + ')} automatically.</p>}
        </div>
      )}
      {list.loading && !list.data && <Loading what="inspiration" />}
      {list.error && <ErrorNote error={list.error} />}
      {list.data && all.length > 0 && !items.length && <p className="sub text-sm">Nothing matches that filter.</p>}
      {theirs && list.data && !all.length && <p className="sub text-sm">Nothing shared with you yet. Your friend&apos;s inspiration shows up here.</p>}
      {!theirs && list.data && !all.length && (onPage ? (
        <p className="sub text-sm">{readOnly ? 'No inspiration added.' : 'Add screenshots of finished versions of this page: they stay right here while you color.'}</p>
      ) : (
        <section className="card empty">
          <Sparkles size={40} />
          <h2>No inspiration yet</h2>
          <p>Add screenshots of finished pages you&apos;d like to recreate. Tap one to see it big, or turn its colors into a palette.</p>
        </section>
      ))}

      <div className={`grid gap-3 ${onPage ? 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-6' : 'grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4'}`}>
        {items.map((it, i) => (
          <div key={it.id} className={onPage ? 'grid content-start gap-1.5' : 'card grid content-start gap-2 !p-3'}>
            <button type="button" className="block w-full" onClick={() => setLb(i)} aria-label={`View ${caption(it)} bigger`}>
              <Thumb path={it.thumb_path ?? it.image_path} ratio="aspect-[3/4]" />
            </button>
            {it.colors.length > 0 && (
              <div className="flex gap-0.5" aria-hidden>
                {it.colors.slice(0, 6).map((h) => <span key={h} className="h-3 flex-1 rounded-full" style={{ background: h, border: '1.5px solid var(--ink)' }} />)}
              </div>
            )}
            {!onPage && (it.note || it.source || it.books) && (
              <p className="text-sm leading-tight">
                {it.note && <b>{it.note}</b>}
                {(it.source || it.books) && <span className="sub block text-xs">{[it.source, it.books?.title].filter(Boolean).join(' · ')}</span>}
              </p>
            )}
            {onPage && it.note && <p className="text-xs leading-tight">{it.note}</p>}
            {onPage && ((it.tags ?? []).length > 0 || it.category !== 'finished_page') && (
              <p className="sub text-[0.7rem] leading-tight">{[it.category !== 'finished_page' ? categoryLabel(it.category) : null, ...(it.tags ?? []).map((t) => `#${t}`)].filter(Boolean).join(' ')}</p>
            )}
            {!onPage && (
              <div className="flex flex-wrap gap-1">
                {it.category && it.category !== 'finished_page' && <span className="filter text-xs" aria-pressed>{categoryLabel(it.category)}</span>}
                {(it.tags ?? []).map((t) => <Link key={t} href={`/tags?t=${encodeURIComponent(t)}`} className="filter text-xs no-underline">#{t}</Link>)}
              </div>
            )}
            {!onPage && it.projects && (
              <Link href={`/planner/${it.projects.id}`} className="filter self-start text-xs no-underline"><MapPin size={11} className="inline" /> {it.projects.title}</Link>
            )}
            {!onPage && it.owner_name && (
              <div className="flex flex-wrap items-center gap-1">
                <FromTag name={it.owner_name} />
                <button className="btn small" onClick={() => saveToMine(it)}><Sparkles size={13} /> Save to mine</button>
              </div>
            )}
            {!onPage && !it.owner_name && (
              <div className="flex flex-wrap gap-1">
                <Link className="btn small" href={paletteHref(it)}><PaletteIcon size={13} /> Palette</Link>
                <ShareSwitch compact className="btn small icon" table="inspirations" id={it.id} shared={it.shared !== false} what="this screenshot"
                  onChange={(on) => mineList.setData((d) => (d ?? []).map((x) => (x.id === it.id ? { ...x, shared: on } : x)))} />
                <button className="btn small icon" aria-label="Edit note" onClick={() => setEditing(it)}><Pencil size={13} /></button>
              </div>
            )}
          </div>
        ))}
      </div>

      {lb != null && items[lb] && (
        <Lightbox
          items={items.map((it) => ({ id: it.id, path: it.image_path, caption: caption(it) }))}
          index={lb}
          onIndex={setLb}
          onClose={() => setLb(null)}
          actions={(x) => {
            const it = items.find((y) => y.id === x.id)!;
            if (theirs) return <><Link className="btn primary" href={paletteHref(it)}><PaletteIcon size={16} /> Make a palette</Link><button className="btn" onClick={() => saveToMine(it)}><Sparkles size={16} /> Save to my board</button></>;
            if (readOnly) return <Link className="btn primary" href={paletteHref(it)}><PaletteIcon size={16} /> Make a palette</Link>;
            return (
              <>
                <Link className="btn primary" href={paletteHref(it)}><PaletteIcon size={16} /> Make a palette</Link>
                <button className="btn" onClick={() => { setLb(null); setEditing(it); }}><Pencil size={16} /> Tags & note</button>
                {onPage
                  ? <button className="btn" onClick={() => detach(it)}><Link2Off size={16} /> Remove from page</button>
                  : <button className="btn" onClick={() => remove(it)}><Trash2 size={16} /> Delete</button>}
              </>
            );
          }}
        />
      )}
      {editing && <EditSheet it={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); mineList.reload(); }} onDelete={() => { const it = editing; setEditing(null); remove(it); }} />}
      {justAdded && <TagNewSheet ids={justAdded} initialCategory={cat ?? 'finished_page'} initialTags={tag ? [tag] : []} onClose={() => setJustAdded(null)} onSaved={() => { setJustAdded(null); mineList.reload(); }} />}
      {picking && projectId && <PickFromBoard projectId={projectId} onClose={() => setPicking(false)} onDone={() => { setPicking(false); mineList.reload(); }} />}
    </section>
  );
}

/** Attach screenshots already on my board to this page. */
function PickFromBoard({ projectId, onClose, onDone }: { projectId: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const board = useAsync(() => loadInspirations());
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const items = (board.data ?? []).filter((it) => it.project_id !== projectId);
  async function attach() {
    setBusy(true);
    try {
      for (const id of sel) await setInspirationProject(id, projectId);
      toast(`Added ${sel.size} to this page`);
      onDone();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not add'); setBusy(false); }
  }
  return (
    <Sheet title="From my board" onClose={onClose} wide>
      {board.loading && !board.data && <Loading what="your board" />}
      {board.data && !items.length && <p className="sub">Your inspiration board is empty. Use <b>Add screenshots</b> instead.</p>}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {items.map((it) => {
          const on = sel.has(it.id);
          return (
            <button key={it.id} type="button" className="relative grid gap-1 text-left" aria-pressed={on}
              onClick={() => setSel((s) => { const n = new Set(s); if (n.has(it.id)) n.delete(it.id); else n.add(it.id); return n; })}>
              <div style={{ outline: on ? '4px solid var(--pink, #ff97b4)' : 'none', borderRadius: 18 }}><Thumb path={it.thumb_path ?? it.image_path} ratio="aspect-[3/4]" /></div>
              {on && <span className="btn small icon absolute top-1 right-1"><Check size={13} /></span>}
              <span className="text-xs leading-tight">{it.note ?? ''}{it.projects ? <span className="sub block">now on: {it.projects.title}</span> : null}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex justify-end">
        <button className="btn primary" disabled={!sel.size || busy} onClick={attach}>{busy ? 'Adding…' : `Add ${sel.size || ''} to this page`}</button>
      </div>
    </Sheet>
  );
}

function EditSheet({ it, onClose, onSaved, onDelete }: { it: Inspiration; onClose: () => void; onSaved: () => void; onDelete: () => void }) {
  const toast = useToast();
  const opts = useProjectOptions();
  const [note, setNote] = useState(it.note ?? '');
  const [source, setSource] = useState(it.source ?? '');
  const [book, setBook] = useState(it.book_id ?? '');
  const [category, setCategory] = useState(it.category ?? 'finished_page');
  const [tags, setTagsState] = useState<string[]>(it.tags ?? []);
  const sugg = useAsync(() => tagSuggestions());
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await updateInspiration(it.id, { note: note.trim() || null, source: source.trim() || null, book_id: book || null, category, tags });
      toast('Saved');
      onSaved();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); setBusy(false); }
  }
  return (
    <Sheet title="Inspiration" onClose={onClose}>
      <div className="grid gap-3">
        <CategoryPicker value={category} onChange={setCategory} />
        <div className="label"><span>Tags</span><TagInput value={tags} onChange={setTagsState} suggestions={sugg.data ?? []} /></div>
        <label className="label"><span>What I love about it</span>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Soft pastel sky, warm skin tones…" />
        </label>
        <label className="label"><span>Where it&apos;s from</span>
          <input className="input" value={source} onChange={(e) => setSource(e.target.value)} placeholder="@artist, Pinterest, Carla…" />
        </label>
        <div className="label"><span>Book (if it&apos;s a page from one)</span>
          <Picker title="Book" none="None" value={book} onChange={setBook}
            options={(opts.data?.books ?? []).map((b) => ({ value: b.id, label: b.title, hint: b.artist ?? undefined, group: b.shelf === 'owned' ? 'My shelf' : b.shelf === 'wishlist' ? 'My wishlist' : 'All other books' }))} />
        </div>
        <div className="flex flex-wrap justify-between gap-2">
          <button className="btn" onClick={onDelete}><Trash2 size={16} /> Delete</button>
          <button className="btn primary" disabled={busy} onClick={save}>Save</button>
        </div>
      </div>
    </Sheet>
  );
}

function CategoryPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="label">
      <span>What is it?</span>
      <div className="flex flex-wrap gap-1.5">
        {CATEGORIES.map(([c, l]) => <button key={c} type="button" className="filter" aria-pressed={value === c} onClick={() => onChange(c)}>{l}</button>)}
      </div>
    </div>
  );
}

/** Right after uploading: tag everything that was just added in one go. */
function TagNewSheet({ ids, initialCategory, initialTags, onClose, onSaved }: { ids: string[]; initialCategory: string; initialTags: string[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [category, setCategory] = useState(initialCategory);
  const [tags, setTagsState] = useState<string[]>(initialTags);
  const sugg = useAsync(() => tagSuggestions());
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      for (const id of ids) await updateInspiration(id, { category, tags });
      toast('Tagged');
      onSaved();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); setBusy(false); }
  }
  return (
    <Sheet title={ids.length > 1 ? `Tag these ${ids.length}` : 'Tag it'} onClose={onClose}>
      <div className="grid gap-3">
        <CategoryPicker value={category} onChange={setCategory} />
        <div className="label"><span>Tags</span><TagInput value={tags} onChange={setTagsState} suggestions={sugg.data ?? []} /></div>
        <div className="flex flex-wrap justify-between gap-2">
          <button className="btn ghost" onClick={onClose}>Skip</button>
          <button className="btn primary" disabled={busy} onClick={save}>Save</button>
        </div>
      </div>
    </Sheet>
  );
}
