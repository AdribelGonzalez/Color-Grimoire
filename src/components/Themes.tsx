'use client';
import { useEffect, useState } from 'react';
import { Check, Copy, Moon, Plus, Sun, SunMoon, Trash2, Users } from 'lucide-react';
import { hexToRgb, normalizeHex } from '@/lib/color';
import { supabase } from '@/lib/supabase';
import { applyTheme, currentPref, type ThemePref } from '@/lib/theme';
import {
  activeKey, BUILT_IN, DAY, deleteTheme, draftFrom, HELLO_DANI, loadThemes, NIGHT, onLookChange, paintLook, repaint, ROLES, saveTheme, selectTheme,
  setColor, THEMES_UPDATE_MSG, type Look, type Theme, type Var,
} from '@/lib/themes';
import { ErrorNote, Loading, PencilButton, Sheet, useAsync, useToast } from './ui';

/** More → Theme: plain day / night / the device's, and color themes (built-in, mine, my friend's). */
export function ThemeSection() {
  const toast = useToast();
  const [pref, setPref] = useState<ThemePref>('system');
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => { setPref(currentPref()); setActive(activeKey()); return onLookChange(() => setActive(activeKey())); }, []);
  const list = useAsync(loadThemes);
  const [editing, setEditing] = useState<Theme | null>(null);
  const ready = list.data !== null; // update 036 is in

  async function pickMode(t: ThemePref) {
    setPref(t);
    await selectTheme(null);
    applyTheme(t);
    const { data } = await supabase().auth.getUser();
    if (data.user) await supabase().from('profiles').upsert({ id: data.user.id, theme: t });
  }
  const use = (t: Theme) => { selectTheme(t); toast(`${t.name} is on ✓`); };
  const all = [...BUILT_IN, ...(list.data?.mine ?? []), ...(list.data?.friends ?? [])];
  // "New theme" starts from what's on screen
  const current = all.find((t) => t.id === active) ?? null;

  return (
    <section className="card grid gap-3">
      <h2>Theme</h2>
      <div className="flex flex-wrap gap-2">
        <button className="mode" aria-pressed={!active && pref === 'day'} onClick={() => pickMode('day')}><Sun size={18} className="mr-1 inline" />Day</button>
        <button className="mode" aria-pressed={!active && pref === 'night'} onClick={() => pickMode('night')}><Moon size={18} className="mr-1 inline" />Grimoire night</button>
        <button className="mode" aria-pressed={!active && pref === 'system'} onClick={() => pickMode('system')}><SunMoon size={18} className="mr-1 inline" />Match device</button>
      </div>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[1.3rem]">Color themes</h3>
        <button className="btn small" disabled={!ready} onClick={() => setEditing(draftFrom(current, 'My theme'))}><Plus size={15} /> New theme</button>
      </div>
      {list.data === null && <p className="note text-sm [overflow-wrap:anywhere]">{THEMES_UPDATE_MSG} The built-in ones work already.</p>}
      {list.error && <ErrorNote error={list.error} />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {BUILT_IN.map((t) => (
          <ThemeCard key={t.id} t={t} on={active === t.id} onUse={() => use(t)} note="Built in"
            onCopy={ready ? () => setEditing(draftFrom(t)) : undefined} />
        ))}
        {list.data?.mine.map((t) => (
          <ThemeCard key={t.id} t={t} on={active === t.id} onUse={() => use(t)} onEdit={() => setEditing(t)} note={t.shared ? 'Shared' : 'Just me'} />
        ))}
        {list.data?.friends.map((t) => (
          <ThemeCard key={t.id} t={t} on={active === t.id} onUse={() => use(t)} note={`From ${t.owner_name}`} friend onCopy={() => setEditing(draftFrom(t))} />
        ))}
      </div>
      {list.loading && !list.data && <Loading what="your themes" />}

      {editing && (
        <ThemeEditor start={editing} onClose={() => setEditing(null)}
          onDone={() => { setEditing(null); list.reload(); }} />
      )}
    </section>
  );
}

