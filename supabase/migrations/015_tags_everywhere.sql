-- =====================================================================
-- Color Grimoire — update 015: categories + tags on inspiration, tags on pages — safe to re-run
--   • inspiration: a category (finished page, effect, technique, tutorial, palette, reference) + tags
--   • planned pages and book pages get tags too, so Tags (More → Tags) can gather everything
--     tagged "coastal": colors, palettes, inspiration and pages in one view
-- =====================================================================
alter table public.inspirations add column if not exists category text not null default 'finished_page';
alter table public.inspirations drop constraint if exists inspirations_category_check;
alter table public.inspirations add constraint inspirations_category_check
  check (category in ('finished_page','effect','technique','tutorial','palette','reference'));
alter table public.inspirations add column if not exists tags text[] not null default '{}';
create index if not exists inspirations_tags_idx on public.inspirations using gin (tags);

alter table public.projects   add column if not exists tags text[] not null default '{}';
alter table public.book_pages add column if not exists tags text[] not null default '{}';

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
