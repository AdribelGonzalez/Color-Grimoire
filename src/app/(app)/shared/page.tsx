'use client';
// Everything friends shared (palettes, patterns, blends) in one place, with Import to copy it into mine.
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { Check, Download, Users } from 'lucide-react';
import { copyPalette, PALETTE_COLS, sortColors, withLiveHexes, type Palette } from '@/lib/palettes';
import { copyPattern, loadFriendPatterns, photoUrl, type Pattern } from '@/lib/library/patterns';
import { copyBlend, loadFriendBlends, type Blend } from '@/lib/library/blends';
import { gradCss } from '@/lib/library/markers';
import { patternSwatch } from '@/lib/templates/draw';
import { loadSharedWithMe, type FromFriend } from '@/lib/sharing';
import { tagKey } from '@/lib/tagMatch';
import { FromTag } from '@/components/Share';
import { Flower } from '@/components/Flower';
import { Spots } from '@/components/library/common';
import { ErrorNote, Loading, PageHead, useAsync, useToast } from '@/components/ui';

type Kind = 'palette' | 'pattern' | 'blend';
type Item =
  | { kind: 'palette'; key: string; name: string; who: string; whoId: string; tags: string[]; at: string; it: FromFriend<Palette> }
  | { kind: 'pattern'; key: string; name: string; who: string; whoId: string; tags: string[]; at: string; it: FromFriend<Pattern> }
  | { kind: 'blend'; key: string; name: string; who: string; whoId: string; tags: string[]; at: string; it: FromFriend<Blend> };

const KINDS: [Kind, string][] = [['palette', 'Palettes'], ['pattern', 'Patterns'], ['blend', 'Blends']];

async function loadAll(): Promise<Item[]> {
  const [pals, pats, blends] = await Promise.all([
    loadSharedWithMe<Palette>('palettes', PALETTE_COLS + ', updated_at', 'updated_at')
      .then((xs) => withLiveHexes(xs.map((p) => ({ ...sortColors(p), user_id: p.user_id, owner_name: p.owner_name }))))
      .catch(() => [] as FromFriend<Palette>[]),
    loadFriendPatterns().catch(() => [] as FromFriend<Pattern>[]),
    loadFriendBlends().catch(() => [] as FromFriend<Blend>[]),
  ]);
  const base = (x: { id: string; name: string; user_id: string; owner_name: string }) => ({ name: x.name, who: x.owner_name, whoId: x.user_id });
  const items: Item[] = [
    ...pals.map((it) => ({ kind: 'palette' as const, key: 'pl' + it.id, ...base(it), tags: it.tags ?? [], at: (it as { updated_at?: string }).updated_at ?? it.created_at, it })),
    ...pats.map((it) => ({ kind: 'pattern' as const, key: 'pt' + it.id, ...base(it), tags: it.tags, at: it.updated_at, it })),
    ...blends.map((it) => ({ kind: 'blend' as const, key: 'bl' + it.id, ...base(it), tags: it.tags ?? [], at: it.updated_at, it })),
  ];
  return items.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
}

export default function SharedPage() {
  const toast = useToast();
  const all = useAsync(loadAll);
  const [kind, setKind] = useState<Kind | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [, setV] = useState(0);
  const bump = useCallback(() => setV((v) => v + 1), []);

  const list = all.data ?? [];
  const friends = useMemo(() => [...new Map(list.map((i) => [i.whoId, i.who])).entries()], [list]);
  const byKindWho = list.filter((i) => (!kind || i.kind === kind) && (!who || i.whoId === who));
  const tagList = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of byKindWho) for (const t of i.tags) if (!m.has(tagKey(t))) m.set(tagKey(t), t);
    return [...m.values()].sort((a, b) => a.localeCompare(b));
  }, [byKindWho]);
  const shown = byKindWho.filter((i) => tags.every((t) => i.tags.some((x) => tagKey(x) === tagKey(t))));

  async function importIt(i: Item) {
    setBusy(i.key);
    try {
      if (i.kind === 'palette') await copyPalette(i.it, i.who);
      else if (i.kind === 'pattern') await copyPattern(i.it);
      else await copyBlend(i.it);
      setDone((d) => new Set(d).add(i.key));
      toast(`Imported ${i.name}`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not import'); }
    finally { setBusy(null); }
  }

  return (
    <>
      <PageHead eyebrow="Friends" title="Shared" />
      <main className="wrap">
        {all.loading && !all.data && <Loading what="shared things" />}
        {all.error && <ErrorNote error={all.error} />}
        {all.data && !list.length && (
          <section className="card empty"><Users size={36} /><p>Nothing shared yet</p></section>
        )}
        {list.length > 0 && (
          <>
            <div className="scroll-x">
              <button className="filter" aria-pressed={!kind} onClick={() => { setKind(null); setTags([]); }}>All · {list.filter((i) => !who || i.whoId === who).length}</button>
              {KINDS.map(([k, l]) => {
                const n = list.filter((i) => i.kind === k && (!who || i.whoId === who)).length;
                return n ? <button key={k} className="filter" aria-pressed={kind === k} onClick={() => { setKind(kind === k ? null : k); setTags([]); }}>{l} · {n}</button> : null;
              })}
            </div>
            {friends.length > 1 && (
              <div className="scroll-x">
                <button className="filter" aria-pressed={!who} onClick={() => setWho(null)}>Everyone</button>
                {friends.map(([id, name]) => <button key={id} className="filter" aria-pressed={who === id} onClick={() => setWho(who === id ? null : id)}>{name}</button>)}
              </div>
            )}
            {tagList.length > 0 && (
              <div className="scroll-x">
                {tagList.map((t) => {
                  const on = tags.some((x) => tagKey(x) === tagKey(t));
                  return <button key={t} className="filter" aria-pressed={on} onClick={() => setTags(on ? tags.filter((x) => tagKey(x) !== tagKey(t)) : [...tags, t])}>#{t}</button>;
                })}
              </div>
            )}
            {!shown.length ? <p className="sub">Nothing matches.</p> : (
              <div className="lb-grid">
                {shown.map((i) => (
                  <div key={i.key} className="lb-tile">
                    <Preview i={i} bump={bump} />
                    <b>{i.name}</b>
                    <small>{KINDS.find((k) => k[0] === i.kind)?.[1].slice(0, -1)}{i.tags.length ? ' · ' + i.tags.map((t) => '#' + t).join(' ') : ''}</small>
                    <div className="tp-opts">
                      <FromTag name={i.who} />
                      {done.has(i.key)
                        ? <button className="btn small" disabled><Check size={14} /> Imported</button>
                        : <button className="btn primary small" disabled={busy === i.key} onClick={() => importIt(i)}><Download size={14} /> {busy === i.key ? 'Importing…' : 'Import'}</button>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </>
  );
}

function Preview({ i, bump }: { i: Item; bump: () => void }) {
  if (i.kind === 'palette') return (
    <Link href={`/palettes/${i.it.id}`} className="flex flex-wrap gap-0.5 no-underline" aria-label={`Open ${i.name}`}>
      {i.it.palette_colors.map((c) => <Flower key={c.id} hex={c.hex} size={28} tilt={c.id} />)}
    </Link>
  );
  if (i.kind === 'pattern') {
    const p = i.it;
    return <div className="lb-thumb" dangerouslySetInnerHTML={{ __html: `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">${patternSwatch(p.spec, photoUrl(p.image_path, bump), 0.5, 0.5, 119, 119, 9, false, true)}</svg>` }} />;
  }
  return <><div className="lb-grad" style={{ background: gradCss(i.it.colors) }} /><Spots cols={i.it.colors} /></>;
}
