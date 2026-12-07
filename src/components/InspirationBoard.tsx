'use client';
// Inspiration screenshots of finished pages. Two places use this:
//  • Planner → Inspiration tab: my whole board (things I may color someday, any book or none)
//  • a planned page: the inspiration for THAT page (add new screenshots, or pull from the board)
// Uploads are compressed on the phone (viewing copy + tiny grid preview) before they're stored.
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { Check, ImagePlus, Link2Off, MapPin, Palette as PaletteIcon, Pencil, Sparkles, Trash2, Users } from 'lucide-react';
import { BasketAdd } from './Basket';
import { FilterBar, FilterGroup } from './FilterBar';
import { useView } from './ViewToggle';
import { loadProjects, useProjectOptions } from '@/lib/projects';
import { addInspiration, copyInspiration, loadFriendInspirations, deleteInspiration, kb, loadInspirations, setInspirationProject, updateInspiration, type Inspiration } from '@/lib/inspiration';
import { CATEGORIES, categoryLabel, tagSuggestions } from '@/lib/tags';
import { Thumb } from './Thumb';
import { FromTag, ShareSwitch } from './Share';
import { Picker } from './Picker';
import { Lightbox } from './Lightbox';
import { ErrorNote, Loading, PencilButton, Sheet, useAsync, useToast } from './ui';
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
  const [toPage, setToPage] = useState<Inspiration | null>(null);
  const [picking, setPicking] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const onPage = !!projectId;
  const [menu, setMenu] = useState(false);
  const [view, setView] = useView('inspiration', 'grid');
  const [cat, setCat] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [author, setAuthor] = useState<string | null>(null);
  const [publisher, setPublisher] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<string[] | null>(null);
  const all = (list.data ?? []) as (Inspiration & { owner_name?: string })[];
  const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x && !!x.trim()))].sort((x, y) => x.localeCompare(y));
  const boardTags = useMemo(() => uniq(all.flatMap((it) => it.tags ?? [])), [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const authors = useMemo(() => uniq(all.map((it) => it.books?.artist)), [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const publishers = useMemo(() => uniq(all.map((it) => it.books?.publisher)), [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = all.filter((it) => (!cat || it.category === cat) && tags.every((t) => (it.tags ?? []).includes(t))
    && (!author || it.books?.artist === author) && (!publisher || it.books?.publisher === publisher));
  const active = (cat ? 1 : 0) + tags.length + (author ? 1 : 0) + (publisher ? 1 : 0) + (theirs ? 1 : 0);
  const clear = () => { setCat(null); setTags([]); setAuthor(null); setPublisher(null); setWhose('mine'); setLb(null); };

  async function upload(files: File[]) {
    if (!files.length) return;
    setProgress({ done: 0, total: files.length });
    let before = 0, after = 0, ok = 0;
    const ids: string[] = [];
    for (const [i, f] of files.entries()) {
      try {
        const r = await addInspiration(f, { project_id: projectId ?? null, category: cat ?? undefined, tags: tags.length ? tags : undefined });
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
    try { await setInspirationProject(it.id, null); setLb(null); toast('Removed from this page'); mineList.reload(); } catch (e) { toast(e instanceof Error ? e.message : 'Could not remove'); }
  }

  const sheets = (
    <>
      {editing && <EditSheet it={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); mineList.reload(); }} onDelete={() => { const it = editing; setEditing(null); remove(it); }} />}
      {toPage && <ToPageSheet it={toPage} onClose={() => setToPage(null)} onDone={() => { setToPage(null); mineList.reload(); }} />}
      {justAdded && <TagNewSheet ids={justAdded} initialCategory={cat ?? 'finished_page'} initialTags={tags} onClose={() => setJustAdded(null)} onSaved={() => { setJustAdded(null); mineList.reload(); }} />}
      {picking && projectId && <PickFromBoard projectId={projectId} onClose={() => setPicking(false)} onDone={() => { setPicking(false); mineList.reload(); }} />}
    </>
  );
  const fileInput = <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; upload(fs); }} />;
  const addLabel = progress ? `${Math.min(progress.done + 1, progress.total)} / ${progress.total}…` : 'Add';
  const pal = (it: Inspiration) => (
    <Link className="btn small icon plus-badge" href={paletteHref(it)} aria-label="Make a palette" title="Make a palette"><PaletteIcon size={15} /><i aria-hidden>+</i></Link>
  );

  // ---- on a planned page: a small strip of this page's inspiration ----
  if (onPage) {
    return (
      <section className="card grid gap-3">
        <div className="list-head">
          <h2 className="text-[1.6rem]">Inspiration</h2>
          {!ro && (
            <div className="flex flex-wrap gap-2">
              <button className="btn small" onClick={() => setPicking(true)}><Sparkles size={15} /> From my board</button>
              <button className="btn small primary" disabled={!!progress} onClick={() => input.current?.click()}><ImagePlus size={15} /> {addLabel}</button>
              {fileInput}
            </div>
          )}
        </div>
        {list.loading && !list.data && <Loading what="inspiration" />}
        {list.error && <ErrorNote error={list.error} />}
        {list.data && !all.length && <p className="sub text-sm">None yet</p>}
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {all.map((it, i) => (
            <div key={it.id} className="grid content-start gap-1.5">
              <button type="button" className="block w-full" onClick={() => setLb(i)} aria-label={`View ${caption(it)} bigger`}>
                <Thumb path={it.thumb_path ?? it.image_path} ratio="aspect-[3/4]" />
              </button>
              {it.note && <p className="text-xs leading-tight">{it.note}</p>}
            </div>
          ))}
        </div>
        {lightbox(all)}
        {sheets}
      </section>
    );
  }

  // ---- the whole board (Planner → Inspiration) ----
  return (
    <section className="card grid gap-0">
      <div className="list-head">
        <h2>Inspiration</h2>
        {!ro && <><button className="btn primary" disabled={!!progress} onClick={() => input.current?.click()}><ImagePlus size={18} /> {addLabel}</button>{fileInput}</>}
      </div>
      <FilterBar active={active} open={menu} onToggle={() => setMenu(!menu)} onClear={clear} view={view} onView={setView}>
        {(friends.data?.length ?? 0) > 0 && (
          <FilterGroup title="Whose">
            <button className="filter" aria-pressed={!theirs} onClick={() => { setWhose('mine'); setLb(null); }}>Mine</button>
            <button className="filter" aria-pressed={theirs} onClick={() => { setWhose('shared'); setLb(null); }}><Users size={12} className="mr-1 inline" />Friends · {friends.data!.length}</button>
          </FilterGroup>
        )}
        <FilterGroup title="Type">
          {CATEGORIES.map(([c, l]) => {
            const n = all.filter((it) => it.category === c).length;
            return n || cat === c ? <button key={c} className="filter" aria-pressed={cat === c} onClick={() => setCat(cat === c ? null : c)}>{l} · {n}</button> : null;
          })}
        </FilterGroup>
        {boardTags.length > 0 && (
          <FilterGroup title="Tags">
            {boardTags.map((t) => { const on = tags.includes(t); return <button key={t} className="filter" aria-pressed={on} onClick={() => setTags(on ? tags.filter((x) => x !== t) : [...tags, t])}>#{t}</button>; })}
          </FilterGroup>
        )}
        {authors.length > 0 && (
          <FilterGroup title="Author">
            {authors.map((a) => <button key={a} className="filter" aria-pressed={author === a} onClick={() => setAuthor(author === a ? null : a)}>{a}</button>)}
          </FilterGroup>
        )}
        {publishers.length > 0 && (
          <FilterGroup title="Publisher">
            {publishers.map((a) => <button key={a} className="filter" aria-pressed={publisher === a} onClick={() => setPublisher(publisher === a ? null : a)}>{a}</button>)}
          </FilterGroup>
        )}
      </FilterBar>
      {list.loading && !list.data && <Loading what="inspiration" />}
      {list.error && <ErrorNote error={list.error} />}
      {list.data && all.length > 0 && !items.length && <p className="sub text-sm">Nothing matches.</p>}
      {list.data && !all.length && <p className="empty">{theirs ? 'Nothing shared yet' : 'No inspiration yet'}</p>}

      <div className={view === 'list' ? 'grid gap-5 sm:grid-cols-2' : 'grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4'}>
        {items.map((it, i) => {
          const meta = (it.tags ?? []).map((t) => `#${t}`).join(' ');
          return (
            <div key={it.id} className="pic-card">
              <div className="pic">
                <button type="button" onClick={() => setLb(i)} aria-label={`View ${caption(it)} bigger`}>
                  <Thumb path={view === 'list' ? it.image_path : it.thumb_path ?? it.image_path} ratio="aspect-[3/4]" />
                </button>
                {!it.owner_name && <span className="pic-corner"><PencilButton label="Edit" onClick={() => setEditing(it)} /></span>}
                {it.category && it.category !== 'finished_page' && <span className="pic-badge">{categoryLabel(it.category)}</span>}
              </div>
              {it.colors.length > 0 && <div className="pic-strip" aria-hidden>{it.colors.slice(0, 6).map((h) => <i key={h} style={{ background: h }} />)}</div>}
              {view === 'list' && it.note && <p className="text-sm leading-tight font-semibold">{it.note}</p>}
              {(meta || it.projects || (view === 'list' && (it.source || it.books))) && (
                <p className="pic-meta">
                  {it.projects && <Link href={`/planner/${it.projects.id}`} className="mr-1.5 inline-flex max-w-full items-center gap-0.5 align-bottom"><MapPin size={11} className="shrink-0" /><span className="truncate">{it.projects.title}</span></Link>}
                  {meta && <button type="button" onClick={() => !it.owner_name && setEditing(it)}>{meta}</button>}
                  {view === 'list' && (it.source || it.books) && <span className="block">{[it.source, it.books?.title, it.books?.artist].filter(Boolean).join(' · ')}</span>}
                </p>
              )}
              {it.owner_name ? (
                <div className="pic-acts items-center">
                  <FromTag name={it.owner_name} />
                  {pal(it)}
                  <button className="btn small icon" aria-label="Save to my board" title="Save to my board" onClick={() => saveToMine(it)}><Sparkles size={15} /></button>
                </div>
              ) : (
                <div className="pic-acts">
                  {pal(it)}
                  <button className="btn small icon plus-badge" aria-label="Add to a page" title="Add to a page" onClick={() => setToPage(it)}><MapPin size={15} /><i aria-hidden>+</i></button>
                  <BasketAdd item={{ t: 'insp', id: it.id, name: it.note || caption(it), img: it.thumb_path ?? it.image_path, hexes: it.colors }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      {lightbox(items)}
      {sheets}
    </section>
  );

  function lightbox(from: (Inspiration & { owner_name?: string })[]) {
    if (lb == null || !from[lb]) return null;
    return (
      <Lightbox
        items={from.map((it) => ({ id: it.id, path: it.image_path, caption: caption(it) }))}
        index={lb}
        onIndex={setLb}
        onClose={() => setLb(null)}
        actions={(x) => {
          const it = from.find((y) => y.id === x.id)!;
          if (theirs) return <><Link className="btn primary" href={paletteHref(it)}><PaletteIcon size={16} /> Make a palette</Link><button className="btn" onClick={() => saveToMine(it)}><Sparkles size={16} /> Save to my board</button></>;
          if (readOnly) return <Link className="btn primary" href={paletteHref(it)}><PaletteIcon size={16} /> Make a palette</Link>;
          return (
            <>
              <Link className="btn primary" href={paletteHref(it)}><PaletteIcon size={16} /> Palette</Link>
              {!onPage && <button className="btn" onClick={() => { setLb(null); setToPage(it); }}><MapPin size={16} /> Add to a page</button>}
              <BasketAdd className="btn icon" item={{ t: 'insp', id: it.id, name: it.note || caption(it), img: it.thumb_path ?? it.image_path, hexes: it.colors }} />
              <button className="btn icon" aria-label="Edit" onClick={() => { setLb(null); setEditing(it); }}><Pencil size={16} /></button>
              {onPage && <button className="btn" onClick={() => detach(it)}><Link2Off size={16} /> Remove from page</button>}
            </>
          );
        }}
      />
    );
  }
}

/** Put a screenshot on one of my planned pages. */
function ToPageSheet({ it, onClose, onDone }: { it: Inspiration; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const pages = useAsync(() => loadProjects().then((r) => r.mine));
  const [q, setQ] = useState('');
  const shown = (pages.data ?? []).filter((p) => !q.trim() || p.title.toLowerCase().includes(q.trim().toLowerCase()));
  async function pick(id: string) {
    try { await setInspirationProject(it.id, id); toast('Added to the page'); onDone(); } catch (e) { toast(e instanceof Error ? e.message : 'Could not add'); }
  }
  return (
    <Sheet title="Add to a page" onClose={onClose} wide>
      <input type="search" className="input search-input mb-3" placeholder="Page" value={q} onChange={(e) => setQ(e.target.value)} />
      {pages.loading && !pages.data && <Loading what="your pages" />}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {shown.map((p) => (
          <button key={p.id} type="button" className="grid gap-1 text-left" aria-pressed={it.project_id === p.id} onClick={() => pick(p.id)}>
            <div style={{ outline: it.project_id === p.id ? '4px solid var(--lav-deep)' : 'none', borderRadius: 18 }}><Thumb path={p.finished_image_path ?? p.image_path} ratio="aspect-[4/5]" /></div>
            <span className="line-clamp-2 text-xs leading-tight font-semibold">{p.title}</span>
          </button>
        ))}
      </div>
    </Sheet>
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
  const [shared, setShared] = useState(it.shared !== false);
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
        <ShareSwitch table="inspirations" id={it.id} shared={shared} what="this screenshot" onChange={setShared} />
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
