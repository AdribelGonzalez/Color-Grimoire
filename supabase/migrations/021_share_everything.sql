-- =====================================================================
-- Color Grimoire — update 021: share more than planned pages — run once; safe to re-run
--   • palettes, blends, patterns, finished pages, inspiration screenshots and the
--     Templates print sheet are shared with your friend by default (yours and theirs),
--     with a switch to keep any one of them "Only me"
--   • new planned pages are shared by default too (pages you already have keep their switch)
--   • friends can see what's shared (and its pictures) and copy it into their own
--     grimoire; they can never change or delete yours
-- =====================================================================
alter table public.palettes        add column if not exists shared boolean not null default true;
alter table public.blends          add column if not exists shared boolean not null default true;
alter table public.patterns        add column if not exists shared boolean not null default true;
alter table public.finished_pieces add column if not exists shared boolean not null default true;
alter table public.inspirations    add column if not exists shared boolean not null default true;
alter table public.print_sheets    add column if not exists shared boolean not null default true;

alter table public.projects alter column shared set default true;

-- friends can read what is shared (owners keep their own "owner" policies for everything else)
drop policy if exists "palettes shared self read" on public.palettes;
create policy "palettes shared self read" on public.palettes for select to authenticated using (shared);
drop policy if exists "palette_colors shared self read" on public.palette_colors;
create policy "palette_colors shared self read" on public.palette_colors for select to authenticated
  using (exists (select 1 from public.palettes p where p.id = palette_colors.palette_id and p.shared));
drop policy if exists "blends shared read" on public.blends;
create policy "blends shared read" on public.blends for select to authenticated using (shared);
drop policy if exists "patterns shared read" on public.patterns;
create policy "patterns shared read" on public.patterns for select to authenticated using (shared);
drop policy if exists "finished shared read" on public.finished_pieces;
create policy "finished shared read" on public.finished_pieces for select to authenticated using (shared);
drop policy if exists "inspirations shared self read" on public.inspirations;
create policy "inspirations shared self read" on public.inspirations for select to authenticated using (shared);
drop policy if exists "print_sheets shared read" on public.print_sheets;
create policy "print_sheets shared read" on public.print_sheets for select to authenticated using (shared);

-- and the pictures that go with them
drop policy if exists "grimoire read shared library" on storage.objects;
create policy "grimoire read shared library" on storage.objects for select to authenticated
  using (bucket_id = 'grimoire' and (
       exists (select 1 from public.patterns x where x.shared and x.image_path = storage.objects.name)
    or exists (select 1 from public.finished_pieces x where x.shared and (x.image_path = storage.objects.name or x.thumb_path = storage.objects.name))
    or exists (select 1 from public.inspirations x where x.shared and (x.image_path = storage.objects.name or x.thumb_path = storage.objects.name))
    or exists (select 1 from public.palettes x where x.shared and x.source_image_path = storage.objects.name)
  ));

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
