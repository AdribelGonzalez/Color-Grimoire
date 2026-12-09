'use client';
// The color wheel cheat sheet: a cute, illustrated guide to color theory for colorists. It opens on its own
// page (More → Color wheel) and from a color's sheet, where every example starts from that color.
import Link from 'next/link';
import { useId, useMemo, useState } from 'react';
import { bakeryChips, bakeryPaint, type BakeryPaint, type Turns } from '@/lib/bakery';
import { isHex, mix } from '@/lib/color';
import { HARMONIES as GEN, hexToOklch, oklchToHex, type Harmony as GenHarmony } from '@/lib/harmony';
import { KINDS, ladder, placeOf, SIDES, spot, SPOTS, type Kind } from '@/lib/wheel';
import { BakeryScene, BakeryWait, useBakery } from './BakeryScene';
import { Flower } from './Flower';
import { RuleBar, ShadeBall, Sparkle, Wheel } from './ColorWheel';

/* ---------------- the scene: one little picture, painted with different palettes ---------------- */

export interface Paint { cap: string; ground: string; flower: string; stem: string; bg: string; spots: string }
/** [turn round the wheel in degrees, lightness, chroma] for cap, ground, flower, stem, background, spots */
type Role = [number, number?, number?];
const ROLE_LC: [number, number][] = [[0.68, 0.15], [0.76, 0.11], [0.72, 0.14], [0.94, 0.025], [0.955, 0.035], [0.97, 0.02]];

/** Paints the scene from a spot on the wheel. With `yours`, the cap is that exact color and the other
 *  parts in its hue follow it. */
function paint(base: number, roles: Role[], yours?: string | null): Paint {
  const yourHue = yours ? hexToOklch(yours)[2] : null;
  const c = roles.map(([off, L, C], k) => {
    if (k === 0 && yours) return yours;
    const h = off === 0 && yourHue != null ? yourHue : hexToOklch(spot(base + off / 30).hex)[2];
    return oklchToHex([L ?? ROLE_LC[k][0], C ?? ROLE_LC[k][1], h]);
  });
  return { cap: c[0], ground: c[1], flower: c[2], stem: c[3], bg: c[4], spots: c[5] };
}

/** A smiling toadstool with a baby mushroom and a flower: big cap (the main color), ground, a small
 *  flower (the accent), and a tinted sky. */
