'use client';
// Finished pages: a gallery of everything I've finished coloring, from planned pages or not.
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { BookOpen, ImagePlus, MapPin, Palette as PaletteIcon, Pencil, Tag, Trophy } from 'lucide-react';
import { TagsSheet } from '@/components/TagsSheet';
import { loadFinished, loadFriendFinished, prettyDate, type FinishedPiece } from '@/lib/finished';
import { FromTag, MineOrShared, ShareSwitch } from '@/components/Share';
import { Thumb } from '@/components/Thumb';
import { Lightbox } from '@/components/Lightbox';
import { FinishedSheet } from '@/components/FinishedSheet';
import { ErrorNote, Loading, PageHead, useAsync } from '@/components/ui';

const caption = (it: FinishedPiece) => it.title || it.projects?.title || it.books?.title || 'Finished piece';
const paletteHref = (it: FinishedPiece) =>
  `/palettes/new?image=${encodeURIComponent(it.image_path)}&name=${encodeURIComponent(caption(it).slice(0, 60))}`;

type Filter = 'all' | 'pages' | 'other';

export default function FinishedPage() {
  const mine = useAsync(() => loadFinished());
  const friends = useAsync(() => loadFriendFinished());
  const [whose, setWhose] = useState<'mine' | 'shared'>('mine');
  const list = whose === 'mine' ? mine : friends;
  const theirs = whose === 'shared';
  const [filter, setFilter] = useState<Filter>('all');
  const [book, setBook] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<FinishedPiece | null>(null);
  const [lb, setLb] = useState<number | null>(null);
  const [tagging, setTagging] = useState<string | null>(null);
  const all = (list.data ?? []) as (FinishedPiece & { owner_name?: string })[];
  const books = useMemo(() => [...new Map(all.filter((it) => it.books).map((it) => [it.books!.id, it.books!])).values()].sort((a, b) => a.title.localeCompare(b.title)), [all]);
  const items = all.filter((it) =>
    (filter === 'all' || (filter === 'pages' ? !!it.project_id : !it.project_id)) && (!book || it.book_id === book));
  const fromPages = all.filter((it) => it.project_id).length;

  return (
    <>
      <PageHead back={{ href: '/planner', label: 'Pages' }} eyebrow="Page planner" title="Finished pages"
        lede="Everything you've finished coloring. Pages you mark Finished in the planner land here, and you can add pieces you colored anywhere else.">
        <button className="btn primary" onClick={() => setAdding(true)}><ImagePlus size={18} /> Add finished piece</button>
      </PageHead>
      <main className="wrap">
        {((friends.data?.length ?? 0) > 0 || theirs) && <MineOrShared value={whose} onChange={(v) => { setWhose(v); setFilter('all'); setBook(null); }} count={friends.data?.length} />}
        {theirs && list.data && !all.length && <p className="sub">Nothing shared with you yet. Your friend&apos;s finished pages show up here.</p>}
        {all.length > 0 && (
          <div className="grid gap-2">
            <div className="flex flex-wrap gap-2">
              <button className="mode" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All ({all.length})</button>
              <button className="mode" aria-pressed={filter === 'pages'} onClick={() => setFilter('pages')}><MapPin size={15} className="mr-1 inline" />{theirs ? 'From planned pages' : 'From my pages'} ({fromPages})</button>
              <button className="mode" aria-pressed={filter === 'other'} onClick={() => setFilter('other')}>Other pieces ({all.length - fromPages})</button>
            </div>
            {books.length > 0 && (
              <div className="scroll-x">
                {books.map((b) => <button key={b.id} className="filter" aria-pressed={book === b.id} onClick={() => setBook(book === b.id ? null : b.id)}><BookOpen size={12} className="mr-1 inline" />{b.title}</button>)}
              </div>
            )}
          </div>
        )}
        {list.loading && !list.data && <Loading what="your finished pages" />}
        {list.error && <ErrorNote error={list.error} />}
        {!theirs && list.data && !all.length && (
          <section className="card empty">
            <Trophy size={40} />
            <h2>Nothing finished yet</h2>
            <p>When you mark a planned page <b>Finished</b>, you&apos;ll be asked for a photo and it lands here. You can also add pieces you colored outside the app.</p>
            <button className="btn primary" onClick={() => setAdding(true)}><ImagePlus size={18} /> Add finished piece</button>
          </section>
        )}
        {list.data && all.length > 0 && !items.length && <p className="sub text-sm">Nothing matches that filter.</p>}

        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {items.map((it, i) => (
            <div key={it.id} className="card grid content-start gap-2 !p-3">
              <button type="button" className="block w-full" onClick={() => setLb(i)} aria-label={`View ${caption(it)} bigger`}>
                <Thumb path={it.thumb_path ?? it.image_path} ratio="aspect-[4/5]" />
              </button>
              {it.colors.length > 0 && (
                <div className="flex gap-0.5" aria-hidden>
                  {it.colors.slice(0, 6).map((h) => <span key={h} className="h-3 flex-1 rounded-full" style={{ background: h, border: '1.5px solid var(--ink)' }} />)}
                </div>
              )}
              <div className="leading-tight">
                <h3 className="text-[1.2rem]">{caption(it)}</h3>
                <p className="sub text-xs">{[it.books?.title, prettyDate(it.finished_on)].filter(Boolean).join(' · ')}</p>
              </div>
              {it.owner_name ? (
                <div className="flex flex-wrap items-center gap-1"><FromTag name={it.owner_name} /></div>
              ) : (
                <div className="flex flex-wrap items-center gap-1">
                  {it.projects && <Link href={`/planner/${it.projects.id}`} className="filter text-xs no-underline"><MapPin size={11} className="inline" /> Page</Link>}
                  <span className="ml-auto" />
                  <ShareSwitch compact table="finished_pieces" id={it.id} shared={it.shared !== false} what="this piece"
                    onChange={(on) => mine.setData((d) => (d ?? []).map((x) => (x.id === it.id ? { ...x, shared: on } : x)))} />
                  <button className="btn small icon" aria-label="Tags" onClick={() => setTagging(it.id)}><Tag size={13} /></button>
                  <button className="btn small icon" aria-label="Edit" onClick={() => setEditing(it)}><Pencil size={13} /></button>
                </div>
              )}
            </div>
          ))}
        </div>
      </main>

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
                <Link className="btn primary" href={paletteHref(it)}><PaletteIcon size={16} /> Make a palette</Link>
                {!theirs && it.projects && <Link className="btn" href={`/planner/${it.projects.id}`}><MapPin size={16} /> Open page</Link>}
                {!theirs && <button className="btn" onClick={() => { setLb(null); setEditing(it); }}><Pencil size={16} /> Edit</button>}
                {!theirs && <button className="btn" onClick={() => { setLb(null); setTagging(it.id); }}><Tag size={16} /> Tags</button>}
              </>
            );
          }}
        />
      )}
      {tagging && <TagsSheet table="finished_pieces" id={tagging} title="Tags" onClose={() => setTagging(null)} onSaved={() => setTagging(null)} />}
      {adding && <FinishedSheet onClose={() => setAdding(false)} onSaved={() => { setAdding(false); mine.reload(); }} />}
      {editing && <FinishedSheet piece={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); mine.reload(); }} />}
    </>
  );
}
