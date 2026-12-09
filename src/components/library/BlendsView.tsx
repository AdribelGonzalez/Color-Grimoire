'use client';
// Blends: every blend I save, in one place, and the blend maker. Made from any of my markers (all of them,
// one set, or one palette), or a palette's color family saved as it is. Each one prints as a blend card,
// and editing a blend changes its cards on the print sheet too.
import { useView } from '@/components/ViewToggle';
import { useEffect, useMemo, useRef, useState } from 'react';
import { TagsSheet } from '@/components/TagsSheet';
import { Pencil, Tag } from 'lucide-react';
import { BasketAdd } from '@/components/Basket';
import { InspirationBoard } from '@/components/InspirationBoard';
import { ErrorNote, Loading, PageHead, useAsync } from '@/components/ui';
import { BLEND_MAX, blendCard, type Mode } from '@/lib/templates/draw';
import { copyBlend, deleteBlend, loadBlends, loadFriendBlends, restoreBlend, saveBlend, type Blend } from '@/lib/library/blends';
import type { FromFriend } from '@/lib/sharing';
import { FromTag, ShareSwitch } from '@/components/Share';
import { FilterBar, FilterGroup } from '@/components/FilterBar';
import {
  between, gradCss, labOf, loadMarkers, palCount, palOf, plain, setOf, swapToSet, tableMissing, useColoringWith,
  missingOf, usedOf, type LColor, type Markers, type MSet,
} from '@/lib/library/markers';
import { BySet, CardSvg, ColBtn, LibModal, ModeChips, NeedsUpdate, SetBadge, SetBar, Spots, SrcChips, addCard, colId, familiesOf, poolOf, srcName, useCardStyle, useToastBar, type Toast } from './common';

interface Start { blend: Blend | null; spots?: (LColor | null)[]; name?: string; src?: string; was?: Record<string, string> }