export function Scene({ p, size = 132, label }: { p: Paint; size?: number; label?: string }) {
  const id = 'sc' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ink = 'var(--ink)', face = '#2f2734';
  const star = (x: number, y: number, s: number) => (
    <path transform={`translate(${x} ${y}) scale(${s})`} d="M0 -10l2.6 7.4L10 0l-7.4 2.6L0 10l-2.6-7.4L-10 0l7.4-2.6z" fill={p.flower} stroke={ink} strokeWidth={1.6 / s} strokeLinejoin="round" />
  );
  return (
    <svg className="cw-scene" width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={label}>
      <defs><clipPath id={id}><rect x="3" y="3" width="114" height="114" rx="22" /></clipPath></defs>
      <g clipPath={`url(#${id})`}>
        <rect width="120" height="120" fill={p.bg} />
        <circle cx="38" cy="15" r="1.6" fill={ink} opacity=".35" />
        <circle cx="88" cy="12" r="1.2" fill={ink} opacity=".35" />
        <path d="M-2 90 Q 28 78 58 84 Q 90 90 122 77 V124 H-2 Z" fill={p.ground} stroke={ink} strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M10 104 l2 -6 l2 6 M86 108 l2 -6 l2 6 M106 100 l2 -5 l2 5" fill="none" stroke={ink} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" opacity=".55" />
      </g>
      {star(19, 25, 0.75)}
      {star(103, 32, 0.5)}
      {/* the baby mushroom */}
      <path d="M20 97 Q19 90 21 87 H29 Q31 90 30 97 Q25 99 20 97Z" fill={p.stem} stroke={ink} strokeWidth="2" strokeLinejoin="round" />
      <path d="M13.5 88.5 Q13 76 25 75 Q37 76 36.5 88.5 Q25 91.5 13.5 88.5Z" fill={p.cap} stroke={ink} strokeWidth="2.2" strokeLinejoin="round" />
      <circle cx="22" cy="81" r="2.4" fill={p.spots} stroke={ink} strokeWidth="1.3" />
      <circle cx="30.5" cy="84" r="1.6" fill={p.spots} stroke={ink} strokeWidth="1.2" />
      {/* the flower */}
      <path d="M97 99 Q95.5 92 97 85" fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" />
      <path d="M96.5 93 q6 -6 11 -1.5 q-5.5 4.5 -11 1.5Z" fill={p.ground} stroke={ink} strokeWidth="1.6" strokeLinejoin="round" />
      <g transform="translate(87.5 71.5)"><Flower hex={p.flower} size={19} stroke={2} tilt={p.flower} /></g>
      {/* the toadstool */}
      <path d="M47 64 Q43 86 47 99 Q60 105 73 99 Q77 86 73 64 Z" fill={p.stem} stroke={ink} strokeWidth="2.6" strokeLinejoin="round" />
      <ellipse cx="54" cy="82" rx="2.3" ry="2.9" fill={face} />
      <ellipse cx="66" cy="82" rx="2.3" ry="2.9" fill={face} />
      <path d="M57.4 87 Q60 89.6 62.6 87" fill="none" stroke={face} strokeWidth="2" strokeLinecap="round" />
      <ellipse cx="50.2" cy="87.2" rx="3.2" ry="1.9" fill="#ff7f9f" opacity=".55" />
      <ellipse cx="69.8" cy="87.2" rx="3.2" ry="1.9" fill="#ff7f9f" opacity=".55" />
      <path d="M24 67 Q20 42 42 31 Q60 23 78 31 Q100 42 96 67 Q60 75 24 67 Z" fill={p.cap} stroke={ink} strokeWidth="2.8" strokeLinejoin="round" />
      {([[41, 47, 5.5], [61, 36.5, 4.5], [79, 49, 6], [59.5, 55.5, 3.6], [32, 60, 2.8], [88, 61, 2.4]] as const).map(([x, y, r]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={p.spots} stroke={ink} strokeWidth="1.5" />
      ))}
      <rect x="3" y="3" width="114" height="114" rx="22" fill="none" stroke={ink} strokeWidth="3" />
    </svg>
  );
}

/** The bakery page from my Books when it's there (a stand-in while looking), else the toadstool. */
function Picture({ bakery, b, p, size, label }: { bakery: boolean | undefined; b: BakeryPaint; p: Paint; size: number; label: string }) {
  if (bakery === false) return <Scene p={p} size={size} label={label} />;
  return bakery ? <BakeryScene p={b} label={label} /> : <BakeryWait label={label} />;
}

/* ---------------- what the guide says ---------------- */

/** roles paint the toadstool; turns paint the bakery (support, accent and second accent, from the main color) */
interface Harmony { id: string; name: string; offsets: number[]; link?: 'loop' | 'path'; roles: Role[]; turns: Turns; what: string; use: string; mood: string }
const HARMONIES: Harmony[] = [
  { id: 'mono', name: 'Monochromatic', offsets: [0], roles: [[0], [0, 0.82, 0.07], [0, 0.5, 0.12], [0], [0], [0]], turns: { B: [0, 0.14, 0.45], C: [0, -0.12, 1], D: [0, 0.08, 0.7] },
    what: 'One color, in lighter and darker versions.', use: 'Shading a single thing, or a calm and elegant page. Hard to get wrong.', mood: 'Simple & elegant' },
  { id: 'ana', name: 'Analogous', offsets: [-30, 0, 30], link: 'path', roles: [[0], [-30], [30], [0], [30], [-30]], turns: { B: [-30], C: [30], D: [-30, 0.05] },
    what: 'Two to four neighbors on the wheel.', use: 'Smooth blends and gradients: skies, sunsets, leaves, petals.', mood: 'Calm & soft' },
  { id: 'comp', name: 'Complementary', offsets: [0, 180], link: 'path', roles: [[0], [180], [180, 0.62, 0.14], [0], [180], [0]], turns: { B: [180], C: [0, 0.1, 0.8], D: [180] },
    what: 'Two colors straight across the wheel.', use: 'Making something pop. Use lots of one and only a little of the other.', mood: 'Bold & striking' },
  { id: 'split', name: 'Split complementary', offsets: [0, 150, 210], link: 'loop', roles: [[0], [150], [210], [0], [210], [150]], turns: { B: [210], C: [150], D: [150, 0.04] },
    what: 'One color, plus the two beside its opposite.', use: 'Contrast without the clash. A friendly first harmony to try.', mood: 'Vibrant & balanced' },
  { id: 'tri', name: 'Triadic', offsets: [0, 120, 240], link: 'loop', roles: [[0], [120], [240], [0], [240], [120]], turns: { B: [240], C: [120, 0.02], D: [120] },
    what: 'Three colors evenly spaced: a triangle.', use: 'Cheerful, playful pages. Let one color lead and use the other two as accents.', mood: 'Playful & lively' },
  { id: 'tet', name: 'Tetradic', offsets: [0, 60, 180, 240], link: 'loop', roles: [[0], [180], [60], [0], [240], [240]], turns: { B: [240], C: [60], D: [180] },
    what: 'Two pairs of opposites: a rectangle.', use: 'Rich, busy scenes. Let one color lead and keep the rest softer.', mood: 'Rich & colorful' },
];

