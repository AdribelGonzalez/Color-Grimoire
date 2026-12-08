-- =====================================================================
-- Color Grimoire — update 034: two crops for each pattern picture — run once; safe to re-run
--   • a pattern picture is cropped twice: a square for the tall card (image_path, as before)
--     and a wide box, about 3 wide by 2 high, for the small card (wide_path, new)
--   • so on the Templates page either card size prints its own crop
--   • older patterns have no wide crop yet: their small card keeps using the middle of the square
--   • a shared pattern's wide picture can be seen by friends too, like its square one
-- =====================================================================
alter table public.patterns add column if not exists wide_path text;

-- the pictures that go with shared things (same as update 021, plus the pattern's wide picture)
drop policy if exists "grimoire read shared library" on storage.objects;
create policy "grimoire read shared library" on storage.objects for select to authenticated
  using (bucket_id = 'grimoire' and (
       exists (select 1 from public.patterns x where x.shared and (x.image_path = storage.objects.name or x.wide_path = storage.objects.name))
    or exists (select 1 from public.finished_pieces x where x.shared and (x.image_path = storage.objects.name or x.thumb_path = storage.objects.name))
    or exists (select 1 from public.inspirations x where x.shared and (x.image_path = storage.objects.name or x.thumb_path = storage.objects.name))
    or exists (select 1 from public.palettes x where x.shared and x.source_image_path = storage.objects.name)
  ));

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
