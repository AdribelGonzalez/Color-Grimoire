// Builds, from the inventory a friend shared (Amazon purchases, read 2026-11-27):
//   supabase/migrations/009_more_sets_papers_books.sql  → SHARED catalog additions (sets, colors, papers, books)
//   supabase/seed-friend-library.sql                    → HER personal stash (run with her email)
// All data is embedded as dollar-quoted JSON, so no quote escaping can break the SQL editor.
// Run: node scripts/build-friend-library.mjs
import { writeFileSync } from 'node:fs';
const root = new URL('..', import.meta.url);

const rows = (text) => text.trim().split('\n').map((l) => {
  const [code, name, hex, alt] = l.split('|').map((x) => x.trim());
  return { code, name, hex: hex ? hex.toLowerCase() : null, alt_code: alt || null };
});

const BOBBIE = rows(`
Y19|Canary|#E9CD3D|Y070
Y59|Marigold Yellow|#E1B97B|Y130
Y27|Sunflower|#E6BB5F|Y1
Y06|Butter|#EEE290|Y040
Y02|Lemon Chiffon|#F2EBBD|Y030
Y34|Eggnog yellow|#F9F1DE|Y121
Y55|Golden Champagne|#F8E1C2|Y120
Y413|Fawn|#D2A377|E240
E69|Russet Brown|#D4AB8F|E120
E58|Fawn Brown|#C29A81|E170
Y515|Light Walnut|#B48567|E370
E47|Camel|#DCB38F|YR209
E511|Chocolate Mocha|#956D63|Y12
R48|Cherry Rose|#D16E80|R200
R015|Crimson|#AA454B|R3
R112|Reddish Pink|#DA696D|R150
R28|Pink Carnation|#E397B1|R9
R22|Ballet Pink|#FAE6E7|RV260
RV23|Pink Wisp|#F4DCE9|RV130
YR511|Pale Coral|#EA9D7F|YR090
YR513|Papaya|#E17956|YR190
YR111|Persimmon|#E68944|Y10
RV33|Thistle|#EAD2E2|RV160
V22|Lavender Wisp|#DCD3E8|V230
V14|Pale Purple|#CEB7D3|V030
RV57|Dark Lilac|#D1A9CB|V160
V412|Lobelia|#9B8BBC|V270
BV32|Pale Sky Blue|#DAECF0|B220
BV35|Arctic Blue|#B9D6E6|B120
E914|Bark Brown|#80635F|E430
B02|Light Minty Blue|#C3E2E5|BG4
B06|Light Cerulean|#90CDDF|B110
BV58|Crystal Blue|#8BC0E0|B140
GG15|Dark Neutral Grey|#5F646A|NG07
YGY17|Platinum Grey|#BFB7AC|WG070
YGY11|Collingwood Grey|#D5CCC3|WG01
BG310|Seafoam Green|#AED8CE|G340
BV08|Havelock Blue|#84A4CD|B350
BV514|Vintage Navy|#516A93|PB5
YG414|Dark Fern Green|#698868|GY43
YG413|Fern Green|#7B9B6C|G470
Y410|Goldenrod|#E4AF6B|YR260
G310|Shamrock Green|#6AA974|G2
G410|Grass Green|#93B568|GY2
G49|Sour Apple|#ACC88E|GY1
YG012|Yellow Green|#CAC976|GY4
YG113|Pear Green|#CFC651|G080
YG07|Honeydew Melon|#D9DC8F|G050`);

