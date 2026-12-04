'use client';
// Visual color editor: saturation/value square + hue strip + hex input + brightness/saturation sliders.
import { useEffect, useRef, useState } from 'react';
import { hexToRgb, hsvToRgb, normalizeHex, rgbToHex, rgbToHsv, isHex } from '@/lib/color';
import { Flower } from './Flower';

export function ColorEditor({ value, onChange, compareTo, rgb }: { value: string | null; onChange: (hex: string) => void; compareTo?: string | null; rgb?: boolean }) {
  const start = isHex(value) ? value : '#cdbcff';
  const [hsv, setHsv] = useState(() => rgbToHsv(hexToRgb(start)));
  const [text, setText] = useState(start);
  const last = useRef(start);

  useEffect(() => {
    if (isHex(value) && value !== last.current) {
      last.current = value;
      setHsv(rgbToHsv(hexToRgb(value)));
      setText(value);
    }
  }, [value]);

  const emit = (h: number, s: number, v: number) => {
    setHsv([h, s, v]);
    const hex = rgbToHex(hsvToRgb(h, s, v));
    last.current = hex;
    setText(hex);
    onChange(hex);
  };
  const [h, s, v] = hsv;
  const hex = rgbToHex(hsvToRgb(h, s, v));
  const cur = hexToRgb(hex);
  const setChannel = (k: number, val: number) => {
    const next = [...cur];
    next[k] = val;
    const nh = rgbToHex(next);
    last.current = nh;
    setHsv(rgbToHsv(hexToRgb(nh)));
    setText(nh);
    onChange(nh);
  };

  const drag = (el: HTMLElement, e: React.PointerEvent, fn: (x: number, y: number) => void) => {
    el.setPointerCapture(e.pointerId);
    const go = (ev: PointerEvent | React.PointerEvent) => {
      const r = el.getBoundingClientRect();
      fn(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)));
    };
    go(e);
    const move = (ev: PointerEvent) => go(ev);
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  return (
    <div className="grid gap-3" style={{ userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}>
      <div className="flex items-center gap-4">
        <Flower hex={hex} size={84} face split={compareTo && compareTo !== hex ? compareTo : undefined} />
        <div className="grid gap-1 text-sm">
          <label className="label">
            <span>Hex</span>
            <input
              className="input"
              style={{ fontFamily: 'var(--font-display)', fontSize: '1.3rem', maxWidth: 150 }}
              value={text}
              spellCheck={false}
              autoCapitalize="off"
              onChange={(e) => {
                setText(e.target.value);
                const n = normalizeHex(e.target.value);
                if (n) {
                  last.current = n;
                  setHsv(rgbToHsv(hexToRgb(n)));
                  onChange(n);
                }
              }}
            />
          </label>
        </div>
      </div>

      <div
        className="relative h-44 w-full touch-none rounded-2xl"
        style={{
          border: '3px solid var(--ink)',
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${rgbToHex(hsvToRgb(h, 1, 1))})`,
        }}
        onPointerDown={(e) => drag(e.currentTarget, e, (x, y) => emit(h, x, 1 - y))}
        aria-label="Saturation and brightness"
      >
        <span
          className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%`, border: '3px solid #fff', boxShadow: '0 0 0 2px #2f2734', background: hex }}
        />
      </div>

      <div
        className="relative h-8 w-full touch-none rounded-full"
        style={{ border: '3px solid var(--ink)', background: 'linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)' }}
        onPointerDown={(e) => drag(e.currentTarget, e, (x) => emit(Math.min(359.9, x * 360), s, v))}
        aria-label="Hue"
      >
        <span
          className="pointer-events-none absolute top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{ left: `${(h / 360) * 100}%`, border: '3px solid #fff', boxShadow: '0 0 0 2px #2f2734', background: rgbToHex(hsvToRgb(h, 1, 1)) }}
        />
      </div>

      <label className="label">
        <span>Brightness {Math.round(v * 100)}%</span>
        <input type="range" min={0} max={100} value={Math.round(v * 100)} onChange={(e) => emit(h, s, +e.target.value / 100)} />
      </label>
      <label className="label">
        <span>Saturation {Math.round(s * 100)}%</span>
        <input type="range" min={0} max={100} value={Math.round(s * 100)} onChange={(e) => emit(h, +e.target.value / 100, v)} />
      </label>
      {rgb &&
        (['Red', 'Green', 'Blue'] as const).map((name, k) => (
          <label key={name} className="label">
            <span>{name} {cur[k]}</span>
            <input type="range" min={0} max={255} value={cur[k]} style={{ accentColor: ['#e0465a', '#3fae6a', '#4a7fe0'][k] }} onChange={(e) => setChannel(k, +e.target.value)} />
          </label>
        ))}
    </div>
  );
}
