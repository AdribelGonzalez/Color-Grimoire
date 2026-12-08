'use client';
// One coloring session: the page palette, inspiration photos, and palette, blend and pattern cards, all on one
// screen to keep open while coloring. The cards are drawn exactly like the Templates cards (same shapes, font
// and print style), filled in with their colors and codes by default. Tap any card or photo to see it big.
// At the top, always in reach: a look-up bar (hex, marker code, tutorial; see SessionFind) and a jump bar.
// Phone: one column. iPad and desktop: the sections flow into two or three columns.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Brush, Check, Flag, ChevronDown, ChevronLeft, ChevronRight, MapPin, Plus, Search, Sun, SunDim, Trash2, X } from 'lucide-react';
import { deleteSession, KINDS, loadSession, SESSIONS_UPDATE, updateSession, type ColoringSession, type SessionPatch, type SItem, type SKind } from '@/lib/sessions';
import { loadSources, type Sources } from '@/lib/templates/sources';
import { DEFAULT_STYLE, drawItem, loadSaved, type NewItem, type Style } from '@/lib/templates/sheet';
import { assignShapes, CARD_SIZES, clearMeasure, FONT_LOADS, MATCH_FILL, PAGE_MODES, PATTERN_SPOTS, sizeFor, svgCard, type Ctx, type Match, type Mode } from '@/lib/templates/draw';
import { combineSets, type MSet } from '@/lib/library/markers';
import { loadPaperPresets, PRESETS } from '@/lib/paper';
import { MEDIA, mediumLabel } from '@/lib/data';
import { loadInspirations, type Inspiration } from '@/lib/inspiration';
import { Lightbox } from '@/components/Lightbox';
import { Thumb } from '@/components/Thumb';
import { ErrorNote, Loading, PageHead, Sheet, useAsync, useToast } from '@/components/ui';
import { SessionFind } from './SessionFind';
import { FinishedSheet } from '@/components/FinishedSheet';
import { supabase } from '@/lib/supabase';
import '@/components/templates/templates.css';
import './sessions.css';

const SECTIONS: { k: SKind; title: string; jump: string; empty: string }[] = [
  { k: 'page', title: 'Page palette', jump: 'Page', empty: 'The page you’re coloring, with its codes where the pins are.' },
  { k: 'insp', title: 'Inspiration', jump: 'Inspiration', empty: 'Photos from your Inspiration board.' },
  { k: 'palette', title: 'Palettes', jump: 'Palettes', empty: 'Palette cards from your palettes.' },
  { k: 'blend', title: 'Blends', jump: 'Blends', empty: 'Blend cards from your blend library.' },
  { k: 'pattern', title: 'Patterns', jump: 'Patterns', empty: 'Pattern cards from your pattern library.' },
];

interface Card { key: string; t: SKind; id: string; name: string; o: NewItem; w: number; h: number }

/** The card a session item shows as (null when it's gone, e.g. the palette was deleted). */
function cardOf(x: SItem, src: Sources, mode: Mode, set: string | null): Card | null {
  const st = set ? { set } : {};
  const base = { key: `${x.t}:${x.id}`, t: x.t, id: x.id };
  if (x.t === 'page') {
    const plan = src.plan.get(x.id);
    return plan ? { ...base, name: plan.name, o: { kind: 'page', plan: x.id, mode, ...st }, w: 288, h: 378 } : null;
  }
  if (x.t === 'palette') {
    const pal = src.pal.get('p:' + x.id);
    if (!pal) return null;
    const size = sizeFor(pal.colors.length || 6);
    const [w, h] = CARD_SIZES[size];
    return { ...base, name: pal.name, o: { kind: 'card', pal: pal.key, size, mode, ...st }, w, h };
  }
  if (x.t === 'blend') {
    const b = src.blends.get(x.id);
    return b ? { ...base, name: b.name, o: { kind: 'myBlend', ref: x.id, mode, ...st }, w: 144, h: 378 } : null;
  }
  if (x.t === 'pattern') {
    const p = src.patterns.get(x.id);
    if (!p) return null;
    const tall = p.colors.length > PATTERN_SPOTS(false);
    return { ...base, name: p.name, o: { kind: 'pattern', ref: x.id, tall, mode, ...st }, w: 144, h: tall ? 378 : 189 };
  }
  return null;
}

