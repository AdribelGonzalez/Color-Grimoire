'use client';
// The tag box used everywhere (colors, palettes, inspiration, pages). It knows every tag already in use,
// suggests them while typing, and catches near-duplicates ("cosy" when "cozy" exists) before they're created.
import { useEffect, useMemo, useState } from 'react';
import { knownTags, rememberTag } from '@/lib/tags';
import { cleanTag, matchTags, sameTag, tagKey } from '@/lib/tagMatch';

export function TagInput({ value, onChange, suggestions = [] }: { value: string[]; onChange: (v: string[]) => void; suggestions?: string[] }) {
  const [text, setText] = useState('');
  const [ask, setAsk] = useState<{ typed: string; like: string[] } | null>(null);
  const [known, setKnown] = useState<[string, number][]>([]);
  useEffect(() => {
    let live = true;
    knownTags().then((k) => live && setKnown(k));
    return () => { live = false; };
  }, []);

  // tags I already use (most used first), then the starter ideas this box offers
  const pool = useMemo(() => {
    const seen = new Set<string>();
    const out: [string, number][] = [];
    for (const [t, n] of [...known, ...suggestions.map((s) => [s, 0] as [string, number])]) {
      const k = tagKey(t);
      if (k && !seen.has(k)) { seen.add(k); out.push([cleanTag(t), n]); }
    }
    return out;
  }, [known, suggestions]);

  const keys = new Set(value.map(tagKey));
  const has = (t: string) => keys.has(tagKey(t));
  const free = pool.filter(([t]) => !has(t));

  const put = (t: string) => {
    const c = cleanTag(t);
    if (c && !has(c)) { onChange([...value, c]); rememberTag(c); }
    setText('');
    setAsk(null);
  };
  const commit = (raw: string) => {
    const c = cleanTag(raw);
    if (!c) return;
    if (has(c)) { setText(''); return; }
    const same = pool.find(([t]) => tagKey(t) === tagKey(c));
    if (same) return put(same[0]); // "Cozy " → the existing "cozy"
    const like = free.filter(([t]) => sameTag(t, c)).map(([t]) => t).slice(0, 3);
    if (like.length) setAsk({ typed: c, like }); // "cosy" → ask before making a second spelling
    else put(c);
  };

  const matches = text.trim() && !ask ? matchTags(text, free) : [];
  const keep = (e: React.MouseEvent) => e.preventDefault(); // tapping a suggestion shouldn't blur-commit the typed text first

  return (
    <div className="grid gap-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((t) => (
            <button key={t} type="button" className="filter" aria-pressed="true" onClick={() => onChange(value.filter((x) => x !== t))}>{t} ✕</button>
          ))}
        </div>
      )}
      <input
        className="input"
        value={text}
        placeholder="Add a tag and press Enter"
        autoCapitalize="none"
        autoCorrect="off"
        onChange={(e) => { setText(e.target.value); setAsk(null); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(text); }
        }}
        onBlur={() => text.trim() && !ask && commit(text)}
      />
      {ask ? (
        <div className="grid gap-1.5 rounded-xl p-2.5" style={{ border: '2px dashed var(--ink)' }} role="alert">
          <p className="text-sm">You already use {ask.like.map((t, i) => <span key={t}>{i ? ' or ' : ''}<b>#{t}</b></span>)}. Same tag?</p>
          <div className="flex flex-wrap gap-1.5">
            {ask.like.map((t) => (
              <button key={t} type="button" className="filter" aria-pressed="true" onMouseDown={keep} onClick={() => put(t)}>Use #{t}</button>
            ))}
            <button type="button" className="filter" onMouseDown={keep} onClick={() => put(ask.typed)}>No, add “{ask.typed}”</button>
          </div>
        </div>
      ) : matches.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="sub text-xs">Already used:</span>
          {matches.map((s) => (
            <button key={s} type="button" className="filter" onMouseDown={keep} onClick={() => put(s)}>+ {s}</button>
          ))}
        </div>
      ) : (
        !text.trim() && free.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {free.slice(0, 14).map(([s]) => (
              <button key={s} type="button" className="filter" onMouseDown={keep} onClick={() => put(s)}>+ {s}</button>
            ))}
          </div>
        )
      )}
    </div>
  );
}
