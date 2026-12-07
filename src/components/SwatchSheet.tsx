'use client';
import { useEffect, useMemo, useState } from 'react';
import { Camera, ChevronDown, MessageCircle, Pencil } from 'lucide-react';
import { FAMILIES, isHex } from '@/lib/color';
import { mediumLabel, saveChartHex, saveMyHex, savePersonal, saveShared, updateCatalogColor, type StashEntry, type StashItem } from '@/lib/data';
import type { Indexed } from '@/lib/match';
import { nearest, valueSteps, type Step } from '@/lib/match';
import { theoryPicks } from '@/lib/theory';
import { codeSteps, isOhuhuMarker, type BlendLine } from '@/lib/ohuhu';
import { loadBlends } from '@/lib/library/blends';
import { loadToneEdits, saveTone, TEMPS, toneCost, toneOf, UNDERTONES, type Temp, type Tone, type Undertone } from '@/lib/undertone';
import { addPairNote, deletePairNote, loadNotesFor, updatePairNote, type PairNote } from '@/lib/pairNotes';
import { currentUserId } from '@/lib/supabase';
import { ColorEditor } from './ColorEditor';
import { ColorMatch } from './ColorMatch';
import { Flower } from './Flower';
import { MatchRow } from './Matches';
import { MediumIcon } from './MediumIcon';
import { Sheet, STARTER_TAGS, useToast } from './ui';
import { TagInput } from './TagInput';
import { setsOf } from './SetChooser';

type Editing = null | 'mine' | 'shared' | 'details';

