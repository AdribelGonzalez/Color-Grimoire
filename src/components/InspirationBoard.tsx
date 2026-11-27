'use client';
// Planner → Inspiration: screenshots of finished pages I love. Upload several at once;
// each is compressed on the phone (viewing copy + tiny grid preview) before it's stored.
import Link from 'next/link';
import { useRef, useState } from 'react';
import { ImagePlus, Palette as PaletteIcon, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { addInspiration, deleteInspiration, kb, loadInspirations, updateInspiration, type Inspiration } from '@/lib/inspiration';
import { useProjectOptions } from '@/lib/projects';
import { Thumb } from './Thumb';
import { Lightbox } from './Lightbox';
import { ErrorNote, Loading, Sheet, useAsync, useToast } from './ui';

const caption = (it: Inspiration) => it.note || it.source || (it.books ? it.books.title : 'Inspiration');

export function InspirationBoard({ onCount }: { onCount?: (n: number) => void }) {
  const toast = useToast();
  const list = useAsync(async () => { const r = await loadInspirations(); onCount?.(r.length); return r; });
  const [lb, setLb] = useState<number | null>(null);
  const [editing, setEditing] = useState<Inspiration | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const items = list.data ?? [];

  async function upload(files: File[]) {
    if (!files.length) return;
    setProgress({ done: 0, total: files.length });
    let before = 0, after = 0, ok = 0;
    for (const [i, f] of files.entries()) {
      try {
        const r = await addInspiration(f);
        before += r.original; after += r.stored; ok++;
      } catch (e) {
        toast(`${f.name}: ${e instanceof Error ? e.message : 'could not upload'}`);
      }
      setProgress({ done: i + 1, total: files.length });
    }
    setProgress(null);
    if (ok) toast(`Saved ${ok} · ${kb(before)} → ${kb(after)}`);
    list.reload();
  }

  async function remove(it: Inspiration) {
    if (!confirm('Delete this inspiration screenshot?')) return;
    try {
      await deleteInspiration(it);
      setLb(null);
      toast('Deleted');
      list.reload();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not delete'); }
  }

  const paletteHref = (it: Inspiration) =>
    `/palettes/new?image=${encodeURIComponent(it.image_path)}${it.note ? `&name=${encodeURIComponent(it.note.slice(0, 60))}` : ''}`;

  return (
    <section className="grid gap-4">
      <div className="card flex flex-wrap items-center justify-between gap-3 !py-3">
        <p className="sub text-sm">Finished pages you love: screenshots from Instagram, Pinterest, your friend… Stored small (about 200 KB each), still sharp to look at.</p>
        <button className="btn primary" disabled={!!progress} onClick={() => input.current?.click()}>
          <ImagePlus size={18} /> {progress ? `Compressing ${progress.done + 1 > progress.total ? progress.total : progress.done + 1} / ${progress.total}…` : 'Add screenshots'}
        </button>
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; upload(fs); }} />
      </div>

      {list.loading && !list.data && <Loading what="your inspiration" />}
      {list.error && <ErrorNote error={list.error} />}
      {list.data && !items.length && (
        <section className="card empty">
          <Sparkles size={40} />
          <h2>No inspiration yet</h2>
          <p>Add screenshots of finished pages you&apos;d like to recreate. Tap one to see it big, or turn its colors into a palette.</p>
        </section>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
        {items.map((it, i) => (
          <div key={it.id} className="card grid content-start gap-2 !p-3">
            <button type="button" className="block w-full" onClick={() => setLb(i)} aria-label={`View ${caption(it)} bigger`}>
              <Thumb path={it.thumb_path ?? it.image_path} ratio="aspect-[3/4]" />
            </button>
            {it.colors.length > 0 && (
              <div className="flex gap-1" aria-hidden>
                {it.colors.slice(0, 6).map((h) => <span key={h} className="h-4 flex-1 rounded-full" style={{ background: h, border: '1.5px solid var(--ink)' }} />)}
              </div>
            )}
            {(it.note || it.source || it.books) && (
              <p className="text-sm leading-tight">
                {it.note && <b>{it.note}</b>}
                {(it.source || it.books) && <span className="sub block text-xs">{[it.source, it.books?.title].filter(Boolean).join(' · ')}</span>}
              </p>
            )}
            <div className="flex flex-wrap gap-1">
              <Link className="btn small" href={paletteHref(it)}><PaletteIcon size={13} /> Palette</Link>
              <button className="btn small icon" aria-label="Edit note" onClick={() => setEditing(it)}><Pencil size={13} /></button>
            </div>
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
            return (
              <>
                <Link className="btn primary" href={paletteHref(it)}><PaletteIcon size={16} /> Make a palette from this</Link>
                <button className="btn" onClick={() => { setLb(null); setEditing(it); }}><Pencil size={16} /> Note</button>
                <button className="btn" onClick={() => remove(it)}><Trash2 size={16} /> Delete</button>
              </>
            );
          }}
        />
      )}
      {editing && <EditSheet it={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} onDelete={() => { const it = editing; setEditing(null); remove(it); }} />}
    </section>
  );
}

function EditSheet({ it, onClose, onSaved, onDelete }: { it: Inspiration; onClose: () => void; onSaved: () => void; onDelete: () => void }) {
  const toast = useToast();
  const opts = useProjectOptions();
  const [note, setNote] = useState(it.note ?? '');
  const [source, setSource] = useState(it.source ?? '');
  const [book, setBook] = useState(it.book_id ?? '');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await updateInspiration(it.id, { note: note.trim() || null, source: source.trim() || null, book_id: book || null });
      toast('Saved');
      onSaved();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); setBusy(false); }
  }
  return (
    <Sheet title="Inspiration" onClose={onClose}>
      <div className="grid gap-3">
        <label className="label"><span>What I love about it</span>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Soft pastel sky, warm skin tones…" />
        </label>
        <label className="label"><span>Where it&apos;s from</span>
          <input className="input" value={source} onChange={(e) => setSource(e.target.value)} placeholder="@artist, Pinterest, Carla…" />
        </label>
        <label className="label"><span>Book (if it&apos;s a page from one)</span>
          <select className="input" value={book} onChange={(e) => setBook(e.target.value)}>
            <option value="">None</option>
            {(opts.data?.books ?? []).map((b) => <option key={b.id} value={b.id}>{b.shelf === 'owned' ? '★ ' : ''}{b.artist ? `${b.artist} · ` : ''}{b.title}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap justify-between gap-2">
          <button className="btn" onClick={onDelete}><Trash2 size={16} /> Delete</button>
          <button className="btn primary" disabled={busy} onClick={save}>Save</button>
        </div>
      </div>
    </Sheet>
  );
}
