-- =====================================================================
-- Color Grimoire — update 002 (run once in Supabase → SQL Editor; safe to re-run)
--   • "How it looks on paper" color + tags become SHARED on each catalog color
--     (copied over from what you already set privately)
--   • Shared notes on a pair of colors ("R014 vs Polychromos 219 …")
--   • Palettes: reference image + source link; palette colors remember the supply
--   • Everyone can see each other's display name (for note authors)
-- =====================================================================

-- 1) shared paper color + tags on catalog colors
alter table public.catalog_colors add column if not exists paper_hex text;
alter table public.catalog_colors add column if not exists tags text[] not null default '{}';
do $$ begin
  alter table public.catalog_colors add constraint catalog_colors_paper_hex_chk check (paper_hex ~* '^#[0-9a-f]{6}$');
exception when duplicate_object then null; end $$;

-- copy what was saved privately into the shared catalog (first one wins for the color)
update public.catalog_colors c
   set paper_hex = s.paper_hex
  from public.stash_items s
 where s.catalog_color_id = c.id and s.paper_hex is not null and c.paper_hex is null;

update public.catalog_colors c
   set tags = (select array(select distinct t from unnest(c.tags || agg.tags) t order by t))
  from (select catalog_color_id, array_agg(distinct t) tags
          from public.stash_items, unnest(tags) t
         where catalog_color_id is not null
         group by catalog_color_id) agg
 where agg.catalog_color_id = c.id;

update public.stash_items set paper_hex = null, tags = '{}'
 where catalog_color_id is not null and (paper_hex is not null or cardinality(tags) > 0);

-- 2) shared notes about a combination of two supplies
create table if not exists public.pair_notes (
  id         uuid primary key default gen_random_uuid(),
  key_a      text not null,              -- 'c:<catalog color id>' or 's:<stash item id>', key_a < key_b
  key_b      text not null,
  label_a    text,                       -- e.g. 'Ohuhu Honolulu 344 R014' (readable in backups)
  label_b    text,
  note       text not null,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (key_a < key_b)
);
create index if not exists pair_notes_a_idx on public.pair_notes(key_a);
create index if not exists pair_notes_b_idx on public.pair_notes(key_b);
alter table public.pair_notes enable row level security;
drop policy if exists "pair_notes read" on public.pair_notes;
drop policy if exists "pair_notes insert" on public.pair_notes;
drop policy if exists "pair_notes update own" on public.pair_notes;
drop policy if exists "pair_notes delete own" on public.pair_notes;
create policy "pair_notes read" on public.pair_notes for select to authenticated using (true);
create policy "pair_notes insert" on public.pair_notes for insert to authenticated with check (created_by = auth.uid());
create policy "pair_notes update own" on public.pair_notes for update to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());
create policy "pair_notes delete own" on public.pair_notes for delete to authenticated using (created_by = auth.uid());
drop trigger if exists pair_notes_touch on public.pair_notes;
create trigger pair_notes_touch before update on public.pair_notes
  for each row execute function public.touch_updated_at();

-- 3) palettes: source link + which supply a color came from
alter table public.palettes add column if not exists source_url text;
alter table public.palette_colors add column if not exists source_key text;

-- 4) display names are visible to other signed-in users (only name + theme live there)
drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated using (true);

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
