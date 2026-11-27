'use client';
import { useState } from 'react';
import { familyLabel, FAMILIES, isHex } from '@/lib/color';
import { mediumLabel, savePersonal, updateCatalogColor, type StashEntry, type StashItem } from '@/lib/data';
import type { Indexed } from '@/lib/match';
import { nearest } from '@/lib/match';
import { ColorEditor } from './ColorEditor';
import { Flower } from './Flower';
import { MatchRow } from './Matches';
import { PencilButton, Sheet, STARTER_TAGS, TagInput, useToast } from './ui';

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
  const isCatalog = !!entry.catalogColorId;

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

  const twins = isHex(entry.hex) ? nearest(index, entry.hex, 4, (e) => e.line !== entry.line || e.brand !== entry.brand, entry.key) : [];

  return (
    <Sheet title={entry.code || entry.name || 'Swatch'} onClose={onClose}>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <Flower hex={entry.hex} size={120} stroke={4} face tilt={entry.key} split={entry.paperHex && entry.officialHex && entry.paperHex !== entry.officialHex ? entry.officialHex : undefined} />
        <div className="grid min-w-0 flex-1 gap-1.5">
          {entry.name && <p className="text-lg font-semibold">{entry.name}</p>}
          <p className="sub">{entry.brand} {entry.line} · {mediumLabel(entry.medium)}</p>
          <div className="flex flex-wrap gap-1.5">
            {entry.altCode && <span className="chip"><b>OLD</b>{entry.altCode}</span>}
            <span className="chip"><b>HEX</b>{entry.hex ?? 'needs swatch'}</span>
            {entry.paperHex && <span className="chip"><b>CHART</b>{entry.officialHex ?? '—'}</span>}
            <span className="chip"><b>FAMILY</b>{familyLabel(entry.family)}</span>
          </div>
          {entry.brandFamily && <p className="sub text-xs">Brand family: {entry.brandFamily}</p>}
          {entry.status !== 'owned' && <p className="sub">Status: {entry.status}</p>}
        </div>
      </div>

      {/* --- color: my paper --- */}
      <section className="mb-3 rounded-[18px] p-3" style={{ border: '2.5px solid var(--ink)' }}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[1.35rem]">How it looks on my paper</h3>
            <p className="sub text-xs">Only you see this. It&apos;s what matching uses.</p>
          </div>
          <PencilButton label="Edit my paper color" onClick={() => setEditing(editing === 'paper' ? null : 'paper')} />
        </div>
        {editing === 'paper' && (
          <div className="mt-3 grid gap-3">
            <ColorEditor value={draftHex} compareTo={entry.hex} onChange={setDraftHex} />
            <div className="flex flex-wrap gap-2">
              <button className="btn primary" disabled={busy || !isHex(draftHex)} onClick={() => run(() => savePersonal(entry, { paper_hex: draftHex }), 'Saved your paper color')}>Save</button>
              {entry.paperHex && (
                <button className="btn small ghost" disabled={busy} onClick={() => run(() => savePersonal(entry, { paper_hex: null }), 'Back to the chart color')}>Use chart color</button>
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
              <h3 className="text-[1.35rem]">Shared chart color</h3>
              <p className="sub text-xs">Changes this marker for everyone. Edits are saved in history.</p>
            </div>
            <PencilButton label="Edit shared color" onClick={() => setEditing(editing === 'shared' ? null : 'shared')} />
          </div>
          {editing === 'shared' && (
            <div className="mt-3 grid gap-3">
              <ColorEditor value={sharedHex} compareTo={entry.officialHex} onChange={setSharedHex} />
              <button className="btn primary justify-self-start" disabled={busy || !isHex(sharedHex)} onClick={() => run(() => updateCatalogColor(entry.catalogColorId!, { hex: sharedHex }), 'Shared color updated')}>Save for everyone</button>
            </div>
          )}
        </section>
      )}

      {/* --- details --- */}
      <section className="mb-3 rounded-[18px] p-3" style={{ border: '2.5px solid var(--ink)' }}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[1.35rem]">Details, tags & notes</h3>
          <PencilButton label="Edit details" onClick={() => setEditing(editing === 'details' ? null : 'details')} />
        </div>
        {editing !== 'details' ? (
          <div className="mt-2 grid gap-1.5">
            {entry.tags.length ? (
              <div className="flex flex-wrap gap-1.5">{entry.tags.map((t) => <span key={t} className="filter">{t}</span>)}</div>
            ) : (
              <p className="sub">No tags yet.</p>
            )}
            {entry.notes && <p className="whitespace-pre-wrap">{entry.notes}</p>}
          </div>
        ) : (
          <div className="mt-3 grid gap-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="label"><span>Code{isCatalog ? ' (shared)' : ''}</span><input className="input" value={code} onChange={(e) => setCode(e.target.value)} /></label>
              <label className="label"><span>Name{isCatalog ? ' (shared)' : ''}</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
            </div>
            <label className="label"><span>Color family</span>
              <select className="select" value={family} onChange={(e) => setFamily(e.target.value)}>
                <option value="">Auto</option>
                {FAMILIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="label"><span>Status</span>
              <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="owned">Owned</option>
                <option value="empty">Running dry / empty</option>
                <option value="incoming">Incoming</option>
                <option value="wishlist">Wishlist</option>
              </select>
            </label>
            <div className="label"><span>Tags</span><TagInput value={tags} onChange={setTags} suggestions={[...new Set([...STARTER_TAGS, ...allTags])]} /></div>
            <label className="label"><span>Notes</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Bleeds on coloring book paper, great for shadows…" /></label>
            <button
              className="btn primary justify-self-start"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (isCatalog && (code !== entry.code || name !== entry.name))
                    await updateCatalogColor(entry.catalogColorId!, { code: code.trim(), name: name.trim() || null });
                  await savePersonal(entry, {
                    tags,
                    notes: notes.trim() || null,
                    status: status as StashItem['status'],
                    color_family: family || null,
                    ...(isCatalog ? {} : { code: code.trim() || null, name: name.trim() || null }),
                  });
                }, 'Saved')
              }
            >Save</button>
          </div>
        )}
      </section>

      {twins.length > 0 && (
        <section>
          <h3 className="mb-2 text-[1.35rem]">Closest in your other sets</h3>
          <ul className="m-0 grid list-none gap-2 p-0">
            {twins.map((m) => <MatchRow key={m.e.key} target={entry.hex!} e={m.e} de={m.de} onOpen={onOpen} />)}
          </ul>
        </section>
      )}
    </Sheet>
  );
}
