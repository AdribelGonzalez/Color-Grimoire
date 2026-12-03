'use client';
// "Download my data": everything that belongs to me, plus the shared catalog rows I reference.
import { fetchAll, supabase } from './supabase';
import { loadStash } from './data';

const PERSONAL = ['profiles', 'owned_lines', 'stash_items', 'tools', 'my_papers', 'my_books', 'palettes', 'palette_colors', 'projects', 'project_pins', 'paper_tests', 'match_feedback', 'book_pages', 'inspirations', 'finished_pieces', 'page_sections', 'print_sheets', 'blends', 'patterns'] as const;
const SHARED = ['brands', 'product_lines', 'papers', 'books', 'pair_notes'] as const;

export async function buildBackup() {
  const sb = supabase();
  const out: Record<string, unknown[]> = {};
  for (const t of [...PERSONAL, ...SHARED]) {
    // a table from an update that hasn't been run yet shouldn't break the whole backup
    try { out[t] = await fetchAll((f, to) => sb.from(t).select('*').range(f, to)); } catch { out[t] = []; }
  }
  const ownedIds = (out.owned_lines as { line_id: string }[]).map((o) => o.line_id);
  out.catalog_colors_for_my_sets = ownedIds.length
    ? await fetchAll((f, to) => sb.from('catalog_colors').select('*').in('line_id', ownedIds).range(f, to))
    : [];
  return { app: 'Color Grimoire', version: 1, exported_at: new Date().toISOString(), tables: out };
}

const csvCell = (v: unknown) => {
  const s = v == null ? '' : Array.isArray(v) ? v.join('; ') : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function stashCsv() {
  const { entries } = await loadStash();
  const cols = ['brand', 'line', 'medium', 'code', 'altCode', 'name', 'hex', 'officialHex', 'paperHex', 'family', 'status', 'quantity', 'tags', 'notes'] as const;
  const rows = entries.map((e) => cols.map((c) => csvCell(e[c])).join(','));
  return [cols.join(','), ...rows].join('\n');
}

export function download(name: string, body: string, type: string) {
  const blob = new Blob([body], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
