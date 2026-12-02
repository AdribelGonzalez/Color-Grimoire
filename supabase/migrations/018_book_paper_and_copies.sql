-- =====================================================================
-- Color Grimoire — update 018: book paper, physical + digital copies — run once; safe to re-run
--   • books: the paper a printed book is made of (shared, like paper notes): Random House
--     paper, standard coloring book paper, cardstock pages…; empty = unknown
--   • my shelf: a book can be several copies at once (physical and digital/scanned)
--   • planned pages: color it in the physical book, or print the page on my own paper
-- =====================================================================

-- 1) the paper inside the printed book
alter table public.books add column if not exists paper_id uuid references public.papers(id) on delete set null;

-- a book paper for thick, cardstock-like pages (the kind Bobbie Goods books use)
insert into public.papers (brand, name, kind, surface, notes)
  select null, 'Cardstock book pages', 'coloring_book', 'smooth', 'Thick, cardstock-like pages, like Bobbie Goods books.'
  where not exists (select 1 from public.papers where name = 'Cardstock book pages' and brand is not distinct from null);

-- 2) my copies of a book: physical, scanned and/or digital ("format" stays as the main one)
alter table public.my_books add column if not exists formats text[] not null default '{}';
update public.my_books set formats = array[format] where formats = '{}';
do $$ begin
  alter table public.my_books add constraint my_books_formats_chk check (formats <@ array['physical','scanned','digital']::text[]);
exception when duplicate_object then null; end $$;

-- 3) where I'll color a planned page: in the physical book, or on a printout
alter table public.projects add column if not exists color_on text;
do $$ begin
  alter table public.projects add constraint projects_color_on_chk check (color_on in ('book','print'));
exception when duplicate_object then null; end $$;

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