const COCO = rows(`
R015|Crimson|#AA454B|R3
R412|Cerise|#C15169|R4
R210|Deep Blush|#D38092|R1
RV28|Hibiscus Pink|#CB85A9|RV200
R25|Tender Pink|#ECABBF|RV300
R15|Lychee Juice|#F3C2BD|R110
YR52|Cameo Rose|#F8E4DD|YR030
R22|Ballet Pink|#FAE6E7|RV260
YR19|Marigold Orange|#EBAC5C|YR170
YR07|Salmon Orange|#F3BD99|YR4
Y55|Golden Champagne|#F8E1C2|Y120
Y28|Corn Yellow|#E1B053|Y6
Y59|Marigold Yellow|#E1B97B|Y130
Y26|Light Gold|#E8C470|Y3
Y06|Butter|#EEE290|Y040
Y02|Lemon Chiffon|#F2EBBD|Y030
G41|Peppermint|#D9E9CF|G110
YG06|Sugarcane|#DBDFA4|GY7
YG66|Fresh Green|#CFE0AC|G130
G49|Sour Apple|#ACC88E|GY1
G36|Glass Green|#91C499|G8
BG24|Sea Glass Blue|#C5DECB|G420
G34|Pale Green|#CDE4CA|G120
BG21|Mint Whisp|#E7F1E9|G320
BG09|Aquamarine|#89C7C6|G326
B02|Light Minty Blue|#C3E2E5|BG4
BV32|Pale Sky Blue|#DAECF0|B220
BV35|Arctic Blue|#B9D6E6|B120
B06|Light Cerulean|#90CDDF|B110
B28|Smoke Blue|#AFCCE0|B250
BV38|Sky Blue|#8FB5D9|PB1
V38|Deep Periwinkle|#B0AED3|R24
V46|Lavender|#B0A5CD|V250
V34|Periwinkle|#DBD9EE|V330
V22|Lavender Wisp|#DCD3E8|V230
V14|Pale Purple|#CEB7D3|V030
RV35|Bright Lilac|#E3C3DA|V150
RV34|Faded Lilac|#ECD1E4|V020
RV23|Pink Wisp|#F4DCE9|RV130
RV04|Light Orchid|#F0C5D9|RV030
BGY02|Pigeon Grey|#B9C3C5|BG9
CG24|Grey|#BBBFBE|CG050
CG02|Light Grey|#E7E7E9|CG030
YGY11|Collingwood Grey|#D5CCC3|WG01
Y62|Sandy Beige|#F5E9D9|E280
E46|Coral Sand|#EABA96|E220
E58|Fawn Brown|#C29A81|E170
E85|Cherry Taupe|#E4C2C0|E050`);

// Kuretake publishes no hex values: these go in as "needs a swatch"
const GANSAI = rows(`
10|White||
11|Natural Beige||
12|Rose Beige||
13|Lilac||
14|Cherry Blossom Pink||
20|Black||
21|Gray||
30|Cadmium Red||
31|Cadmium Scarlet||
32|Red||
33|Cadmium Orange||
34|Rose Madder||
35|Carmine||
36|Rose Madder Deep||
37|Purple||
38|Imperial Violet||
40|Lemon Yellow||
42|Aureolin||
43|Cadmium Yellow||
44|Yellow Ochre||
46|Burnt Sienna||
47|Raw Umber Deep||
48|Greenish Yellow||
50|Malachite||
51|Sap Green Light||
52|Hooker's Green||
53|Sap Green||
54|Olive Green||
55|Viridian||
56|Forest Green||
57|Turquoise Green Deep||
58|Sap Green Deep||
59|Lime Green||
60|Cobalt Blue||
61|Ultramarine Pale||
62|Turquoise Blue||
63|Cerulean Blue||
64|Ultramarine||
66|Prussian Blue||
67|Indigo||
68|Blue Gray Deep||
69|Horizon Blue||
71|Indian Red||
72|Maroon||
90|Gold (metallic)||
91|Bluish Gold (metallic)||
139|Cobalt Violet||
906|White Gold (pearl)||`);

