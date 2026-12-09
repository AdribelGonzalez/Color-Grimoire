// Drawn color wheels for the color wheel guide and a color's sheet: the painter's wheel as a ring of 12
// spots (yellow at the top, orange and red to its right), spots popped out like stickers, lines joining the
// colors of a harmony, and real colors dotted on at their exact place. Plus a shaded ball for shadow /
// highlight. Everything is outlined in ink, like the flowers, so it fits both themes.
import { useId, type ReactNode } from 'react';
import { hexToLab, isHex } from '@/lib/color';
import { SPOTS } from '@/lib/wheel';

const R_OUT = 90, R_IN = 56, R_MID = 73;
const f = (n: number) => n.toFixed(2);
/** a point at screen angle `a` (degrees clockwise from the top) and radius `r` */
const at = (a: number, r: number): [number, number] => [r * Math.sin((a * Math.PI) / 180), -r * Math.cos((a * Math.PI) / 180)];
/** a wheel hue's screen angle: yellow (120°) at the top, the warm half to its right */
const angOf = (hue: number) => 120 - hue;
/** a point on the wheel for a wheel hue */
export const ptHue = (hue: number, r = R_MID) => at(angOf(hue), r);

function wedge(i: number, r0: number, r1: number) {
  const c = angOf(i * 30), a0 = c - 15, a1 = c + 15;
  const [x0, y0] = at(a0, r1), [x1, y1] = at(a1, r1), [x2, y2] = at(a1, r0), [x3, y3] = at(a0, r0);
  return `M${f(x0)} ${f(y0)}A${r1} ${r1} 0 0 1 ${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}A${r0} ${r0} 0 0 0 ${f(x3)} ${f(y3)}Z`;
}

export interface Dot { hue: number; hex: string | null; you?: boolean }

