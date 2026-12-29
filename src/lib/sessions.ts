'use client';
// Coloring sessions: a companion board to keep open while coloring. It holds the page palette, inspiration
// photos, palette cards, blend cards, pattern cards and tutorials for one session, all in one place. A session only
// points at those things (nothing is copied), so editing a palette, blend or pattern shows up here too.
// Saved with my account (update 024). Until that update is run, sessions are kept on this device and move
// into the account the first time the app sees the table.
import { currentUserId, supabase } from './supabase';
import { cleanBox, type Box } from './sessionBoard';
import type { Mode } from './templates/draw';

/** tsteps / tsheet: the two sides of a tutorial, its color steps (a picture, to follow on screen) and its
 *  worksheet (the practice drawing and swatches, as on the printed card). A session can hold either or both. */
export type SKind = 'page' | 'insp' | 'palette' | 'blend' | 'pattern' | 'tsteps' | 'tsheet';
/** at: where I put it on the board (none = it finds a spot by itself; see sessionBoard) */
export interface SItem { t: SKind; id: string; at?: Box }
export interface SPrefs {
  /** how the cards show: filled + codes (default), black & white + codes, or filled */
  mode?: Mode;
  /** the sets I'm coloring with (set ids; markers, acrylics, pens… together), or none = the colors as they were
   *  planned. Cards switch every color those sets don't have to my closest one in them, and the look-up bar
   *  only suggests from them. */
  sets?: string[];
  /** the paper I'm coloring on (a Paper lab preset or paper id), or none = colors as on the chart */
  paper?: string | null;
  /** where my notes sit on the board */
  notesAt?: Box;
  /** before sessions took several sets: the one set */
  set?: string | null;
}
export interface ColoringSession {
  id: string;
  name: string;
  project_id: string | null;
  items: SItem[];
  prefs: SPrefs;
  notes: string | null;
  opened_at: string | null;
  created_at: string;
  updated_at: string;
}
export type SessionPatch = Partial<Pick<ColoringSession, 'name' | 'project_id' | 'items' | 'prefs' | 'notes' | 'opened_at'>>;

export const KINDS: SKind[] = ['page', 'insp', 'palette', 'blend', 'pattern', 'tsteps', 'tsheet'];
const COLS = 'id, name, project_id, items, prefs, notes, opened_at, created_at, updated_at';
const LS = 'cg-sessions';

/** True when the error means update 024 hasn't been run yet (no coloring_sessions table). */
const noTable = (msg: string) => /coloring_sessions|schema cache|does not exist|PGRST20/i.test(msg);
export const SESSIONS_UPDATE = '024_coloring_sessions.sql';

/** Accept only what this version understands, so an odd saved value can't break the page. */
function clean(r: Partial<ColoringSession> & { id: string }): ColoringSession {
  const items = (Array.isArray(r.items) ? r.items : [])
    .filter((x): x is SItem => !!x && KINDS.includes((x as SItem).t) && typeof (x as SItem).id === 'string')
    .filter((x, i, a) => a.findIndex((y) => y.t === x.t && y.id === x.id) === i)
    .map((x) => { const at = cleanBox(x.at); return { t: x.t, id: x.id, ...(at ? { at } : {}) }; });
  const p = (r.prefs && typeof r.prefs === 'object' ? r.prefs : {}) as SPrefs;
  const notesAt = cleanBox(p.notesAt);
  return {
    id: r.id,
    name: String(r.name ?? '').trim() || 'Coloring session',
    project_id: r.project_id ?? null,
    items,
    prefs: {
      mode: p.mode === 'bw' || p.mode === 'fill' ? p.mode : 'both',
      sets: Array.isArray(p.sets) ? [...new Set(p.sets.filter((x): x is string => typeof x === 'string' && !!x))] : typeof p.set === 'string' && p.set ? [p.set] : [],
      paper: typeof p.paper === 'string' && p.paper ? p.paper : null,
      ...(notesAt ? { notesAt } : {}),
    },
    notes: r.notes ?? null,
    opened_at: r.opened_at ?? null,
    created_at: r.created_at ?? new Date().toISOString(),
    updated_at: r.updated_at ?? new Date().toISOString(),
  };
}