export function SwatchSheet({
  entry,
  index,
  allTags,
  onClose,
  onSaved,
  onOpen,
  stepsFrom,
  use,
}: {
  entry: StashEntry;
  index: Indexed[];
  allTags: string[];
  onClose: () => void;
  onSaved: () => void;
  onOpen: (e: StashEntry) => void;
  /** where the next lighter / darker colors come from (a session's chosen sets); default: all my supplies of this kind */
  stepsFrom?: { index: Indexed[]; label: string };
  /** in the page planner: paint with this color, or keep its shadow / highlight next to it in the legend */
  use?: { onPaint: () => void; onKeep: (e: StashEntry, as: 'shadow' | 'highlight') => void };
}) {
  const toast = useToast();
  const [editing, setEditing] = useState<Editing>(null);
  const [myHex, setMyHex] = useState<string | null>(entry.hex);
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

  const mySets = useMemo(() => setsOf(entry), [entry]);
  const sameSet = (e: StashEntry) => setsOf(e).some((s) => mySets.includes(s));
  const closest = useMemo(
    () => (isHex(entry.hex) ? nearest(index, entry.hex, 5, (e) => !sameSet(e), entry.key) : []),
    [index, entry],
  );
  const notesWith = (other: StashEntry) => pairNotes.filter((n) => n.key_a === other.key || n.key_b === other.key);
  // notes about combinations that aren't in the closest list (e.g. a far-away pairing you noted earlier)
  const shownKeys = new Set(closest.map((m) => m.e.key));
  const otherNotes = pairNotes.filter((n) => !shownKeys.has(n.key_a === entry.key ? n.key_b : n.key_a));

  // the next lighter and darker color, from the sets I'm coloring with (in a session) or else from all my
  // supplies of the same kind (alcohol markers with alcohol markers…)
  const pool = useMemo(() => stepsFrom?.index ?? index.filter((x) => x.e.medium === entry.medium), [stepsFrom, index, entry.medium]);
  // Ohuhu markers: the brand's code system and my blends first, color matching only to fill the gaps
  const [blends, setBlends] = useState<BlendLine[]>([]);
  useEffect(() => { if (isOhuhuMarker(entry)) blendLines().then(setBlends).catch(() => {}); }, [entry]);
  // temperature + undertone: picks with the same lean come first
  const [toneEdits, setToneEdits] = useState<Map<string, Tone>>(new Map());
  useEffect(() => { loadToneEdits().then(setToneEdits).catch(() => {}); }, [entry]);
  const tone = useMemo(() => toneOf(entry, toneEdits), [entry, toneEdits]);
  const costTo = useMemo(() => {
    const rank = { cool: 0, neutral: 1, warm: 2 } as const;
    return (e: StashEntry, dir: -1 | 1 = -1) => {
      const t = toneOf(e, toneEdits);
      let c = toneCost(tone, { ...t, temp: null });
      // shadows may go cooler but not warmer; highlights may go warmer but not cooler
      if (tone.temp && t.temp && t.temp !== tone.temp) c += (rank[t.temp] - rank[tone.temp]) * dir < 0 ? 4 : 1;
      return c;
    };
  }, [tone, toneEdits]);
  const coded = useMemo(() => codeSteps(pool, entry, blends, (e) => toneCost(tone, toneOf(e, toneEdits))), [pool, entry, blends, tone, toneEdits]);
  const steps = useMemo(() => {
    const byColor = isHex(entry.hex) ? valueSteps(pool, entry.hex, entry.key, sameSet) : null;
    if (!coded) return byColor;
    return { lighter: coded.lighter ?? byColor?.lighter ?? null, darker: coded.darker ?? byColor?.darker ?? null };
  }, [pool, entry, coded]);
  const theory = useMemo(() => (isHex(entry.hex) ? theoryPicks(pool, entry.hex, entry.key, (e, dir) => 2 * costTo(e, dir)) : null), [pool, entry, costTo]);
  const [toneDraft, setToneDraft] = useState<{ temp: Temp | null; under: Undertone | null }>({ temp: null, under: null });
  useEffect(() => setToneDraft({ temp: tone.temp, under: tone.under }), [tone]);
  const toggle = (what: Exclude<Editing, null>) => setEditing(editing === what ? null : what);

  return (
    <Sheet title={<MediumIcon medium={entry.medium} size={26} />} onClose={onClose}>
      {/* the color in the middle, the next lighter one on the left and the next darker on the right */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        {steps ? <StepButton side="lighter" step={steps.lighter} onOpen={onOpen} /> : <span />}
        <Flower hex={entry.hex} size={112} stroke={4} face tilt={entry.key} split={entry.myHex && entry.officialHex && entry.myHex !== entry.officialHex ? entry.officialHex : undefined} />
        {steps ? <StepButton side="darker" step={steps.darker} onOpen={onOpen} /> : <span />}
      </div>
      <div className="mt-2 mb-4 grid justify-items-center gap-1 text-center">
        <h3 className="text-[2.1rem] leading-none">{entry.code || entry.name || 'Swatch'}</h3>
        {entry.code && entry.name && <p className="text-lg leading-tight font-semibold">{entry.name}</p>}
        <SetsLine entry={entry} />
        <div className="mt-1 flex flex-wrap justify-center gap-1.5">
          {entry.altCode && <span className="chip soft"><b>OLD</b>{entry.altCode}</span>}
          <span className="chip soft"><b>{entry.myHex ? 'MY SCREEN' : 'HEX'}</b>{entry.hex ?? 'needs swatch'}</span>
          {(tone.temp || tone.under) && <span className="chip soft"><b>{tone.temp?.toUpperCase() ?? 'TONE'}</b>{tone.under ?? '?'}</span>}
          {entry.tags.map((t) => <span key={t} className="chip soft">#{t}</span>)}
        </div>
        {entry.status !== 'owned' && <p className="sub text-sm">Status: {entry.status}</p>}
        {entry.notes && <p className="text-sm whitespace-pre-wrap"><span className="sub text-xs">My note: </span>{entry.notes}</p>}
      </div>

      {use && theory && (
        <div className="mb-4 flex flex-wrap justify-center gap-2">
          <button className="btn small primary" onClick={use.onPaint}>Paint with it</button>
          {(['shadow', 'highlight'] as const).map((k) => {
            const st = theory.picks.find((p) => p.id === k)?.step;
            return st ? (
              <button key={k} className="btn small" onClick={() => use.onKeep(st.e, k)}>
                <Flower hex={st.e.hex} size={20} stroke={2} />＋ {k === 'shadow' ? 'Shadow' : 'Highlight'} {st.e.code}
              </button>
            ) : null;
          })}
        </div>
      )}
      {coded && coded.series.length > 0 && (
        <Fold title="Gradient" open>
          <Strip list={coded.series} self={entry.key} onOpen={onOpen} />
        </Fold>
      )}
      {coded && coded.mates.length > 0 && (
        <Fold title="Blends with">
          <Strip list={coded.mates} self={entry.key} onOpen={onOpen} />
        </Fold>
      )}

      {/* color theory (open) and the closest colors in my other sets (closed): each folds away */}
      {theory && (
        <Fold title="Color theory" open>
          <ul className="m-0 flex list-none flex-wrap justify-center gap-x-1.5 gap-y-3 p-0">
            {theory.picks.map((p) => <li key={p.id} className="w-[92px] min-w-0"><TheoryTile label={p.label} step={p.step} onOpen={onOpen} /></li>)}
          </ul>
        </Fold>
      )}

      {(closest.length > 0 || otherNotes.length > 0) && (
        <Fold title="Closest in your other sets" note={pairNotes.length ? `${pairNotes.length} note${pairNotes.length > 1 ? 's' : ''}` : undefined}>
          {closest.length > 0 && (
            <ul className="m-0 grid list-none gap-2 p-0">
              {closest.map((m) => (
                <MatchRow key={m.e.key} target={entry.hex!} e={m.e} de={m.de} onOpen={onOpen}>
                  <PairNotes self={entry} other={m.e} notes={notesWith(m.e)} me={me} onChange={reloadNotes} />
                </MatchRow>
              ))}
            </ul>
          )}
          {otherNotes.length > 0 && (
            <div className="mt-1 grid gap-2">
              <h4 className="text-[1.1rem]">Other pairing notes</h4>
              {otherNotes.map((n) => (
                <NoteLine key={n.id} n={n} mine={n.created_by === me} otherLabel={n.key_a === entry.key ? n.label_b : n.label_a} onChange={reloadNotes} />
              ))}
            </div>
          )}
        </Fold>
      )}

      {/* fixing this color: small, out of the way, opened only when needed */}
      <section className="mt-5 grid gap-2">
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <span className="sub text-xs">Edit:</span>
          <button type="button" className="filter inline-flex items-center gap-1" aria-pressed={editing === 'shared'} aria-expanded={editing === 'shared'} onClick={() => toggle('shared')}>
            <Camera size={12} /> Chart color
          </button>
          <button type="button" className="filter inline-flex items-center gap-1" aria-pressed={editing === 'mine'} aria-expanded={editing === 'mine'} onClick={() => toggle('mine')}>
            {entry.myHex ? <span className="inline-block h-3 w-3 rounded-full" style={{ background: entry.myHex, border: '1.5px solid var(--ink)' }} /> : <Pencil size={12} />} My screen
          </button>
          <button type="button" className="filter inline-flex items-center gap-1" aria-pressed={editing === 'details'} aria-expanded={editing === 'details'} onClick={() => toggle('details')}>
            <Pencil size={12} /> Tags & notes
          </button>
        </div>

        {editing === 'mine' && (
          <div className="grid gap-3 rounded-[18px] p-3" style={{ border: '2.5px solid var(--ink)' }}>
            <ColorEditor value={myHex} compareTo={entry.officialHex} onChange={setMyHex} rgb />
            <div className="flex flex-wrap gap-2">
              <button className="btn primary" disabled={busy || !isHex(myHex)} onClick={() => run(() => saveMyHex(entry, myHex), 'Saved for your screen')}>Save</button>
              {entry.myHex && (
                <button className="btn small ghost" disabled={busy} onClick={() => run(() => saveMyHex(entry, null), 'Back to the chart color')}>Reset</button>
              )}
            </div>
          </div>
        )}

        {editing === 'shared' && (
          <div className="grid gap-3 rounded-[18px] p-3" style={{ border: '2.5px dashed var(--ink)' }}>
            <ColorMatch draft={sharedHex} current={entry.officialHex} onChange={setSharedHex} />
            {isCatalog && <TonePick value={toneDraft} onChange={setToneDraft} />}
            <button className="btn primary justify-self-start" disabled={busy || !isHex(sharedHex)} onClick={() => run(async () => {
              if (sharedHex !== entry.officialHex) await saveChartHex(entry, sharedHex!);
              if (isCatalog && (toneDraft.temp !== tone.temp || toneDraft.under !== tone.under)) await saveTone(entry.catalogColorId!, toneDraft);
            }, 'Chart color updated')}>Save for everyone</button>
          </div>
        )}

        {editing === 'details' && (
          <div className="grid gap-3 rounded-[18px] p-3" style={{ border: '2.5px solid var(--ink)' }}>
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
    </Sheet>
  );
}

/** My blends as code lists (loaded once a minute at most, shared by every color sheet). */
let blendCache: { at: number; p: Promise<BlendLine[]> } | null = null;
function blendLines(): Promise<BlendLine[]> {
  if (!blendCache || Date.now() - blendCache.at > 60_000) {
    const p = loadBlends().then((bs) => bs.map((b) => ({ name: b.name, spots: b.colors.filter((c) => !!c).map((c) => ({ key: c!.key ?? null, code: c!.code })) })));
    p.catch(() => { blendCache = null; });
    blendCache = { at: Date.now(), p };
  }
  return blendCache.p;
}

/** A row of small colors in order (light to dark); this color is ringed. Tap one to open it. */
function Strip({ list, self, onOpen }: { list: StashEntry[]; self: string; onOpen: (e: StashEntry) => void }) {
  return (
    <ul className="m-0 flex list-none flex-wrap justify-center gap-x-1 gap-y-2 p-0">
      {list.map((e) => (
        <li key={e.key} className="w-[56px] min-w-0">
          <button type="button" disabled={e.key === self} className="grid w-full justify-items-center gap-0.5 text-center" onClick={() => onOpen(e)} title={e.label} aria-label={e.label}>
            <span className="rounded-full p-0.5" style={e.key === self ? { outline: '2.5px solid var(--ink)' } : undefined}>
              <Flower hex={e.hex} size={40} stroke={2.5} tilt={e.key} />
            </span>
            <b className="text-xs leading-tight">{e.code}</b>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Warm / cool / neutral and the undertone, as two rows of small toggles (tap again to clear). */
function TonePick({ value, onChange }: { value: { temp: Temp | null; under: Undertone | null }; onChange: (v: { temp: Temp | null; under: Undertone | null }) => void }) {
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap gap-1.5">
        {TEMPS.map((t) => <button key={t} type="button" className="filter text-xs" aria-pressed={value.temp === t} onClick={() => onChange({ ...value, temp: value.temp === t ? null : t })}>{t}</button>)}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {UNDERTONES.map((u) => <button key={u} type="button" className="filter text-xs" aria-pressed={value.under === u} onClick={() => onChange({ ...value, under: value.under === u ? null : u })}>{u}</button>)}
      </div>
    </div>
  );
}

/** A section that folds away: its heading is the toggle, with the arrow on the right. */
function Fold({ title, open, note, children }: { title: string; open?: boolean; note?: string; children: React.ReactNode }) {
  return (
    <details className="sw-fold mb-4" open={open}>
      <summary className="flex cursor-pointer list-none items-center gap-2 py-1 [&::-webkit-details-marker]:hidden">
        <h3 className="text-[1.35rem]">{title}</h3>
        {note && <span className="filter text-xs" aria-pressed>{note}</span>}
        <ChevronDown size={22} className="sw-fold-arrow ml-auto shrink-0" aria-hidden />
      </summary>
      <div className="mt-2 grid gap-2">{children}</div>
    </details>
  );
}

/** One color theory pick: what it is, the color, its code. Tap it to open that color. */
function TheoryTile({ label, step, onOpen }: { label: string; step: Step | null; onOpen: (e: StashEntry) => void }) {
  if (!step) {
    return (
      <div className="grid justify-items-center gap-1 text-center">
        <span className="sw-tlabel">{label}</span>
        <span className="inline-block h-[54px] w-[54px] rounded-full" style={{ border: '2.5px dashed var(--ink)', opacity: 0.35 }} aria-hidden />
        <span className="sw-tset">No match</span>
      </div>
    );
  }
  const e = step.e;
  return (
    <button type="button" className="grid w-full min-w-0 justify-items-center gap-1 text-center" onClick={() => onOpen(e)} title={`${label}: ${e.label}${e.name ? ' · ' + e.name : ''}`} aria-label={`${label}: ${e.label}`}>
      <span className="sw-tlabel">{label}</span>
      <Flower hex={e.hex} size={58} stroke={3} tilt={e.key} />
      <b className="text-sm leading-tight">{e.code || e.name}</b>
      <span className="sw-tset">{e.line || e.brand}</span>
    </button>
  );
}

/** The next lighter or darker color, beside the big flower. Tap it to open that color. */
function StepButton({ side, step, onOpen }: { side: 'lighter' | 'darker'; step: Step | null; onOpen: (e: StashEntry) => void }) {
  const label = side === 'lighter' ? '← Lighter' : 'Darker →';
  if (!step) {
    return (
      <div className="grid justify-items-center gap-1 text-center">
        <span className="sub text-xs">{label}</span>
        <span className="inline-block h-[84px] w-[84px] rounded-full" style={{ border: '2.5px dashed var(--ink)', opacity: 0.35 }} aria-hidden />
        <span className="sub text-xs leading-tight">Nothing {side}</span>
      </div>
    );
  }
  const e = step.e;
  return (
    <button type="button" className="grid min-w-0 justify-items-center gap-1 text-center" onClick={() => onOpen(e)} title={`${e.label}${e.name ? ' · ' + e.name : ''}`} aria-label={`${side === 'lighter' ? 'Next lighter' : 'Next darker'}: ${e.label}`}>
      <span className="sub text-xs">{label}</span>
      <Flower hex={e.hex} size={90} stroke={3.5} tilt={e.key} />
      <b className="leading-tight">{e.code || e.name}</b>
      <span className="sub block w-full truncate text-xs leading-tight">{e.line || e.brand}</span>
    </button>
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

/** The biggest set of mine that has this color (else the biggest one it's in), and "+n" to see the rest. */
function SetsLine({ entry }: { entry: StashEntry }) {
  const [all, setAll] = useState(false);
  const size = (n: string) => Math.max(0, ...(n.match(/\d+/g) ?? []).map(Number));
  const mine = new Set(entry.sets ?? []);
  const list = [...new Set(entry.allSets?.length ? entry.allSets : [`${entry.brand} ${entry.line}`.trim()])]
    .sort((a, b) => Number(mine.has(b)) - Number(mine.has(a)) || size(b) - size(a));
  const rest = list.length - 1;
  return (
    <p className="sub text-sm">
      {all ? list.join(' · ') : list[0]} · {mediumLabel(entry.medium)}
      {rest > 0 && <button type="button" className="share-txt ml-1.5 !inline underline" onClick={() => setAll(!all)}>{all ? 'less' : `+${rest} more`}</button>}
    </p>
  );
}
