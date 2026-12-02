'use client';
// Templates: palette cards (6 to 24 colors), page palettes and blend cards to print, cut out and keep
// with the markers, plus the print sheet where cards from any palette or page plan are collected.
// Built from Carla's approved mockup (templates v2).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flower } from '@/components/Flower';
import { ErrorNote, Loading, PageHead, useAsync } from '@/components/ui';
import { CardPicker, PrintSheet, RoomNote, SheetPreview, SheetPrintOut, SheetToast, usePrintSheet, type PickTab } from '@/components/templates/PrintSheet';
import {
  CARD_SIZES, FONTS, FONT_LOADS, MODES, MY_SHAPES, PAPERS, PER_SHEET, SH, SIZES, assignShapes, assignTile, blendCard, blendGroups, blendSpots,
  clearMeasure, inchOf, paletteCard, shapePaths, sizeFor, svgCard, type Ctx, type FontKey, type Mode, type PaperKey,
} from '@/lib/templates/draw';
import { loadSources, type Sources } from '@/lib/templates/sources';
import { DEFAULT_SAVED, drawItem, drawPage, infoOf, loadSaved, saveLocal, saveRemote, type Item, type NewItem, type Saved, type SheetState, type Style } from '@/lib/templates/sheet';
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

  // what the template examples are shown with
  const samplePal = (doc.sample.pal && src?.pal.get(doc.sample.pal)) || src?.palettes[0] || null;
  const plansWithArt = src?.plans.filter((p) => p.imagePath) ?? [];
  const samplePlan = plansWithArt.find((p) => p.id === doc.sample.plan) ?? plansWithArt[0] ?? null;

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
    api.toast(`${gone.length === 1 ? '1 card was' : gone.length + ' cards were'} taken off the print sheet because ${gone.length === 1 ? 'its palette or page plan is' : 'their palettes or page plans are'} gone.`);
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
  // the "Blend cards" section shows the family with the most colors
  const demo = samplePal ? blendGroups(samplePal).sort((a, b) => b.colors.length - a.colors.length)[0] : undefined;

  return (
    <>
      <div className="tp-screen">
        <PageHead eyebrow="Print templates" title="Templates" lede="Palette cards, page palettes and blend cards to print, cut out and keep with your markers. Pick your shapes and style here, then collect cards on the print sheet and print them all at once." />
        <main className="wrap">
          {!ready || !src ? <Loading what="your templates" /> : (
            <>
              <section className="card">
                <div className="tp-sample">
                  <b className="font-[family-name:var(--font-display)] text-[1.3rem]">Shown with</b>
                  {src.palettes.length ? (
                    <label>Palette
                      <select className="select" value={samplePal?.key ?? ''} onChange={(e) => update({ sample: { ...doc.sample, pal: e.target.value } })}>
                        {src.palettes.map((p) => <option key={p.key} value={p.key}>{p.name} ({p.colors.length})</option>)}
                      </select>
                    </label>
                  ) : <span className="sub">No palettes yet: the examples are blank cards.</span>}
                  {plansWithArt.length > 0 && (
                    <label>Page plan
                      <select className="select" value={samplePlan?.id ?? ''} onChange={(e) => update({ sample: { ...doc.sample, plan: e.target.value } })}>
                        {plansWithArt.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </label>
                  )}
                </div>
                {colors.length > 0 && (
                  <div className="tp-strip">
                    {colors.map((c, i) => <figure key={i} title={`${c.code} · ${c.name}`}><Flower hex={c.hex} size={40} /><figcaption>{c.code || '·'}</figcaption></figure>)}
                  </div>
                )}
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
                <div className="tp-row"><b>Print as</b><div className="tp-opts">{(Object.entries(MODES) as [Mode, string][]).map(([v, l]) => <button key={v} className="mode" aria-pressed={style.mode === v} onClick={() => setStyle({ mode: v })}>{l}</button>)}</div></div>
                <div className="tp-row"><b>Code font</b><div className="tp-opts">{(Object.keys(FONTS) as FontKey[]).map((k) => (
                  <button key={k} className="mode" aria-pressed={style.font === k} onClick={() => setStyle({ font: k })}><span style={{ fontFamily: `'${k}'`, fontWeight: FONTS[k].w }}>{sampleCode}</span> {k}</button>
                ))}</div></div>
                <p className="sub mt-1">This is the style for the examples here and for new cards you add. Each card on the print sheet keeps its own print mode, which you can change in step 2.</p>
              </section>

              <section className="card">
                <h2>Palette cards, 6 to 24 colors</h2>
                <p className="sub">The code sits above the name, outside the shape, so it never gets lost in a dark color. All sizes share one cut grid (2 × 2.625 in squares), so any mix of them packs onto the same sheet.{samplePal ? ` ${samplePal.name} (${colors.length}) gets the outlined one; bigger sizes show its colors plus empty spots to add by hand.` : ''}</p>
                <div className="tp-sizes">
                  {SIZES.map((n) => {
                    const [w, h] = CARD_SIZES[n];
                    const svg = svgCard(w, h, paletteCard(n, samplePal ? { title: samplePal.name, colors: colors.slice(0, n) } : null, ctx), 1.02, `tp-paper${samplePal && n === fitSize ? ' tp-pick' : ''}`);
                    return (
                      <figure key={n}>
                        <H html={svg} />
                        <figcaption><b>{n} colors</b>{inchOf(w)} × {inchOf(h)} in · {PER_SHEET[n]}<br />
                          <button className="btn small tp-addbtn" onClick={() => addOne(samplePal ? { kind: 'card', pal: samplePal.key, size: n, mode: style.mode } : { kind: 'blankCard', size: n, mode: 'bw' })}>＋ Add to print sheet</button>
                        </figcaption>
                      </figure>
                    );
                  })}
                </div>
              </section>

              <section className="card">
                <h2>Page palette</h2>
                <p className="sub">4 × 5.25 in, 4 to a Letter sheet (2 × 2). The page prints as it looks in the planner: line art with the codes where the pins are, or filled in.</p>
                {samplePlan ? (
                  <div className="tp-trio">
                    {(Object.entries(MODES) as [Mode, string][]).map(([m, l]) => (
                      <figure key={m}>
                        <H html={svgCard(288, 378, drawPage(samplePlan, src, { ...ctx, mode: m }, bumpArt), 1.18)} />
                        <figcaption><b>{l}</b>{{ bw: 'Line art with the codes where the pins are; empty shapes for your markers', fill: 'The page and shapes printed in color, no codes', both: 'Colored page with the codes on it, like the planner' }[m]}<br />
                          <button className="btn small tp-addbtn" onClick={() => addOne({ kind: 'page', plan: samplePlan.id, mode: m })}>＋ Add to print sheet</button>
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                ) : <p className="note mt-3">Plan a page in the Planner (with its page picture) and its page palette shows up here.</p>}
              </section>

              <section className="card">
                <h2>Blend cards, 2 to 12 colors</h2>
                <p className="sub">A blend can be as short as 2 colors or as long as 12. The card is always one tall spot (2 × 5.25 in), so changing the count never moves anything on your sheet; past 6 colors the spots just get a little smaller. You pick the count when you add blend cards, and you can change it later on any blend card on the print sheet with − and ＋. If a color family has fewer colors than spots, its colors spread from light to dark and the empty spots between them are for in-between shades you add by hand.{demo && samplePal && <> Shown with <b>{demo.title}</b> from {samplePal.name}, which has {demo.colors.length} of them.</>}</p>
                <div className="tp-sizes">
                  {[2, 4, 6, 8, 10, 12].map((n) => {
                    const k = demo?.colors.length ?? 0;
                    const how = !demo ? `${n} empty spots` : n > k ? `its ${k} + ${n - k} empty for shades you add` : n === k ? 'every color in the family' : n === 2 ? 'just the lightest and the darkest' : `lightest to darkest, ${n - 2} in between`;
                    const svg = svgCard(144, 378, demo ? blendCard({ title: demo.title, spots: blendSpots(demo, n), pal: demo.pal, offset: demo.offset }, n, ctx) : blendCard(null, n, ctx), 1.02);
                    return (
                      <figure key={n}>
                        <H html={svg} />
                        <figcaption><b>{n} colors</b>{how}<br />
                          <button className="btn small tp-addbtn" onClick={() => addOne(demo && samplePal ? { kind: 'blend', pal: samplePal.key, family: demo.title, n, mode: style.mode } : { kind: 'blankBlend', n, mode: 'bw' })}>＋ Add to print sheet</button>
                        </figcaption>
                      </figure>
                    );
                  })}
                </div>
              </section>

              <PrintSheet
                api={api}
                paperToggle={(Object.keys(PAPERS) as PaperKey[]).map((k) => <button key={k} className="mode" aria-pressed={doc.paper === k} onClick={() => update({ paper: k })}>{PAPERS[k].label}</button>)}
                savedNote={synced === false ? <span className="sub">(Saved on this device.)</span> : null}
              />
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
