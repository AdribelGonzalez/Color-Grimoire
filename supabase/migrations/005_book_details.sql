-- =====================================================================
-- Color Grimoire — update 005: richer book details (run once; safe to re-run)
--   publisher / imprint / description / release date / where the info came from
-- The Coco Wyo catalog itself is loaded by 006_coco_wyo_catalog.sql.
-- =====================================================================
alter table public.books add column if not exists publisher   text;   -- 'Penguin Random House', 'Self-published'
alter table public.books add column if not exists imprint     text;   -- 'Random House Books for Young Readers'
alter table public.books add column if not exists description text;
alter table public.books add column if not exists pub_date    date;
alter table public.books add column if not exists source_url  text;
alter table public.books add column if not exists editions    text;   -- free text: other editions / ISBNs

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
