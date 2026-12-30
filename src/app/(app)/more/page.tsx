'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Copy, Download, KeyRound, LogOut, Pin } from 'lucide-react';
import { buildBackup, download, stashCsv } from '@/lib/backup';
import { storageUsage, supabase } from '@/lib/supabase';
import { forgetAll } from '@/lib/store';
import { shrinkBookPages, type ShrinkProgress } from '@/lib/shrink';
import { Flower } from '@/components/Flower';
import { PageHead, useAsync, useToast } from '@/components/ui';
import { TabsEditor } from '@/components/TabsEditor';
import { ThemeSection } from '@/components/Themes';
import { useHasCompanion } from '@/lib/companion';
import { openTabs, usePins } from '@/lib/navTabs';

interface HistoryRow { id: number; table_name: string; row_id: string; action: string; old_row: Record<string, unknown>; changed_by: string | null; changed_at: string }

export default function MorePage() {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [editTabs, setEditTabs] = useState(false);
  const pins = usePins();
  const companion = useHasCompanion();
  const history = useAsync(async () => {
    const { data } = await supabase().from('catalog_history').select('*').order('changed_at', { ascending: false }).limit(25);
    return (data ?? []) as HistoryRow[];
  });

  useEffect(() => {
    supabase().auth.getUser().then(async ({ data }) => {
      setEmail(data.user?.email ?? '');
      if (!data.user) return;
      const { data: prof } = await supabase().from('profiles').select('display_name').eq('id', data.user.id).maybeSingle();
      setDisplayName(prof?.display_name ?? '');
    });
  }, []);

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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="sub text-sm">Not on your bottom bar</p>
          <button className="btn small" onClick={() => setEditTabs(true)}><Pin size={15} /> Edit tabs</button>
        </div>
        <nav className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="More places">
          {openTabs(companion).filter((t) => !pins.includes(t.id)).map(({ id, href, label, icon: Icon }) => (
            <Link key={id} href={href} className="card grid justify-items-center gap-1 !p-3 text-center no-underline" style={{ color: 'var(--ink)' }}><Icon size={26} /><b>{label}</b></Link>
          ))}
        </nav>
        {editTabs && <TabsEditor onClose={() => setEditTabs(false)} />}
        <ThemeSection />

        <StorageCard />

        <section className="card grid gap-3">
          <h2>Back up my data</h2>
          <div className="flex flex-wrap gap-2">
            <button className="btn primary" disabled={!!busy} onClick={exportJson}><Download size={18} /> {busy === 'json' ? 'Packing…' : 'Full backup (.json)'}</button>
            <button className="btn" disabled={!!busy} onClick={exportCsv}><Download size={18} /> {busy === 'csv' ? 'Packing…' : 'Stash spreadsheet (.csv)'}</button>
          </div>
        </section>

        <section className="card grid gap-3">
          <h2>Shared catalog</h2>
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
          <button className="btn small ghost justify-self-start" onClick={async () => { await supabase().auth.signOut(); await forgetAll(); window.location.href = '/login'; }}><LogOut size={16} /> Sign out</button>
        </section>

        <ImportKeyCard />
      </main>
    </>
  );
}

function ImportKeyCard() {
  const toast = useToast();
  const [key, setKey] = useState<string | null>(null);
  const info = useAsync(async () => {
    const { data } = await supabase().from('import_keys').select('created_at, last_used_at').maybeSingle();
    return data as { created_at: string; last_used_at: string | null } | null;
  });
  const day = (t: string) => new Date(t).toLocaleDateString();
  async function make() {
    if (info.data && !confirm('Make a new key? The old one stops working.')) return;
    const { data, error } = await supabase().rpc('import_key_new');
    if (error) return toast(error.message);
    setKey(data as string); info.reload();
  }
  async function off() {
    if (!confirm('Turn off the import key?')) return;
    const { error } = await supabase().rpc('import_key_off');
    if (error) return toast(error.message);
    setKey(null); info.reload();
  }
  return (
    <section className="card grid gap-2">
      <h2>Import key</h2>
      {info.data && <p className="sub text-sm">Made {day(info.data.created_at)}{info.data.last_used_at ? ` · used ${day(info.data.last_used_at)}` : ''}</p>}
      {key && (
        <div className="flex flex-wrap items-center gap-2">
          <code className="input min-w-0 flex-1 break-all text-sm">{key}</code>
          <button className="btn small" onClick={() => navigator.clipboard.writeText(key).then(() => toast('Copied'))}><Copy size={15} /> Copy</button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button className="btn small" onClick={make}><KeyRound size={15} /> {info.data ? 'New key' : 'Make key'}</button>
        {info.data && <button className="btn small ghost" onClick={off}>Turn off</button>}
      </div>
    </section>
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
