'use client';
// Add (or edit) a finished piece. Used by the Finished pages gallery, and as the prompt that opens
// when a planned page is marked Finished (prefilled with that page and its book, and skippable).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ImagePlus, Trash2 } from 'lucide-react';
import { addFinished, deleteFinished, kbSaved, today, updateFinished, type FinishedPiece } from '@/lib/finished';
import { loadProjects, useProjectOptions } from '@/lib/projects';
import { Picker } from './Picker';
import { Sheet, useAsync, useToast } from './ui';

export interface FinishedPreset { project_id?: string | null; book_id?: string | null; title?: string | null }

export function FinishedSheet({ preset, piece, prompt, onClose, onSaved }: {
  /** new piece: fields to start with (e.g. the page that was just finished) */
  preset?: FinishedPreset;
  /** edit an existing piece instead */
  piece?: FinishedPiece;
  /** opened because a page was just marked finished: friendlier wording + a Skip button */
  prompt?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const opts = useProjectOptions();
  const pages = useAsync(async () => (await loadProjects()).mine);
  const start = piece ?? preset ?? {};
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [title, setTitle] = useState(start.title ?? '');
  const [note, setNote] = useState(piece?.note ?? '');
  const [projectId, setProjectId] = useState(start.project_id ?? '');
  const [bookId, setBookId] = useState(start.book_id ?? '');
  const [date, setDate] = useState(piece?.finished_on ?? today());
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const linkedPage = useMemo(() => (pages.data ?? []).find((p) => p.id === projectId) ?? null, [pages.data, projectId]);

  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  function pickPage(id: string) {
    setProjectId(id);
    const p = (pages.data ?? []).find((x) => x.id === id);
    if (p) {
      if (p.book_id) setBookId(p.book_id);
      if (!title.trim() || title === linkedPage?.title) setTitle(p.title);
    }
  }

  async function save() {
    setBusy(true);
    const fields = { title: title.trim() || null, note: note.trim() || null, project_id: projectId || null, book_id: bookId || null, finished_on: date || today() };
    try {
      if (piece) {
        await updateFinished(piece, fields);
        toast('Saved');
      } else {
        if (!file) { toast('Choose a photo first'); setBusy(false); return; }
        const r = await addFinished(file, fields);
        toast(`Added to Finished pages · ${kbSaved(r.original, r.stored)}`);
      }
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
      setBusy(false);
    }
  }

  async function remove() {
    if (!piece || !confirm('Delete this finished piece and its photo?')) return;
    try { await deleteFinished(piece); toast('Deleted'); onSaved(); } catch (e) { toast(e instanceof Error ? e.message : 'Could not delete'); }
  }

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setFile(f); };

  return (
    <Sheet title={piece ? 'Finished piece' : prompt ? 'You finished it!' : 'Add a finished piece'} onClose={onClose}>
      <div className="grid gap-3">
        {prompt && !file && <p className="sub">Snap or upload a photo of the finished page and it goes to <b>Finished pages</b>, linked to this page{bookId ? ' and its book' : ''}. You can skip this and add one later.</p>}
        {!piece && (
          preview ? (
            <div className="grid justify-items-start gap-2">
              <img src={preview} alt="" className="max-h-[40dvh] rounded-2xl" style={{ border: '2.5px solid var(--ink)' }} />
              <button className="btn small" type="button" onClick={() => input.current?.click()}><ImagePlus size={14} /> Choose another</button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button className="btn primary" type="button" onClick={() => camera.current?.click()}><Camera size={18} /> Take photo</button>
              <button className="btn" type="button" onClick={() => input.current?.click()}><ImagePlus size={18} /> Choose photo</button>
            </div>
          )
        )}
        <input ref={input} type="file" accept="image/*" hidden onChange={onFile} />
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={onFile} />

        {(piece || file || !prompt) && (
          <>
            <label className="label"><span>Title</span>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Moonlit apothecary" />
            </label>
            <div className="label"><span>Planned page (optional)</span>
              <Picker title="Planned page" none="Not from a planned page" value={projectId} onChange={pickPage}
                options={(pages.data ?? []).map((p) => ({ value: p.id, label: p.title, hint: p.books?.title ?? undefined }))} />
            </div>
            <div className="label"><span>Book (optional)</span>
              <Picker title="Book" none="Not from a book" value={bookId} onChange={setBookId}
                options={(opts.data?.books ?? []).map((b) => ({ value: b.id, label: b.title, hint: b.artist ?? undefined, group: b.shelf === 'owned' ? 'My shelf' : b.shelf === 'wishlist' ? 'My wishlist' : 'All other books' }))} />
            </div>
            <label className="label max-w-[220px]"><span>Finished on</span>
              <input className="input" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="label"><span>Notes</span>
              <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Markers used, what worked, what I'd change…" />
            </label>
          </>
        )}

        <div className="flex flex-wrap justify-between gap-2">
          {piece ? <button className="btn" type="button" onClick={remove}><Trash2 size={16} /> Delete</button>
            : <button className="btn ghost" type="button" onClick={onClose}>{prompt ? 'Skip for now' : 'Cancel'}</button>}
          {(piece || file) && <button className="btn primary" type="button" disabled={busy} onClick={save}>{busy ? 'Saving…' : piece ? 'Save' : 'Add to Finished pages'}</button>}
        </div>
      </div>
    </Sheet>
  );
}