const LINES = [
  { brand: 'Ohuhu', name: 'Honolulu B 48 × Bobbie Goods', medium: 'alcohol_marker', core: 'alcohol', set_size: 48, colors: BOBBIE,
    source_url: 'https://global.ohuhu.com/products/ohuhu-x-bobbie-goods-honolulu-b-48-colors-dual-tips-alcohol-art-markers',
    notes: 'Ohuhu SKU Y30-80405-71. Limited-run set picked by Bobbie Goods; + colorless blender, swatch cards, plastic sheet, bag. 47 of 48 codes are in Honolulu 320; E47 Camel hex comes from the Oahu chart. G410 and E69 differ between Ohuhu charts (Honolulu values used).' },
  { brand: 'Ohuhu', name: 'Honolulu B 48 × Coco Wyo Cozy Mood Kit', medium: 'alcohol_marker', core: 'alcohol', set_size: 48, colors: COCO,
    source_url: 'https://global.ohuhu.com/products/ohuhu-coco-wyo-alcohol-markers-coloring-book-set',
    notes: 'Ohuhu SKU Y30-80406-62. Colors handpicked by Coco Wyo; kit includes The Cozy Collection coloring book (45 pages), stickers, color chart, protective sheet, pen holder. All codes are in Honolulu 320. "Mint Whisp" spelled as on the chart.' },
  { brand: 'Kuretake', name: 'Gansai Tambi 48', medium: 'watercolor', core: 'pan watercolor', set_size: 48, colors: GANSAI,
    source_url: 'https://www.gansaitambi.jp/img/Gansai_Tambi_Pigment_No_chart_2.pdf',
    notes: 'MC20/48V. Traditional Japanese gansai: vivid, opaque-leaning, non-granulating, slight sheen; includes metallics 90, 91, 906. The 36 set plus 12 colors (11, 12, 13, 14, 21, 48, 59, 60, 68, 69, 71, 72). Kuretake publishes no hex values: swatch and sample.' },
  { brand: 'Crayola', name: 'Super Tips & Silly Scents 120', medium: 'washable_marker', core: 'water-based washable', set_size: 120,
    source_url: 'https://www.jennyscrayoncollection.com/2022/03/120-crayola-super-tips-markers-with.html',
    notes: '100 Super Tips + 20 Silly Scents; some colors repeat. Crayola publishes no color list for this edition: check the item number on the box (58-5120 = 2019 box, 585121 = Smash Ups) and add codes from the box.' },
  { brand: 'Crayola', name: 'Inspiration Art Case 140 (Pink)', medium: 'other', core: 'crayons, colored pencils, washable markers', set_size: 124,
    source_url: 'https://crayola.com/products/detail/inspiration-art-case-pink',
    notes: '64 crayons + 20 short colored pencils + 40 washable markers (20 Pip-Squeak + 20 Fine Tip), plus 15 sheets 9 × 13 in paper. Colors not published; crayons are probably the standard 64 (pre-2026 with Indigo).' },
  { brand: 'JusArt', name: 'White Acrylic Paint Marker, Brush Tip', medium: 'acrylic_marker', core: 'water-based acrylic', set_size: 1,
    colors: [{ code: 'White', name: 'White', hex: '#ffffff', alt_code: null }], source_url: 'https://www.amazon.com/dp/B0GMGY83G1',
    notes: 'Opaque, brush tip 1–8 mm, automatic ink control. Highlights over marker and paint.' },
  { brand: 'Uni-ball', name: 'Signo UM-153 Broad', medium: 'gel_pen', core: 'pigment gel', set_size: 1,
    colors: [{ code: 'White', name: 'White', hex: '#ffffff', alt_code: null }], source_url: 'https://www.amazon.com/dp/B085S61PXJ',
    notes: 'Opaque white, broad 1.0 mm. Classic highlight pen.' },
  { brand: 'Royal Talens', name: 'Amsterdam Acrylic Ink 30 ml', medium: 'ink', core: 'water-based acrylic', set_size: null,
    colors: [{ code: '105', name: 'Titanium White', hex: '#ffffff', alt_code: '17201050' }], source_url: 'https://www.amazon.com/dp/B074P6T1TT',
    notes: 'Waterproof once dry, very lightfast. For dip pen or brush highlights.' },
  { brand: 'Amazon Basics', name: 'Fine-Tip Permanent Marker', medium: 'permanent_marker', core: 'permanent ink', set_size: 1,
    colors: [{ code: 'Black', name: 'Black', hex: '#1b1b1d', alt_code: null }], source_url: 'https://www.amazon.com/dp/B0CRDZ5VWX',
    notes: 'Quick-drying, waterproof. Line work and outlines.' },
  { brand: 'ZRIZQ', name: 'Paint by Numbers "Flowers Home" 16×20', medium: 'acrylic_paint', core: 'acrylic', set_size: null,
    source_url: 'https://www.amazon.com/dp/B0CLV2PFLV', notes: 'Numbered acrylic pots for one picture, linen canvas, 3 brushes. Not a palette set.' },
];

const PAPERS = [
  { brand: 'BAOHONG', name: "Artists' Watercolor Block 140 lb", kind: 'watercolor', weight_gsm: 300, surface: 'cold press', tint_hex: '#f9f6ee',
    notes: '100% cotton, acid-free, 9 × 12.2 in, 20 sheets, glued 4 sides.' },
  { brand: 'Strathmore', name: '300 Series Watercolor 140 lb', kind: 'watercolor', weight_gsm: 300, surface: 'cold press', tint_hex: '#f8f5ec',
    notes: '9 × 12 in pad, 24 sheets, acid-free.' },
  { brand: 'Hammermill', name: 'Premium Color Copy Cardstock 60 lb', kind: 'cardstock', weight_gsm: 163, surface: 'smooth', tint_hex: '#fdfdfd',
    notes: 'Letter, 100 bright white, 250 sheets. Good for printing coloring pages and swatch cards.' },
];