/** A little drawing of the theme: header band, a card with text, a button and chips. */
function ThemeCard({ t, on, onUse, onEdit, onCopy, note, friend }: {
  t: Theme; on: boolean; onUse: () => void; onEdit?: () => void; onCopy?: () => void; note: string; friend?: boolean;
}) {
  const c = t.colors;
  return (
    <div className="grid content-start gap-1">
      <button type="button" onClick={onUse} aria-pressed={on} aria-label={`Use ${t.name}`} className="relative block w-full overflow-hidden text-left"
        style={{
          background: c.ground, borderRadius: 18, padding: 8, border: `3px solid ${on ? 'var(--lav-deep)' : 'var(--ink)'}`,
          backgroundImage: t.pattern === 'plain' ? 'none' : `radial-gradient(${c.dot} 1.5px, transparent 1.7px)`, backgroundSize: '14px 14px',
          outline: on ? '3px solid var(--lav)' : 'none',
        }}>
        <div style={{ background: c.band, height: 14, borderRadius: 8 }} />
        <div style={{ background: c.card, border: `2px solid ${c.ink}`, borderRadius: 10, boxShadow: `0 3px 0 ${c.shadow}`, padding: 6, marginTop: 6 }}>
          <i style={{ display: 'block', height: 5, width: '64%', background: c.ink, borderRadius: 3 }} />
          <i style={{ display: 'block', height: 4, width: '44%', background: c['ink-soft'], borderRadius: 3, marginTop: 3 }} />
          <div style={{ display: 'flex', gap: 3, marginTop: 6 }}>
            <span style={{ background: c.accent, border: `2px solid ${c.ink}`, borderRadius: 99, width: 26, height: 11 }} />
            <span style={{ background: c.lav, border: `2px solid ${c.ink}`, borderRadius: 99, width: 16, height: 11 }} />
            <span style={{ background: c.pink, borderRadius: 99, width: 9, height: 9, marginTop: 1 }} />
            <span style={{ background: c.mint, borderRadius: 99, width: 9, height: 9, marginTop: 1 }} />
          </div>
        </div>
        {on && <span className="btn small icon absolute top-1.5 right-1.5"><Check size={13} /></span>}
      </button>
      <div className="flex min-w-0 items-center gap-1">
        <b className="min-w-0 flex-1 truncate font-[family-name:var(--font-display)]">{t.name}</b>
        {onEdit && <PencilButton label={`Edit ${t.name}`} onClick={onEdit} />}
        {onCopy && <button type="button" className="btn small icon" aria-label={`Copy ${t.name} to tweak`} title="Copy to tweak" onClick={onCopy}><Copy size={14} /></button>}
      </div>
      <span className="sub flex items-center gap-1 text-xs">{friend && <Users size={11} />}{note}</span>
    </div>
  );
}

// how readable text is on a background (WCAG contrast, 1 to 21)
const lum = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

