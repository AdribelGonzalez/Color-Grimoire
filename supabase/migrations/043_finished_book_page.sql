-- =====================================================================
-- Color Grimoire — update 043: finished pages know their page in the book — run once; safe to re-run
--   • a finished piece can point at the exact page of its book (book_page_id), or
--     just its page number when the book's pages aren't in the app (page_number)
--   • until this is run, finished pages still save with their book, and the page
--     number is only in the title ("Spooky Cutie p.12")
-- =====================================================================
alter table public.finished_pieces add column if not exists book_page_id uuid references public.book_pages(id) on delete set null;
alter table public.finished_pieces add column if not exists page_number int;
create index if not exists finished_pieces_book_page_idx on public.finished_pieces(book_page_id) where book_page_id is not null;

-- pieces that came from a planned page: take the page from the plan
update public.finished_pieces f
   set book_page_id = p.book_page_id, page_number = coalesce(f.page_number, p.page_number)
  from public.projects p
 where f.project_id = p.id and f.book_page_id is null and (p.book_page_id is not null or p.page_number is not null);

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
