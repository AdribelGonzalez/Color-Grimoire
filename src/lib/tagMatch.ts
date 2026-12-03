// Spotting the "same tag, different spelling" case: "Cozy", "cozy ", "cosy", "night-sky", "night sky",
// "acuarela" / "acuarelá", "pastel" / "pastels". Pure functions, no data loading.

/** How a tag is stored: trimmed, single spaces, lower case. */
export const cleanTag = (t: string) => t.trim().replace(/\s+/g, ' ').toLowerCase();

/** The comparison key: no accents, no spaces or punctuation. Two tags with the same key are the same tag. */
export const tagKey = (t: string) =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Edit distance where swapping two neighbouring letters counts as one typo. Stops early above `max`. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      best = Math.min(best, v);
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Are two tags probably the same word? Same key, or a small typo / plural apart.
 * Short words must match exactly ("fur" is not "fir"); longer ones allow one typo, 8+ letters allow two.
 */
export function sameTag(a: string, b: string): boolean {
  const x = tagKey(a), y = tagKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const short = Math.min(x.length, y.length);
  if (short < 4) return false;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  if (l === s + 's' || l === s + 'es') return true;
  return distance(x, y, short >= 8 ? 2 : 1) <= (short >= 8 ? 2 : 1);
}

/** Existing tags that look like `text`, best first: same tag, starts with it, contains it, near-spelling. */
export function matchTags(text: string, known: [string, number][], limit = 6): string[] {
  const k = tagKey(text);
  if (!k) return [];
  const scored: [string, number, number][] = [];
  for (const [t, n] of known) {
    const tk = tagKey(t);
    const rank = tk === k ? 0 : tk.startsWith(k) ? 1 : tk.includes(k) ? 2 : sameTag(t, text) ? 3 : -1;
    if (rank >= 0) scored.push([t, rank, n]);
  }
  return scored.sort((a, b) => a[1] - b[1] || b[2] - a[2] || a[0].localeCompare(b[0])).slice(0, limit).map((s) => s[0]);
}

/** Groups of existing tags that look like duplicates of each other, each group most used first. */
export function duplicateGroups(counts: [string, number][]): [string, number][][] {
  const parent = counts.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < counts.length; i++)
    for (let j = i + 1; j < counts.length; j++)
      if (sameTag(counts[i][0], counts[j][0])) parent[find(j)] = find(i);
  const groups = new Map<number, [string, number][]>();
  counts.forEach((c, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), c]));
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => g.sort((a, b) => b[1] - a[1] || a[0].length - b[0].length));
}
