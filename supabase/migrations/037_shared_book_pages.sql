-- =====================================================================
-- Color Grimoire — update 037: book pages my friend can see — run once; safe to re-run
--   • a page I add in the planner from a photo goes into its book's pages, and is
--     shared, so my friend opening the same book sees it there (and can plan or
--     print it; only I can change or delete it)
--   • pages imported from a PDF stay private, so nobody sees the same book twice
--   • until this is run, planner photos still go into the book, just not shared
-- =====================================================================
alter table public.book_pages add column if not exists shared boolean not null default false;

drop policy if exists "book_pages shared read" on public.book_pages;
create policy "book_pages shared read" on public.book_pages for select to authenticated using (shared);

-- and their pictures
drop policy if exists "grimoire read shared book pages" on storage.objects;
create policy "grimoire read shared book pages" on storage.objects for select to authenticated
  using (bucket_id = 'grimoire' and exists (select 1 from public.book_pages x where x.shared and x.image_path = storage.objects.name));

notify pgrst, 'reload schema';
