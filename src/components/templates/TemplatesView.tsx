'use client';
// Templates: the print sheet on top (a basket of cards, and the sheets they go on), then the style (what the
// examples are shown with, print mode, code font), the swatch shapes, and the templates themselves: palette
// cards, page palettes, blend cards and pattern cards, blank until a palette, page plan, blend or pattern is picked.
// Built from Carla's approved mockup (templates v2).
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flower } from '@/components/Flower';
import { ErrorNote, Loading, PageHead, useAsync } from '@/components/ui';
import { CardPicker, PrintSheet, RoomNote, SheetPreview, SheetPrintOut, SheetToast, usePrintSheet, type PickTab } from '@/components/templates/PrintSheet';
import {
  CARD_SIZES, FONTS, FONT_LOADS, MODES, MY_SHAPES, PAPERS, PATTERN_SPOTS, PER_SHEET, SH, SIZES, assignShapes, assignTile, blankPage, blendCard,
  clearMeasure, inchOf, paletteCard, shapePaths, sizeFor, svgCard, type Ctx, type FontKey, type Mode, type PaperKey,
} from '@/lib/templates/draw';
import { loadSources, type Sources } from '@/lib/templates/sources';
import { blankCards, sheetSharing, DEFAULT_SAVED, drawItem, drawPage, infoOf, loadSaved, saveLocal, saveRemote, type Item, type NewItem, type Saved, type SheetState, type Style } from '@/lib/templates/sheet';
import { ShareSwitch } from '@/components/Share';
import './templates.css';

/** Where the page gets and keeps its data (the real ones by default). */
export interface TemplateData {
  sources: () => Promise<Sources>;
  saved: () => Promise<{ saved: Saved; synced: boolean }>;
  saveRemote: (s: Saved) => Promise<boolean>;
}
const REAL: TemplateData = { sources: loadSources, saved: loadSaved, saveRemote };

const H = ({ html }: { html: string }) => <span dangerouslySetInnerHTML={{ __html: html }} />;
// a card's drawing depends on everything about it except where it sits (so new card fields count too)
const sig = (it: Item) => JSON.stringify(Object.entries(it).filter(([k]) => k !== 'id' && k !== 'pos').sort(([a], [b]) => (a < b ? -1 : 1)));

