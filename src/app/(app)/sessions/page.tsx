'use client';
// Coloring sessions: one board per session with everything I want in view while I color.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { countsOf, createSession, itemsForPage, last, loadSessions, sessionForPage, SESSIONS_UPDATE } from '@/lib/sessions';
import { loadProjects, type Project } from '@/lib/projects';
import { Thumb } from '@/components/Thumb';
import { ErrorNote, Loading, PageHead, Sheet, useAsync, useToast } from '@/components/ui';
import '@/components/sessions/sessions.css';

async function loadAll() {
  const [s, p] = await Promise.all([loadSessions(), loadProjects().then((x) => x.mine).catch(() => [] as Project[])]);
  return { ...s, pages: p };
}

const ago = (t: number) => {
  if (!t) return '';
  const d = Math.round((Date.now() - t) / 86400000);
  return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? `${d} days ago` : new Date(t).toLocaleDateString();
};

export default function SessionsPage() {
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading } = useAsync(loadAll);
  const [adding, setAdding] = useState(false);
  const [starting, setStarting] = useState(false);

  // "Coloring session" from a planned page: /sessions?page=<id> opens that page's session (or starts one)
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    const page = new URLSearchParams(window.location.search).get('page');
    if (!page) return;
    opened.current = true;
    setStarting(true);
    sessionForPage(page)
      .then((id) => router.replace(`/sessions/${id}`))
      .catch((e) => { setStarting(false); toast(e instanceof Error ? e.message : 'Could not open the session'); });
  }, [router, toast]);

  const pageOf = new Map((data?.pages ?? []).map((p) => [p.id, p]));

  return (
    <>
      <PageHead eyebrow="Coloring companion" title="Sessions" lede="Everything for one coloring session on one screen: the page palette, inspiration photos, and palette, blend and pattern cards. Keep it open while you color.">
        <button className="btn primary" onClick={() => setAdding(true)}><Plus size={18} /> New session</button>
      </PageHead>
      <main className="wrap">
        {(loading && !data) || starting ? <Loading what={starting ? 'your session' : 'your sessions'} /> : null}
        {error && <ErrorNote error={error} />}
        {data?.local && (
          <p className="note">Sessions are saved on this device for now. Once database update {SESSIONS_UPDATE} is run in Supabase, they move into your account and show on all your devices.</p>
        )}
        {data && !starting && (data.list.length ? (
          <ul className="ss-list">
            {data.list.map((s) => {
              const p = s.project_id ? pageOf.get(s.project_id) : undefined;
              return (
                <li key={s.id}>
                  <Link href={`/sessions/${s.id}`} className="card ss-row">
                    <div className="ss-rowpic">{p ? <Thumb path={p.finished_image_path ?? p.image_path} /> : <div className="ss-nopic" aria-hidden>🎨</div>}</div>
                    <div className="min-w-0">
                      <h2 className="ss-rowname">{s.name}</h2>
                      {p && p.title !== s.name && <p className="sub text-sm">{p.title}</p>}
                      <p className="text-sm">{countsOf(s.items)}</p>
                      <p className="sub text-xs">{ago(last(s))}</p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <section className="card empty">
            <p className="text-4xl" aria-hidden>🎨</p>
            <p>No sessions yet. Start one for the page you&apos;re about to color, and it brings in that page&apos;s palette and inspiration.</p>
            <button className="btn primary" onClick={() => setAdding(true)}><Plus size={18} /> New session</button>
          </section>
        ))}
      </main>
      {adding && <NewSession pages={data?.pages ?? []} onClose={() => setAdding(false)} onMade={(id) => router.push(`/sessions/${id}?edit=1`)} />}
    </>
  );
}

function NewSession({ pages, onClose, onMade }: { pages: Project[]; onClose: () => void; onMade: (id: string) => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [page, setPage] = useState<string | null>(null);
  const [bring, setBring] = useState(true);
  const [busy, setBusy] = useState(false);
  // pages I'm still coloring first
  const list = [...pages].sort((a, b) => +(a.status === 'finished') - +(b.status === 'finished'));
  const chosen = page ? pages.find((p) => p.id === page) : undefined;

  async function make(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const from = page && bring ? await itemsForPage(page) : null;
      const id = await createSession({
        name: name.trim() || chosen?.title || 'Coloring session',
        project_id: page,
        items: from?.items ?? (page ? [{ t: 'page', id: page }] : []),
      });
      onMade(id);
    } catch (err) { toast(err instanceof Error ? err.message : 'Could not start the session'); setBusy(false); }
  }

  return (
    <Sheet title="New session" onClose={onClose}>
      <form onSubmit={make} className="grid gap-4">
        <label className="label"><span>Name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={chosen?.title ?? 'Saturday garden page'} />
        </label>
        <div className="grid gap-2">
          <b className="text-sm">Which page are you coloring?</b>
          <div className="ss-pagepick">
            <button type="button" className="ss-pageopt" aria-pressed={page === null} onClick={() => setPage(null)}>
              <span className="ss-nopic" aria-hidden>✨</span><b>No page</b>
            </button>
            {list.map((p) => (
              <button type="button" key={p.id} className="ss-pageopt" aria-pressed={page === p.id} onClick={() => setPage(p.id)}>
                <Thumb path={p.image_path} /><b>{p.title}</b>
              </button>
            ))}
          </div>
        </div>
        {page && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={bring} onChange={(e) => setBring(e.target.checked)} />
            <span>Bring in this page&apos;s inspiration photos, its palette and the blends saved from that palette</span>
          </label>
        )}
        <button className="btn primary justify-self-start" disabled={busy}>{busy ? 'Starting…' : 'Start session'}</button>
      </form>
    </Sheet>
  );
}