const BOOKS = [
  { title: 'How To Color Cute Stuff, Vol. 2', artist: null, source_url: 'https://www.amazon.com/dp/B0FS229634', paper_notes: 'Artist not confirmed yet: please check.' },
  { title: 'How To Color Cozy Things', artist: null, source_url: 'https://www.amazon.com/dp/B0FXN77LSN', paper_notes: 'Artist not confirmed yet: please check.' },
  { title: 'How to Color: A Fun and Easy Step-by-Step Coloring Book', artist: null, source_url: 'https://www.amazon.com/dp/B0F8ZZYRTN', paper_notes: 'Artist not confirmed yet: please check.' },
];

// ---------- her personal stash ----------
const MINE = {
  owned_lines: [
    ['Ohuhu', 'Honolulu B 48 × Bobbie Goods', 'Bought 2026-11-03 (Amazon B0FGPW3P12).'],
    ['Ohuhu', 'Honolulu B 48 × Coco Wyo Cozy Mood Kit', 'Bought 2026-11-03 (Amazon B0GWH8MWJY).'],
    ['Kuretake', 'Gansai Tambi 48', 'Bought 2023-10-04 (Amazon B07TS69L3R).'],
    ['Crayola', 'Super Tips & Silly Scents 120', 'Bought 2024-01-23 (Amazon B0BT88JLPK).'],
    ['Crayola', 'Inspiration Art Case 140 (Pink)', 'Bought 2023-11-29 (Amazon B00TFWOS8Y).'],
    ['JusArt', 'White Acrylic Paint Marker, Brush Tip', 'Pack of 3. Bought 2026-11-10.'],
    ['Uni-ball', 'Signo UM-153 Broad', 'Pack of 3. Bought 2026-11-10.'],
    ['Royal Talens', 'Amsterdam Acrylic Ink 30 ml', 'Bought 2026-11-10.'],
    ['Amazon Basics', 'Fine-Tip Permanent Marker', 'Pack of 4. Bought 2025-12-17.'],
    ['ZRIZQ', 'Paint by Numbers "Flowers Home" 16×20', 'Bought 2024-01-23.'],
  ],
  tools: [
    ['brush', 'Princeton Neptune 4750 Round, size 6 (synthetic squirrel)', 1],
    ['brush', 'Princeton Neptune 4750 Round, size 10', 1],
    ['brush', 'Princeton Neptune 4750 Oval Wash, ½ in', 1],
    ['pen', 'Brause Steno 361 dip-pen nib (pairs with the Amsterdam white ink)', 1],
    ['pencil', 'uni Kuru Toga Elite mechanical pencil kit, 0.5 mm HB', 1],
    ['digital', 'Artist drawing glove (palm rejection)', 2],
  ],
  papers: [
    ['BAOHONG', "Artists' Watercolor Block 140 lb", '9 × 12.2 in block', null],
    ['Strathmore', '300 Series Watercolor 140 lb', '9 × 12 in pad', null],
    ['Hammermill', 'Premium Color Copy Cardstock 60 lb', 'Letter, 250 sheets', 'Ordered 2026-11-24; for printing pages and swatch cards.'],
  ],
  books: [
    ['Coco Wyo', 'Into Gardens', 'owned'],
    ['Coco Wyo', 'How to Draw Patterns', 'owned'],
    ['Coco Wyo', 'The Cozy Mood Coloring Kit (Coco Wyo × Ohuhu)', 'owned'],
    [null, 'How To Color Cute Stuff, Vol. 2', 'owned'],
    [null, 'How To Color Cozy Things', 'owned'],
    [null, 'How to Color: A Fun and Easy Step-by-Step Coloring Book', 'owned'],
  ],
};

// coarse color family (same rules as the app)
function family(hex) {
  if (!hex) return null;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (s < 0.12 || d < 0.06) return l > 0.93 ? 'whites' : 'grays';
  if ((h < 45 || h >= 330) && l < 0.45 && s < 0.6) return 'browns';
  if (h >= 10 && h < 55 && (l < 0.5 || s < 0.45)) return 'browns';
  if (h >= 345 || h < 12) return l > 0.72 ? 'pinks' : 'reds';
  if (h < 40) return 'oranges';
  if (h < 68) return 'yellows';
  if (h < 170) return 'greens';
  if (h < 255) return 'blues';
  if (h < 300) return 'purples';
  return 'pinks';
}
const dq = (v) => { const j = JSON.stringify(v); if (j.includes('$gr$')) throw new Error('tag clash'); return `$gr$${j}$gr$::jsonb`; };

const lines = LINES.map(({ colors, ...l }) => l);
const colors = LINES.flatMap((l) => (l.colors ?? []).map((c, i) => ({ brand: l.brand, line: l.name, ...c, color_family: family(c.hex), sort_order: i })));