export function TemplatesView({ data = REAL }: { data?: TemplateData }) {
  const sources = useAsync(data.sources);
  const src = sources.data;
  const [doc, setDoc] = useState<Saved>(DEFAULT_SAVED);
  const [loaded, setLoaded] = useState(false);
  const [synced, setSynced] = useState<boolean | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  const [artV, setArtV] = useState(0);
  const bumpArt = useCallback(() => setArtV((v) => v + 1), []);
  const builderRef = useRef<HTMLElement>(null);

  // the print sheet and settings from last time
  useEffect(() => {
    data.saved().then(({ saved, synced }) => { setDoc(saved); setSynced(synced); setLoaded(true); });
  }, []);
  // the cards' fonts must be loaded before text is measured
  useEffect(() => {
    let live = true;
    Promise.all(FONT_LOADS.map((f) => document.fonts.load(f))).catch(() => {}).finally(() => { if (live) { clearMeasure(); setFontsReady(true); } });
    return () => { live = false; };
  }, []);
  // save every change: right away on this device, and with my account a moment later
  const first = useRef(true);
  useEffect(() => {
    if (!loaded) return;
    if (first.current) { first.current = false; return; }
    saveLocal(doc);
    const h = setTimeout(() => data.saveRemote(doc).then(setSynced), 900);
    return () => clearTimeout(h);
  }, [doc, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (p: Partial<Saved>) => setDoc((d) => ({ ...d, ...p, savedAt: Date.now() }));
  const setStyle = (p: Partial<Style>) => setDoc((d) => ({ ...d, style: { ...d.style, ...p }, savedAt: Date.now() }));
  const setSheet = useCallback((sheet: SheetState) => setDoc((d) => ({ ...d, sheet, savedAt: Date.now() })), []);
  const style = doc.style;

  const ctx: Ctx = useMemo(() => ({ mode: style.mode, font: style.font, assign: assignShapes(style.set, style.order, style.seed) }), [style]);
  // drawings are cached until the style, the data or a page picture changes
  const cache = useMemo(() => new Map<string, string>(), [ctx, src, artV, fontsReady]); // eslint-disable-line react-hooks/exhaustive-deps
  const body = useCallback((it: Item) => {
    const k = sig(it);
    let b = cache.get(k);
    if (b == null) { b = drawItem(it, src, ctx, bumpArt); cache.set(k, b); }
    return b;
  }, [cache, src, ctx, bumpArt]);

  // what the template examples are filled with: nothing (blank cards) until I pick a palette, a page plan,
  // one of my blends or one of my patterns
  const [show, setShow] = useState({ pal: '', plan: '', blend: '', pat: '' });
  const samplePal = (show.pal && src?.pal.get(show.pal)) || null;
  const plansWithArt = src?.plans.filter((p) => p.imagePath) ?? [];
  const samplePlan = plansWithArt.find((p) => p.id === show.plan) ?? null;
  const sampleBlend = (show.blend && src?.blends.get(show.blend)) || null;
  const samplePat = (show.pat && src?.patterns.get(show.pat)) || null;
  const byName = <T extends { name: string }>(m?: Map<string, T>) => [...(m?.values() ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const myBlends = useMemo(() => byName(src?.blends), [src]);
  const myPats = useMemo(() => byName(src?.patterns), [src]);

  const api = usePrintSheet({
    sheet: doc.sheet, setSheet, src, ctx, paper: doc.paper, fillGaps: doc.fillGaps, setFillGaps: (v) => update({ fillGaps: v }),
    body, samplePal: samplePal?.key ?? null, builderRef,
  });

  // cards whose palette or page plan was deleted come off the sheet
  const pruned = useRef(false);
  useEffect(() => {
    if (!src || !loaded || pruned.current) return;
    pruned.current = true;
    const gone = doc.sheet.items.filter((it) => !it.kind.startsWith('blank') && !infoOf(it, src).ok);
    if (!gone.length) return;
    setSheet({ ...doc.sheet, items: doc.sheet.items.filter((it) => !gone.includes(it)) });
    api.toast(`${gone.length === 1 ? '1 card was' : gone.length + ' cards were'} taken off the print sheet because what ${gone.length === 1 ? 'it was' : 'they were'} made from (a palette, page plan, blend or pattern) is gone.`);
  }, [src, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // "＋ Add to print sheet" from a palette or a page plan: /templates?add=palette:<id> or ?add=plan:<id>
  const opened = useRef(false);
  useEffect(() => {
    if (!src || !loaded || opened.current) return;
    opened.current = true;
    const add = new URLSearchParams(window.location.search).get('add');
    if (!add) return;
    const [what, id] = add.split(':');
    const tab: PickTab = what === 'plan' ? 'plans' : 'palettes';
    api.setPicker({ tab, src: what === 'plan' ? id : 'p:' + id, target: null });
    history.replaceState(null, '', window.location.pathname);
    setTimeout(() => builderRef.current?.scrollIntoView({ block: 'start' }), 60);
  }, [src, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  if (sources.error) return <><PageHead eyebrow="Print templates" title="Templates" /><main className="wrap"><ErrorNote error={sources.error} /></main></>;
  const ready = !!src && loaded && fontsReady;

  const addOne = (o: NewItem) => api.addCards([o], null, true);
  const colors = samplePal?.colors ?? [];
  const sampleCode = colors.find((c) => c.code)?.code ?? 'YG413';
  const fitSize = sizeFor(colors.length || 16);
  // the two pickers (here and in the sections below show the same choice)
  const palSelect = (none: string) => (
    <select className="select" value={samplePal?.key ?? ''} onChange={(e) => setShow((v) => ({ ...v, pal: e.target.value }))}>
      <option value="">{none}</option>
      {src?.palettes.map((p) => <option key={p.key} value={p.key}>{p.name} ({p.colors.length})</option>)}
    </select>
  );
  const planSelect = (none: string) => (
    <select className="select" value={samplePlan?.id ?? ''} onChange={(e) => setShow((v) => ({ ...v, plan: e.target.value }))}>
      <option value="">{none}</option>
      {plansWithArt.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
  const blendSelect = (none: string) => (
    <select className="select" value={sampleBlend?.id ?? ''} onChange={(e) => setShow((v) => ({ ...v, blend: e.target.value }))}>
      <option value="">{none}</option>
      {myBlends.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.colors.filter(Boolean).length} colors)</option>)}
    </select>
  );
  const patSelect = (none: string) => (
    <select className="select" value={samplePat?.id ?? ''} onChange={(e) => setShow((v) => ({ ...v, pat: e.target.value }))}>
      <option value="">{none}</option>
      {myPats.map((p) => <option key={p.id} value={p.id}>{p.name}{p.colors.length ? ` (${p.colors.length} colors)` : ''}</option>)}
    </select>
  );
  // a template example drawn like any card on the sheet
  const card = (o: NewItem, w: number, h: number) => <H html={svgCard(w, h, body({ ...o, id: -999, pos: null }), 1.02)} />;
  const addBtn = (o: NewItem) => <button className="btn small tp-addbtn" onClick={() => addOne(o)}>＋ Add to basket</button>;
  // when the library is empty or couldn't be read, say why the dropdown has nothing in it
  const libNote = (what: 'blends' | 'patterns') => {
    if (!src) return null;
    if (!src.libLoaded) return <p className="note mt-3">Your {what} couldn&apos;t be read just now, so the dropdown only has blank cards. If the Blends and Patterns update hasn&apos;t been run in Supabase yet, that&apos;s why.</p>;
    if ((what === 'blends' ? src.blends.size : src.patterns.size) > 0) return null;
    return <p className="note mt-3">No {what} yet. Make them in <Link href={`/${what}`}>{what === 'blends' ? 'Blends' : 'Patterns'}</Link> and they show up in the dropdown above.</p>;
  };

  return (
    <>
      <div className="tp-screen">
        <PageHead eyebrow="Print templates" title="Templates" lede="Palette cards, page palettes, blend cards and pattern cards to print, cut out and keep with your markers. Collect cards in the basket, put them on the print sheet, and print them all at once." />
        <main className="wrap">
          {!ready || !src ? <Loading what="your templates" /> : (
            <>
              <PrintSheet
                api={api}
                paperToggle={(Object.keys(PAPERS) as PaperKey[]).map((k) => <button key={k} className="mode" aria-pressed={doc.paper === k} onClick={() => update({ paper: k })}>{PAPERS[k].label}</button>)}
                savedNote={synced === false ? <span className="sub">(Saved on this device.)</span> : null}
              />

              <SheetSharing onStyle={(st, paper) => { setDoc((d) => ({ ...d, style: { ...st }, paper, savedAt: Date.now() })); api.toast('Using their shapes and style ✓'); }}
                onBlanks={(list) => api.addCards(list, null, true)} />

              <section className="card">
                <h2>Shown with</h2>
                <div className="tp-sample">
                  <label>Palette {palSelect('None · blank cards')}</label>
                  <label>Page plan {planSelect('None · blank page')}</label>
                  {!src.palettes.length && <span className="sub">No palettes yet, so the examples are blank cards.</span>}
                </div>
                {colors.length > 0 && (
                  <div className="tp-strip">
                    {colors.map((c, i) => <figure key={i} title={`${c.code} · ${c.name}`}><Flower hex={c.hex} size={40} /><figcaption>{c.code || '·'}</figcaption></figure>)}
                  </div>
                )}
                <div className="tp-row mt-3"><b>Print as</b><div className="tp-opts">{(Object.entries(MODES) as [Mode, string][]).map(([v, l]) => <button key={v} className="mode" aria-pressed={style.mode === v} onClick={() => setStyle({ mode: v })}>{l}</button>)}</div></div>
                <div className="tp-row"><b>Code font</b><div className="tp-opts">{(Object.keys(FONTS) as FontKey[]).map((k) => (
                  <button key={k} className="mode" aria-pressed={style.font === k} onClick={() => setStyle({ font: k })}><span style={{ fontFamily: `'${k}'`, fontWeight: FONTS[k].w }}>{sampleCode}</span> {k}</button>
                ))}</div></div>
                <p className="sub mt-1">The palette and page plan fill in the examples below; with None they&apos;re blank cards to fill in by hand. Print as and the font are the style for the examples and for new cards you add. Each card keeps its own print mode, which you can change by tapping it on the sheet.</p>
              </section>

              <section className="card">
                <h2>Your shapes</h2>
                <p className="sub">30 swatch shapes: your 6 favorites (★), 10 taken straight from your palette pictures (♥) with the outline exactly as drawn there, and 14 more, rounded off. Tap shapes to build the set your cards use; the number is its order.</p>
                <div className="tp-lib">
                  {SH.order.map((k) => {
                    const pos = style.set.indexOf(k);
                    return (
                      <button key={k} className="tp-shape" aria-pressed={pos >= 0} onClick={() => setStyle({ set: pos >= 0 ? style.set.filter((x) => x !== k) : [...style.set, k] })}>
                        {MY_SHAPES.includes(k) ? <span className="tp-tag">★ yours</span> : SH.fromPics.includes(k) ? <span className="tp-tag pic">♥ new</span> : null}
                        {pos >= 0 && <span className="tp-num">{pos + 1}</span>}
                        <svg width="48" height="48" viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: shapePaths(k, pos >= 0 ? '#ffd1de' : 'none', 1.4, '#2f2734') }} />
                        {SH.labels[k]}
                      </button>
                    );
                  })}
                </div>
                <div className="tp-row mt-3"><b>Use them</b>
                  <div className="tp-opts">
                    <button className="mode" aria-pressed={style.order === 'order'} onClick={() => setStyle({ order: 'order' })}>In my order</button>
                    <button className="mode" aria-pressed={style.order === 'random'} onClick={() => setStyle({ order: 'random' })}>Random</button>
                    {style.order === 'random' && <button className="btn small" onClick={() => setStyle({ seed: style.seed + 1 })}>🎲 Shuffle</button>}
                    <button className="btn small" onClick={() => setStyle({ set: [] })}>Clear</button>
                    <span className="sub">{style.set.length} picked{!style.set.length && ' (cards use the flower until you pick some)'}</span>
                  </div>
                </div>
                {colors.length > 0 && <div className="tp-assign">{colors.map((c, i) => <H key={i} html={assignTile(c, i, ctx)} />)}</div>}
              </section>

              <section className="card">
                <div className="tp-sechead">
                  <h2>Palette cards, 6 to 24 colors</h2>
                  <label className="tp-fillwith">Fill with {palSelect('Nothing · blank cards')}</label>
                </div>
                <p className="sub">The code sits above the name, outside the shape, so it never gets lost in a dark color. All sizes share one cut grid (2 × 2.625 in squares), so any mix of them packs onto the same sheet. {samplePal ? `${samplePal.name} (${colors.length}) gets the outlined one; bigger sizes show its colors plus empty spots to add by hand.` : 'These are blank, to fill in by hand. Pick a palette to fill them in.'}</p>
                <div className="tp-sizes">
                  {SIZES.map((n) => {
                    const [w, h] = CARD_SIZES[n];
                    const svg = svgCard(w, h, paletteCard(n, samplePal ? { title: samplePal.name, colors: colors.slice(0, n) } : null, ctx), 1.02, `tp-paper${samplePal && n === fitSize ? ' tp-pick' : ''}`);
                    return (
                      <figure key={n}>
                        <H html={svg} />
                        <figcaption><b>{n} colors</b>{inchOf(w)} × {inchOf(h)} in · {PER_SHEET[n]}<br />
                          <button className="btn small tp-addbtn" onClick={() => addOne(samplePal ? { kind: 'card', pal: samplePal.key, size: n, mode: style.mode } : { kind: 'blankCard', size: n, mode: 'bw' })}>＋ Add to basket</button>
                        </figcaption>
                      </figure>
                    );
                  })}
                </div>
              </section>

              <section className="card">
                <div className="tp-sechead">
                  <h2>Page palette</h2>
                  <label className="tp-fillwith">Page {planSelect('Blank page palette')}</label>
                </div>
                <p className="sub">4 × 5.25 in, 4 to a Letter sheet (2 × 2). {samplePlan ? 'The page prints as it looks in the planner: line art with the codes where the pins are, or filled in.' : 'Blank: a box to draw the page in (or stick a printout on), and empty spots for its colors. Pick a page plan to fill it in.'}</p>
                {samplePlan ? (
                  <div className="tp-trio">
                    {(Object.entries(MODES) as [Mode, string][]).map(([m, l]) => (
                      <figure key={m}>
                        <H html={svgCard(288, 378, drawPage(samplePlan, src, { ...ctx, mode: m }, bumpArt), 1.18)} />
                        <figcaption><b>{l}</b>{{ bw: 'Line art with the codes where the pins are; empty shapes for your markers', fill: 'The page and shapes printed in color, no codes', both: 'Colored page with the codes on it, like the planner' }[m]}<br />
                          <button className="btn small tp-addbtn" onClick={() => addOne({ kind: 'page', plan: samplePlan.id, mode: m })}>＋ Add to basket</button>
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                ) : (
                  <div className="tp-trio">
                    {[8, 16, 24].map((n) => (
                      <figure key={n}>
                        <H html={svgCard(288, 378, blankPage(n, { ...ctx, mode: 'bw' }), 1.18)} />
                        <figcaption><b>{n} spots</b>Blank, to fill in by hand<br />
                          <button className="btn small tp-addbtn" onClick={() => addOne({ kind: 'blankPage', n, mode: 'bw' })}>＋ Add to basket</button>
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                )}
                {!plansWithArt.length && <p className="note mt-3">Plan a page in the Planner (with its page picture) and you can fill this in with it.</p>}
              </section>

              <section className="card">
                <div className="tp-sechead">
                  <h2>Blend cards, 2 to 12 colors</h2>
                  <label className="tp-fillwith">Blend {blendSelect('Nothing · blank cards')}</label>
                </div>
                {sampleBlend ? (
                  <>
                    <p className="sub">{sampleBlend.name}, {sampleBlend.colors.filter(Boolean).length} colors from light to dark{sampleBlend.card_label ? ` (${sampleBlend.card_label})` : ''}. The card is one tall spot (2 × 5.25 in). Pick how it prints.</p>
                    <div className="tp-sizes">
                      {(Object.entries(MODES) as [Mode, string][]).map(([m, l]) => (
                        <figure key={m}>
                          {card({ kind: 'myBlend', ref: sampleBlend.id, mode: m }, 144, 378)}
                          <figcaption><b>{l}</b>{{ bw: 'Empty shapes with the codes, to swatch your markers', fill: 'The colors printed in, no codes', both: 'The colors printed in, with the codes' }[m]}<br />
                            {addBtn({ kind: 'myBlend', ref: sampleBlend.id, mode: m })}
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="sub">A blend can be as short as 2 colors or as long as 12. The card is always one tall spot (2 × 5.25 in), so changing the count never moves anything on your sheet; past 6 colors the spots just get a little smaller. These are blank, to fill in by hand, and you can change the count later with − and ＋ on the card. Pick one of your blends to fill it in.</p>
                    <div className="tp-sizes">
                      {[2, 4, 6, 8, 10, 12].map((n) => (
                        <figure key={n}>
                          <H html={svgCard(144, 378, blendCard(null, n, ctx), 1.02)} />
                          <figcaption><b>{n} colors</b>{n} empty spots<br />{addBtn({ kind: 'blankBlend', n, mode: 'bw' })}</figcaption>
                        </figure>
                      ))}
                    </div>
                  </>
                )}
                {libNote('blends')}
              </section>

              <section className="card">
                <div className="tp-sechead">
                  <h2>Pattern cards, small or tall</h2>
                  <label className="tp-fillwith">Pattern {patSelect('Nothing · blank cards')}</label>
                </div>
                <p className="sub">Small is 1 square (2 × 2.625 in, up to 6 colors); tall is 2 squares stacked (2 × 5.25 in, up to 10 colors, with a Notes line). {samplePat
                  ? `${samplePat.name} with its own colors, or with empty color spots to swatch your markers.${samplePat.image_path ? ' The picture always prints in color.' : ' Black & white prints the pattern as outlines to color in.'}`
                  : 'These are blank: a box to draw or stick a pattern in, and empty spots for its colors. You can change the count later with − and ＋ on the card. Pick one of your patterns to fill them in.'}</p>
                <div className="tp-sizes">
                  {samplePat
                    ? ([[false, false], [true, false], [false, true], [true, true]] as const).map(([tall, empty]) => {
                      const o: NewItem = { kind: 'pattern', ref: samplePat.id, tall, mode: style.mode, ...(empty ? { empty: true } : {}) };
                      const more = !tall && samplePat.colors.length > PATTERN_SPOTS(false);
                      return (
                        <figure key={`${tall}${empty}`}>
                          {card(o, 144, tall ? 378 : 189)}
                          <figcaption><b>{tall ? 'Tall' : 'Small'}</b>{empty ? 'Empty color spots' : more ? `Its first ${PATTERN_SPOTS(false)} colors` : 'With its colors'}<br />{addBtn(o)}</figcaption>
                        </figure>
                      );
                    })
                    : ([[false, 3], [false, 6], [true, 6], [true, 10]] as const).map(([tall, n]) => {
                      const o: NewItem = { kind: 'blankPattern', n, tall, mode: 'bw' };
                      return (
                        <figure key={`${tall}${n}`}>
                          {card(o, 144, tall ? 378 : 189)}
                          <figcaption><b>{tall ? 'Tall' : 'Small'}</b>{n} empty spots<br />{addBtn(o)}</figcaption>
                        </figure>
                      );
                    })}
                </div>
                {libNote('patterns')}
              </section>
            </>
          )}
        </main>
      </div>
      {ready && api.picker && <CardPicker api={api} />}
      {ready && <RoomNote api={api} />}
      {ready && <SheetPreview api={api} />}
      {ready && <SheetPrintOut api={api} />}
      <SheetToast api={api} />
    </>
  );
}

/** Sharing the print sheet with my friend: mine on or off, and theirs (their shapes and style, and their blank templates). */
function SheetSharing({ onStyle, onBlanks }: { onStyle: (s: Style, paper: PaperKey) => void; onBlanks: (list: NewItem[]) => void }) {
  const share = useAsync(sheetSharing);
  const [mine, setMine] = useState<boolean | null>(null);
  const d = share.data;
  const on = mine ?? d?.mine ?? null;
  if (!d || (on === null && !d.friends.length)) return null;
  return (
    <section className="card grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>Shared templates</h2>
        {on !== null && <ShareSwitch table="print_sheets" id={d.me} shared={on} what="your shapes, style and sheet" onChange={setMine} />}
      </div>
      {!d.friends.length && <p className="sub">Your friend sees your shapes, style and blank templates here, and you see theirs once they have a sheet.</p>}
      {d.friends.map((f) => {
        const st = f.saved.style, blanks = blankCards(f.saved), cards = f.saved.sheet.items.length;
        return (
          <div key={f.user_id} className="grid gap-2 rounded-2xl p-3" style={{ border: '2.5px solid var(--ink)' }}>
            <b>{f.owner_name}&apos;s templates</b>
            <div className="flex flex-wrap gap-1">
              {(st.set.length ? st.set : ['flower']).map((k) => <svg key={k} width="32" height="32" viewBox="0 0 24 24" aria-label={SH.labels[k]} dangerouslySetInnerHTML={{ __html: shapePaths(k, 'none', 1.4, 'currentColor') }} />)}
            </div>
            <p className="sub text-sm">{MODES[st.mode]} · {st.font} font · {PAPERS[f.saved.paper].label} paper · {cards} card{cards === 1 ? '' : 's'} on their sheet{blanks.length ? `, ${blanks.length} blank` : ''}</p>
            <div className="tp-opts">
              <button className="btn small primary" onClick={() => onStyle(st, f.saved.paper)}>Use their shapes &amp; style</button>
              {blanks.length > 0 && <button className="btn small" onClick={() => onBlanks(blanks)}>＋ Their {blanks.length} blank template{blanks.length === 1 ? '' : 's'} to my basket</button>}
            </div>
            {cards > blanks.length && <p className="sub text-xs">Their other cards are made from their palettes, blends and patterns. Copy those from Palettes, Blends or Patterns (Shared with me), then add them to your basket from there.</p>}
          </div>
        );
      })}
    </section>
  );
}