export function Wheel({
  size,
  pop = [],
  fade = false,
  link,
  dots = [],
  needle,
  labels = false,
  divide = false,
  picked,
  onPick,
  children,
  label,
}: {
  size: number;
  /** spots drawn popped out, like stickers */
  pop?: number[];
  /** fade every spot that isn't popped */
  fade?: boolean;
  /** join the dots (or, without dots, the popped spots) with lines: a closed shape or an open path */
  link?: 'loop' | 'path';
  /** real colors at their exact place on the wheel (an empty one is a spot with nothing to fill it) */
  dots?: Dot[];
  /** a little pointer from the middle to this hue */
  needle?: number;
  /** the six main color names around the outside */
  labels?: boolean;
  /** the line between the warm and the cool half */
  divide?: boolean;
  /** tap a spot (the big wheel in the guide) */
  picked?: number | null;
  onPick?: (i: number) => void;
  /** drawn in the hole in the middle */
  children?: ReactNode;
  /** what the wheel shows, for screen readers */
  label?: string;
}) {
  const V = labels ? 132 : 100; // half the drawing's width, in wheel units
  const px = (n: number) => (n * 2 * V) / size; // a width in screen pixels, in wheel units
  const popped = new Set(pop);
  if (picked != null) popped.add(picked);
  const joinAt: [number, number][] = dots.length ? dots.map((d) => ptHue(d.hue)) : pop.map((i) => ptHue(i * 30));
  const dotR = Math.max(7, px(size < 90 ? 6 : 8));
  return (
    <div className="cw-wheel" style={{ width: size, height: size }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <svg viewBox={`${-V} ${-V} ${2 * V} ${2 * V}`} width={size} height={size} style={{ overflow: 'visible' }}>
        {SPOTS.map((s, i) => (
          <path
            key={s.key}
            d={wedge(i, R_IN, R_OUT)}
            fill={s.hex}
            opacity={fade && !popped.has(i) ? 0.3 : 1}
            stroke="var(--cw-bg, var(--card))"
            strokeWidth={px(1.2)}
            {...(onPick
              ? {
                  role: 'button',
                  tabIndex: 0,
                  'aria-label': s.name,
                  'aria-pressed': picked === i,
                  style: { cursor: 'pointer', outline: 'none' },
                  onClick: () => onPick(i),
                  onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(i); } },
                }
              : {})}
          />
        ))}
        <g fill="none" stroke="var(--ink)" strokeWidth={px(size < 90 ? 1.5 : 2.2)} opacity={fade ? 0.35 : 1} pointerEvents="none">
          <circle r={R_OUT} />
          <circle r={R_IN} />
        </g>
        {[...popped].map((i) => (
          <path key={i} d={wedge(i, R_IN - 4, R_OUT + 6)} fill={SPOTS[i].hex} stroke="var(--ink)" strokeWidth={px(size < 90 ? 1.8 : 2.6)} strokeLinejoin="round" pointerEvents="none" />
        ))}
        {divide && (() => {
          const [x0, y0] = ptHue(150, R_OUT + 14), [x1, y1] = ptHue(330, R_OUT + 14);
          return <line x1={f(x0)} y1={f(y0)} x2={f(x1)} y2={f(y1)} stroke="var(--ink)" strokeWidth={px(2.2)} strokeDasharray={`${px(6)} ${px(5)}`} strokeLinecap="round" />;
        })()}
        {link && joinAt.length > 1 && (
          <path
            d={joinAt.map(([x, y], k) => `${k ? 'L' : 'M'}${f(x)} ${f(y)}`).join('') + (link === 'loop' && joinAt.length > 2 ? 'Z' : '')}
            fill="none"
            stroke="var(--ink)"
            strokeWidth={px(size < 90 ? 1.6 : 2.4)}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
        {needle != null && (() => {
          const [x0, y0] = ptHue(needle, R_IN * 0.72), [x1, y1] = ptHue(needle, R_IN - 2);
          return <line x1={f(x0)} y1={f(y0)} x2={f(x1)} y2={f(y1)} stroke="var(--ink)" strokeWidth={px(2.6)} strokeLinecap="round" />;
        })()}
        {dots.map((d, k) => {
          const [x, y] = ptHue(d.hue), r = d.you ? dotR * 1.35 : dotR;
          return isHex(d.hex) ? (
            <circle key={k} cx={f(x)} cy={f(y)} r={r} fill={d.hex} stroke="var(--ink)" strokeWidth={px(d.you ? 2.4 : 1.8)} />
          ) : (
            <circle key={k} cx={f(x)} cy={f(y)} r={r} fill="var(--cw-bg, var(--card))" stroke="var(--ink)" strokeWidth={px(1.6)} strokeDasharray={`${px(3)} ${px(3)}`} />
          );
        })}
        {!dots.length && link && pop.map((i) => {
          const [x, y] = ptHue(i * 30);
          return <circle key={i} cx={f(x)} cy={f(y)} r={dotR * 0.55} fill="var(--card)" stroke="var(--ink)" strokeWidth={px(1.8)} />;
        })}
        {labels && SPOTS.map((s, i) => {
          if (s.kind === 'tertiary') return null;
          const [x, y] = ptHue(i * 30, R_OUT + 13);
          const anchor = x > 8 ? 'start' : x < -8 ? 'end' : 'middle';
          return (
            <text key={s.key} x={f(x)} y={f(y + (Math.abs(x) < 8 ? (y < 0 ? -6 : 8) : 0))} textAnchor={anchor} dominantBaseline="middle" className="cw-wlabel" style={{ fontSize: px(15) }}>
              {s.name}
            </text>
          );
        })}
      </svg>
      {children && <div className="cw-wheel-mid">{children}</div>}
    </div>
  );
}

/** A little ball in this color, lit from the top left: its highlight color where the light hits and its
 *  shadow color on the far side. Shows how a highlight and a shadow are used together. */
export function ShadeBall({ hex, shadow, light, size = 64, face = true }: { hex: string; shadow?: string | null; light?: string | null; size?: number; face?: boolean }) {
  const id = 'sb' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const sw = (2.6 * 100) / size + 1; // about 2.5–3px of ink at any size
  const dark = hexToLab(hex)[0] < 52, fc = dark ? '#fffbf3' : '#2f2734';
  return (
    <svg className="flw" width={size} height={size} viewBox="-50 -50 100 100" aria-hidden>
      <defs>
        <clipPath id={id}><circle r="38" cy="-3" /></clipPath>
      </defs>
      <ellipse cx="2" cy="42" rx="27" ry="5" fill="var(--ink)" opacity=".14" />
      <g clipPath={`url(#${id})`}>
        <circle r="38" cy="-3" fill={isHex(shadow) ? shadow : hex} />
        <circle cx="-9" cy="-13" r="37" fill={hex} />
        {isHex(light) && <ellipse cx="-16" cy="-22" rx="11" ry="6.5" transform="rotate(-38 -16 -22)" fill={light} />}
      </g>
      <circle r="38" cy="-3" fill="none" stroke="var(--ink)" strokeWidth={sw} />
      {face && (
        <g transform="translate(-4 2)">
          <ellipse cx="-9" cy="-2" rx="3" ry="3.7" fill={fc} />
          <ellipse cx="9" cy="-2" rx="3" ry="3.7" fill={fc} />
          <path d="M-4 4.5 Q0 8.5 4 4.5" fill="none" stroke={fc} strokeWidth="2.4" strokeLinecap="round" />
          <ellipse cx="-16" cy="5" rx="4.5" ry="2.7" fill="#ff7f9f" opacity=".5" />
          <ellipse cx="16" cy="5" rx="4.5" ry="2.7" fill="#ff7f9f" opacity=".5" />
        </g>
      )}
    </svg>
  );
}

/** The four-point sparkle from the app icon. */
export function Sparkle({ size = 18, color = 'var(--butter)' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="-12 -12 24 24" aria-hidden className="inline-block shrink-0">
      <path d="M0 -10l2.6 7.4L10 0l-7.4 2.6L0 10l-2.6-7.4L-10 0l7.4-2.6z" fill={color} stroke="var(--ink)" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

const RULE: [number, string, string][] = [[6, '60%', 'main'], [3, '30%', 'support'], [1, '10%', 'accent']];

/** The 60-30-10 rule as a bar: the main color, the support and the accent at their shares of a page.
 *  names (marker codes) label them underneath; extras are the palette's other colors, for shading. */
export function RuleBar({ colors, names, extras }: { colors: string[]; names?: (string | null)[]; extras?: string[] }) {
  const parts = RULE.slice(0, colors.length);
  return (
    <div className="grid gap-1.5">
      <div className="cw-6030" role="img" aria-label={parts.map(([, pct, role], i) => `${pct} ${role}${names?.[i] ? ' ' + names[i] : ''}`).join(', ')}>
        {parts.map(([share, pct, role], i) => (
          <i key={role} style={{ flex: share, background: colors[i] }}>{share > 1 && <span>{pct}{i === 0 ? ' main' : ''}</span>}</i>
        ))}
      </div>
      {names ? (
        <ul className="cw-rule-key">
          {parts.map(([, pct, role], i) => (
            <li key={role}><i style={{ background: colors[i] }} /><span><b>{names[i] ?? colors[i]}</b> {pct} {role}</span></li>
          ))}
          {!!extras?.length && (
            <li><span className="cw-dots">{extras.map((c, i) => <i key={i} style={{ background: c }} />)}</span><span className="sub">for shading</span></li>
          )}
        </ul>
      ) : (
        <p className="sub text-xs">60% main, 30% support, 10% accent.</p>
      )}
    </div>
  );
}
