// The signature outlined five-petal flower swatch (from the prototype), with an optional face.
import { hexToLab, isHex } from '@/lib/color';

const FR = 46;
const { path: PETALS, notch: NOTCH } = (() => {
  const petals = 5, half = Math.PI / petals, d = FR * 0.47, pr = FR - d;
  const t = d * Math.cos(half) + Math.sqrt(pr * pr - (d * Math.sin(half)) ** 2);
  let p = '';
  for (let k = 0; k < petals; k++) {
    const a0 = -Math.PI / 2 + k * 2 * half;
    const A = [t * Math.cos(a0 - half), t * Math.sin(a0 - half)];
    const B = [t * Math.cos(a0 + half), t * Math.sin(a0 + half)];
    if (!k) p += `M${A[0].toFixed(2)} ${A[1].toFixed(2)}`;
    p += `A${pr.toFixed(2)} ${pr.toFixed(2)} 0 0 1 ${B[0].toFixed(2)} ${B[1].toFixed(2)}`;
  }
  return { path: p + 'Z', notch: t };
})();

const tiltFor = (s: string) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return (Math.abs(h) % 25) - 12;
};

export function Flower({
  hex,
  size = 46,
  stroke = 3,
  face = false,
  split,
  tilt,
  title,
}: {
  hex: string | null | undefined;
  size?: number;
  stroke?: number;
  face?: boolean;
  split?: string | null;
  tilt?: string;
  title?: string;
}) {
  const fill = isHex(hex) ? hex : null;
  const rot = tilt ? tiltFor(tilt) : 0;
  const dark = fill ? hexToLab(fill)[0] < 52 : false;
  const fc = dark ? '#fffbf3' : '#2f2734';
  const clipId = split ? `rh-${(fill ?? 'x').slice(1)}-${split.slice(1)}` : undefined;
  return (
    <svg className="flw" width={size} height={size} viewBox="-52 -52 104 104" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      {clipId && (
        <defs>
          <clipPath id={clipId}><rect x="0" y="-60" width="60" height="120" /></clipPath>
        </defs>
      )}
      <g transform={rot ? `rotate(${rot})` : undefined}>
        {fill ? (
          <path d={PETALS} fill={fill} />
        ) : (
          <path d={PETALS} fill="var(--lav-soft)" />
        )}
        {split && isHex(split) && <path d={PETALS} fill={split} clipPath={`url(#${clipId})`} />}
        {split && (
          <path d={`M0 ${-FR + 3}V${(NOTCH - 2).toFixed(1)}`} stroke="var(--ink)" strokeWidth={stroke} strokeDasharray="4 5" strokeLinecap="round" vectorEffect="non-scaling-stroke" opacity={0.55} />
        )}
        <path d={PETALS} className="fl-line" strokeWidth={stroke} vectorEffect="non-scaling-stroke" strokeDasharray={fill ? undefined : '6 6'} />
        {!fill && (
          <text x="0" y="8" textAnchor="middle" fontSize="26" fontWeight="700" fill="var(--ink-soft)">?</text>
        )}
        {face && fill && (
          <g>
            <ellipse cx="-11" cy="-2" rx="3.3" ry="4" fill={fc} />
            <ellipse cx="11" cy="-2" rx="3.3" ry="4" fill={fc} />
            <path d="M-4.5 5 Q0 9.5 4.5 5" fill="none" stroke={fc} strokeWidth="2.6" strokeLinecap="round" />
            <ellipse cx="-19" cy="6" rx="5" ry="3" fill="#ff7f9f" opacity=".5" />
            <ellipse cx="19" cy="6" rx="5" ry="3" fill="#ff7f9f" opacity=".5" />
          </g>
        )}
      </g>
    </svg>
  );
}
