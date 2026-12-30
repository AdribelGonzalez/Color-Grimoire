'use client';
// What each tab showed last time, kept on this device (memory + IndexedDB) so a tab opens right away and then
// updates from Supabase. Saved per account and per app version (a new version may expect a different shape).
import { currentUserId } from './supabase';

const BUILD = process.env.NEXT_PUBLIC_BUILD ?? 'dev';
const memory = new Map<string, unknown>();
let db: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  return (db ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('cg-store', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => {
      // iOS can drop the connection while the app sleeps: open it again next time
      r.result.onclose = () => { db = null; };
      ok(r.result);
    };
    r.onerror = () => no(r.error);
  }).catch((e) => { db = null; throw e; }));
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  let tx: IDBTransaction;
  try { tx = (await open()).transaction('kv', mode); } catch { db = null; tx = (await open()).transaction('kv', mode); }
  return new Promise<T>((ok, no) => {
    const r = fn(tx.objectStore('kv'));
    tx.oncomplete = () => ok(r.result);
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}

/** What was shown last, if it's still in memory (moving between tabs). */
export const peek = <T,>(key: string) => (memory.get(key) as T | undefined) ?? null;

/** What was shown last time the app was open. */
export async function recall<T>(key: string): Promise<T | null> {
  try {
    const id = `${await currentUserId()}|${key}`;
    const hit = await run<{ build: string; data: T } | undefined>('readonly', (s) => s.get(id));
    return hit && hit.build === BUILD ? hit.data : null;
  } catch { return null; }
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
export function keep(key: string, data: unknown) {
  if (memory.get(key) === data) return;
  memory.set(key, data);
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(async () => {
    try { const id = `${await currentUserId()}|${key}`; await run('readwrite', (s) => s.put({ build: BUILD, data }, id)); } catch { /* only a shortcut */ }
  }, 300));
}

/** Signing in or out: nothing of the last account stays on this device. */
export async function forgetAll() {
  memory.clear();
  timers.forEach((t) => clearTimeout(t));
  try { localStorage.removeItem('cg-links'); } catch {}
  await Promise.allSettled([run('readwrite', (s) => s.clear()), 'caches' in window ? caches.delete('grimoire-pics') : null]);
}
