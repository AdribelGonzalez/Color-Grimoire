-- =====================================================================
-- Color Grimoire — update 023: tags on books, blends and finished pages — safe to re-run
--   • my_books (your shelf), blends and finished_pieces get tags like everything else,
--     so a mood ("spring", "cozy") in More → Tags gathers them too
-- =====================================================================
alter table public.my_books        add column if not exists tags text[] not null default '{}';
alter table public.blends          add column if not exists tags text[] not null default '{}';
alter table public.finished_pieces add column if not exists tags text[] not null default '{}';

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