const KIND_ROWS: { kind: Kind; title: string; text: string }[] = [
  { kind: 'primary', title: 'Primary colors', text: "Red, yellow and blue. They can't be mixed from other colors: every other color comes from them." },
  { kind: 'secondary', title: 'Secondary colors', text: 'Orange, green and violet (purple). Each is two primaries mixed together.' },
  { kind: 'tertiary', title: 'Tertiary colors', text: 'The six in-betweens, like blue-green or red-violet: a primary mixed with the secondary next to it.' },
];

const COMBOS: { name: string; vibe: string; hexes: string[] }[] = [
  { name: 'Pastel & soft', vibe: 'calm and cute', hexes: ['#f6b8c8', '#fcd5b5', '#fdf0b0', '#cdebd3', '#cfd8f6'] },
  { name: 'Warm & cozy', vibe: 'happy, like a fireplace', hexes: ['#f6d66b', '#f2b45a', '#e8925e', '#c96b4b', '#8e5a44'] },
  { name: 'Cool & fresh', vibe: 'clean and peaceful', hexes: ['#3f8fd2', '#58b4d8', '#55c2b4', '#8fd6c2', '#d3efe8'] },
  { name: 'Bold & fun', vibe: 'playful and loud', hexes: ['#8a4fc4', '#c160c8', '#ef6fa8', '#ff9e7a', '#ffd166'] },
  { name: 'Earthy neutrals', vibe: 'simple and classy', hexes: ['#f1ece4', '#d9c3a5', '#c2a98c', '#a8998b', '#6f625a'] },
  { name: 'Grimoire night', vibe: 'moody and magical', hexes: ['#1f2a4d', '#3b3f8f', '#6b4fa6', '#c3a8ff', '#f2c66d'] },
];

const MEANINGS: [string, string, string][] = [
  ['#e5525d', 'Red', 'passion, love, energy'],
  ['#f59a45', 'Orange', 'cheerful, creative, warm'],
  ['#f8da50', 'Yellow', 'happy, sunny, hopeful'],
  ['#5fba74', 'Green', 'fresh, growing, balanced'],
  ['#4a8dd6', 'Blue', 'calm, trust, peaceful'],
  ['#9563c6', 'Violet', 'magic, dreamy, royal'],
  ['#f6a5c0', 'Pink', 'sweet, kind, loving'],
  ['#55c2b4', 'Teal', 'fresh, healing'],
  ['#8e6a57', 'Brown', 'cozy, earthy, homey'],
  ['#a8a3a8', 'Gray', 'quiet, balanced'],
  ['#2f2734', 'Black', 'dramatic, elegant'],
  ['#fbf8f2', 'White', 'clean, airy, simple'],
];