async function loadAll(id: string) {
  const [one, src, style, insp, papers] = await Promise.all([
    loadSession(id),
    loadSources(),
    loadSaved().then((x) => x.saved.style).catch(() => DEFAULT_STYLE),
    loadInspirations().catch(() => [] as Inspiration[]),
    loadPaperPresets().catch(() => PRESETS),
  ]);
  return { ...one, src, style, insp, papers };
}

/** Short paper names for the phone's top bar. */
const PAPER_SHORT: Record<string, string> = { white: 'White', cream: 'Cream', tooth: 'Textured' };

/** Keep the screen from dimming while the session is open (where the browser can). */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null, live = true;
    const get = () => navigator.wakeLock.request('screen').then((l) => { if (live) lock = l; else l.release().catch(() => {}); }).catch(() => {});
    get();
    const vis = () => { if (document.visibilityState === 'visible') get(); };
    document.addEventListener('visibilitychange', vis);
    return () => { live = false; document.removeEventListener('visibilitychange', vis); lock?.release().catch(() => {}); };
  }, [on]);
}

export function SessionView({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading } = useAsync(() => loadAll(id), [id]);
  const [s, setS] = useState<ColoringSession | null>(null);
  const [editing, setEditing] = useState(false);
  const [ending, setEnding] = useState(false);
  const [adding, setAdding] = useState<SKind | null>(null);
  const [view, setView] = useState<number | null>(null);
  const [peek, setPeek] = useState<Card | null>(null); // a card found with the look-up bar, shown big
  const [menu, setMenu] = useState<'sets' | 'paper' | null>(null);
  const [photo, setPhoto] = useState<number | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  const [artV, setArtV] = useState(0);
  const bump = useCallback(() => setArtV((v) => v + 1), []);
  const [awake, setAwake] = useState(false);
  const [canWake, setCanWake] = useState(false);
  const local = !!data?.local;

  useEffect(() => {
    if (!data?.s) return;
    setS(data.s);
    const ask = new URLSearchParams(window.location.search).get('edit');
    setEditing(!!ask || !data.s.items.length);
    if (ask) history.replaceState(null, '', window.location.pathname);
    updateSession(data.s.id, { opened_at: new Date().toISOString() }, data.local).catch(() => {});
  }, [data]);
  // the cards' fonts must be loaded before text is measured
  useEffect(() => {
    let live = true;
    Promise.all(FONT_LOADS.map((f) => document.fonts.load(f))).catch(() => {}).finally(() => { if (live) { clearMeasure(); setFontsReady(true); } });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    setCanWake('wakeLock' in navigator);
    try { setAwake(localStorage.getItem('cg-session-awake') !== 'off'); } catch { setAwake(true); }
  }, []);
  useWakeLock(awake && canWake);

  const save = useCallback((patch: SessionPatch) => {
    setS((cur) => (cur ? { ...cur, ...patch } : cur));
    updateSession(id, patch, local).catch((e) => toast(e instanceof Error ? e.message : 'Could not save'));
  }, [id, local, toast]);

  const src = data?.src ?? null;
  const style: Style = data?.style ?? DEFAULT_STYLE;
  const mode: Mode = s?.prefs.mode ?? 'both';
  // the sets I'm coloring with (as one) and the paper: cards switch to them and the look-up bar suggests from them
  const allSets = useMemo(() => src?.markers?.sets ?? [], [src]);
  const chosen = useMemo(() => allSets.filter((x) => s?.prefs.sets?.includes(x.id)), [allSets, s?.prefs.sets]);
  const set = chosen.length ? chosen.map((x) => x.id).join(',') : null;
  const using = useMemo(() => combineSets(chosen), [chosen]);
  const paper = (data?.papers ?? PRESETS).find((p) => p.id === s?.prefs.paper) ?? null;
  const ctx: Ctx = useMemo(
    () => ({ mode, font: style.font, assign: assignShapes(style.set, style.order, style.seed), badges: true, paper: paper && { paper: paper.paper, desat: paper.desat } }),
    [mode, style, paper],
  );
  const insp = useMemo(() => new Map((data?.insp ?? []).map((i) => [i.id, i])), [data]);

  // every card in the session, in section order (the big viewer steps through these)
  const cards = useMemo(() => {
    if (!src || !s) return [] as Card[];
    return KINDS.filter((k) => k !== 'insp').flatMap((k) => s.items.filter((x) => x.t === k).map((x) => cardOf(x, src, mode, set)).filter((c): c is Card => !!c));
  }, [src, s, mode, set]);
  const cache = useMemo(() => new Map<string, string>(), [ctx, src, artV, fontsReady, set]); // eslint-disable-line react-hooks/exhaustive-deps
  // the big viewer draws the card large (scale 5) and lets CSS shrink it to fit the screen
  const svgOf = useCallback((c: Card, big = false) => {
    const k = c.key + (big ? ':big' : '');
    let out = cache.get(k);
    if (out == null) {
      out = svgCard(c.w, c.h, drawItem({ ...c.o, id: -1, pos: null }, src, ctx, bump), big ? 5 : 1, big ? 'tp-paper' : 'tp-paper ss-paper');
      if (ctx.paper) out = out.replace('<svg ', `<svg style="background:${ctx.paper.paper}" `); // the card on the paper too
      cache.set(k, out);
    }
    return out;
  }, [cache, src, ctx, bump]);

  if (error) return <><PageHead back={{ href: '/sessions', label: 'Sessions' }} eyebrow="Coloring session" title="Session" /><main className="wrap"><ErrorNote error={error} /></main></>;
  if (loading || !data || !fontsReady) return <><PageHead back={{ href: '/sessions', label: 'Sessions' }} eyebrow="Coloring session" title="Session" /><main className="wrap"><Loading what="your session" /></main></>;
  if (!data.s || !s || !src) return (
    <><PageHead back={{ href: '/sessions', label: 'Sessions' }} eyebrow="Coloring session" title="Not found" />
      <main className="wrap"><p className="note">This session isn&apos;t here. It may have been deleted{local ? ', or it was made on another device' : ''}.</p></main></>
  );

  const photos = s.items.filter((x) => x.t === 'insp').map((x) => insp.get(x.id)).filter((i): i is Inspiration => !!i);
  const has = (k: SKind) => s.items.some((x) => x.t === k);
  const shown = SECTIONS.filter((sec) => editing || has(sec.k));
  const remove = (x: SItem) => save({ items: s.items.filter((y) => !(y.t === x.t && y.id === x.id)) });
  const add = (k: SKind, ids: string[]) => {
    const fresh = ids.filter((i) => !s.items.some((y) => y.t === k && y.id === i)).map((i) => ({ t: k, id: i }));
    const patch: SessionPatch = { items: [...s.items, ...fresh] };
    if (k === 'page' && !s.project_id && fresh[0]) patch.project_id = fresh[0].id;
    save(patch);
    setAdding(null);
    if (fresh.length) toast(`Added ${fresh.length}`);
  };
  const jump = (k: SKind) => document.getElementById(`ss-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <>
      <PageHead back={{ href: '/sessions', label: 'Sessions' }} eyebrow="Coloring session" title={s.name}>
        {canWake && (
          <button className="btn small" aria-pressed={awake} onClick={() => { const v = !awake; setAwake(v); try { localStorage.setItem('cg-session-awake', v ? 'on' : 'off'); } catch {} toast(v ? 'The screen stays on while this is open' : 'The screen can turn off again'); }}>
            {awake ? <Sun size={16} /> : <SunDim size={16} />} {awake ? 'Screen stays on' : 'Screen can sleep'}
          </button>
        )}
        <button className={editing ? 'btn small primary' : 'btn small'} onClick={() => setEditing((v) => !v)}>{editing ? <><Check size={16} /> Done</> : <><Plus size={16} /> Add or edit</>}</button>
        <button className="btn small" onClick={() => setEnding(true)}><Flag size={16} /> End</button>
      </PageHead>
      {ending && <EndSession s={s} onClose={() => setEnding(false)} />}

      <main className="wrap ss-wrap">
        {local && <p className="note">Saved on this device only (run update {SESSIONS_UPDATE})</p>}

        {/* stays at the top of the screen: the look-up bar, and the chips that jump to each section */}
        <div className="ss-top">
          <SessionFind
            src={src}
            insp={data.insp}
            using={using}
            paper={paper}
            has={(t, i) => s.items.some((x) => x.t === t && x.id === i)}
            onAdd={(t, i) => add(t, [i])}
            onCard={(t, i) => { const c = cardOf({ t, id: i }, src, mode, set); if (c) setPeek(c); }}
          />
          <div className="ss-toprow">
            {(shown.length > 1 || editing) && (
              <nav className="ss-jump" aria-label="Jump to">
                {shown.map((sec) => {
                  const n = s.items.filter((x) => x.t === sec.k).length;
                  return <button key={sec.k} className="filter" onClick={() => jump(sec.k)}>{sec.jump}{n ? ` · ${n}` : ''}</button>;
                })}
              </nav>
            )}
            <div className="ss-picks">
              <Drop
                open={menu === 'sets'}
                onToggle={() => setMenu(menu === 'sets' ? null : 'sets')}
                onClose={() => setMenu(null)}
                title="What I'm coloring with"
                icon={<Brush size={15} />}
                long={chosen.length ? chosen.map((x) => x.short).join(' + ') : 'Coloring with…'}
                short={chosen.length ? (chosen.length === 1 ? '1 set' : `${chosen.length} sets`) : 'Sets'}
                on={chosen.length > 0}
              >
                <SetsMenu sets={allSets} picked={s.prefs.sets ?? []} onChange={(ids) => save({ prefs: { ...s.prefs, sets: ids } })} />
              </Drop>
              <Drop
                open={menu === 'paper'}
                onToggle={() => setMenu(menu === 'paper' ? null : 'paper')}
                onClose={() => setMenu(null)}
                title="The paper I'm coloring on"
                icon={<span className="ss-paperdot" style={{ background: paper?.paper ?? '#fff' }} />}
                long={paper ? paper.name : 'Paper'}
                short={paper ? PAPER_SHORT[paper.id] ?? paper.name : 'Paper'}
                on={!!paper}
              >
                <div className="ss-menulist">
                  <button type="button" className="ss-opt" aria-pressed={!paper} onClick={() => { save({ prefs: { ...s.prefs, paper: null } }); setMenu(null); }}>
                    <span className="ss-paperdot" style={{ background: 'conic-gradient(#f08a8a, #f5c46b, #9fd99a, #8ec9f0, #b49cf0, #f08a8a)' }} />
                    <span className="min-w-0"><b>As on the chart</b><small className="sub block">The colors as the brand shows them</small></span>
                    <span className="tp-check" aria-hidden>{!paper ? '✓' : ''}</span>
                  </button>
                  {(data.papers ?? PRESETS).map((p) => (
                    <button key={p.id} type="button" className="ss-opt" aria-pressed={paper?.id === p.id} onClick={() => { save({ prefs: { ...s.prefs, paper: p.id } }); setMenu(null); }}>
                      <span className="ss-paperdot" style={{ background: p.paper }} />
                      <span className="min-w-0"><b>{p.name}</b></span>
                      <span className="tp-check" aria-hidden>{paper?.id === p.id ? '✓' : ''}</span>
                    </button>
                  ))}
                </div>
              </Drop>
            </div>
          </div>
        </div>

        {chosen.length > 0 && (
          <p className="ss-legend">
            <span>Colors {chosen.length > 1 ? 'these sets don’t' : 'this set doesn’t'} have show your closest one, with a dot:</span>
            {(['twin', 'close', 'far'] as Match[]).map((m) => <span key={m} className="ss-legdot"><i style={{ background: MATCH_FILL[m] }} />{m === 'twin' ? 'Twin' : m === 'close' ? 'Close' : 'Stand-in'}</span>)}
          </p>
        )}

        {editing && (
          <section className="card ss-settings">
            <label className="label"><span>Session name</span>
              <input className="input" defaultValue={s.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== s.name) save({ name: v }); }} />
            </label>
            <div className="grid gap-1.5">
              <span className="label"><span>Cards show</span></span>
              <div className="flex flex-wrap gap-1.5">
                {(['both', 'fill', 'bw'] as Mode[]).map((m) => <button key={m} className="mode tp-mode-sm" aria-pressed={mode === m} onClick={() => save({ prefs: { ...s.prefs, mode: m } })}>{PAGE_MODES[m]}</button>)}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn small ghost" onClick={async () => {
                if (!confirm(`Delete the session “${s.name}”? Your palettes, blends, patterns and photos stay where they are.`)) return;
                try { await deleteSession(s.id, local); router.push('/sessions'); } catch (e) { toast(e instanceof Error ? e.message : 'Could not delete'); }
              }}><Trash2 size={16} /> Delete session</button>
            </div>
          </section>
        )}

        {!s.items.length && !editing && (
          <section className="card empty">
            <p>Empty session</p>
            <button className="btn primary" onClick={() => setEditing(true)}><Plus size={18} /> Add things</button>
          </section>
        )}

        <div className="ss-board">
          {shown.map((sec) => {
            const items = s.items.filter((x) => x.t === sec.k);
            return (
              <section key={sec.k} id={`ss-${sec.k}`} className={`card ss-sec ss-${sec.k}`}>
                <div className="ss-sechead">
                  <h2>{sec.title}</h2>
                  <div className="flex flex-wrap gap-1.5">
                    {sec.k === 'page' && s.project_id && <Link className="btn small" href={`/planner/${s.project_id}`}><MapPin size={15} /> Planner</Link>}
                    {editing && <button className="btn small" onClick={() => setAdding(sec.k)}><Plus size={15} /> Add</button>}
                  </div>
                </div>
                {!items.length && <p className="sub">{sec.empty}</p>}
                {sec.k === 'insp' ? (
                  <div className="ss-photos">
                    {items.map((x) => {
                      const it = insp.get(x.id);
                      if (!it) return editing ? <Gone key={x.id} onRemove={() => remove(x)} /> : null;
                      return (
                        <div key={x.id} className="ss-item">
                          <button className="ss-photo" onClick={() => setPhoto(photos.indexOf(it))} aria-label={`Open ${it.note || 'inspiration photo'}`}><Thumb path={it.thumb_path ?? it.image_path} ratio="aspect-square" /></button>
                          {editing && <RemoveBtn onClick={() => remove(x)} />}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className={`ss-cards ss-cards-${sec.k}`}>
                    {items.map((x) => {
                      const c = cards.find((y) => y.key === `${x.t}:${x.id}`);
                      if (!c) return editing ? <Gone key={x.id} onRemove={() => remove(x)} /> : null;
                      return (
                        <figure key={c.key} className={`ss-item${c.w > 144 ? ' wide' : ''}`}>
                          <button className="ss-cardbtn" onClick={() => setView(cards.indexOf(c))} aria-label={`Open ${c.name} big`} dangerouslySetInnerHTML={{ __html: svgOf(c) }} />
                          <figcaption>{c.name}</figcaption>
                          {editing && <RemoveBtn onClick={() => remove(x)} />}
                        </figure>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}

          {(editing || s.notes) && (
            <section className="card ss-sec">
              <h2>Notes</h2>
              <textarea className="textarea" defaultValue={s.notes ?? ''} placeholder="Blend the sky lighter at the top, keep the bear warm…" onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== s.notes) save({ notes: v }); }} />
            </section>
          )}
        </div>
      </main>

      {adding && <AddSheet kind={adding} src={src} insp={data.insp} have={new Set(s.items.filter((x) => x.t === adding).map((x) => x.id))} onClose={() => setAdding(null)} onAdd={(ids) => add(adding, ids)} />}
      {view !== null && cards[view] && <CardViewer cards={cards} index={view} onIndex={setView} onClose={() => setView(null)} svg={(c) => svgOf(c, true)} />}
      {peek && <CardViewer cards={[peek]} index={0} onIndex={() => {}} onClose={() => setPeek(null)} svg={(c) => svgOf(c, true)} />}
      {photo !== null && photos[photo] && (
        <Lightbox items={photos.map((p) => ({ id: p.id, path: p.image_path, caption: p.note || p.source || 'Inspiration' }))} index={photo} onIndex={setPhoto} onClose={() => setPhoto(null)} />
      )}
    </>
  );
}

/** A button in the top bar that opens a list under the bar; tapping anywhere else closes it. */
function Drop({ open, onToggle, onClose, title, icon, long, short, on, children }: {
  open: boolean; onToggle: () => void; onClose: () => void; title: string; icon: React.ReactNode; long: string; short: string; on: boolean; children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', down);
    window.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); window.removeEventListener('keydown', key); };
  }, [open, onClose]);
  // A menu opened before the bar has reached the top of the screen can run past the bottom (or under the
  // phone's tab bar): scroll the page just enough for the bar to settle at the top, so the whole menu shows.
  useEffect(() => {
    if (!open) return;
    const m = box.current?.querySelector('.ss-menu'), top = box.current?.closest('.ss-top');
    if (!m || !(top instanceof HTMLElement)) return;
    const bar = document.querySelector('.tabbar')?.getBoundingClientRect();
    const floor = bar && bar.top > innerHeight / 2 ? bar.top : innerHeight;
    const over = m.getBoundingClientRect().bottom - (floor - 8);
    const room = top.getBoundingClientRect().top - (parseFloat(getComputedStyle(top).top) || 0);
    if (over > 0 && room > 1) window.scrollBy({ top: Math.min(over, room), behavior: 'smooth' });
  }, [open]);
  return (
    <div ref={box} className="ss-drop">
      <button type="button" className={`ss-pickbtn${on ? ' on' : ''}`} aria-expanded={open} title={`${title}: ${long}`} onClick={onToggle}>
        {icon}<span className="ss-pk-long">{long}</span><span className="ss-pk-short">{short}</span><ChevronDown size={14} aria-hidden />
      </button>
      {open && <div className="ss-menu" role="region" aria-label={title}><h3>{title}</h3>{children}</div>}
    </div>
  );
}

/** Pick the sets I'm coloring with, several at once (markers, acrylics, pens…), grouped by kind of supply. */
function SetsMenu({ sets, picked, onChange }: { sets: MSet[]; picked: string[]; onChange: (ids: string[]) => void }) {
  const groups = useMemo(() => {
    const g = new Map<string, MSet[]>();
    for (const x of sets) { if (!g.has(x.medium)) g.set(x.medium, []); g.get(x.medium)!.push(x); }
    const at = (m: string) => { const i = MEDIA.findIndex(([k]) => k === m); return i < 0 ? 99 : i; };
    return [...g.entries()].sort((a, b) => at(a[0]) - at(b[0]));
  }, [sets]);
  if (!sets.length) return <p className="sub">No sets yet. Mark the sets you own in <Link href="/catalog">My sets</Link>.</p>;
  const toggle = (id: string) => onChange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <div className="ss-menulist">
      {groups.map(([m, list]) => (
        <div key={m} className="ss-menugroup">
          <h4>{mediumLabel(m)}</h4>
          {list.map((x) => {
            const on = picked.includes(x.id);
            return (
              <button key={x.id} type="button" className="ss-opt" aria-pressed={on} onClick={() => toggle(x.id)}>
                <span className="min-w-0">
                  <b>{x.short}</b>
                  <small className="sub block">{[x.brand, `${x.list.length} colors`].filter(Boolean).join(' · ')}</small>
                  <span className="tp-mini mt-1">{x.list.filter((_, i) => i % Math.max(1, Math.floor(x.list.length / 12)) === 0).slice(0, 12).map((c) => <i key={c.key} style={{ background: c.hex }} />)}</span>
                </span>
                <span className="tp-check" aria-hidden>{on ? '✓' : ''}</span>
              </button>
            );
          })}
        </div>
      ))}
      {picked.length > 0 && <button type="button" className="btn small ghost justify-self-start" onClick={() => onChange([])}>Clear: the colors as planned</button>}
    </div>
  );
}

const RemoveBtn = ({ onClick }: { onClick: () => void }) => <button className="tp-x ss-remove" onClick={onClick} aria-label="Take it out of this session"><X size={15} /></button>;
const Gone = ({ onRemove }: { onRemove: () => void }) => (
  <div className="ss-item ss-gone"><span className="sub text-xs">This was deleted</span><RemoveBtn onClick={onRemove} /></div>
);

/** A card, as big as the screen allows. Swipe or use the arrows to go through the session's cards. */
function CardViewer({ cards, index, onIndex, onClose, svg }: { cards: Card[]; index: number; onIndex: (i: number) => void; onClose: () => void; svg: (c: Card) => string }) {
  const c = cards[index];
  const touch = useRef<{ x: number; y: number } | null>(null);
  const go = useCallback((d: number) => onIndex((index + d + cards.length) % cards.length), [index, cards.length, onIndex]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); };
    window.addEventListener('keydown', k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = prev; };
  }, [go, onClose]);
  return (
    <div className="ss-viewer" role="dialog" aria-modal="true" aria-label={c.name}
      onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
      onTouchEnd={(e) => {
        const t = touch.current; touch.current = null;
        if (!t) return;
        const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
        else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) onClose();
      }}>
      <div className="ss-vbar">
        <span className="ss-vname">{c.name} <small>{index + 1} / {cards.length}</small></span>
        <button className="btn small icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      <div className={`ss-vstage${c.w > 144 ? ' wide' : ''}`} onClick={(e) => e.target === e.currentTarget && onClose()} dangerouslySetInnerHTML={{ __html: svg(c) }} />
      {cards.length > 1 && (
        <div className="ss-vnav">
          <button className="btn icon" onClick={() => go(-1)} aria-label="Previous card"><ChevronLeft size={22} /></button>
          <button className="btn icon" onClick={() => go(1)} aria-label="Next card"><ChevronRight size={22} /></button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ adding things
interface Opt { id: string; name: string; sub?: string; dots?: string[]; pic?: string | null }

function optionsFor(kind: SKind, src: Sources, insp: Inspiration[]): Opt[] {
  const dots = (cs: ({ hex: string } | null)[]) => cs.filter((c): c is { hex: string } => !!c).map((c) => c.hex).slice(0, 14);
  switch (kind) {
    case 'page': return src.plans.map((p) => ({ id: p.id, name: p.name, sub: p.sub, pic: p.imagePath }));
    case 'insp': return insp.map((i) => ({ id: i.id, name: i.note || i.source || i.projects?.title || 'Photo', pic: i.thumb_path ?? i.image_path }));
    case 'palette': return src.palettes.filter((p) => p.key.startsWith('p:')).map((p) => ({ id: p.key.slice(2), name: p.name, sub: `${p.colors.length} colors`, dots: dots(p.colors) }));
    case 'blend': return [...src.blends.values()].map((b) => ({ id: b.id, name: b.name, sub: `${b.colors.filter(Boolean).length} colors`, dots: dots(b.colors) }));
    case 'pattern': return [...src.patterns.values()].map((p) => ({ id: p.id, name: p.name, sub: p.colors.length ? `${p.colors.length} colors` : undefined, dots: dots(p.colors), pic: p.image_path }));
  }
}
const NONE: Record<SKind, [string, string]> = {
  page: ['No planned pages yet.', '/planner'],
  insp: ['No inspiration photos yet.', '/planner'],
  palette: ['No palettes yet.', '/palettes'],
  blend: ['No blends yet.', '/blends'],
  pattern: ['No patterns yet.', '/patterns'],
};

function AddSheet({ kind, src, insp, have, onClose, onAdd }: { kind: SKind; src: Sources; insp: Inspiration[]; have: Set<string>; onClose: () => void; onAdd: (ids: string[]) => void }) {
  const all = useMemo(() => optionsFor(kind, src, insp), [kind, src, insp]);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const list = all.filter((o) => !q.trim() || `${o.name} ${o.sub ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const title = SECTIONS.find((x) => x.k === kind)!.title;
  const toggle = (i: string) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
  const pics = kind === 'insp' || kind === 'page';
  return (
    <Sheet title={`Add ${title.toLowerCase()}`} onClose={onClose}>
      {!all.length ? (
        <p className="sub">{NONE[kind][0]} <Link href={NONE[kind][1]}>Go there</Link></p>
      ) : (
        <div className="grid gap-3">
          {all.length > 8 && (
            <label className="relative block">
              <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2" style={{ color: 'var(--ink-soft)' }} />
              <input className="input !pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" />
            </label>
          )}
          <div className={pics ? 'ss-optgrid' : 'ss-optlist'}>
            {list.map((o) => {
              const there = have.has(o.id), on = picked.includes(o.id);
              return (
                <button key={o.id} type="button" className="ss-opt" aria-pressed={on || there} disabled={there} onClick={() => toggle(o.id)}>
                  {pics && <Thumb path={o.pic ?? null} ratio={kind === 'insp' ? 'aspect-square' : 'aspect-[4/5]'} />}
                  {!pics && o.pic && <span className="ss-optpic"><Thumb path={o.pic} ratio="aspect-square" /></span>}
                  <span className="min-w-0">
                    {!(kind === 'insp') && <b>{o.name}</b>}
                    {o.sub && <small className="sub block">{there ? 'Already in this session' : o.sub}</small>}
                    {kind === 'insp' && there && <small className="sub block">Already in</small>}
                    {o.dots && o.dots.length > 0 && <span className="tp-mini mt-1">{o.dots.map((h, i) => <i key={i} style={{ background: h }} />)}</span>}
                  </span>
                  <span className="tp-check" aria-hidden>{on || there ? '✓' : ''}</span>
                </button>
              );
            })}
          </div>
          <div className="ss-addbar">
            <button className="btn primary" disabled={!picked.length} onClick={() => onAdd(picked)}><Plus size={18} /> Add {picked.length || ''}</button>
            <button className="btn ghost" onClick={onClose}>Cancel</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

/** End a session: add a photo of the finished page to my records (under its page and book), or skip. */
function EndSession({ s, onClose }: { s: ColoringSession; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const page = useAsync(async () => {
    if (!s.project_id) return null;
    const { data } = await supabase().from('projects').select('id, title, book_id').eq('id', s.project_id).maybeSingle();
    return data as { id: string; title: string; book_id: string | null } | null;
  }, [s.project_id]);
  if (page.loading) return null;
  const p = page.data;
  return (
    <FinishedSheet prompt preset={{ project_id: p?.id ?? null, book_id: p?.book_id ?? null, title: p?.title ?? s.name }}
      onClose={onClose}
      onSaved={async () => {
        if (p) await supabase().from('projects').update({ status: 'finished' }).eq('id', p.id);
        toast('Saved to your finished pages');
        onClose();
        router.push(p?.book_id ? `/books/${p.book_id}` : '/finished');
      }} />
  );
}
