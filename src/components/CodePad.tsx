'use client';
// Keyboard-free marker code entry: tap a prefix (Y, YR, E…), tap digits, pick the flower.
// Plus name search and a paste box. Everything resolves against the stash (chosen sets first).
import { useMemo, useState } from 'react';
import { Check, ClipboardPaste, Delete, Search, X } from 'lucide-react';
import { parseCodes, resolveCode, resolveName, suggest, type CodeHit, type CodeIndex, type CodeMode } from '@/lib/codes';
import { Flower } from './Flower';

export function CodePad({ idx, onAdd, addedKeys }: { idx: CodeIndex; onAdd: (h: CodeHit) => void; addedKeys: Set<string> }) {
  const [mode, setMode] = useState<CodeMode>('auto');
  const [typed, setTyped] = useState('');
  const [showAllPrefixes, setShowAllPrefixes] = useState(false);
  const [name, setName] = useState('');
  const [paste, setPaste] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  const prefixes = useMemo(() => {
    const src = mode === 'old' ? idx.oldPrefixes : mode === 'new' ? idx.prefixes : [...idx.prefixes, ...idx.oldPrefixes.filter((o) => !idx.prefixes.some((p) => p.prefix === o.prefix))];
    return src.map((p) => p.prefix);
  }, [idx, mode]);
  const shownPrefixes = showAllPrefixes ? prefixes : prefixes.slice(0, 14);
  const sugg = useMemo(() => suggest(idx, typed, mode), [idx, typed, mode]);
  const exact = useMemo(() => (/\d/.test(typed) ? resolveCode(idx, typed, mode) : null), [idx, typed, mode]);
  const nameHits = useMemo(() => {
    const n = name.trim().toLowerCase();
    if (n.length < 2) return [];
    const out: { entry: CodeHit['entry'] }[] = [];
    const seen = new Set<string>();
    for (const [nm, list] of idx.byName) {
      if (!nm.includes(n)) continue;
      for (const e of list) { const k = `${e.code}|${e.hex}`; if (!seen.has(k)) { seen.add(k); out.push({ entry: e }); } }
      if (out.length > 30) break;
    }
    return out;
  }, [idx, name]);
  const pasted = useMemo(() => (paste.trim() ? parseCodes(idx, paste, mode) : null), [idx, paste, mode]);

  const add = (h: CodeHit) => {
    onAdd(h);
    setFlash(`${h.entry.code}${h.entry.altCode ? ` (old ${h.entry.altCode})` : ''} ${h.entry.name}`.trim());
    setTimeout(() => setFlash(null), 1200);
    setTyped('');
  };
  const press = (k: string) => {
    const next = (typed + k).toUpperCase();
    setTyped(next);
    // add automatically once the code is complete and nothing longer could still be meant
    const s = suggest(idx, next, mode, 3);
    const hit = resolveCode(idx, next, mode);
    if (hit && s.length === 1 && s[0].code === next.replace(/[^A-Z0-9.]/g, '')) add(hit);
  };

  const key = 'grid min-h-12 place-items-center rounded-2xl font-[family-name:var(--font-display)] text-[1.5rem] font-bold active:translate-y-0.5';
  const keyStyle = { border: '2.5px solid var(--ink)', background: 'var(--field)', boxShadow: '0 3px 0 var(--ink)' };

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="sub text-xs font-semibold">Codes are:</span>
        {(['auto', 'new', 'old'] as const).map((m) => (
          <button key={m} type="button" className="filter" aria-pressed={mode === m} onClick={() => setMode(m)}>
            {m === 'auto' ? 'Auto' : m === 'new' ? 'New (Y06)' : 'Old (Y040)'}
          </button>
        ))}
      </div>

      {/* display */}
      <div className="flex h-[60px] items-center gap-2 overflow-hidden rounded-2xl px-3" style={{ border: '3px solid var(--ink)', background: 'var(--field)' }}>
        <span className="min-w-0 flex-1 truncate font-[family-name:var(--font-display)] text-[2rem] leading-none font-bold tracking-wider">
          {typed || (flash
            ? <span className="text-[1rem] font-semibold tracking-normal" style={{ color: 'var(--lav-deep)' }}>✓ Added {flash}</span>
            : <span className="sub text-[1rem] font-normal tracking-normal">Tap a prefix, then numbers</span>)}
        </span>
        {exact && (
          <button type="button" className="btn small primary shrink-0" onClick={() => add(exact)} title={exact.via === 'old' ? `${typed} is an old code for ${exact.entry.code}` : undefined}>
            <Flower hex={exact.entry.hex} size={22} stroke={2} />
            {exact.via === 'old' ? <>Add → {exact.entry.code} <span className="text-[10px] font-normal">old</span></> : <>Add</>}
          </button>
        )}
        {typed && <button type="button" className="btn small icon" aria-label="Clear" onClick={() => setTyped('')}><X size={16} /></button>}
      </div>

      {/* prefixes */}
      <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-7">
        {shownPrefixes.map((p) => (
          <button key={p} type="button" className={key} style={{ ...keyStyle, background: typed.replace(/[^A-Z]/g, '') === p ? 'var(--lav)' : 'var(--field)', fontSize: p.length > 3 ? '1.05rem' : '1.35rem' }}
            onClick={() => setTyped(p)}>{p}</button>
        ))}
        {prefixes.length > 14 && (
          <button type="button" className={key} style={{ ...keyStyle, fontSize: '1rem' }} onClick={() => setShowAllPrefixes(!showAllPrefixes)}>{showAllPrefixes ? 'Less' : 'More…'}</button>
        )}
      </div>

      {/* digits */}
      <div className="grid max-w-[340px] grid-cols-4 gap-1.5">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0'].map((d) => (
          <button key={d} type="button" className={key} style={keyStyle} onClick={() => press(d)}>{d}</button>
        ))}
        <button type="button" className={key} style={keyStyle} aria-label="Delete" onClick={() => setTyped(typed.slice(0, -1))}><Delete size={22} /></button>
      </div>

      {/* live suggestions: one fixed-height row under the keypad, so the keys never move */}
      <div className="scroll-x min-h-[46px] items-center" aria-live="polite">
        {!typed ? (
          <span className="sub text-xs">Matching markers show up here as you type.</span>
        ) : sugg.length ? sugg.map((s) => {
          const on = addedKeys.has(s.entry.key);
          return (
            <button key={s.via + s.code} type="button" onClick={() => { const h = resolveCode(idx, s.code, s.via); if (h) add(h); }}
              className="flex shrink-0 items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-1"
              style={{ border: '2px solid var(--ink)', background: on ? 'var(--lav-soft)' : 'var(--field)' }}>
              <Flower hex={s.entry.hex} size={26} stroke={2} />
              <span className="text-left leading-tight">
                <b className="block font-[family-name:var(--font-display)] text-[1.05rem]">{s.code}{s.via === 'old' && <span className="sub text-[10px] font-normal"> old</span>}</b>
                <span className="sub block max-w-[9rem] truncate text-[11px]">{s.via === 'old' ? `new ${s.entry.code} · ` : s.entry.altCode ? `old ${s.entry.altCode} · ` : ''}{s.entry.name || s.entry.line}</span>
              </span>
              {on && <Check size={14} />}
            </button>
          );
        }) : <span className="sub text-sm">No code starts with “{typed}” in the chosen sets.</span>}
      </div>

      {/* name search */}
      <label className="relative block">
        <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 opacity-60" />
        <input className="input" style={{ paddingLeft: 36, borderRadius: 999 }} type="search" placeholder="Or search a color name (Goldenrod, Apple Cider…)" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {nameHits.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {nameHits.map(({ entry }) => (
            <button key={entry.key} type="button" onClick={() => { add({ input: entry.name, entry, via: 'name', alternatives: [] }); setName(''); }}
              className="flex items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-1" style={{ border: '2px solid var(--ink)', background: 'var(--field)' }}>
              <Flower hex={entry.hex} size={26} stroke={2} />
              <span className="text-left leading-tight"><b className="block text-sm">{entry.name}</b><span className="sub block text-[11px]">{entry.code} · {entry.line}</span></span>
            </button>
          ))}
        </div>
      )}

      {/* paste */}
      <button type="button" className="btn small justify-self-start" onClick={() => setPasteOpen(!pasteOpen)}><ClipboardPaste size={15} /> Paste a list</button>
      {pasteOpen && (
        <div className="grid gap-2">
          <textarea className="textarea" placeholder={'E44/E160, E46/E220, YR312/E110\nY040 Y070 YR4 YR090\nGoldenrod, Apple Cider'} value={paste} onChange={(e) => setPaste(e.target.value)} />
          {pasted && (
            <>
              <div className="flex flex-wrap gap-1.5">
                {pasted.hits.map((h) => (
                  <span key={h.entry.key} className="flex items-center gap-1 rounded-full py-0.5 pr-2 pl-1 text-sm" style={{ border: '2px solid var(--ink)', background: 'var(--field)' }}>
                    <Flower hex={h.entry.hex} size={22} stroke={2} /><b>{h.entry.code}</b>
                    {h.via !== 'new' && <span className="sub text-[11px]">← {h.input}</span>}
                  </span>
                ))}
              </div>
              {pasted.unknown.length > 0 && <p className="sub text-xs">Not found in the chosen sets: {pasted.unknown.join(', ')}</p>}
              <button type="button" className="btn primary justify-self-start" disabled={!pasted.hits.length}
                onClick={() => { pasted.hits.forEach(onAdd); setPaste(''); setPasteOpen(false); }}>
                Add {pasted.hits.length} marker{pasted.hits.length === 1 ? '' : 's'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
