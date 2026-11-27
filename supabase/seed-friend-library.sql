-- =====================================================================
-- Color Grimoire — personal stash for a friend (from her Amazon purchases, 2023 → 2026)
-- 1) She signs in once (or you add her under Authentication > Users).
-- 2) Run update 008 and 009 first.
-- 3) Replace FRIEND-EMAIL@example.com on line 11 with HER login email, then run. Safe to re-run.
-- Only her account gets these rows; it doesn't touch yours.
-- =====================================================================
do $grimoire$
declare me uuid; d jsonb := $gr${"owned_lines":[["Ohuhu","Honolulu B 48 × Bobbie Goods","Bought 2026-11-03 (Amazon B0FGPW3P12)."],["Ohuhu","Honolulu B 48 × Coco Wyo Cozy Mood Kit","Bought 2026-11-03 (Amazon B0GWH8MWJY)."],["Kuretake","Gansai Tambi 48","Bought 2023-10-04 (Amazon B07TS69L3R)."],["Crayola","Super Tips & Silly Scents 120","Bought 2024-01-23 (Amazon B0BT88JLPK)."],["Crayola","Inspiration Art Case 140 (Pink)","Bought 2023-11-29 (Amazon B00TFWOS8Y)."],["JusArt","White Acrylic Paint Marker, Brush Tip","Pack of 3. Bought 2026-11-10."],["Uni-ball","Signo UM-153 Broad","Pack of 3. Bought 2026-11-10."],["Royal Talens","Amsterdam Acrylic Ink 30 ml","Bought 2026-11-10."],["Amazon Basics","Fine-Tip Permanent Marker","Pack of 4. Bought 2025-12-17."],["ZRIZQ","Paint by Numbers \"Flowers Home\" 16×20","Bought 2024-01-23."]],"tools":[["brush","Princeton Neptune 4750 Round, size 6 (synthetic squirrel)",1],["brush","Princeton Neptune 4750 Round, size 10",1],["brush","Princeton Neptune 4750 Oval Wash, ½ in",1],["pen","Brause Steno 361 dip-pen nib (pairs with the Amsterdam white ink)",1],["pencil","uni Kuru Toga Elite mechanical pencil kit, 0.5 mm HB",1],["digital","Artist drawing glove (palm rejection)",2]],"papers":[["BAOHONG","Artists' Watercolor Block 140 lb","9 × 12.2 in block",null],["Strathmore","300 Series Watercolor 140 lb","9 × 12 in pad",null],["Hammermill","Premium Color Copy Cardstock 60 lb","Letter, 250 sheets","Ordered 2026-11-24; for printing pages and swatch cards."]],"books":[["Coco Wyo","Into Gardens","owned"],["Coco Wyo","How to Draw Patterns","owned"],["Coco Wyo","The Cozy Mood Coloring Kit (Coco Wyo × Ohuhu)","owned"],[null,"How To Color Cute Stuff, Vol. 2","owned"],[null,"How To Color Cozy Things","owned"],[null,"How to Color: A Fun and Easy Step-by-Step Coloring Book","owned"]]}$gr$::jsonb;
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