export function BlendsView() {
  const markers = useAsync(() => loadMarkers(), []);
  const [list, setList] = useState<Blend[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cw, setCw] = useColoringWith();
  const [f, setF] = useState<'all' | 'made' | 'palette'>('all');
  const [maker, setMaker] = useState<Start | null>(null);
  const { ctx, mode } = useCardStyle();
  const { node: toastNode, show: toast } = useToastBar();
  const [whose, setWhose] = useState<'mine' | 'shared'>('mine');
  const [friends, setFriends] = useState<FromFriend<Blend>[]>([]);

  useEffect(() => { loadBlends().then(setList).catch((e) => setErr(e instanceof Error ? e.message : String(e))); }, []);
  useEffect(() => { loadFriendBlends().then(setFriends).catch(() => {}); }, []);
  async function copy(b: FromFriend<Blend>) {
    try { const nb = await copyBlend(b); setList((l) => [nb, ...(l ?? [])]); toast(<>Copied <b>{b.name}</b> to your blend library ✓</>); }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not copy it', undefined, true); }
  }
  // "＋ Make a blend" from elsewhere: /blends?new
  useEffect(() => { if (new URLSearchParams(window.location.search).has('new')) { setMaker({ blend: null }); history.replaceState(null, '', window.location.pathname); } }, []);

  const m = markers.data;
  const set = m?.sets.find((s) => s.id === cw.id) ?? null;
  const missingTable = !!err && tableMissing(err);

  function saved(b: Blend, add: boolean) {
    setList((l) => [b, ...(l ?? []).filter((x) => x.id !== b.id)]);
    setMaker(null);
    if (f !== 'all' && f !== b.source) setF('all');
    if (add) addCard({ kind: 'myBlend', ref: b.id, mode, ...(set ? { set: set.id } : {}) }, b.name, toast);
    else toast(<>Saved <b>{b.name}</b> to your blend library ✓</>);
  }
  async function remove(b: Blend) {
    try {
      await deleteBlend(b.id);
      setList((l) => (l ?? []).filter((x) => x.id !== b.id));
      setMaker(null);
      toast(<>Deleted <b>{b.name}</b></>, {
        label: 'Undo', fn: () => { restoreBlend(b).then(() => setList((l) => [b, ...(l ?? [])])).catch((e) => toast(String(e.message ?? e), undefined, true)); },
      });
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not delete it', undefined, true); }
  }

  const [view, setView] = useView('blends');
  const shown = (list ?? []).filter((b) => f === 'all' || b.source === f);
  const [menu, setMenu] = useState(false);
  const active = (f !== 'all' ? 1 : 0) + (whose === 'shared' ? 1 : 0) + (set ? 1 : 0);
  const cnt = (k: string) => (list ?? []).filter((b) => k === 'all' || b.source === k).length;

  return (
    <>
      <PageHead eyebrow="Your library" title="Blends" />
      <main className="wrap">
        <section className="card grid gap-2">
          <div className="lb-head">
            <div><h2>Blend library</h2></div>
            <button className="btn primary" disabled={!m || missingTable} onClick={() => setMaker({ blend: null })}>＋ New blend</button>
          </div>
          {markers.error && <ErrorNote error={markers.error} />}
          <FilterBar active={active} open={menu} onToggle={() => setMenu(!menu)} onClear={() => { setF('all'); setWhose('mine'); setCw({ id: 'all' }); }} view={view} onView={setView}>
            {friends.length > 0 && (
              <FilterGroup title="Whose">
                <button className="filter" aria-pressed={whose === 'mine'} onClick={() => setWhose('mine')}>Mine</button>
                <button className="filter" aria-pressed={whose === 'shared'} onClick={() => setWhose('shared')}>Shared with me · {friends.length}</button>
              </FilterGroup>
            )}
            {m && <><h4>Supplies</h4><SetBar sets={m.sets} cw={cw} setCw={setCw} bare /></>}
            <FilterGroup title="Type">
              {([['all', 'All'], ['made', 'Made by me'], ['palette', 'From palettes']] as const).map(([k, l]) => (
                <button key={k} className="filter" aria-pressed={f === k} onClick={() => setF(k)}>{l} · {cnt(k)}</button>
              ))}
            </FilterGroup>
          </FilterBar>
          {whose === 'shared' ? (
            !m ? <Loading what="shared blends" /> : !friends.length ? <p className="sub">Nothing shared yet</p> : (
              <div className="lb-grid">
                {friends.map((b) => <BlendTile key={b.id} b={b} m={m} set={set} friend={b.owner_name} onCopy={() => copy(b)} />)}
              </div>
            )
          ) : missingTable ? <NeedsUpdate what="Blends" /> : err ? <ErrorNote error={err} /> : !list || !m ? <Loading what="your blends" /> : (
            <>
              {!list.length ? (
                <div className="lb-empty">
                  <b>No blends yet</b>
                </div>
              ) : !shown.length ? (
                <p className="sub">None yet</p>
              ) : (
                <div className={`lb-grid ${view === 'grid' ? 'two' : 'one'}`}>
                  <BySet list={shown} colsOf={(b) => b.colors} set={set} hide={cw.hide} onShow={() => setCw({ hide: false })} what="blends"
                    tile={(b) => <BlendTile key={b.id} b={b} m={m} set={set} onTap={view === 'grid' ? () => setMaker({ blend: b }) : undefined} onShared={(on) => setList((l) => (l ?? []).map((x) => (x.id === b.id ? { ...x, shared: on } : x)))} onEdit={() => setMaker({ blend: b })}
                      onSwap={() => { if (!set) return; const s = swapToSet(b.colors, set); setMaker({ blend: null, spots: s.cols, was: s.was, name: `${b.name} (${set.short})`, src: 's:' + set.id }); }} />} />
                </div>
              )}
            </>
          )}
        </section>
      </main>
      {maker && m && <BlendMaker start={maker} m={m} set={set} ctx={ctx} toast={toast} onClose={() => setMaker(null)} onSaved={saved} onDelete={remove} />}
      {toastNode}
    </>
  );
}

function BlendTile({ b, m, set, onTap, onEdit, onSwap, onShared, friend, onCopy }: {
  b: Blend; m: Markers; set: MSet | null; onTap?: () => void; onEdit?: () => void; onAdd?: () => void; onSwap?: () => void;
  onShared?: (on: boolean) => void; friend?: string; onCopy?: () => void;
}) {
  const [tagging, setTagging] = useState(false);
  const n = b.colors.length, k = b.colors.filter(Boolean).length, pc = palCount(b.colors, m.palettes), miss = set ? missingOf(b.colors, set).length : 0;
  return (
    <div className={`lb-tile${miss ? ' dim' : ''}`} onClick={onTap}>
      <div className="lb-grad" style={{ background: gradCss(b.colors) }} />
      <Spots cols={b.colors} />
      <b>{b.name}</b>
      <small>{n} colors{k < n ? ` (${n - k} empty)` : ''} · {b.source === 'made' ? `made by ${friend ?? 'you'}${pc > 1 ? ` · mixes ${pc} palettes` : ''}` : `a family from ${b.palette_name ?? 'a palette'}`}</small>
      <SetBadge cols={b.colors} set={set} />
      {friend ? (
        <div className="tp-opts"><FromTag name={friend} /><button className="btn primary small" onClick={onCopy}>Copy to mine</button></div>
      ) : (
        <div className="tp-opts">
          <button className="btn small icon" aria-label="Edit" title="Edit" onClick={onEdit}><Pencil size={15} /></button>
          <BasketAdd item={{ t: 'blend', id: b.id, name: b.name, hexes: b.colors.filter((c): c is NonNullable<typeof c> => !!c).map((c) => c.hex) }} />
          {miss > 0 && set && <button className="btn small" title={`A copy where each missing color is swapped for your closest ${set.short} marker`} onClick={onSwap}>🔁 {set.short} version</button>}
          <button className="btn small icon" aria-label="Tags" title="Tags" onClick={() => setTagging(true)}><Tag size={15} /></button>
          {onShared && <ShareSwitch table="blends" id={b.id} shared={b.shared !== false} what="this blend" onChange={onShared} />}
        </div>
      )}
      {tagging && <TagsSheet table="blends" id={b.id} title={b.name} onClose={() => setTagging(false)} onSaved={() => setTagging(false)} />}
    </div>
  );
}

// ------------------------------------------------------------------ the blend maker
/** compact: made in a hurry from the planner, so the palettes are one dropdown instead of a chip each */
export function BlendMaker({ start, m, set, ctx, toast, onClose, onSaved, onDelete, compact = false }: {
  start: Start; m: Markers; set: MSet | null; ctx: import('@/lib/templates/draw').Ctx; toast: Toast;
  onClose: () => void; onSaved: (b: Blend, add: boolean) => void; onDelete: (b: Blend) => void; compact?: boolean;
}) {
  const b = start.blend;
  const [spots, setSpots] = useState<(LColor | null)[]>(start.spots ?? b?.colors ?? []);
  const [name, setName] = useState(start.name ?? b?.name ?? '');
  const [src, setSrc] = useState(start.src ?? (b?.palette_id ? 'p:' + b.palette_id : set ? 's:' + set.id : 'all'));
  const [q, setQ] = useState('');
  // a palette family saved as it is stays "from palettes" until a color changes
  const [from, setFrom] = useState<{ id: string; name: string; fam: string } | null>(b?.source === 'palette' && b.palette_id ? { id: b.palette_id, name: b.palette_name ?? '', fam: b.name } : null);
  const [was, setWas] = useState<Record<string, string>>(start.was ?? {});
  const [mode, setMode] = useState<Mode>('both');
  const [busy, setBusy] = useState(false);
  const mainRef = useRef<HTMLDivElement>(null);

  const edit = (next: (LColor | null)[]) => { setSpots(next); setFrom(null); };
  const n = spots.length, k = spots.filter(Boolean).length, full = n >= BLEND_MAX;
  const auto = from ? from.fam : k >= 2 ? `${spots.find(Boolean)!.code} to ${[...spots].reverse().find(Boolean)!.code}` : 'My blend';
  const finalName = name.trim() || auto;
  const label = from ? from.name : palOf(spots, m.palettes)?.name ?? setOf(spots, m.sets)?.short ?? 'My blend';
  const used = useMemo(() => new Set(spots.filter((c): c is LColor => !!c).map(colId)), [spots]);
  const usedMarkers = useMemo(() => usedOf(spots), [spots]);
  const suggestPool = set?.list ?? m.pool;
  const pool = poolOf(m, src).filter((c) => !q.trim() || `${c.code} ${c.name}`.toLowerCase().includes(q.trim().toLowerCase()));
  const fams = familiesOf(m, src);

  const parts: React.ReactNode[] = [];
  let sugs = 0;
  spots.forEach((c, i) => {
    if (i) {
      const s = full ? null : between(spots[i - 1], c, usedMarkers, suggestPool);
      if (s) {
        sugs++;
        parts.push(<button key={'s' + i} className="lb-sug" title={`${s.code} ${s.name} sits between these two. Tap to add it here.`} onClick={() => edit([...spots.slice(0, i), plain(s), ...spots.slice(i)])}><i style={{ background: s.hex }} />＋ {s.code}</button>);
      } else parts.push(<span key={'g' + i} className="lb-gap" />);
    }
    const mv = (d: number) => { const x = [...spots]; [x[i], x[i + d]] = [x[i + d], x[i]]; edit(x); };
    const w = c && was[colId(c)];
    parts.push(
      <div key={'c' + i} className={`lb-bmspot${c ? '' : ' empty'}`}>
        <span className="num">{i + 1}</span>
        <i style={c ? { background: c.hex } : undefined} />
        <b>{c ? c.code || '•' : 'Empty'}</b>
        <small>{c ? c.name : 'a shade you add by hand'}</small>
        {w && <span className="lb-was" title={`Swapped in for ${w}`}>for {w}</span>}
        <span className="lb-bmctl">
          <button disabled={!i} aria-label="Move left" onClick={() => mv(-1)}>◀</button>
          <button aria-label="Take it out" onClick={() => edit(spots.filter((_, j) => j !== i))}>✕</button>
          <button disabled={i >= n - 1} aria-label="Move right" onClick={() => mv(1)}>▶</button>
        </span>
      </div>,
    );
  });

  async function save(add: boolean) {
    if (k < 2 || busy) return;
    setBusy(true);
    try {
      const out = await saveBlend({
        id: b?.id ?? null, name: finalName, source: from ? 'palette' : 'made', palette_id: from?.id ?? null, palette_name: from?.name ?? null,
        colors: spots.map((c) => c && plain(c)), card_label: label,
      });
      onSaved(out, add);
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not save it', undefined, true); setBusy(false); }
  }

  const cardSpots = n >= 2 ? spots : [...spots, null, null].slice(0, 2);
  return (
    <LibModal
      title={b ? 'Edit blend' : 'Make a blend'} onClose={onClose} mainRef={mainRef}
      main={<>
        <label className="lb-field">Name<input value={name} placeholder={auto} onChange={(e) => setName(e.target.value)} /></label>
        <h3>Your blend <span className="sub">{n} / {BLEND_MAX}</span></h3>
        <div className="lb-gradbig" style={{ background: gradCss(spots) }} />
        <div className="lb-bmspots">{n ? parts : null}</div>
        <div className="lb-row">
          <button className="btn small" disabled={k < 2} onClick={() => { const c = spots.filter((x): x is LColor => !!x).sort((x, y) => labOf(y)[0] - labOf(x)[0]); edit([...c, ...Array(n - c.length).fill(null)]); }}>Sort light to dark</button>
          <button className="btn small" disabled={n < 2} onClick={() => edit([...spots].reverse())}>⇄ Flip</button>
          <button className="btn small" disabled={full} onClick={() => edit([...spots, null])}>＋ Empty spot</button>
          <button className="btn small" disabled={!n} onClick={() => { edit([]); setWas({}); }}>Clear</button>
        </div>
        {full && <p className="lb-note">Max 12</p>}
        <h3>Add colors </h3>
        <SrcChips m={m} cur={src} onPick={setSrc} compact={compact} />
        {fams.length > 0 && (
          <div className="tp-chips"><span className="sub">Start from a family:</span>
            {fams.map((g) => <button key={g.title} className="filter" onClick={() => {
              const p = src.startsWith('p:') ? m.palettes.find((x) => x.id === src.slice(2)) : null;
              setSpots(g.colors.map((c) => plain(c as unknown as LColor)));
              setFrom(p ? { id: p.id, name: p.name, fam: g.title } : null);
              setWas({});
              mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
            }}>{g.title} · {g.colors.length}</button>)}
          </div>
        )}
        <input className="lb-search" placeholder="🔍 Find a code or name" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="lb-colgrid">
          {/* a color already in the blend stays tappable: a blend can pass through the same color twice (R26 → R22 → RV01) */}
          {pool.length ? pool.map((c) => <ColBtn key={colId(c)} c={c} on={used.has(colId(c))} disabled={full} onClick={() => edit([...spots, plain(c)])} />)
            : <p className="sub">{q ? `No marker matches “${q}”.` : 'No colors here yet.'}</p>}
        </div>
        {b?.id && <div className="mt-4"><InspirationBoard link={{ kind: 'blend', id: b.id }} /></div>}
      </>}
      side={<>
        <b>Your blend card</b>
        <ModeChips mode={mode} setMode={setMode} />
        <CardSvg w={144} h={378} body={blendCard({ title: finalName, spots: cardSpots, pal: label, offset: 0 }, 0, { ...ctx, mode })} scale={1.32} />
      </>}
      foot={<>
        <span>{b ? <button className="btn small lb-del" onClick={() => onDelete(b)}>🗑 Delete this blend</button> : <span className="sub">{k < 2 ? 'Add at least 2 colors.' : 'Save puts it in your blend library.'}</span>}</span>
        <div className="tp-opts">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={k < 2 || busy} onClick={() => save(false)}>Save</button>
          <button className="btn primary" disabled={k < 2 || busy} onClick={() => save(true)}>Save + add to basket</button>
        </div>
      </>}
    />
  );
}