const TIPS: [string, string][] = [
  ['Use the 60-30-10 rule.', 'About 60% main color, 30% support, 10% accent.'],
  ['Fewer colors, prettier page.', 'Three to five is plenty. Try a two- or three-color challenge: it looks stylish and unified.'],
  ['Neutrals calm bright colors down.', 'A gray, beige or brown gives the eye somewhere to rest.'],
  ['Opposites: next to each other, not on top.', 'Side by side, complements glow. Layered over each other they turn muddy (a very light touch can tone down a color that is too bright).'],
  ['Outline your neighbors.', 'Analogous colors can blur together; a darker edge keeps the shapes clear.'],
  ['Swatch before a big piece.', 'Ink on paper never looks exactly like the screen.'],
];

/** Where the examples start without a color of mine: violet. */
const START = 10;

const kindLine = (k: Kind, from?: [string, string]) =>
  k === 'primary' ? "A primary: it can't be mixed from other colors." : `A ${k}: ${from![0]} + ${from![1]}.`;

/* ---------------- the guide ---------------- */

/** hex/label: the color the examples start from; markerKey: the marker it is, so the generator can lock it as is */
export function ColorWheelGuide({ hex, label, markerKey }: { hex?: string | null; label?: string | null; markerKey?: string | null }) {
  const place = useMemo(() => (isHex(hex) ? placeOf(hex) : null), [hex]);
  const yours = place && !place.neutral ? hex! : null;
  const base = yours ? place!.spot : START;
  const baseHex = yours ?? SPOTS[START].hex;
  const bakery = useBakery();
  const [picked, setPicked] = useState<number>(base);
  const s = spot(picked);
  const name = label || hex || 'your color';
  const warm = paint(1, [[0], [60], [90], [90], [90], [90]]);
  const cool = paint(8, [[0], [-60], [60], [0], [-30], [0]]);
  const warmB = bakeryPaint(1, { B: [90], C: [-30], D: [60] });
  const coolB = bakeryPaint(8, { B: [-60], C: [60], D: [-30] });

  return (
    <div className="cw-guide">
      <div className="cw-intro">
        <Flower hex={yours ?? '#ff97b4'} size={64} face tilt={name} />
        <p className="cw-bubble">
          {yours ? <>Every example here starts from <b>{name}</b>, so you can see your color at work.</>
            : place ? <><b>{name}</b> is a neutral, with no real spot on the wheel, so the examples start from violet.</>
            : <>Every color has neighbors, opposites and moods. Here is how they all get along!</>}
        </p>
      </div>

      <div className="cw-grid">
        {/* ---- the wheel ---- */}
        <section className="cw-card cw-pink cw-full">
          <Head title="The color wheel" />
          <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
            <Wheel size={268} labels picked={picked} onPick={setPicked} needle={yours ? place!.hue : undefined} label="The painter's color wheel">
              <Flower hex={s.hex} size={74} face tilt={s.key} />
            </Wheel>
            <div className="grid max-w-[22rem] min-w-0 flex-1 basis-[15rem] content-start gap-2">
              <p className="sub text-sm">The wheel shows how colors relate. Tap any color on it.</p>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[2rem]">{s.name}</h3>
                <span className="cw-kind">{KINDS[s.kind].label}</span>
                {yours && picked === base && <span className="cw-kind cw-you">your color</span>}
              </div>
              <p>{kindLine(s.kind, s.from)}</p>
              <p className="text-sm">{SIDES[s.side]}</p>
              <p className="flex flex-wrap items-center gap-1.5 text-sm">
                <span>Opposite:</span><Flower hex={spot(picked + 6).hex} size={20} stroke={2} /><b>{spot(picked + 6).name}</b>
              </p>
              <p className="flex flex-wrap items-center gap-1.5 text-sm">
                <span>Neighbors:</span><Flower hex={spot(picked - 1).hex} size={20} stroke={2} /><b>{spot(picked - 1).name}</b>
                <span>and</span><Flower hex={spot(picked + 1).hex} size={20} stroke={2} /><b>{spot(picked + 1).name}</b>
              </p>
              {yours && picked !== base && <button type="button" className="link-btn justify-self-start" onClick={() => setPicked(base)}>Back to {name}</button>}
            </div>
          </div>
        </section>

        {/* ---- types of colors ---- */}
        <section className="cw-card cw-lav">
          <Head title="Types of colors" />
          <ul className="m-0 grid list-none gap-3 p-0">
            {KIND_ROWS.map((r) => {
              const idx = SPOTS.map((x, i) => (x.kind === r.kind ? i : -1)).filter((i) => i >= 0);
              return (
                <li key={r.kind} className="cw-type">
                  <Wheel size={64} pop={idx} fade />
                  <div className="grid min-w-0 gap-1">
                    <h4>{r.title}</h4>
                    <span className="cw-dots">{idx.map((i) => <i key={i} style={{ background: SPOTS[i].hex }} title={SPOTS[i].name} />)}</span>
                    <p className="text-sm">{r.text}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="note mt-3 text-sm">
            <b>Marker codes are wheel addresses.</b> On Ohuhu and Copic-style markers, the letters say where a color sits:
            R red, YR yellow-red (orange), Y, YG, G, BG, B, BV, V and RV. E is for earth tones (browns), and CG, WG, GG
            and friends are grays.
          </p>
        </section>

        {/* ---- warm & cool ---- */}
        <section className="cw-card cw-butter">
          <Head title="Warm & cool" />
          <div className="flex items-center gap-3">
            <Wheel size={96} divide />
            <p className="text-sm">Cut the wheel in half: reds, oranges and yellows are <b>warm</b>; greens, blues and violets are <b>cool</b>. Yellow-green and red-violet sit on the line.</p>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <figure className="cw-fig"><Picture bakery={bakery} b={warmB} p={warm} size={120} label="The scene in warm colors" /><figcaption><b>Warm</b> feels cozy, happy and sunny. Warm colors come forward: use them on what should catch the eye.</figcaption></figure>
            <figure className="cw-fig"><Picture bakery={bakery} b={coolB} p={cool} size={120} label="The scene in cool colors" /><figcaption><b>Cool</b> feels calm, dreamy and fresh. Cool colors step back: lovely for backgrounds and shadows.</figcaption></figure>
          </div>
          <div className="mt-3 grid gap-1">
            <span className="cw-dots">{['#fbf8f2', '#e6d8c3', '#b9a48d', '#a8a3a8', '#6d6872', '#2f2734'].map((c) => <i key={c} style={{ background: c }} />)}</span>
            <p className="text-sm"><b>Neutrals</b> (creams, browns, grays) aren&apos;t warm or cool on the wheel. They rest the eye and let the bright colors shine.</p>
          </div>
        </section>

        {/* ---- light, dark and dusty ---- */}
        <section className="cw-card cw-mint">
          <Head title="Light, dark & dusty" />
          <div className="grid gap-3">
            <Strip title="Value" text="How light or dark a color is." colors={[...ladder(baseHex, 'white', 4).slice(1).reverse(), baseHex, ...ladder(baseHex, 'black', 4).slice(1)]} ends={['light', 'dark']} />
            <Strip title="Saturation" text="How bright or dusty it is." colors={ladder(baseHex, 'gray', 6)} ends={['bright', 'dusty']} />
            <div className="grid gap-2">
              {([['Tint', 'white', '+ white: lighter and softer. Pastels are tints.'], ['Tone', 'gray', '+ gray: dustier and calmer. Lovely for vintage, cozy pages.'], ['Shade', 'black', '+ black: deeper and darker. For shadows and night scenes.']] as const).map(([t, to, txt]) => (
                <div key={t} className="cw-tts">
                  <span className="cw-kind">{t}</span>
                  <span className="cw-chips">{ladder(baseHex, to, 4).map((c, i) => <i key={i} style={{ background: c }} />)}</span>
                  <p className="text-sm">{txt}</p>
                </div>
              ))}
            </div>
            <p className="sub text-sm">Markers can&apos;t stir in white or black, so you reach for a lighter or darker marker instead. Every color&apos;s sheet shows its Lighter and Darker neighbors.</p>
            <div className="cw-shade">
              <ShadeBall hex={baseHex} light={mix(baseHex, '#fff4b8', 0.55)} shadow={mix(baseHex, '#3a3170', 0.42)} size={96} />
              <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
                <li><b>Highlight:</b> lighter and a little warmer, leaning toward yellow, where the light hits.</li>
                <li><b>Main color:</b> most of the shape.</li>
                <li><b>Shadow:</b> darker and a little cooler, leaning toward blue or violet, on the far side.</li>
              </ul>
            </div>
          </div>
        </section>

        {/* ---- harmonies, in one scene ---- */}
        <section className="cw-card cw-green cw-full">
          <Head title="Color harmonies" />
          <p className="mb-3 max-w-[44rem] text-sm">Harmonies are color teams that always look good together. Here is <b>the same {bakery ? 'page' : 'little scene'}</b>, painted with each one{yours ? <>, starting from <b>{name}</b> as the main color</> : ''}.{bakery ? ' The creams and browns stay the same in every version: they are the neutrals.' : ''}</p>
          <ul className="cw-harmonies">
            {HARMONIES.map((h) => {
              const p = paint(base, h.roles, yours);
              const b = bakeryPaint(base, h.turns, yours);
              const sw = bakery ? bakeryChips(b) : [...new Set([p.cap, p.ground, p.flower, p.stem, p.bg])];
              return (
                <li key={h.id} className={bakery ? 'cw-harmony cw-harmony-page' : 'cw-harmony'}>
                  <Picture bakery={bakery} b={b} p={p} size={132} label={`The scene in ${h.name.toLowerCase()} colors`} />
                  <div className="grid content-start justify-items-center gap-1.5">
                    <Wheel size={70} pop={h.offsets.map((o) => (((base + o / 30) % 12) + 12) % 12)} fade link={h.link} label={`${h.name} on the wheel`} />
                    <span className="cw-chips cw-chips-col">{sw.map((c) => <i key={c} style={{ background: c }} />)}</span>
                  </div>
                  <div className="col-span-2 grid gap-0.5">
                    <h4>{h.name}</h4>
                    <p className="cw-mood">{h.mood}</p>
                    <p className="text-sm">{h.what}</p>
                    <p className="sub text-sm"><b>Use it for:</b> {h.use}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {/* ---- combos ---- */}
        <section className="cw-card cw-sky">
          <Head title="Color combos" />
          <ul className="m-0 grid list-none gap-2.5 p-0">
            {COMBOS.map((c) => (
              <li key={c.name} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="cw-dots cw-dots-lg">{c.hexes.map((x) => <i key={x} style={{ background: x }} />)}</span>
                <span className="text-sm leading-tight"><b>{c.name}</b><br /><span className="sub">{c.vibe}</span></span>
              </li>
            ))}
          </ul>
        </section>

        {/* ---- meanings ---- */}
        <section className="cw-card cw-peach">
          <Head title="Color moods" />
          <ul className="cw-meanings">
            {MEANINGS.map(([c, n, m]) => (
              <li key={n}><Flower hex={c} size={26} stroke={2} face tilt={n} /><span><b>{n}</b> <span className="sub">{m}</span></span></li>
            ))}
          </ul>
        </section>

        {/* ---- build a palette ---- */}
        <BuildPalette base={base} yours={yours} name={name} markerKey={markerKey} />

        {/* ---- quick tips ---- */}
        <section className="cw-card cw-butter">
          <Head title="Quick tips" />
          <ul className="m-0 grid list-none gap-2 p-0">
            {TIPS.map(([t, d]) => (
              <li key={t} className="flex gap-2"><Sparkle size={18} /><span className="text-sm"><b>{t}</b> {d}</span></li>
            ))}
          </ul>
          <p className="cw-bubble mt-3 justify-self-start">Have fun with colors!</p>
        </section>
      </div>
    </div>
  );
}

/** The support and accent each harmony suggests around a main color: [turn round the wheel, or a lighter / darker
 *  step of the main color]. Keyed like the palette generator's harmonies, so the card can open it. */
const PARTNERS: Record<GenHarmony, [number | 'light' | 'dark', number | 'light' | 'dark']> = {
  analogous: [-30, 30], complementary: ['light', 180], split: [150, 210], triadic: [120, 240], square: [90, 180], mono: ['light', 'dark'],
};

/** Build a palette, step by step: pick a main color and a harmony, see it as 60-30-10, then open the generator. */
function BuildPalette({ base, yours, name, markerKey }: { base: number; yours: string | null; name: string; markerKey?: string | null }) {
  const [main, setMain] = useState<number | 'yours'>(yours ? 'yours' : base);
  const [harmony, setHarmony] = useState<GenHarmony>('split');
  const at = main === 'yours' ? base : main;
  const mainHex = main === 'yours' ? yours! : spot(at).hex;
  const mainName = main === 'yours' ? name : spot(at).name;
  const partner = (p: number | 'light' | 'dark'): [string, string] =>
    p === 'light' ? [mix(mainHex, '#ffffff', 0.5), `light ${mainName}`]
      : p === 'dark' ? [mix(mainHex, '#1f1b24', 0.45), `dark ${mainName}`]
      : [spot(at + p / 30).hex, spot(at + p / 30).name];
  const [support, accent] = PARTNERS[harmony].map(partner);
  const q = new URLSearchParams({ mode: 'gen', harmony, hex: mainHex });
  if (main === 'yours' && markerKey) q.set('key', markerKey);
  return (
    <section className="cw-card cw-pink">
      <Head title="Build a palette" />
      <ol className="cw-steps">
        <li><div>
          <p><b>Pick a main color.</b> One you love: it sets the mood.</p>
          <div className="cw-pickrow" role="group" aria-label="Main color">
            {yours && (
              <button type="button" aria-pressed={main === 'yours'} onClick={() => setMain('yours')} title={name}>
                <Flower hex={yours} size={30} stroke={2} face tilt="yours" />
              </button>
            )}
            {SPOTS.map((x, i) => (
              <button key={x.key} type="button" aria-pressed={main === i} onClick={() => setMain(i)} title={x.name}>
                <Flower hex={x.hex} size={24} stroke={2} tilt={x.key} />
              </button>
            ))}
          </div>
        </div></li>
        <li><div>
          <p><b>Pick a harmony.</b> It chooses the partners for you.</p>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(GEN) as GenHarmony[]).map((h) => (
              <button key={h} type="button" className="filter !px-2.5 !py-0.5 text-sm" aria-pressed={harmony === h} onClick={() => setHarmony(h)}>{GEN[h].label}</button>
            ))}
          </div>
        </div></li>
        <li><div>
          <p><b>Use it 60-30-10.</b> Lots of the main color, some support, a pop of accent.</p>
          <RuleBar colors={[mainHex, support[0], accent[0]]} names={[mainName, support[1], accent[1]]} />
        </div></li>
        <li><div>
          <p><b>Add a neutral, and lights and darks.</b> A gray, beige or brown rests the eye; a lighter and a darker step of each color gives you shading.</p>
          <span className="cw-dots">
            {[mix(mainHex, '#ffffff', 0.5), mainHex, mix(mainHex, '#1f1b24', 0.45), '#e6d8c3', '#a8a3a8'].map((c, i) => <i key={i} style={{ background: c }} />)}
          </span>
        </div></li>
      </ol>
      <Link href={`/palettes/new?${q}`} className="btn small mt-3 justify-self-start"><Sparkle size={16} /> Make it with my markers</Link>
      <p className="sub mt-1 text-xs">Opens the generator with this main color and harmony, turned into your closest markers.</p>
    </section>
  );
}

function Head({ title }: { title: string }) {
  return (
    <div className="cw-head">
      <h3>{title}</h3>
      <Flower hex="#ff97b4" size={20} stroke={2} tilt={title} />
    </div>
  );
}

function Strip({ title, text, colors, ends }: { title: string; text: string; colors: string[]; ends: [string, string] }) {
  return (
    <div className="grid gap-1">
      <p className="text-sm"><b>{title}:</b> {text}</p>
      <span className="cw-strip">{colors.map((c, i) => <i key={i} style={{ background: c }} />)}</span>
      <span className="sub flex justify-between text-xs"><span>{ends[0]}</span><span>{ends[1]}</span></span>
    </div>
  );
}
