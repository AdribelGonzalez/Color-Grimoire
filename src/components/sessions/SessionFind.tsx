'use client';
// The look-up bar at the top of a session, so a color can be checked without leaving it. Type (or pick):
//   • a hex (#c8a48f): your closest marker, pen and pencil, as Twin, Close or Stand-in
//   • a marker code or color name: the swatches in your stash (tap one for its twins in your other sets),
//     and any brand's colors with that code, such as one a tutorial uses, each with your closest match
//   • a word: your tutorials and inspiration photos (note, source, tags, kind), and your palettes, blends and
//     patterns by name or by a code they use, to look at big or add to the session
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Plus, Search, X } from 'lucide-react';
import { isHex, level, normalizeHex } from '@/lib/color';
import { loadStash, sortEntries, type Line, type StashEntry } from '@/lib/data';
import { indexEntries, nearest, type Indexed } from '@/lib/match';
import { supabase } from '@/lib/supabase';
import { categoryLabel } from '@/lib/tags';
import type { Inspiration } from '@/lib/inspiration';
import type { Sources } from '@/lib/templates/sources';
import type { SKind } from '@/lib/sessions';
import { Flower } from '@/components/Flower';
import { Legend, MatchesByMedium } from '@/components/Matches';
import { SwatchSheet } from '@/components/SwatchSheet';
import { Lightbox } from '@/components/Lightbox';
import { Thumb } from '@/components/Thumb';
import { inSet, type MSet } from '@/lib/library/markers';
import { whereOf } from '@/lib/library/tutorials';
import { photoUrl } from '@/lib/library/patterns';
import { patternSwatch } from '@/lib/templates/draw';
import { inkOn, type Preset } from '@/lib/paper';

/** owned: "brand|CODE" of every marker I have (a code is the same marker in any set of its brand) */
interface Stash { entries: StashEntry[]; index: Indexed[]; lines: Map<string, Line>; tags: string[]; owned: Set<string> }
async function getStash(): Promise<Stash> {
  const { entries, lines } = await loadStash();
  const sorted = entries.slice().sort(sortEntries);
  return {
    entries: sorted,
    index: indexEntries(sorted),
    lines: new Map(lines.map((l) => [l.id, l])),
    tags: [...new Set(entries.flatMap((e) => e.tags))].sort(),
    owned: new Set(entries.filter((e) => e.code).map((e) => `${low(e.brand)}|${normCode(e.code)}`)),
  };
}

/** A color from any brand's catalog (not in my stash). */
interface Other { id: string; code: string; alt: string | null; name: string; hex: string; brand: string; line: string }
interface LibHit { t: SKind; id: string; name: string; kind: string; dots: string[]; /** a pattern's little picture (svg) */ thumb?: string }

const normCode = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9.]/g, '');
const low = (s: string | null | undefined) => (s ?? '').toLowerCase();
/** A hex only when it can't be a marker code: "#e44" or six hex digits (E44 and B12 are codes). */
function hexOf(q: string) {
  const t = q.trim();
  if (t.startsWith('#')) return normalizeHex(t);
  return /^[0-9a-f]{6}$/i.test(t) ? normalizeHex(t) : null;
}
/** One word of the search: the start of a code, or (two letters or more) part of a name, brand, set or tag. */
function hit(tok: string, codes: (string | null | undefined)[], words: (string | null | undefined)[]) {
  const c = normCode(tok);
  if (c && codes.some((x) => normCode(x).startsWith(c))) return true;
  return tok.length >= 2 && words.some((w) => low(w).includes(tok));
}
const isUrl = (s: string | null | undefined) => !!s && /^https?:\/\//i.test(s.trim());
const SWATCHES = 24;