// ------------------------------------------------------------------ on this device (before update 024)
function readLocal(): ColoringSession[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LS) ?? '[]');
    return (Array.isArray(raw) ? raw : []).filter((s) => s && typeof s.id === 'string').map(clean);
  } catch { return []; }
}
function writeLocal(list: ColoringSession[]) {
  try { localStorage.setItem(LS, JSON.stringify(list)); } catch {}
}
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`);
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** Sessions kept on this device go into my account once the table is there (then leave the device). */
async function moveLocalUp() {
  const local = readLocal();
  if (!local.length) return;
  const user_id = await currentUserId();
  const rows = local.map((s) => ({
    ...(isUuid(s.id) ? { id: s.id } : {}), user_id, name: s.name, project_id: s.project_id, items: s.items, prefs: s.prefs,
    notes: s.notes, opened_at: s.opened_at, created_at: s.created_at,
  }));
  const { error } = await supabase().from('coloring_sessions').upsert(rows);
  if (!error) writeLocal([]);
}

// ------------------------------------------------------------------ reading and saving
const sortNew = (a: ColoringSession, b: ColoringSession) => last(b) - last(a);
export const last = (s: ColoringSession) => Math.max(Date.parse(s.opened_at ?? '') || 0, Date.parse(s.updated_at) || 0);

/** My sessions, most recently used first. local = they're kept on this device (update 024 not run yet). */
export async function loadSessions(): Promise<{ list: ColoringSession[]; local: boolean }> {
  const me = await currentUserId();
  const run = () => supabase().from('coloring_sessions').select(COLS).eq('user_id', me).order('updated_at', { ascending: false });
  let { data, error } = await run();
  if (error) {
    if (noTable(error.message)) return { list: readLocal().sort(sortNew), local: true };
    throw new Error(error.message);
  }
  if (readLocal().length) { await moveLocalUp(); ({ data, error } = await run()); if (error) throw new Error(error.message); }
  return { list: ((data ?? []) as ColoringSession[]).map(clean).sort(sortNew), local: false };
}

export async function loadSession(id: string): Promise<{ s: ColoringSession | null; local: boolean }> {
  const { data, error } = await supabase().from('coloring_sessions').select(COLS).eq('id', id).maybeSingle();
  if (error) {
    if (noTable(error.message)) return { s: readLocal().find((x) => x.id === id) ?? null, local: true };
    throw new Error(error.message);
  }
  if (!data) {
    // a session made on this device just before the update was run: move it up, then read it again
    const here = readLocal().find((x) => x.id === id);
    if (here) { await moveLocalUp(); return loadSession(id); }
    return { s: null, local: false };
  }
  return { s: clean(data as ColoringSession), local: false };
}

export async function createSession(fields: SessionPatch & { name: string }): Promise<string> {
  const row = { name: fields.name.trim() || 'Coloring session', project_id: fields.project_id ?? null, items: fields.items ?? [], prefs: fields.prefs ?? { mode: 'both' }, notes: fields.notes ?? null, opened_at: new Date().toISOString() };
  const { data, error } = await supabase().from('coloring_sessions').insert({ user_id: await currentUserId(), ...row }).select('id').single();
  if (!error) return (data as { id: string }).id;
  if (!noTable(error.message)) throw new Error(error.message);
  const now = new Date().toISOString();
  const s = clean({ id: newId(), ...row, created_at: now, updated_at: now });
  writeLocal([s, ...readLocal()]);
  return s.id;
}

export async function updateSession(id: string, patch: SessionPatch, local: boolean) {
  if (local) {
    writeLocal(readLocal().map((s) => (s.id === id ? clean({ ...s, ...patch, updated_at: new Date().toISOString() }) : s)));
    return;
  }
  const { error } = await supabase().from('coloring_sessions').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteSession(id: string, local: boolean) {
  if (local) { writeLocal(readLocal().filter((s) => s.id !== id)); return; }
  const { error } = await supabase().from('coloring_sessions').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** What a new session for a page starts with: the page, its inspiration photos, its palette and the
 *  blends saved from that palette. */
export async function itemsForPage(projectId: string): Promise<{ name: string; items: SItem[] }> {
  const sb = supabase();
  const me = await currentUserId();
  const [proj, insp] = await Promise.all([
    sb.from('projects').select('id, title, palette_id').eq('id', projectId).maybeSingle(),
    sb.from('inspirations').select('id').eq('project_id', projectId).order('created_at', { ascending: false }),
  ]);
  if (proj.error) throw new Error(proj.error.message);
  const p = proj.data as { id: string; title: string; palette_id: string | null } | null;
  if (!p) throw new Error('That page is gone');
  const items: SItem[] = [{ t: 'page', id: p.id }];
  for (const r of (insp.data ?? []) as { id: string }[]) items.push({ t: 'insp', id: r.id });
  if (p.palette_id) {
    items.push({ t: 'palette', id: p.palette_id });
    const { data } = await sb.from('blends').select('id').eq('user_id', me).eq('palette_id', p.palette_id);
    for (const r of (data ?? []) as { id: string }[]) items.push({ t: 'blend', id: r.id });
  }
  return { name: p.title, items };
}

/** The session for a page: the latest one that's for it, or a new one filled in from the page. */
export async function sessionForPage(projectId: string): Promise<string> {
  const { list } = await loadSessions();
  const have = list.find((s) => s.project_id === projectId);
  if (have) return have.id;
  const { name, items } = await itemsForPage(projectId);
  return createSession({ name, project_id: projectId, items });
}

export const KIND_LABEL: Record<SKind, [string, string]> = {
  page: ['page palette', 'page palettes'],
  insp: ['inspiration photo', 'inspiration photos'],
  palette: ['palette card', 'palette cards'],
  blend: ['blend card', 'blend cards'],
  pattern: ['pattern card', 'pattern cards'],
  tsteps: ['tutorial', 'tutorials'],
  tsheet: ['tutorial worksheet', 'tutorial worksheets'],
};
/** "1 page palette · 3 photos · 2 blend cards" */
export function countsOf(items: SItem[]): string {
  const short: Record<SKind, [string, string]> = { page: ['page', 'pages'], insp: ['photo', 'photos'], palette: ['palette', 'palettes'], blend: ['blend', 'blends'], pattern: ['pattern', 'patterns'], tsteps: ['tutorial', 'tutorials'], tsheet: ['worksheet', 'worksheets'] };
  return KINDS.map((k) => {
    const n = items.filter((x) => x.t === k).length;
    return n ? `${n} ${short[k][n === 1 ? 0 : 1]}` : '';
  }).filter(Boolean).join(' · ') || 'Nothing in it yet';
}
