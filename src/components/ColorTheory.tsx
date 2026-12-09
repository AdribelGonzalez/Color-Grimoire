'use client';
// The color theory section of a color's sheet: where the color sits on the wheel, then each pick from my
// sets with a little drawing of how it relates to the color and a line on what it's for.
import type { StashEntry } from '@/lib/data';
import { wheelHue, type TheoryPick } from '@/lib/theory';
import { KINDS, placeOf, SIDES, spot, valueOf } from '@/lib/wheel';
import { Flower } from './Flower';
import { ShadeBall, Sparkle, Wheel, type Dot } from './ColorWheel';

interface Row { id: string; name: string; what: string; picks: [string, number][]; link?: 'loop' | 'path' }
/** each pick: [its id in theoryPicks, how far round the wheel it is meant to be] */
const ROWS: Row[] = [
  { id: 'comp', name: 'Complement', picks: [['comp', 180]], link: 'path',
    what: 'Straight across the wheel: the strongest contrast. A small touch makes your color pop.' },
  { id: 'split', name: 'Split complement', picks: [['split1', 150], ['split2', 210]], link: 'loop',
    what: 'The two beside its opposite. Lively like a complement, but easier to balance.' },
  { id: 'ana', name: 'Analogous', picks: [['ana1', -30], ['ana2', 30]], link: 'path',
    what: 'Its next-door neighbors. Calm, and they blend smoothly: lovely for gradients.' },
  { id: 'tri', name: 'Triad', picks: [['tri1', 120], ['tri2', 240]], link: 'loop',
    what: 'Evenly spaced, a triangle. Playful and balanced: let one color lead.' },
];

export function ColorTheory({ hex, label, theory, onOpen, onGuide }: {
  hex: string;
  label: string;
  theory: { neutral: boolean; picks: TheoryPick[] };
  onOpen: (e: StashEntry) => void;
  onGuide: () => void;
}) {
  const place = placeOf(hex), s = spot(place.spot);
  const pick = (id: string) => theory.picks.find((p) => p.id === id)?.step ?? null;
  const shadow = pick('shadow'), light = pick('highlight');

  return (
    <div className="grid gap-3">
      {/* where it sits */}
      <div className="cw-where">
        <Wheel size={112} fade={theory.neutral} pop={theory.neutral ? [] : [place.spot]} needle={theory.neutral ? undefined : place.hue}
          label={theory.neutral ? `${label} is a neutral` : `${label} sits at ${s.name} on the color wheel`}>
          <Flower hex={hex} size={42} stroke={2.5} face tilt={label} />
        </Wheel>
        <div className="grid min-w-0 content-center gap-1">
          <p className="cw-kicker">Where it sits</p>
          {theory.neutral ? (
            <>
              <h4 className="text-[1.5rem] leading-none">A neutral</h4>
              <p className="text-sm">Grays, creams and soft browns have no real spot on the wheel. They rest the eye and calm a palette down, so only a shadow and a highlight are picked for them.</p>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <h4 className="text-[1.5rem] leading-none">{s.name}</h4>
                <span className="cw-kind">{KINDS[s.kind].label}</span>
              </div>
              <p className="text-sm">{s.kind === 'primary' ? "A primary: it can't be mixed from other colors." : `A ${s.kind}: ${s.from![0]} + ${s.from![1]}.`} {valueOf(place).text}</p>
              <p className="sub text-sm">{SIDES[s.side]}</p>
            </>
          )}
        </div>
      </div>

      <ul className="m-0 grid list-none gap-2 p-0">
        {/* shadow and highlight: a little ball shaded with them */}
        <li className="cw-row">
          <div className="cw-row-pic"><ShadeBall hex={hex} shadow={shadow?.e.hex} light={light?.e.hex} size={60} /></div>
          <div className="cw-row-txt">
            <h4>Shadow &amp; highlight</h4>
            <p>Darker and a little cooler for shadows, lighter and a little warmer where the light hits.</p>
          </div>
          <div className="cw-row-picks">
            <Pick tag="Highlight" step={light} onOpen={onOpen} />
            <Pick tag="Shadow" step={shadow} onOpen={onOpen} />
          </div>
        </li>
        {!theory.neutral && ROWS.map((r) => {
          const steps = r.picks.map(([id, off]) => ({ step: pick(id), off }));
          const dot = ({ step, off }: (typeof steps)[number]): Dot => (step?.e.hex ? { hue: wheelHue(step.e.hex), hex: step.e.hex } : { hue: place.hue + off, hex: null });
          const you: Dot = { hue: place.hue, hex, you: true };
          // analogous runs neighbor → this color → neighbor; the others start from this color
          const dots = r.id === 'ana' ? [dot(steps[0]), you, dot(steps[1])] : [you, ...steps.map(dot)];
          return (
            <li key={r.id} className="cw-row">
              <div className="cw-row-pic"><Wheel size={60} fade dots={dots} link={r.link} label={`${r.name} on the wheel`} /></div>
              <div className="cw-row-txt">
                <h4>{r.name}</h4>
                <p>{r.what}</p>
              </div>
              <div className="cw-row-picks">
                {steps.map(({ step }, k) => <Pick key={k} step={step} onOpen={onOpen} />)}
              </div>
            </li>
          );
        })}
      </ul>

      <button type="button" className="btn small justify-self-center" onClick={onGuide}>
        <Sparkle size={16} /> What do these mean? Color wheel guide
      </button>
    </div>
  );
}

/** One pick from my sets: the color, its code and set. Tap it to open that color. */
function Pick({ tag, step, onOpen }: { tag?: string; step: { e: StashEntry } | null; onOpen: (e: StashEntry) => void }) {
  if (!step) {
    return (
      <div className="cw-pick" title="Nothing in your sets fits here">
        {tag && <span className="cw-pick-tag">{tag}</span>}
        <span className="inline-block h-[44px] w-[44px] rounded-full" style={{ border: '2.5px dashed var(--ink)', opacity: 0.35 }} aria-hidden />
        <span className="cw-pick-set">No match</span>
      </div>
    );
  }
  const e = step.e;
  return (
    <button type="button" className="cw-pick" onClick={() => onOpen(e)} title={`${e.label}${e.name ? ' · ' + e.name : ''}`} aria-label={`${tag ? tag + ': ' : ''}${e.label}`}>
      {tag && <span className="cw-pick-tag">{tag}</span>}
      <Flower hex={e.hex} size={46} stroke={2.6} tilt={e.key} />
      <b className="text-sm leading-tight">{e.code || e.name}</b>
      <span className="cw-pick-set">{e.line || e.brand}</span>
    </button>
  );
}