export function SessionFind({ src, insp, using, paper, has, onAdd, onCard }: {
  src: Sources;
  insp: Inspiration[];
  /** the sets I'm coloring with, as one (null: everything I own): suggestions only come from them */
  using: MSet | null;
  /** the paper I'm coloring on: colors are drawn as they look on it (matching uses the real colors) */
  paper: Preset | null;
  has: (t: SKind, id: string) => boolean;
  onAdd: (t: SKind, id: string) => void;
  /** show a palette, blend or pattern card big */
  onCard: (t: SKind, id: string) => void;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [stash, setStash] = useState<Stash | null>(null);
  const [stashErr, setStashErr] = useState<string | null>(null);
  const [swatch, setSwatch] = useState<StashEntry | null>(null);
  const [photo, setPhoto] = useState<number | null>(null);
  const [others, setOthers] = useState<{ q: string; list: Other[] }>({ q: '', list: [] });
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const asked = useRef(false);

  // the stash is read the first time the bar is used, not every time a session opens
  const want = useCallback(() => {
    if (asked.current) return;
    asked.current = true;
    getStash().then(setStash).catch((e) => { asked.current = false; setStashErr(e instanceof Error ? e.message : String(e)); });
  }, []);

  const query = q.trim();
  const hex = hexOf(query);
  const toks = useMemo(() => (hex ? [] : query.toLowerCase().split(/[\s,]+/).filter(Boolean)), [query, hex]);
  const showing = open && !!query;
  const index = useMemo(() => (!stash ? [] : using ? stash.index.filter((x) => using.keys.has(x.e.key)) : stash.index), [stash, using]);
  const show = useCallback((h: string) => (paper ? inkOn(h, paper) : h), [paper]);
  const uses = useCallback((e: StashEntry) => !using || inSet({ key: e.key, code: e.code, hex: e.hex ?? '', name: e.name }, using), [using]);

  // tapping anywhere else folds the results away (not while a card, photo or swatch is open over them)
  useEffect(() => {
    if (!showing) return;
    const down = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node) || document.querySelector('[aria-modal="true"]')) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', down);
    return () => document.removeEventListener('pointerdown', down);
  }, [showing]);
  // when results open, bring the bar to the top of the screen so they get the room below it
  useEffect(() => {
    if (!showing) return;
    const top = box.current?.closest('.ss-top')?.getBoundingClientRect().top ?? 0;
    if (top > 16) window.scrollBy({ top: top - 6, behavior: 'smooth' });
  }, [showing]);

  // swatches in my stash
  const swatches = useMemo(() => {
    if (!stash || !toks.length) return [];
    const seen = new Set<string>();
    const out: { e: StashEntry; score: number }[] = [];
    const order = using ? [...stash.entries.filter(uses), ...stash.entries.filter((e) => !uses(e))] : stash.entries;
    for (const e of order) {
      if (!toks.every((t) => hit(t, [e.code, ...e.altCodes], [e.name, e.brand, e.line, ...e.sets, ...e.tags]))) continue;
      const k = `${e.brand}|${normCode(e.code)}|${e.hex}`; // the same marker in two sets of one brand shows once
      if (seen.has(k)) continue;
      seen.add(k);
      const codes = toks.map(normCode).filter(Boolean);
      const score = codes.some((c) => normCode(e.code) === c || normCode(e.altCode) === c) ? 0 : codes.some((c) => normCode(e.code).startsWith(c)) ? 1 : 2;
      out.push({ e, score });
    }
    return out.sort((a, b) => a.score - b.score).map((x) => x.e);
  }, [stash, toks, using, uses]);
  // with sets picked: the matches in them, and the rest of my stash goes with "not in what I'm using"
  const inUse = useMemo(() => swatches.filter(uses), [swatches, uses]);
  const outside = useMemo(() => {
    if (!using) return [] as Other[];
    const seen = new Set(inUse.map((e) => `${low(e.brand)}|${normCode(e.code)}`));
    return swatches.filter((e) => !uses(e) && isHex(e.hex) && !seen.has(`${low(e.brand)}|${normCode(e.code)}`))
      .map((e) => ({ id: e.key, code: e.code || e.name, alt: e.altCode, name: e.code ? e.name : '', hex: e.hex!.toLowerCase(), brand: e.brand, line: e.line }));
  }, [swatches, inUse, uses, using]);

  // any brand's colors with that code or name (asked of the catalog a moment after typing stops)
  useEffect(() => {
    if (!stash || !toks.length) return;
    const codes = toks.filter((t) => /\d/.test(t)).map((t) => t.replace(/[^a-z0-9.\-]/gi, '')).filter(Boolean);
    const word = toks.filter((t) => !/\d/.test(t)).sort((a, b) => b.length - a.length)[0]?.replace(/[^a-z0-9\-']/gi, '') ?? '';
    if (!codes.length && word.length < 3) { setOthers({ q: query, list: [] }); return; }
    const ors = codes.length ? codes.flatMap((t) => [`code.ilike."${t}*"`, `alt_code.ilike."${t}*"`]) : [`name.ilike."*${word}*"`];
    let live = true;
    const timer = setTimeout(async () => {
      const { data } = await supabase().from('catalog_colors').select('id, line_id, code, alt_code, name, hex').or(ors.join(',')).limit(80);
      if (!live) return;
      const seen = new Set<string>();
      const exact = toks.map(normCode).filter(Boolean);
      const list = ((data ?? []) as { id: string; line_id: string; code: string; alt_code: string | null; name: string | null; hex: string | null }[])
        .filter((c) => isHex(c.hex))
        .map((c) => {
          const l = stash.lines.get(c.line_id);
          return { id: c.id, code: c.code, alt: c.alt_code, name: c.name ?? '', hex: c.hex!.toLowerCase(), brand: l?.brands?.name ?? '', line: l?.name ?? '' };
        })
        .filter((o) => !stash.owned.has(`${low(o.brand)}|${normCode(o.code)}`))
        .filter((o) => toks.every((t) => hit(t, [o.code, o.alt], [o.name, o.brand, o.line])))
        .filter((o) => { const k = `${o.brand}|${normCode(o.code)}|${o.hex}`; if (seen.has(k)) return false; seen.add(k); return true; })
        .sort((a, b) => +!exact.includes(normCode(a.code)) - +!exact.includes(normCode(b.code)))
        .slice(0, 12);
      setOthers({ q: query, list });
    }, 280);
    return () => { live = false; clearTimeout(timer); };
  }, [stash, toks, query]);
  const othersNow = useMemo(() => [...outside, ...(others.q === query ? others.list : [])].slice(0, 16), [outside, others, query]);
  const othersBusy = !!stash && toks.length > 0 && others.q !== query;

  // tutorials and inspiration photos
  const photos = useMemo(() => (!toks.length ? [] : insp.filter((i) => toks.every((t) => t.length >= 2 && [i.note, i.source, categoryLabel(i.category), i.books?.title, i.books?.artist, i.projects?.title, ...i.tags].some((w) => low(w).includes(t))))), [insp, toks]);

  // palettes, blends and patterns, by name or by a code they use (a pattern's picture redraws once it has loaded)
  const [art, setArt] = useState(0);
  const bumpArt = useCallback(() => setArt((v) => v + 1), []);
  const lib = useMemo(() => {
    if (!toks.length) return [] as LibHit[];
    const ok = (name: string, codes: string[], words: string[]) =>
      toks.every((t) => (t.length >= 2 && [name, ...words].some((w) => low(w).includes(t))) || (!!normCode(t) && codes.some((c) => normCode(c) === normCode(t))));
    const out: LibHit[] = [];
    for (const p of src.palettes) if (p.key.startsWith('p:') && ok(p.name, p.colors.map((c) => c.code), [])) out.push({ t: 'palette', id: p.key.slice(2), name: p.name, kind: `Palette · ${p.colors.length} colors`, dots: p.colors.map((c) => c.hex) });
    for (const b of src.blends.values()) {
      const cs = b.colors.filter((c): c is NonNullable<typeof c> => !!c);
      if (ok(b.name, cs.map((c) => c.code), [b.card_label ?? ''])) out.push({ t: 'blend', id: b.id, name: b.name, kind: `Blend · ${cs.length} colors`, dots: cs.map((c) => c.hex) });
    }
    for (const p of src.patterns.values()) if (ok(p.name, p.colors.map((c) => c.code), p.tags)) out.push({ t: 'pattern', id: p.id, name: p.name, kind: `Pattern${p.colors.length ? ` · ${p.colors.length} colors` : ''}`, dots: p.colors.map((c) => c.hex),
      thumb: `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">${patternSwatch(p.spec, photoUrl(p.image_path, bumpArt), 0.5, 0.5, 119, 119, 9, false, true)}</svg>` });
    for (const t of src.tutorials.values()) if (ok(t.name, [], [t.section ?? '', t.book, t.artist ?? '', 'tutorial'])) out.push({ t: 'tsteps', id: t.id, name: t.name, kind: `Tutorial · ${whereOf(t)}`, dots: t.colors });
    return out.slice(0, 24);
  }, [src, toks, art]); // eslint-disable-line react-hooks/exhaustive-deps

  const nothing = !hex && stash && !othersBusy && !inUse.length && !othersNow.length && !photos.length && !lib.length;
  const pickHex = hex ?? '#cdbcff';

  return (
    <div className="ss-find" ref={box}>
      <div className="ss-findrow">
        <label className="ss-findfield">
          <Search size={18} aria-hidden />
          <input
            ref={field}
            type="search"
            className="input"
            value={q}
            placeholder="Hex, code or tutorial"
            aria-label="Look up a hex, a marker code or a tutorial"
            enterKeyHint="search"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onFocus={() => { want(); setOpen(true); }}
            onChange={(e) => { want(); setQ(e.target.value); setOpen(true); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') field.current?.blur(); // the keyboard goes away; the results stay
              if (e.key === 'Escape') { if (q) setQ(''); else { setOpen(false); field.current?.blur(); } }
            }}
          />
          {q && <button type="button" className="ss-clear" onClick={() => { setQ(''); field.current?.focus(); }} aria-label="Clear the search"><X size={16} /></button>}
        </label>
        <label className="ss-pick" title="Pick a color" style={hex ? { background: hex } : undefined}>
          <input type="color" value={pickHex} onChange={(e) => { want(); setQ(e.target.value); setOpen(true); }} aria-label="Pick a color to look up" />
        </label>
      </div>

      {showing && (
        <div className="ss-found" role="region" aria-label="What I found">
          {stashErr && <p className="sub">Couldn&apos;t open your stash: {stashErr}</p>}
          {!stash && !stashErr && <p className="sub">Opening your stash…</p>}
          {(using || paper) && (
            <p className="sub ss-fnote">
              {using ? <>Suggesting from <b>{using.short}</b>. </> : null}
              {paper ? <>Colors shown on <b>{paper.name}</b>.</> : null}
            </p>
          )}

          {hex && stash && (
            <section className="ss-fsec">
              <div className="flex flex-wrap items-center gap-3"><Flower hex={show(hex)} size={56} face /><span className="chip"><b>LOOKING FOR</b>{hex}</span></div>
              <MatchesByMedium index={index} hex={hex} onOpen={setSwatch} show={show} />
              <Legend />
            </section>
          )}

          {inUse.length > 0 && (
            <section className="ss-fsec">
              <h3>{using ? 'In what you’re coloring with' : 'In your stash'} <small className="sub">{inUse.length}</small></h3>
              <div className="swatch-grid">
                {inUse.slice(0, SWATCHES).map((e) => (
                  <button key={e.key} type="button" className="swatch-btn" onClick={() => setSwatch(e)} title={`${e.label}${e.name ? ' · ' + e.name : ''}`}>
                    <Flower hex={e.hex && show(e.hex)} size={42} stroke={2.5} tilt={e.key} />
                    <b>{e.code || '—'}</b>
                    <small>{e.name || e.line}</small>
                  </button>
                ))}
              </div>
              {inUse.length > SWATCHES && <p className="sub text-xs">{`Showing ${SWATCHES}`}</p>}
            </section>
          )}

          {othersNow.length > 0 && stash && (
            <section className="ss-fsec">
              <h3>{using ? 'Not in what you’re coloring with' : 'Not in your stash'}</h3>
              <ul className="ss-others">
                {othersNow.map((o) => <OtherRow key={o.id} o={o} index={index} onOpen={setSwatch} show={show} />)}
              </ul>
              <Legend />
            </section>
          )}

          {photos.length > 0 && (
            <section className="ss-fsec">
              <h3>Tutorials and inspiration <small className="sub">{photos.length}</small></h3>
              <div className="ss-fphotos">
                {photos.slice(0, 30).map((it, i) => (
                  <button key={it.id} type="button" className="ss-fphoto" onClick={() => setPhoto(i)} aria-label={`Open ${it.note || categoryLabel(it.category)}`}>
                    <Thumb path={it.thumb_path ?? it.image_path} ratio="aspect-square" />
                    <small><b>{categoryLabel(it.category)}</b>{it.note ? ` · ${it.note}` : ''}</small>
                  </button>
                ))}
              </div>
            </section>
          )}

          {lib.length > 0 && (
            <section className="ss-fsec">
              <h3>Palettes, blends, patterns and tutorials</h3>
              <ul className="ss-flib">
                {lib.map((h) => (
                  <li key={h.t + h.id}>
                    {h.thumb && <span className="ss-libthumb" aria-hidden dangerouslySetInnerHTML={{ __html: h.thumb }} />}
                    <button type="button" className="ss-libopen" onClick={() => onCard(h.t, h.id)} aria-label={`Open ${h.name} big`}>
                      <b>{h.name}</b>
                      <small className="sub block">{h.kind}</small>
                      {h.dots.length > 0 && <span className="tp-mini mt-1">{h.dots.slice(0, 14).map((d, i) => <i key={i} style={{ background: d }} />)}</span>}
                    </button>
                    {has(h.t, h.id) ? <span className="sub shrink-0 text-xs">In this session</span> : <button type="button" className="btn small shrink-0" onClick={() => onAdd(h.t, h.id)}><Plus size={14} /> Add</button>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {othersBusy && !hex && !inUse.length && !outside.length && !photos.length && !lib.length && <p className="sub">Looking…</p>}
          {nothing && <p className="sub">Nothing matches “{query}”. Try a hex like #c8a48f, a marker code like R20, or a word from a tutorial&apos;s note.</p>}
        </div>
      )}

      {swatch && stash && createPortal(
        <SwatchSheet key={swatch.key} entry={swatch} index={stash.index} allTags={stash.tags} onClose={() => setSwatch(null)} onOpen={setSwatch}
          stepsFrom={using ? { index, label: using.short } : undefined}
          onSaved={() => { setSwatch(null); getStash().then(setStash).catch(() => {}); }} />,
        document.body,
      )}
      {photo !== null && photos[photo] && createPortal(
        <Lightbox
          items={photos.map((p) => ({ id: p.id, path: p.image_path, caption: [categoryLabel(p.category), p.note || (isUrl(p.source) ? '' : p.source)].filter(Boolean).join(' · ') }))}
          index={photo}
          onIndex={setPhoto}
          onClose={() => setPhoto(null)}
          actions={(item) => {
            const it = photos.find((p) => p.id === item.id);
            return (
              <>
                {it && isUrl(it.source) && <a className="btn small" href={it.source!.trim()} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> Open the link</a>}
                {has('insp', item.id) ? <span className="chip">In this session</span> : <button className="btn small" onClick={() => onAdd('insp', item.id)}><Plus size={15} /> Add to this session</button>}
              </>
            );
          }}
        />,
        document.body,
      )}
    </div>
  );
}

/** Another brand's color, with my closest match; tap for the closest in each kind of supply. */
function OtherRow({ o, index, onOpen, show }: { o: Other; index: Indexed[]; onOpen: (e: StashEntry) => void; show: (hex: string) => string }) {
  const [more, setMore] = useState(false);
  const best = useMemo(() => nearest(index, o.hex, 1)[0], [index, o.hex]);
  const lv = best ? level(best.de) : null;
  return (
    <li className="ss-other">
      <button type="button" className="ss-otherrow" aria-expanded={more} onClick={() => setMore(!more)}>
        <Flower hex={show(o.hex)} size={44} />
        <span className="min-w-0">
          <b>{o.code}</b>{o.alt && <small className="sub"> old {o.alt}</small>}
          <small className="sub block">{[o.name, `${o.brand} ${o.line}`.trim()].filter(Boolean).join(' · ')}</small>
          {best && lv && (
            <span className="ss-best">
              <span className="sub">Your closest:</span> <b>{best.e.code || best.e.name}</b> <span className="sub">{best.e.line || best.e.brand}</span> <span className={`pill ${lv[1]}`}>{lv[2]}</span>
            </span>
          )}
        </span>
      </button>
      {more && <div className="mt-2"><MatchesByMedium index={index} hex={o.hex} onOpen={onOpen} show={show} /></div>}
    </li>
  );
}