function ColorRow({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (hex: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div className="flex items-center gap-2 rounded-2xl px-2 py-1.5" style={{ border: '2px solid var(--ink)', background: 'var(--card)' }}>
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="cursor-pointer rounded-lg"
        style={{ width: 44, height: 36, flex: 'none', border: '2px solid var(--ink)', padding: 0, background: 'none' }} />
      <span className="min-w-0 flex-1">
        <b className="block leading-tight font-[family-name:var(--font-display)]">{label}</b>
        {hint && <span className="sub block text-xs leading-tight">{hint}</span>}
      </span>
      {/* sized inline: the app's .input style sets its own width */}
      <input className="input !px-2 font-mono text-xs" style={{ width: '6rem', flex: 'none' }} aria-label={`${label} code`} value={text} spellCheck={false}
        onChange={(e) => { setText(e.target.value); const h = normalizeHex(e.target.value); if (h) onChange(h); }} onBlur={() => setText(value)} />
    </div>
  );
}

/** Make or tweak a theme. The whole app shows it while you work; Cancel puts back the one in use. */
function ThemeEditor({ start, onClose, onDone }: { start: Theme; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const mine = !!start.id && !start.builtIn && !start.owner_name;
  const [name, setName] = useState(start.name);
  const [look, setLook] = useState<Look>({ base: start.base, colors: start.colors, pattern: start.pattern });
  const [shared, setShared] = useState(start.shared ?? true);
  const [fine, setFine] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { paintLook(look); }, [look]);
  useEffect(() => () => repaint(), []);
  const set = (key: Var, hex: string) => setLook((l) => ({ ...l, colors: setColor(l, key, hex) }));
  const startFrom = (base: 'day' | 'night', colors: Look['colors']) => setLook((l) => ({ ...l, base, colors: { ...colors } }));
  const c = look.colors;
  const hard = contrast(c.ink, c.card) < 4.5 || contrast(c.ink, c.ground) < 4.5;

  async function save() {
    setBusy(true);
    try {
      const t = await saveTheme({ id: mine ? start.id : undefined, name, base: look.base, colors: look.colors, pattern: look.pattern, shared });
      await selectTheme(t);
      toast(`Saved ${t.name}, and it's on ✓`);
      onDone();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); setBusy(false); }
  }
  async function remove() {
    if (!confirm(`Delete the theme “${start.name}”?`)) return;
    try { await deleteTheme(start.id); onDone(); } catch (e) { toast(e instanceof Error ? e.message : 'Could not delete'); }
  }

  return (
    <Sheet title={mine ? 'Edit theme' : 'New theme'} onClose={onClose} wide>
      <div className="grid gap-3">
        {/* a sample of the app in these colors (the app behind shows them too) */}
        <div className="rounded-2xl p-2.5" style={{ background: 'var(--ground)', backgroundImage: 'var(--ground-image)', backgroundSize: 'var(--ground-size)', border: '2px solid var(--ink)' }}>
          <div className="mb-2 rounded-xl px-3 py-1.5" style={{ background: 'var(--band)' }}>
            <span className="block text-xs font-bold tracking-wider uppercase" style={{ color: 'var(--lav-deep)' }}>Preview</span>
            <b className="block truncate text-lg font-[family-name:var(--font-display)]">{name || 'My theme'}</b>
          </div>
          <div className="card grid gap-2 !p-3">
            <p className="text-sm">Outlines and text <span className="sub">and the softer text</span></p>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className="btn small primary">Button</button>
              <button type="button" className="btn small">Plain</button>
              <button type="button" className="mode" aria-pressed="true">Picked</button>
              <button type="button" className="mode">Not picked</button>
            </div>
          </div>
        </div>

        <label className="grid gap-1 text-sm font-semibold">Name
          <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="My theme" />
        </label>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">Start from</span>
          <button type="button" className="btn small" onClick={() => startFrom('day', DAY)}><Sun size={14} /> Day</button>
          <button type="button" className="btn small" onClick={() => startFrom('night', NIGHT)}><Moon size={14} /> Night</button>
          <button type="button" className="btn small" onClick={() => startFrom('day', HELLO_DANI.colors)}>Hello Dani</button>
        </div>

        <div className="grid gap-1.5 sm:grid-cols-2">
          {ROLES.filter((r) => r.main).map((r) => <ColorRow key={r.key} label={r.label} hint={r.hint} value={c[r.key]} onChange={(h) => set(r.key, h)} />)}
        </div>
        {hard && <p className="note text-sm">Text may be hard to read on this background or these cards: try a darker outline color, or lighter cards.</p>}

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">Kind</span>
          <button type="button" className="mode" aria-pressed={look.base === 'day'} onClick={() => setLook((l) => ({ ...l, base: 'day' }))}>Light</button>
          <button type="button" className="mode" aria-pressed={look.base === 'night'} onClick={() => setLook((l) => ({ ...l, base: 'night' }))}>Dark</button>
          <span className="font-semibold sm:ml-3">Background</span>
          <button type="button" className="mode" aria-pressed={look.pattern === 'dots'} onClick={() => setLook((l) => ({ ...l, pattern: 'dots' }))}>Dots</button>
          <button type="button" className="mode" aria-pressed={look.pattern === 'plain'} onClick={() => setLook((l) => ({ ...l, pattern: 'plain' }))}>Plain</button>
        </div>

        <button type="button" className="btn small justify-self-start" aria-expanded={fine} onClick={() => setFine(!fine)}>{fine ? 'Hide' : 'Fine-tune'} the other colors</button>
        {fine && (
          <div className="grid gap-1.5 sm:grid-cols-2">
            {ROLES.filter((r) => !r.main).map((r) => <ColorRow key={r.key} label={r.label} hint={r.hint} value={c[r.key]} onChange={(h) => set(r.key, h)} />)}
          </div>
        )}

        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Share with my friend (to use, or to copy and tweak)
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {mine ? <button type="button" className="btn small" onClick={remove}><Trash2 size={15} /> Delete</button> : <span />}
          <div className="flex gap-2">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save and use'}</button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
