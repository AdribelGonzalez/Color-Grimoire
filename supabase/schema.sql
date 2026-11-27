-- =====================================================================
-- Color Grimoire — Supabase schema
-- Run once in Supabase Dashboard → SQL Editor (safe to re-run),
-- then run every file in supabase/migrations/ in order.
--
-- Two kinds of data:
--   CATALOG (shared): brands, product lines, every color in a line, papers,
--     coloring books. Any signed-in user can read, add and edit (every edit
--     is logged in catalog_history). Only the person who added a row can
--     delete it; seeded rows (created_by IS NULL) can't be deleted in-app.
--   PERSONAL (private): your stash, palettes, projects, pins, paper tests,
--     photos. Only the owner (auth.uid()) can see or touch them.
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------- helpers ----------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

-- ---------- profiles ----------
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  theme        text not null default 'system' check (theme in ('day','night','system')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, split_part(new.email, '@', 1))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- =====================================================================
-- CATALOG (shared)
-- =====================================================================
create table if not exists public.brands (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,                 -- 'Ohuhu', 'Arrtx', 'Faber-Castell'
  website    text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.product_lines (
  id          uuid primary key default gen_random_uuid(),
  brand_id    uuid not null references public.brands(id) on delete cascade,
  name        text not null,                       -- 'Honolulu B 320', 'Polychromos'
  medium      text not null check (medium in
               ('alcohol_marker','acrylic_marker','gel_pen','colored_pencil',
                'pastel_pencil','gouache','watercolor','blender','other')),
  core        text,                                -- 'alcohol','oil','wax','acrylic','chalk/pastel'
  set_size    int,
  source_url  text,                                -- where the color data came from
  notes       text,
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (brand_id, name)
);

create table if not exists public.catalog_colors (
  id            uuid primary key default gen_random_uuid(),
  line_id       uuid not null references public.product_lines(id) on delete cascade,
  code          text not null,                     -- 'R014', '101', 'PC1083'
  alt_code      text,                              -- old/legacy code ('R2')
  name          text,
  hex           text check (hex ~* '^#[0-9a-f]{6}$'),   -- null = "needs a swatch"
  family        text,                              -- brand family ('Dusty Pinks')
  color_family  text check (color_family in
                 ('reds','pinks','oranges','yellows','greens','blues','purples',
                  'browns','grays','whites','metallics')),
  lightfastness text,                              -- '***', 'LFI', 'ASTM I'
  sort_order    int,
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (line_id, code)
);
alter table public.catalog_colors alter column hex drop not null;
create index if not exists catalog_colors_line_idx on public.catalog_colors(line_id);

create table if not exists public.papers (
  id         uuid primary key default gen_random_uuid(),
  brand      text,
  name       text not null,                        -- 'Bristol Vellum', 'Coloring book paper'
  kind       text check (kind in ('cardstock','coloring_book','bristol','mixed_media',
                                  'watercolor','sketch','marker','other')),
  weight_gsm int,
  surface    text,                                 -- 'smooth','vellum','hot press','tooth'
  tint_hex   text check (tint_hex ~* '^#[0-9a-f]{6}$'),  -- paper color for the simulator
  notes      text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.books (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  artist      text,                                -- 'Coco Wyo', 'Jade Summer', 'Bobbie Goods'
  series      text,
  year        int,
  isbn        text,
  page_count  int,
  paper_notes text,                                -- 'single-sided, thin; bleeds with alcohol'
  cover_url   text,
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists books_artist_idx on public.books(artist);

-- =====================================================================
-- PERSONAL (private, owner-only)
-- =====================================================================
-- Which sets/lines I own (a 120 Polychromos set, Honolulu 320...)
create table if not exists public.owned_lines (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  line_id    uuid not null references public.product_lines(id) on delete cascade,
  status     text not null default 'owned' check (status in ('owned','incoming','wishlist')),
  owns_full_set boolean not null default true,
  notes      text,
  created_at timestamptz not null default now(),
  unique (user_id, line_id)
);

-- My individual supplies. Either points at a catalog color, or is fully custom.
create table if not exists public.stash_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  catalog_color_id uuid references public.catalog_colors(id) on delete set null,
  medium      text not null,
  brand       text,
  line        text,
  code        text,
  name        text,
  hex         text check (hex ~* '^#[0-9a-f]{6}$'),                -- official/preview hex (null = needs a swatch)
  paper_hex   text check (paper_hex ~* '^#[0-9a-f]{6}$'),           -- my "how it looks on paper" tweak
  color_family text,
  tags        text[] not null default '{}',                         -- 'skin tones','shadows'...
  quantity    int not null default 1,
  status      text not null default 'owned' check (status in ('owned','incoming','wishlist','empty')),
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.stash_items alter column hex drop not null;
create index if not exists stash_user_idx on public.stash_items(user_id);
create unique index if not exists stash_user_catalog_uidx
  on public.stash_items(user_id, catalog_color_id) where catalog_color_id is not null;
drop trigger if exists stash_touch on public.stash_items;
create trigger stash_touch before update on public.stash_items
  for each row execute function public.touch_updated_at();

-- Tools & accessories that aren't colors (brushes, sharpeners, blenders)
create table if not exists public.tools (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category   text,                                 -- 'brush','blender','sharpener','eraser'
  name       text not null,
  quantity   int not null default 1,
  notes      text,
  created_at timestamptz not null default now()
);

create table if not exists public.my_papers (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  paper_id   uuid not null references public.papers(id) on delete cascade,
  size       text,                                 -- '11x14 pad'
  notes      text,                                 -- my swatch-test notes
  best_with  text[] not null default '{}',         -- media that work well
  created_at timestamptz not null default now(),
  unique (user_id, paper_id)
);

create table if not exists public.my_books (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id    uuid not null references public.books(id) on delete cascade,
  status     text not null default 'owned' check (status in ('owned','wishlist','finished')),
  drive_url  text,                                 -- link to my scanned PDF in Google Drive
  notes      text,
  created_at timestamptz not null default now(),
  unique (user_id, book_id)
);

create table if not exists public.palettes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null,
  tags       text[] not null default '{}',
  source_image_path text,                          -- storage path, null once discarded
  notes      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists palettes_touch on public.palettes;
create trigger palettes_touch before update on public.palettes
  for each row execute function public.touch_updated_at();

create table if not exists public.palette_colors (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  palette_id uuid not null references public.palettes(id) on delete cascade,
  hex        text not null check (hex ~* '^#[0-9a-f]{6}$'),
  label      text,
  position   int not null default 0
);
create index if not exists palette_colors_palette_idx on public.palette_colors(palette_id);

create table if not exists public.projects (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title      text not null,
  book_id    uuid references public.books(id) on delete set null,
  book_name  text,                                 -- free text fallback
  palette_id uuid references public.palettes(id) on delete set null,
  paper_id   uuid references public.papers(id) on delete set null,
  status     text not null default 'planning' check (status in ('planning','in_progress','finished')),
  image_path text,                                 -- line-art photo in storage
  finished_image_path text,
  notes      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists projects_touch on public.projects;
create trigger projects_touch before update on public.projects
  for each row execute function public.touch_updated_at();

create table if not exists public.project_pins (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  stash_item_id uuid references public.stash_items(id) on delete set null,
  hex        text not null check (hex ~* '^#[0-9a-f]{6}$'),
  label      text not null,                        -- 'Y110'
  x          numeric(6,3) not null check (x between 0 and 100),
  y          numeric(6,3) not null check (y between 0 and 100),
  note       text,
  created_at timestamptz not null default now()
);
create index if not exists pins_project_idx on public.project_pins(project_id);

-- Paper Lab: real photo of a swatch on a paper
create table if not exists public.paper_tests (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  paper_id   uuid references public.papers(id) on delete set null,
  stash_item_id uuid references public.stash_items(id) on delete set null,
  image_path text,
  bleeding   smallint check (bleeding between 0 and 5),
  feathering smallint check (feathering between 0 and 5),
  vibrancy   smallint check (vibrancy between 0 and 5),
  layers     smallint,
  notes      text,
  created_at timestamptz not null default now()
);

-- Match ratings (carried over from the prototype's "Rate" feature)
create table if not exists public.match_feedback (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  target_hex text not null,
  catalog_color_id uuid references public.catalog_colors(id) on delete cascade,
  verdict    text not null check (verdict in ('twin','close','far')),
  how        text[] not null default '{}',         -- 'darker','duller'...
  paper_id   uuid references public.papers(id) on delete set null,
  note       text,
  created_at timestamptz not null default now()
);

-- Edit history for the shared catalog (so a mistaken edit can be reverted)
create table if not exists public.catalog_history (
  id         bigint generated always as identity primary key,
  table_name text not null,
  row_id     uuid not null,
  action     text not null,                        -- 'UPDATE' | 'DELETE'
  old_row    jsonb not null,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now()
);
alter table public.catalog_history enable row level security;
drop policy if exists "catalog_history read" on public.catalog_history;
create policy "catalog_history read" on public.catalog_history for select to authenticated using (true);

create or replace function public.log_catalog_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into catalog_history (table_name, row_id, action, old_row, changed_by)
  values (tg_table_name, old.id, tg_op, to_jsonb(old), auth.uid());
  if tg_op = 'UPDATE' then
    new.updated_by = auth.uid();
    new.updated_at = now();
    new.created_by = old.created_by;               -- can't take over someone's row
    return new;
  end if;
  return old;
end $$;

-- =====================================================================
-- ROW LEVEL SECURITY
-- =====================================================================
do $$
declare t text;
begin
  -- shared catalog: every signed-in user can read, add AND edit any entry.
  -- Delete is limited to whoever added the row (seeded rows can't be deleted
  -- from the app) so nobody wipes a whole set by accident. Every edit is
  -- logged in catalog_history so a bad change can be undone.
  foreach t in array array['brands','product_lines','catalog_colors','papers','books'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%1$s read" on public.%1$I', t);
    execute format('drop policy if exists "%1$s insert" on public.%1$I', t);
    execute format('drop policy if exists "%1$s update own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s update" on public.%1$I', t);
    execute format('drop policy if exists "%1$s delete own" on public.%1$I', t);
    execute format('create policy "%1$s read" on public.%1$I for select to authenticated using (true)', t);
    execute format('create policy "%1$s insert" on public.%1$I for insert to authenticated with check (created_by = auth.uid())', t);
    execute format('create policy "%1$s update" on public.%1$I for update to authenticated using (true) with check (true)', t);
    execute format('create policy "%1$s delete own" on public.%1$I for delete to authenticated using (created_by = auth.uid())', t);
    execute format('alter table public.%I add column if not exists updated_by uuid references auth.users(id) on delete set null', t);
    execute format('alter table public.%I add column if not exists updated_at timestamptz not null default now()', t);
    execute format('drop trigger if exists %1$s_audit on public.%1$I', t);
    execute format('create trigger %1$s_audit before update or delete on public.%1$I for each row execute function public.log_catalog_change()', t);
  end loop;

  -- personal tables: owner only
  foreach t in array array['owned_lines','stash_items','tools','my_papers','my_books','palettes',
                           'palette_colors','projects','project_pins','paper_tests','match_feedback'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%1$s owner" on public.%1$I', t);
    execute format('create policy "%1$s owner" on public.%1$I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

alter table public.profiles enable row level security;
drop policy if exists "profiles self" on public.profiles;
create policy "profiles self" on public.profiles for all to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Child rows must belong to a parent you own (stops attaching pins to someone else's project)
create or replace function public.check_pin_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from projects where id = new.project_id and user_id = new.user_id) then
    raise exception 'project not owned';
  end if;
  return new;
end $$;
create or replace function public.check_palette_color_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from palettes where id = new.palette_id and user_id = new.user_id) then
    raise exception 'palette not owned';
  end if;
  return new;
end $$;
drop trigger if exists pins_owner on public.project_pins;
create trigger pins_owner before insert or update on public.project_pins
  for each row execute function public.check_pin_owner();
drop trigger if exists palcolors_owner on public.palette_colors;
create trigger palcolors_owner before insert or update on public.palette_colors
  for each row execute function public.check_palette_color_owner();
drop function if exists public.check_parent_owner();

-- =====================================================================
-- STORAGE — one private bucket, files live under <user_id>/...
--   <uid>/projects/<project_id>.webp
--   <uid>/palettes/<palette_id>.webp   (deleted after extraction if you choose)
--   <uid>/paper-tests/<id>.webp
-- Images are served via short-lived signed URLs, never public links.
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('grimoire', 'grimoire', false, 5242880, array['image/webp','image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "grimoire read own"   on storage.objects;
drop policy if exists "grimoire insert own" on storage.objects;
drop policy if exists "grimoire update own" on storage.objects;
drop policy if exists "grimoire delete own" on storage.objects;
create policy "grimoire read own" on storage.objects for select to authenticated
  using (bucket_id = 'grimoire' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "grimoire insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'grimoire' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "grimoire update own" on storage.objects for update to authenticated
  using (bucket_id = 'grimoire' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "grimoire delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'grimoire' and (storage.foldername(name))[1] = auth.uid()::text);
