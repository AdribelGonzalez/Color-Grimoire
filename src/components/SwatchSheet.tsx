'use client';
import { useEffect, useMemo, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { familyLabel, FAMILIES, isHex } from '@/lib/color';
import { mediumLabel, savePersonal, saveShared, updateCatalogColor, type StashEntry, type StashItem } from '@/lib/data';
import type { Indexed } from '@/lib/match';
import { nearest } from '@/lib/match';
import { addPairNote, deletePairNote, loadNotesFor, updatePairNote, type PairNote } from '@/lib/pairNotes';
import { currentUserId } from '@/lib/supabase';
import { ColorEditor } from './ColorEditor';
import { Flower } from './Flower';
import { MatchRow } from './Matches';
import { MediumIcon } from './MediumIcon';
import { PencilButton, Sheet, STARTER_TAGS, useToast } from './ui';
import { TagInput } from './TagInput';

type Editing = null | 'paper' | 'shared' | 'details';

export function SwatchSheet({
  entry,
  index,
  allTags,
  onClose,
  onSaved,
  onOpen,
}: {
  entry: StashEntry;
  index: Indexed[];
  allTags: string[];
  onClose: () => void;
  onSaved: () => void;
  onOpen: (e: StashEntry) => void;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState<Editing>(null);
  const [draftHex, setDraftHex] = useState<string | null>(entry.paperHex ?? entry.officialHex);
  const [sharedHex, setSharedHex] = useState<string | null>(entry.officialHex);
  const [code, setCode] = useState(entry.code);
  const [name, setName] = useState(entry.name);
  const [family, setFamily] = useState(entry.family ?? '');
  const [tags, setTags] = useState(entry.tags);
  const [notes, setNotes] = useState(entry.notes ?? '');
  const [status, setStatus] = useState(entry.status);
  const [busy, setBusy] = useState(false);
  const [pairNotes, setPairNotes] = useState<PairNote[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const isCatalog = !!entry.catalogColorId;

  const reloadNotes = () => loadNotesFor(entry.key).then(setPairNotes).catch(() => {});
  useEffect(() => {
    reloadNotes();
    currentUserId().then(setMe).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.key]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      setEditing(null);
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  const closest = useMemo(
    () => (isHex(entry.hex) ? nearest(index, entry.hex, 5, (e) => e.line !== entry.line || e.brand !== entry.brand, entry.key) : []),
    [index, entry],
  );
  const notesWith = (other: StashEntry) => pairNotes.filter((n) => n.key_a === other.key || n.key_b === other.key);
  // notes about combinations that aren't in the closest list (e.g. a far-away pairing you noted earlier)
  const shownKeys = new Set(closest.map((m) => m.e.key));
  const otherNotes = pairNotes.filter((n) => !shownKeys.has(n.key_a === entry.key ? n.key_b : n.key_a));

  return (
    <Sheet title={<span className="inline-flex items-center gap-2">{entry.code || entry.name || 'Swatch'} <MediumIcon medium={entry.medium} size={26} /></span>} onClose={onClose}>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <Flower hex={entry.hex} size={120} stroke={4} face tilt={entry.key} split={entry.paperHex && entry.officialHex && entry.paperHex !== entry.officialHex ? entry.officialHex : undefined} />
        <div className="grid min-w-0 flex-1 gap-1.5">
          {entry.name && <p className="text-lg font-semibold">{entry.name}</p>}
          <p className="sub">{entry.brand} {entry.line} · {mediumLabel(entry.medium)}</p>
          <div className="flex flex-wrap gap-1.5">
            {entry.altCode && <span className="chip"><b>OLD</b>{entry.altCode}</span>}
            <span className="chip"><b>{entry.paperHex ? 'ON PAPER' : 'HEX'}</b>{entry.hex ?? 'needs swatch'}</span>
            {entry.paperHex && <span className="chip"><b>CHART</b>{entry.officialHex ?? '—'}</span>}
            <span className="chip"><b>FAMILY</b>{familyLabel(entry.family)}</span>
          </div>
          {entry.brandFamily && <p className="sub text-xs">Brand family: {entry.brandFamily}</p>}
          {entry.status !== 'owned' && <p className="sub">Status: {entry.status}</p>}
        </div>
      </div>

      {/* --- color: on paper (shared for catalog colors) --- */}
      <section className="mb-3 rounded-[18px] p-3" style={{ border: '2.5px solid var(--ink)' }}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[1.35rem]">How it looks on paper</h3>
            <p className="sub text-xs">{isCatalog ? 'Shared with everyone. Matching uses it.' : 'Matching uses it.'} Left half of the flower = on paper, right = chart.</p>
          </div>
          <PencilButton label="Edit paper color" onClick={() => setEditing(editing === 'paper' ? null : 'paper')} />
        </div>
        {editing === 'paper' && (
          <div className="mt-3 grid gap-3">
            <ColorEditor value={draftHex} compareTo={entry.officialHex} onChange={setDraftHex} />
            <div className="flex flex-wrap gap-2">
              <button className="btn primary" disabled={busy || !isHex(draftHex)} onClick={() => run(() => saveShared(entry, { paper_hex: draftHex }), 'Paper color saved')}>Save</button>
              {entry.paperHex && (
                <button className="btn small ghost" disabled={busy} onClick={() => run(() => saveShared(entry, { paper_hex: null }), 'Back to the chart color')}>Use chart color</button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* --- color: shared chart --- */}
      {isCatalog && (
        <section className="mb-3 rounded-[18px] p-3" style={{ border: '2.5px dashed var(--ink)' }}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-[1.35rem]">Chart color</h3>
              <p className="sub text-xs">The color from the brand&apos;s chart. Shared; edits are saved in history.</p>
            </div>
            <PencilButton label="Edit chart color" onClick={() => setEditing(editing === 'shared' ? null : 'shared')} />
          </div>
          {editing === 'shared' && (
            <div className="mt-3 grid gap-3">
              <ColorEditor value={sharedHex} compareTo={entry.officialHex} onChange={setSharedHex} />
              <button className="btn primary justify-self-start" disabled={busy || !isHex(sharedHex)} onClick={() => run(() => updateCatalogColor(entry.catalogColorId!, { hex: sharedHex }), 'Chart color updated')}>Save for everyone</button>
            </div>
          )}
        </section>
      )}

      {/* --- details --- */}
      <section className="mb-3 rounded-[18px] p-3" style={{ border: '2.5px solid var(--ink)' }}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[1.35rem]">Tags & notes</h3>
          <PencilButton label="Edit details" onClick={() => setEditing(editing === 'details' ? null : 'details')} />
        </div>
        {editing !== 'details' ? (
          <div className="mt-2 grid gap-1.5">
            {entry.tags.length ? (
              <div className="flex flex-wrap gap-1.5">{entry.tags.map((t) => <span key={t} className="filter">#{t}</span>)}</div>
            ) : (
              <p className="sub">No tags yet.</p>
            )}
            {entry.notes && <p className="whitespace-pre-wrap"><span className="sub text-xs">My note: </span>{entry.notes}</p>}
          </div>
        ) : (
          <div className="mt-3 grid gap-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="label"><span>Code{isCatalog ? ' (shared)' : ''}</span><input className="input" value={code} onChange={(e) => setCode(e.target.value)} /></label>
              <label className="label"><span>Name{isCatalog ? ' (shared)' : ''}</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
            </div>
            <div className="label"><span>Tags{isCatalog ? ' (shared)' : ''}</span><TagInput value={tags} onChange={setTags} suggestions={[...new Set([...STARTER_TAGS, ...allTags])]} /></div>
            <label className="label"><span>Color family</span>
              <select className="select" value={family} onChange={(e) => setFamily(e.target.value)}>
                <option value="">Auto</option>
                {FAMILIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="label"><span>My status</span>
              <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="owned">Owned</option>
                <option value="empty">Running dry / empty</option>
                <option value="incoming">Incoming</option>
                <option value="wishlist">Wishlist</option>
              </select>
            </label>
            <label className="label"><span>My private note</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Running low, buy a refill…" /></label>
            <button
              className="btn primary justify-self-start"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (isCatalog && (code !== entry.code || name !== entry.name))
                    await updateCatalogColor(entry.catalogColorId!, { code: code.trim(), name: name.trim() || null });
                  if (isCatalog) await saveShared(entry, { tags });
                  await savePersonal(entry, {
                    notes: notes.trim() || null,
                    status: status as StashItem['status'],
                    color_family: family || null,
                    ...(isCatalog ? {} : { tags, code: code.trim() || null, name: name.trim() || null }),
                  });
                }, 'Saved')
              }
            >Save</button>
          </div>
        )}
      </section>

      {closest.length > 0 && (
        <section className="grid gap-2">
          <h3 className="text-[1.35rem]">Closest in your other sets</h3>
          <p className="sub -mt-1 text-xs">Tap 💬 to leave a note about a pairing. Notes are shared and show up from either color.</p>
          <ul className="m-0 grid list-none gap-2 p-0">
            {closest.map((m) => (
              <MatchRow key={m.e.key} target={entry.hex!} e={m.e} de={m.de} onOpen={onOpen}>
                <PairNotes self={entry} other={m.e} notes={notesWith(m.e)} me={me} onChange={reloadNotes} />
              </MatchRow>
            ))}
          </ul>
        </section>
      )}
      {otherNotes.length > 0 && (
        <section className="mt-3 grid gap-2">
          <h3 className="text-[1.2rem]">Other pairing notes</h3>
          {otherNotes.map((n) => (
            <NoteLine key={n.id} n={n} mine={n.created_by === me} otherLabel={n.key_a === entry.key ? n.label_b : n.label_a} onChange={reloadNotes} />
          ))}
        </section>
      )}
    </Sheet>
  );
}

function PairNotes({ self, other, notes, me, onChange }: { self: StashEntry; other: StashEntry; notes: PairNote[]; me: string | null; onChange: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await addPairNote({ key: self.key, label: self.label }, { key: other.key, label: other.label }, text);
      setText('');
      onChange();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="col-span-full grid gap-1.5">
      <button type="button" className="filter justify-self-start" aria-pressed={notes.length > 0} onClick={() => setOpen(!open)}>
        <MessageCircle size={13} className="mr-1 inline" />
        {notes.length ? `${notes.length} note${notes.length > 1 ? 's' : ''}` : 'Add a note'}
      </button>
      {notes.length > 0 && !open && <p className="text-sm">“{notes[notes.length - 1].note}”</p>}
      {open && (
        <div className="grid gap-1.5">
          {notes.map((n) => <NoteLine key={n.id} n={n} mine={n.created_by === me} onChange={onChange} />)}
          <textarea className="textarea" style={{ minHeight: '3rem' }} placeholder={`${self.code} vs ${other.code}: e.g. "${other.code} is warmer on cardstock, great for shadows"`} value={text} onChange={(e) => setText(e.target.value)} />
          <button type="button" className="btn small primary justify-self-start" disabled={busy || !text.trim()} onClick={add}>Save note</button>
        </div>
      )}
    </div>
  );
}

function NoteLine({ n, mine, onChange, otherLabel }: { n: PairNote; mine: boolean; onChange: () => void; otherLabel?: string | null }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(n.note);
  return (
    <div className="rounded-xl px-2.5 py-1.5 text-sm" style={{ background: 'var(--lav-soft)', border: '1.5px solid var(--ink)' }}>
      {otherLabel && <p className="sub text-xs">with {otherLabel}</p>}
      {editing ? (
        <div className="grid gap-1.5">
          <textarea className="textarea" style={{ minHeight: '3rem' }} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex gap-1.5">
            <button className="btn small primary" onClick={async () => { await updatePairNote(n.id, text); setEditing(false); onChange(); }}>Save</button>
            <button className="btn small ghost" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <p className="whitespace-pre-wrap">{n.note}</p>
      )}
      <p className="sub flex flex-wrap items-center gap-2 text-xs">
        {n.author ?? 'someone'} · {new Date(n.created_at).toLocaleDateString()}
        {mine && !editing && (
          <>
            <button className="underline" onClick={() => setEditing(true)}>edit</button>
            <button className="underline" onClick={async () => { if (confirm('Delete this note?')) { await deletePairNote(n.id); onChange(); } }}>delete</button>
          </>
        )}
      </p>
    </div>
  );
}
