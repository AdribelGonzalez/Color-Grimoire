'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Blend, BookOpen, Camera, Download, Layers, LogOut, Moon, Paintbrush, Printer, Sparkles, Sun, SunMoon, Tag, Trophy } from 'lucide-react';
import { buildBackup, download, stashCsv } from '@/lib/backup';
import { storageUsage, supabase } from '@/lib/supabase';
import { shrinkBookPages, type ShrinkProgress } from '@/lib/shrink';
import { applyTheme, currentPref, type ThemePref } from '@/lib/theme';
import { Flower } from '@/components/Flower';
import { PageHead, useAsync, useToast } from '@/components/ui';

interface HistoryRow { id: number; table_name: string; row_id: string; action: string; old_row: Record<string, unknown>; changed_by: string | null; changed_at: string }

export default function MorePage() {
  const toast = useToast();
  const [theme, setTheme] = useState<ThemePref>('system');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const history = useAsync(async () => {
    const { data } = await supabase().from('catalog_history').select('*').order('changed_at', { ascending: false }).limit(25);
    return (data ?? []) as HistoryRow[];
  });

  useEffect(() => {
    setTheme(currentPref());
    supabase().auth.getUser().then(async ({ data }) => {
      setEmail(data.user?.email ?? '');
      if (!data.user) return;
      const { data: prof } = await supabase().from('profiles').select('display_name').eq('id', data.user.id).maybeSingle();
      setDisplayName(prof?.display_name ?? '');
    });
  }, []);

  async function pickTheme(t: ThemePref) {
    setTheme(t);
    applyTheme(t);
    const { data } = await supabase().auth.getUser();
    if (data.user) await supabase().from('profiles').upsert({ id: data.user.id, theme: t });
  }

  async function exportJson() {
    setBusy('json');
    try {
      const b = await buildBackup();
      download(`color-grimoire-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(b, null, 2), 'application/json');
      toast('Backup downloaded');
    } catch (e) { toast(e instanceof Error ? e.message : 'Export failed'); } finally { setBusy(null); }
  }
  async function exportCsv() {
    setBusy('csv');
    try {
      download(`color-grimoire-stash-${new Date().toISOString().slice(0, 10)}.csv`, await stashCsv(), 'text/csv');
      toast('Stash spreadsheet downloaded');
    } catch (e) { toast(e instanceof Error ? e.message : 'Export failed'); } finally { setBusy(null); }
  }
  async function setPassword(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 8) return toast('Use at least 8 characters');
    const { error } = await supabase().auth.updateUser({ password: pw });
    if (error) toast(error.message); else { toast('Password set'); setPw(''); }
  }
  async function undo(h: HistoryRow) {
    if (h.action !== 'UPDATE') return toast('Deleted rows can be restored from the JSON in history');
    const { id, created_at, created_by, updated_at, updated_by, ...fields } = h.old_row as Record<string, unknown>;
    void created_at; void created_by; void updated_at; void updated_by;
    const { error } = await supabase().from(h.table_name).update(fields).eq('id', id as string);
    if (error) toast(error.message); else { toast('Change undone'); history.reload(); }
  }
  const describe = (h: HistoryRow) => {
    const o = h.old_row as Record<string, string | null>;
    const what = o.code ?? o.title ?? o.name ?? h.row_id.slice(0, 6);
    return `${h.action === 'UPDATE' ? 'Edited' : 'Deleted'} ${h.table_name.replace('_', ' ')} ${what}${o.hex ? ` (was ${o.hex})` : ''}`;
  };

  return (
    <>
      <PageHead eyebrow="Settings" title="More" />
      <main className="wrap">
        <nav className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="More places">
          <Link href="/sessions" className="card grid justify-items-center gap-1 !p-3 text-center no-underline" style={{ color: 'var(--ink)' }}><Paintbrush size={26} /><b>Sessions</b><span className="sub text-xs">Page, photos and cards in one view while you color</span></Link>
          <Link href="/blends" className="card grid justify-items-center gap-1 !p-3 text-center no-underline" style={{ color: 'var(--ink)' }}><Blend size={26} /><b>Blends</b><span className="sub text-xs">Your blend library and the blend maker</span></Link>
          <Link href="/tags" className="card grid justify-items-center gap-1 !p-3 text-center no-underline" style={{ color: 'var(--ink)' }}><Tag size={26} /><b>Moods</b><span className="sub text-xs">Everything by tag</span></Link>
          <Link href="/templates" className="card grid justify-items-center gap-1 !p-3 text-center no-underline" style={{ color: 'var(--ink)' }}><Printer size={26} /><b>Templates</b><span className="sub text-xs">Print sheets</span></Link>
          <Link href="/paper" className="card grid justify-items-center gap-1 !p-3 text-center no-underline" style={{ color: 'var(--ink)' }}><Layers size={26} /><b>Paper lab</b><span className="sub text-xs">How colors look on your paper</span></Link>
          <Link href="/calibrate" className="card grid justify-items-center gap-1 !p-3 text-center no-underline" style={{ color: 'var(--ink)' }}><Camera size={26} /><b>Color matching</b><span className="sub text-xs">Your own hex, one color at a time</span></Link>
          <Link href="/catalog" className="card grid justify-items-center gap-1 !p-3 text-center no-underline" style={{ color: 'var(--ink)' }}><Sparkles size={26} /><b>My sets</b><span className="sub text-xs">Mark what you own</span></Link>
          <Link href="/finished" className="card grid justify-items-center gap-1 !p-3 text-center no-underline" style={{ color: 'var(--ink)' }}><Trophy size={26} /><b>Finished pages</b><span className="sub text-xs">Everything you&apos;ve colored</span></Link>
          <Link href="/books" className="card grid justify-items-center gap-1 !p-3 text-center no-underline" style={{ color: 'var(--ink)' }}><BookOpen size={26} /><b>Books</b><span className="sub text-xs">Your coloring books</span></Link>
        </nav>
        <section className="card grid gap-3">
          <h2>Theme</h2>
          <div className="flex flex-wrap gap-2">
            <button className="mode" aria-pressed={theme === 'day'} onClick={() => pickTheme('day')}><Sun size={18} className="mr-1 inline" />Day</button>
            <button className="mode" aria-pressed={theme === 'night'} onClick={() => pickTheme('night')}><Moon size={18} className="mr-1 inline" />Grimoire night</button>
            <button className="mode" aria-pressed={theme === 'system'} onClick={() => pickTheme('system')}><SunMoon size={18} className="mr-1 inline" />Match device</button>
          </div>
          <div className="flex gap-1">{['#ff97b4', '#ffe2aa', '#8ee3e0', '#b0c571', '#cdbcff'].map((c) => <Flower key={c} hex={c} size={34} face tilt={c} />)}</div>
        </section>

        <StorageCard />

        <section className="card grid gap-3">
          <h2>Back up my data</h2>
          <p className="sub">Download everything you&apos;ve added: stash, colors you tweaked, palettes, pages and pins, papers, books. Photos stay in the cloud; the backup lists where they are.</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn primary" disabled={!!busy} onClick={exportJson}><Download size={18} /> {busy === 'json' ? 'Packing…' : 'Full backup (.json)'}</button>
            <button className="btn" disabled={!!busy} onClick={exportCsv}><Download size={18} /> {busy === 'csv' ? 'Packing…' : 'Stash spreadsheet (.csv)'}</button>
          </div>
        </section>

        <section className="card grid gap-3">
          <h2>Shared catalog</h2>
          <p className="sub">Sets, colors, papers and books are shared with everyone who has an account. Anyone can fix them, and every edit can be undone here.</p>
          <Link href="/catalog" className="btn justify-self-start">Manage my sets</Link>
          <h3 className="text-[1.3rem]">Recent edits</h3>
          {history.data?.length ? (
            <ul className="m-0 grid list-none gap-1.5 p-0">
              {history.data.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-2 text-sm">
                  {typeof h.old_row.hex === 'string' && <Flower hex={h.old_row.hex as string} size={22} stroke={2} />}
                  <span className="min-w-0 flex-1">{describe(h)} <span className="sub text-xs">· {new Date(h.changed_at).toLocaleString()}</span></span>
                  {h.action === 'UPDATE' && <button className="btn small" onClick={() => undo(h)}>Undo</button>}
                </li>
              ))}
            </ul>
          ) : <p className="sub">No edits yet.</p>}
        </section>

        <section className="card grid gap-3">
          <h2>Account</h2>
          <p className="sub">Signed in as {email}</p>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const { data } = await supabase().auth.getUser();
              if (!data.user) return;
              const { error } = await supabase().from('profiles').upsert({ id: data.user.id, display_name: displayName.trim() || null });
              toast(error ? error.message : 'Name saved');
            }}
          >
            <label className="label max-w-[260px] flex-1"><span>Display name (shown on your notes)</span>
              <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Adri" />
            </label>
            <button className="btn">Save name</button>
          </form>
          <form onSubmit={setPassword} className="flex flex-wrap gap-2">
            <input className="input max-w-[260px]" type="password" autoComplete="new-password" placeholder="New password" value={pw} onChange={(e) => setPw(e.target.value)} />
            <button className="btn">Set password</button>
          </form>
          <p className="sub text-xs">To add the app to your iPhone or iPad: open it in Safari, tap Share, then <b>Add to Home Screen</b>.</p>
          <button className="btn small ghost justify-self-start" onClick={async () => { await supabase().auth.signOut(); window.location.href = '/login'; }}><LogOut size={16} /> Sign out</button>
        </section>
      </main>
    </>
  );
}

const FREE_TIER = 1024 * 1024 * 1024; // Supabase free plan: 1 GB of file storage
const LABELS: Record<string, string> = { books: 'Book pages', projects: 'Planned pages', palettes: 'Palette images', 'paper-tests': 'Paper tests', inspiration: 'Inspiration', finished: 'Finished pages' };
const mb = (b: number) => (b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 1 : 0) + ' MB';

function StorageCard() {
  const usage = useAsync(storageUsage);
  const u = usage.data;
  const pct = u ? Math.min(100, (u.total / FREE_TIER) * 100) : 0;
  return (
    <section className="card grid gap-2">
      <h2>Storage</h2>
      {usage.loading && !u && <p className="sub">Measuring…</p>}
      {u && (
        <>
          <div className="h-5 overflow-hidden rounded-full" style={{ border: '2.5px solid var(--ink)', background: 'var(--field)' }}>
            <div className="h-full" style={{ width: `${Math.max(1, pct)}%`, background: pct > 80 ? 'var(--warn)' : 'var(--leaf)' }} />
          </div>
          <p className="text-sm"><b>{mb(u.total)}</b> of 1 GB · {u.files} files</p>
          <ul className="sub m-0 grid list-none gap-0.5 p-0 text-sm">
            {Object.entries(u.byFolder).sort((a, b) => b[1] - a[1]).map(([k, v]) => <li key={k}>{LABELS[k] ?? k}: {mb(v)}</li>)}
          </ul>
          <Shrink onDone={usage.reload} />
        </>
      )}
    </section>
  );
}

function Shrink({ onDone }: { onDone: () => void }) {
  const [p, setP] = useState<ShrinkProgress | null>(null);
  const [running, setRunning] = useState(false);
  const stop = useRef(false);
  async function run() {
    if (!confirm('Re-save your book pages in the smaller format? Pages look the same.')) return;
    stop.current = false; setRunning(true);
    try { await shrinkBookPages(setP, () => stop.current); } finally { setRunning(false); onDone(); }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {running
        ? <button className="btn small" onClick={() => { stop.current = true; }}>Stop</button>
        : <button className="btn small" onClick={run}>Shrink book pages</button>}
      {p && <span className="sub text-sm">{p.done}/{p.total} · {p.changed} smaller · −{mb(p.saved)}</span>}
    </div>
  );
}
