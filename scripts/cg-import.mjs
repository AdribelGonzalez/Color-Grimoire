// Saves blends and book pages straight into the key owner's library (migration 038).
// Env: CG_SUPABASE_URL, CG_SUPABASE_ANON_KEY, CG_IMPORT_KEY (the key from More > Import key).
//   node scripts/cg-import.mjs books [search]                     → book ids (mine first) and my page counts
//   node scripts/cg-import.mjs blends blends.json                 → [{name, codes, tags?, card_label?, system?, shared?}]
//   node scripts/cg-import.mjs palettes palettes.json             → [{name, codes, tags?, notes?, source_url?, system?, shared?}] (039; 040 adds "append": true and "line": "Kahuku 120")
//   node scripts/cg-import.mjs page <bookId> <file> [page#] [tag,tag…]
//   node scripts/cg-import.mjs pattern pattern.json             → {name, square, wide?, codes, found?, tags?, link?, line?} (042; square/wide = cropped picture files)
//   node scripts/cg-import.mjs companion rows.json [picture folder] → my private Color Catalog (045): [{n, volume, hexes, codes…}], pictures <n>.webp
//   node scripts/cg-import.mjs companion-have <prismacolor|polychromos> 901,902,…
//   node scripts/cg-import.mjs tutorials <folder> [first-last]  → a tutorial book's folder: tutorials.json and its pictures (044; made by
//                                                                   tutorial_export.py in Ohuhu Templates). "1-6" saves only those, to try it out.
//   node scripts/cg-import.mjs drawings <folder>               → practice drawings for tutorial worksheets (047): drawings.json
//                                                                   ({artist, drawings: [{n, key, name, book, section, page, file, px, tags}]}) and its pictures
// Palettes and patterns whose name I already have are skipped, and so are tutorials and practice drawings I already have.
// Blends whose spots match one already saved (same codes, same order) are skipped.
// Tags are saved as given: broaden them first with src/lib/tagGroups.ts if needed.
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const url = process.env.CG_SUPABASE_URL?.replace(/\/$/, '');
const anon = process.env.CG_SUPABASE_ANON_KEY;
const key = process.env.CG_IMPORT_KEY;
if (!url || !anon || !key) { console.error('Set CG_SUPABASE_URL, CG_SUPABASE_ANON_KEY and CG_IMPORT_KEY'); process.exit(1); }
const auth = { apikey: anon, Authorization: `Bearer ${anon}` };

