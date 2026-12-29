'use client';
// Photos of pages I finished, shared from my phone (see /share): which book, which page, save.
// The page can be one of the book's pages in the app, one I planned, or just its number in the printed book.
// Several photos at once share the book; each gets its own page.
import { useMemo, useState } from 'react';
import { Check, MapPin, Plus, Trophy } from 'lucide-react';
import { loadArtists, loadBookPages, type BookPage } from '@/lib/books';
import { addFinished, loadColoredPages, today } from '@/lib/finished';
import { loadProjects, quickAddBook, useProjectOptions, type Project } from '@/lib/projects';
import { supabase } from '@/lib/supabase';
import { Picker } from './Picker';
import { Thumb } from './Thumb';
import { ErrorNote, useAsync, useToast } from './ui';

/** what one photo is of: a page of the book in the app, a planned page, and/or a page number */
interface Pick { page?: BookPage; plan?: Project; number: string }
const NONE: Pick = { number: '' };

export function FinishedShare({ files, previews, startNote, onSaved, onDone, onCancel }: {
  files: File[];
  previews: string[];
  startNote: string;
  /** one photo is in: take it off the list, so trying again never saves it twice */
  onSaved: (f: File) => void;
  onDone: (count: number) => void;
  onCancel: () => void;
}) {
  const toast = useToast();
  const opts = useProjectOptions();
  const plans = useAsync(async () => (await loadProjects()).mine);
  const artists = useAsync(loadArtists);
  const [bookId, setBookId] = useState('');
  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newArtist, setNewArtist] = useState('');
  const [picks, setPicks] = useState<Map<File, Pick>>(new Map());
  const [active, setActive] = useState(0);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState(startNote);
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);

  const inBook = useAsync(async () => {
    if (!bookId) return { bookId, pages: [] as BookPage[], colored: new Set<string>() };
    const [pages, colored] = await Promise.all([loadBookPages(bookId), loadColoredPages(bookId)]);
    return { bookId, pages, colored };
  }, [bookId]);
  const here = inBook.data?.bookId === bookId ? inBook.data : null; // not the last book's pages while these load
  const books = opts.data?.books ?? [];
  const book = books.find((b) => b.id === bookId);
  const bookPlans = useMemo(() => (bookId ? (plans.data ?? []).filter((p) => p.book_id === bookId) : []), [plans.data, bookId]);
  // planned from a photo that never went into the book's pages: offered beside them
  const loosePlans = bookPlans.filter((p) => !p.book_page_id || !here?.pages.some((x) => x.id === p.book_page_id));

  const file = files[Math.min(active, files.length - 1)] as File | undefined;
  const pick = (file && picks.get(file)) ?? NONE;
  const setPick = (p: Pick) => { if (file) setPicks((m) => new Map(m).set(file, p)); };

  /** The plan a photo belongs to: the one tapped, or the one I made for that page (an unfinished one first). */
  function planOf(p: Pick): Project | undefined {
    if (p.plan) return p.plan;
    const num = p.number ? Number(p.number) : null;
    const hits = bookPlans.filter((x) => (p.page ? x.book_page_id === p.page.id : num != null && x.page_number === num));
    return hits.find((x) => x.status !== 'finished') ?? hits[0];
  }
  const plan = planOf(pick);

  function pickBook(id: string) { setBookId(id); setPicks(new Map()); }
  function typeNumber(v: string) {
    const number = v.replace(/\D/g, '').slice(0, 4);
    const page = number ? here?.pages.find((x) => x.page_number === Number(number)) : undefined;
    setPick({ number, page });
  }
  async function createBook() {
    if (!newTitle.trim()) return toast('Title is needed');
    setBusy({ done: 0, total: 0 });
    try {
      const row = await quickAddBook(newTitle, newArtist);
      opts.setData((o) => (o ? { ...o, books: [row, ...o.books] } : o));
      pickBook(row.id);
      setAdding(false); setNewTitle(''); setNewArtist('');
      toast('Book added to your shelf');
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not add the book'); }
    setBusy(null);
  }

  async function save() {
    const todo = [...files];
    if (!todo.length) return toast('Add a picture first');
    setBusy({ done: 0, total: todo.length });
    let ok = 0;
    for (const [i, f] of todo.entries()) {
      const p = picks.get(f) ?? NONE;
      const its = planOf(p);
      const num = p.page?.page_number ?? (p.number ? Number(p.number) : its?.page_number ?? null);
      try {
        await addFinished(f, {
          title: (todo.length === 1 && title.trim()) || its?.title || (book && num != null ? `${book.title} p.${num}` : null),
          note, finished_on: date || today(), book_id: bookId || null,
          project_id: its?.id ?? null, book_page_id: p.page?.id ?? its?.book_page_id ?? null, page_number: num,
        });
      } catch (e) {
        toast(`${f.name}: ${e instanceof Error ? e.message : 'could not save'}`);
        setBusy({ done: i + 1, total: todo.length });
        continue;
      }
      ok++;
      onSaved(f);
      if (its && its.status !== 'finished') {
        const { error } = await supabase().from('projects').update({ status: 'finished' }).eq('id', its.id);
        if (error) toast(`Photo saved, but the plan is still not marked finished: ${error.message}`);
      }
      setBusy({ done: i + 1, total: todo.length });
    }
    setActive(0);
    if (ok === todo.length) onDone(ok); else setBusy(null);
  }

  const tile = (key: string, path: string | null, label: string, on: boolean, mark: 'colored' | 'planned' | null, choose: () => void) => (
    <button key={key} type="button" className="relative grid content-start gap-0.5 rounded-2xl p-1 text-left" aria-pressed={on} onClick={choose}
      style={{ border: `3px solid ${on ? 'var(--lav-deep)' : 'transparent'}` }}>
      <Thumb path={path} ratio="aspect-[3/4]" />
      {on && <span className="btn small icon absolute top-2 right-2"><Check size={13} /></span>}
      <span className="line-clamp-2 text-xs leading-tight font-semibold">{label}</span>
      {mark && <span className="sub flex items-center gap-1 text-xs">{mark === 'colored' ? <><Trophy size={11} /> Colored</> : <><MapPin size={11} /> Planned</>}</span>}
    </button>
  );

  return (
    <>
      <div className="label"><span>Book</span>
        <div className="flex gap-1.5">
          <Picker title="Book" none="Not from a book" className="min-w-0 flex-1" value={bookId} onChange={pickBook}
            options={books.map((b) => ({ value: b.id, label: b.title, hint: b.artist ?? undefined, group: b.shelf === 'owned' ? 'My shelf' : b.shelf === 'wishlist' ? 'My wishlist' : 'All other books' }))} />
          <button type="button" className="btn small shrink-0" aria-pressed={adding} onClick={() => setAdding(!adding)}><Plus size={14} /> New book</button>
        </div>
      </div>
      {opts.error && <ErrorNote error={opts.error} />}
      {adding && (
        <div className="grid gap-1.5 rounded-2xl p-2" style={{ border: '2px dashed var(--ink)', background: 'var(--lav-soft)' }}>
          <div className="grid grid-cols-2 gap-1.5">
            <input className="input" autoFocus placeholder="Title" aria-label="Book title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
            <Picker creatable title="Artist" placeholder="Artist (optional)" value={newArtist} onChange={setNewArtist} options={artists.data ?? []} />
          </div>
          <button type="button" className="btn small primary justify-self-start" disabled={!!busy} onClick={createBook}>Add book</button>
        </div>
      )}

      {bookId && (
        <div className="grid gap-2">
          <h2 className="text-[1.4rem]">Which page?</h2>
          {files.length > 1 && (
            <div className="scroll-x !gap-2">
              {files.map((f, i) => {
                const p = picks.get(f);
                const n = p?.page?.page_number ?? (p?.number || p?.plan?.page_number);
                return (
                  <button key={previews[i] ?? i} type="button" className="grid shrink-0 justify-items-center gap-0.5 text-xs font-semibold" aria-pressed={f === file} onClick={() => setActive(i)}>
                    <img src={previews[i]} alt={`Photo ${i + 1}`} className="h-20 w-16 rounded-xl object-cover" style={{ border: '2px solid var(--ink)', outline: f === file ? '4px solid var(--lav-deep)' : 'none' }} />
                    {n ? `p.${n}` : p?.page || p?.plan ? <Check size={14} /> : 'No page'}
                  </button>
                );
              })}
            </div>
          )}
          <label className="label"><span>Page number <span className="sub">(optional)</span></span>
            <input className="input" inputMode="numeric" style={{ maxWidth: 140 }} placeholder="24" value={pick.number} onChange={(e) => typeNumber(e.target.value)} />
          </label>
          {inBook.error ? <ErrorNote error={inBook.error} /> : !here ? <p className="sub">Loading pages…</p> : here.pages.length + loosePlans.length > 0 ? (
            <div className="grid max-h-[50dvh] grid-cols-3 gap-2 overflow-auto sm:grid-cols-5">
              {loosePlans.map((p) => tile(p.id, p.image_path, p.title, pick.plan?.id === p.id, 'planned',
                () => setPick(pick.plan?.id === p.id ? NONE : { plan: p, number: p.page_number != null ? String(p.page_number) : '' })))}
              {here.pages.map((p) => tile(p.id, p.image_path, p.title || (p.page_number != null ? `Page ${p.page_number}` : 'Photo page'), pick.page?.id === p.id,
                here.colored.has(p.id) ? 'colored' : bookPlans.some((x) => x.book_page_id === p.id) ? 'planned' : null,
                () => setPick(pick.page?.id === p.id ? NONE : { page: p, number: p.page_number != null ? String(p.page_number) : '' })))}
            </div>
          ) : <p className="sub text-sm">This book&apos;s pages aren&apos;t in the app, so the number is enough.</p>}
          {plan && <p className="note text-sm"><MapPin size={13} className="mr-1 inline" />You planned this page: “{plan.title}”. {plan.status === 'finished' ? 'The photo will be added to it.' : 'It will be marked finished.'}</p>}
        </div>
      )}

      {files.length < 2 && (
        <label className="label"><span>Title <span className="sub">(optional)</span></span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={plan?.title || (book && pick.number ? `${book.title} p.${pick.number}` : 'Moonlit apothecary')} />
        </label>
      )}
      <label className="label max-w-[220px]"><span>Finished on</span>
        <input className="input" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label className="label"><span>Notes <span className="sub">(optional)</span></span>
        <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Markers used, what worked, what I'd change…" />
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn" disabled={!!busy} onClick={onCancel}>Cancel</button>
        <button type="button" className="btn primary" disabled={!!busy || !files.length || (!!bookId && (!here || plans.loading))} onClick={save}>
          <Trophy size={16} /> {busy?.total ? `Saving ${busy.done}/${busy.total}…` : 'Add to Finished pages'}
        </button>
      </div>
    </>
  );
}
