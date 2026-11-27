-- =====================================================================
-- Color Grimoire — update 003 (run once in Supabase → SQL Editor; safe to re-run)
--   • Book pages: pages imported from PDFs or photos, ready to plan and print (private)
--   • Book format on my shelf: physical / scanned / digital
--   • Book covers (shared, small images in storage under covers/)
--   • Planned pages can be shared with friends (read-only, incl. pins and photo)
-- =====================================================================

-- 1) my book format
alter table public.my_books add column if not exists format text not null default 'physical';
do $$ begin
  alter table public.my_books add constraint my_books_format_chk check (format in ('physical','scanned','digital'));
exception when duplicate_object then null; end $$;
-- books that already link to a scanned PDF in Drive start out as "scanned"
update public.my_books set format = 'scanned' where drive_url is not null and format = 'physical';

-- 2) shared covers
alter table public.books add column if not exists cover_path text;

-- 3) book pages (private)
create table if not exists public.book_pages (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id     uuid references public.books(id) on delete set null,
  page_number int,
  title       text,
  image_path  text not null,
  source      text not null default 'pdf' check (source in ('pdf','photo')),
  created_at  timestamptz not null default now()
);
create index if not exists book_pages_book_idx on public.book_pages(user_id, book_id, page_number);
alter table public.book_pages enable row level security;
drop policy if exists "book_pages owner" on public.book_pages;
create policy "book_pages owner" on public.book_pages for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 4) sharing planned pages
alter table public.projects add column if not exists shared boolean not null default false;
alter table public.projects add column if not exists book_page_id uuid references public.book_pages(id) on delete set null;
alter table public.projects add column if not exists page_number int;

drop policy if exists "projects shared read" on public.projects;
create policy "projects shared read" on public.projects for select to authenticated using (shared);

drop policy if exists "project_pins shared read" on public.project_pins;
create policy "project_pins shared read" on public.project_pins for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.shared));

-- friends can also see the palette linked to a shared page (read-only)
drop policy if exists "palettes shared read" on public.palettes;
create policy "palettes shared read" on public.palettes for select to authenticated
  using (exists (select 1 from public.projects p where p.palette_id = palettes.id and p.shared));
drop policy if exists "palette_colors shared read" on public.palette_colors;
create policy "palette_colors shared read" on public.palette_colors for select to authenticated
  using (exists (select 1 from public.projects p where p.palette_id = palette_colors.palette_id and p.shared));

-- 5) storage: shared page photos + shared covers
drop policy if exists "grimoire read shared pages" on storage.objects;
create policy "grimoire read shared pages" on storage.objects for select to authenticated
  using (bucket_id = 'grimoire' and exists (
    select 1 from public.projects p
     where p.shared and (p.image_path = storage.objects.name or p.finished_image_path = storage.objects.name)));

drop policy if exists "grimoire covers read" on storage.objects;
drop policy if exists "grimoire covers insert" on storage.objects;
drop policy if exists "grimoire covers update" on storage.objects;
create policy "grimoire covers read" on storage.objects for select to authenticated
  using (bucket_id = 'grimoire' and (storage.foldername(name))[1] = 'covers');
create policy "grimoire covers insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'grimoire' and (storage.foldername(name))[1] = 'covers');
create policy "grimoire covers update" on storage.objects for update to authenticated
  using (bucket_id = 'grimoire' and (storage.foldername(name))[1] = 'covers');

-- page images are larger than photos (they're printed), allow up to 8 MB per file
update storage.buckets set file_size_limit = 8388608 where id = 'grimoire';

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