async function rpc(fn, args) {
  const r = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_key: key, ...args }),
  });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${fn}: ${body?.message ?? r.status}`);
  return body;
}

function picType(file) {
  const ext = extname(file).slice(1).toLowerCase().replace('jpeg', 'jpg');
  const type = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[ext];
  if (!type) throw new Error('Use a png, jpg or webp file');
  return { ext, type };
}
async function upload(path, type, file) {
  const up = await fetch(`${url}/storage/v1/object/grimoire/${path}`, {
    method: 'POST', headers: { ...auth, 'Content-Type': type }, body: readFileSync(file),
  });
  if (!up.ok) throw new Error(`upload: ${up.status} ${await up.text()}`);
}

const [cmd, ...a] = process.argv.slice(2);
if (cmd === 'books') {
  console.table(await rpc('import_books', { p_q: a[0] ?? '' }));
} else if (cmd === 'blends') {
  console.log(await rpc('import_blends', { p_blends: JSON.parse(readFileSync(a[0], 'utf8')) }));
} else if (cmd === 'palettes') {
  console.log(await rpc('import_palettes', { p_palettes: JSON.parse(readFileSync(a[0], 'utf8')) }));
} else if (cmd === 'pattern') {
  const { square, wide, ...p } = JSON.parse(readFileSync(a[0], 'utf8'));
  const put = async (file) => {
    if (!file) return null;
    const { ext, type } = picType(file);
    const path = await rpc('import_pattern_slot', { p_ext: ext });
    await upload(path, type, file);
    return path;
  };
  console.log(await rpc('import_pattern', { p_pattern: { ...p, image_path: await put(square), wide_path: await put(wide) } }));
} else if (cmd === 'companion') {
  const rows = JSON.parse(readFileSync(a[0], 'utf8'));
  let saved = 0;
  // a batch at a time: each picture goes up, then its rows are saved (upload slots last 15 minutes)
  for (let i = 0; i < rows.length; i += 10) {
    const batch = await Promise.all(rows.slice(i, i + 10).map(async (r) => {
      const file = a[1] && `${a[1]}/${r.n}.webp`;
      if (!file || !existsSync(file)) return r;
      const path = await rpc('import_companion_slot', { p_n: r.n, p_ext: 'webp' });
      if (path) await upload(path, 'image/webp', file);
      return { ...r, image_path: path };
    }));
    saved += await rpc('import_companion', { p_rows: batch });
  }
  console.log({ saved });
} else if (cmd === 'companion-have') {
  await rpc('import_companion_have', { p_brand: a[0], p_codes: a[1].split(',').map((c) => c.trim()).filter(Boolean) });
  console.log('saved');
} else if (cmd === 'tutorials') {
  const dir = a[0];
  const { artist, book, tutorials } = JSON.parse(readFileSync(join(dir, 'tutorials.json'), 'utf8'));
  const [first, last] = (a[1] ?? '').split('-').map(Number);
  const todo = tutorials.filter((t) => !a[1] || (t.n >= first && t.n <= (last || first)));
  const have = new Set(await rpc('import_tutorials_have', {}));
  const put = async (name) => {
    const { ext, type } = picType(name);
    const path = await rpc('import_tutorial_slot', { p_ext: ext });
    await upload(path, type, join(dir, name));
    return path;
  };
  let added = 0, skipped = 0;
  for (const t of todo) {
    if (have.has(t.key)) { skipped++; continue; }
    const r = await rpc('import_tutorial', {
      p_tutorial: {
        key: t.key, name: t.name, book, artist, section: t.section, page: t.page, position: t.n, swatches: t.swatches, colors: t.colors ?? [],
        steps_path: await put(t.steps), steps_px: t.steps_px, drawing_path: await put(t.drawing), drawing_px: t.drawing_px,
      },
    });
    if (r?.skipped) skipped++; else added++;
    process.stdout.write(`\r${book}: ${added + skipped} of ${todo.length}`);
  }
  console.log(`\n${book}: ${added} added, ${skipped} already there`);
} else if (cmd === 'drawings') {
  const dir = a[0];
  const { artist, drawings } = JSON.parse(readFileSync(join(dir, 'drawings.json'), 'utf8'));
  const have = new Set(await rpc('import_drawings_have', {}));
  let added = 0, skipped = 0;
  for (const d of drawings) {
    if (have.has(d.key)) { skipped++; continue; }
    const { ext, type } = picType(d.file);
    const path = await rpc('import_tutorial_slot', { p_ext: ext });
    await upload(path, type, join(dir, d.file));
    const r = await rpc('import_drawing', {
      p_drawing: { key: d.key, name: d.name, book: d.book, artist, section: d.section, page: d.page, position: d.n, tags: d.tags ?? [], path, px: d.px },
    });
    if (r?.skipped) skipped++; else added++;
    process.stdout.write(`\rPractice drawings: ${added + skipped} of ${drawings.length}`);
  }
  console.log(`\nPractice drawings: ${added} added, ${skipped} already there`);
} else if (cmd === 'page') {
  const [book, file, num, tags] = a;
  const { ext, type } = picType(file);
  const path = await rpc('import_page_slot', { p_book: book, p_ext: ext });
  await upload(path, type, file);
  const id = await rpc('import_page', {
    p_book: book, p_path: path, p_page_number: num ? Number(num) : null,
    p_tags: tags ? tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
  });
  console.log(id);
} else {
  console.error('Commands: books [search] | blends <file.json> | palettes <file.json> | pattern <file.json> | tutorials <folder> [first-last] | drawings <folder> | companion <file.json> [folder] | companion-have <brand> <codes> | page <bookId> <file> [page#] [tags]');
  process.exit(1);
}