const shared = `-- =====================================================================
-- Color Grimoire — update 009: more sets, papers and books (run after 008; safe to re-run)
-- GENERATED by scripts/build-friend-library.mjs. Shared catalog only; nothing personal.
--   Ohuhu × Bobbie Goods 48, Ohuhu × Coco Wyo Cozy Mood 48, Kuretake Gansai Tambi 48,
--   Crayola sets, white highlight pens/ink, black permanent marker, 3 papers, 3 how-to books.
-- =====================================================================
insert into public.brands (name)
select distinct b from jsonb_array_elements_text(${dq([...new Set(LINES.map((l) => l.brand))])}) b
on conflict (name) do nothing;

insert into public.product_lines (brand_id, name, medium, core, set_size, source_url, notes)
select br.id, l.name, l.medium, l.core, l.set_size, l.source_url, l.notes
from jsonb_to_recordset(${dq(lines)}) as l(brand text, name text, medium text, core text, set_size int, source_url text, notes text)
join public.brands br on br.name = l.brand
on conflict (brand_id, name) do nothing;

insert into public.catalog_colors (line_id, code, alt_code, name, hex, color_family, sort_order)
select pl.id, c.code, c.alt_code, c.name, c.hex, c.color_family, c.sort_order
from jsonb_to_recordset(${dq(colors)}) as c(brand text, line text, code text, alt_code text, name text, hex text, color_family text, sort_order int)
join public.brands br on br.name = c.brand
join public.product_lines pl on pl.brand_id = br.id and pl.name = c.line
on conflict (line_id, code) do nothing;

insert into public.papers (brand, name, kind, weight_gsm, surface, tint_hex, notes)
select p.brand, p.name, p.kind, p.weight_gsm, p.surface, p.tint_hex, p.notes
from jsonb_to_recordset(${dq(PAPERS)}) as p(brand text, name text, kind text, weight_gsm int, surface text, tint_hex text, notes text)
where not exists (select 1 from public.papers x where x.name = p.name and x.brand is not distinct from p.brand);

insert into public.books (title, artist, source_url, paper_notes)
select b.title, b.artist, b.source_url, b.paper_notes
from jsonb_to_recordset(${dq(BOOKS)}) as b(title text, artist text, source_url text, paper_notes text)
where not exists (select 1 from public.books x where lower(x.title) = lower(b.title));

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
`;
writeFileSync(new URL('supabase/migrations/009_more_sets_papers_books.sql', root), shared);

const personal = `-- =====================================================================
-- Color Grimoire — personal stash for a friend (from her Amazon purchases, 2023 → 2026)
-- 1) She signs in once (or you add her under Authentication > Users).
-- 2) Run update 008 and 009 first.
-- 3) Replace FRIEND-EMAIL@example.com on line 11 with HER login email, then run. Safe to re-run.
-- Only her account gets these rows; it doesn't touch yours.
-- =====================================================================
do $grimoire$
declare me uuid; d jsonb := ${dq(MINE)};
begin
  select id into me from auth.users where lower(email) = lower('FRIEND-EMAIL@example.com');
  if me is null then raise exception 'No user with that email. Add her under Authentication > Users first, then fix the email on line 11.'; end if;

  insert into public.owned_lines (user_id, line_id, status, notes)
  select me, pl.id, 'owned', o->>2
  from jsonb_array_elements(d->'owned_lines') o
  join public.brands br on br.name = o->>0
  join public.product_lines pl on pl.brand_id = br.id and pl.name = o->>1
  on conflict (user_id, line_id) do nothing;

  insert into public.tools (user_id, category, name, quantity)
  select me, t->>0, t->>1, (t->>2)::int from jsonb_array_elements(d->'tools') t
  where not exists (select 1 from public.tools x where x.user_id = me and x.name = t->>1);

  insert into public.my_papers (user_id, paper_id, size, notes)
  select me, p.id, x->>2, x->>3 from jsonb_array_elements(d->'papers') x
  join public.papers p on p.name = x->>1 and p.brand is not distinct from (x->>0)
  on conflict (user_id, paper_id) do nothing;

  insert into public.my_books (user_id, book_id, status, format)
  select me, b.id, x->>2, 'physical' from jsonb_array_elements(d->'books') x
  join public.books b on lower(b.title) = lower(x->>1) and b.artist is not distinct from (x->>0)
  on conflict (user_id, book_id) do nothing;
end
$grimoire$;
`;
writeFileSync(new URL('supabase/seed-friend-library.sql', root), personal);
console.log(`lines ${lines.length}, colors ${colors.length}, papers ${PAPERS.length}, books ${BOOKS.length}`);
