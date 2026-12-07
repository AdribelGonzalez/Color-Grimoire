-- =====================================================================
-- Color Grimoire — update 032: automatic bookshelves — run once; safe to re-run
--   • a shelf can follow a rule (an artist, a tag, a publisher or a series)
--     and then always shows every book that fits it
-- =====================================================================
alter table public.book_shelves add column if not exists rule jsonb;

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
