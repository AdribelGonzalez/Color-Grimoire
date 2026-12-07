-- =====================================================================
-- Color Grimoire — update 028: merge duplicate books — run once; safe to re-run
--   • merge_books(keep, dup): moves everything that points at `dup` (shelf
--     entries, pages, planned pages, finished pages, inspiration…, for every
--     user) onto `keep`, fills keep's empty details from dup, then removes the
--     now-empty dup. Nothing is deleted except the duplicate catalog row
--     (that delete is logged in catalog_history like any other).
--   • when someone has both books on their shelf, the two shelf entries
--     become one: copies, tags and notes are combined; owned/finished wins
--     over wishlist.
-- =====================================================================
create or replace function public.merge_books(keep uuid, dup uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  k public.books;
  d public.books;
  r record;
  fk record;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if keep = dup then raise exception 'pick a different book'; end if;
  select * into k from books where id = keep for update;
  select * into d from books where id = dup for update;
  if k.id is null or d.id is null then raise exception 'book not found'; end if;

  -- 1) keep's empty details come from the duplicate
  update books set
    artist      = coalesce(k.artist, d.artist),
    series      = coalesce(k.series, d.series),
    year        = coalesce(k.year, d.year),
    isbn        = coalesce(k.isbn, d.isbn),
    page_count  = coalesce(k.page_count, d.page_count),
    paper_notes = coalesce(k.paper_notes, d.paper_notes),
    cover_url   = coalesce(k.cover_url, d.cover_url),
    cover_path  = coalesce(k.cover_path, d.cover_path),
    publisher   = coalesce(k.publisher, d.publisher),
    imprint     = coalesce(k.imprint, d.imprint),
    description = coalesce(k.description, d.description),
    pub_date    = coalesce(k.pub_date, d.pub_date),
    source_url  = coalesce(k.source_url, d.source_url),
    editions    = coalesce(k.editions, d.editions),
    paper_id    = coalesce(k.paper_id, d.paper_id)
  where id = keep;

  -- 2) shelf entries: combine where a user has both, move the rest
  for r in
    select a.id as kid, b.id as did,
           a.status as ks, b.status as ds,
           a.format as kf, b.format as df,
           a.formats as kfs, b.formats as dfs,
           a.tags as kt, b.tags as dt,
           a.drive_url as kd, b.drive_url as dd,
           a.notes as kn, b.notes as dn
    from my_books a join my_books b on b.user_id = a.user_id
    where a.book_id = keep and b.book_id = dup
  loop
    update my_books set
      status = case when 'finished' in (r.ks, r.ds) then 'finished'
                    when 'owned' in (r.ks, r.ds) then 'owned' else 'wishlist' end,
      format = case when r.ks = 'wishlist' and r.ds <> 'wishlist' then r.df else r.kf end,
      formats = array(select distinct x from unnest(coalesce(r.kfs, '{}') || coalesce(r.dfs, '{}')) x order by x),
      tags = array(select distinct x from unnest(coalesce(r.kt, '{}') || coalesce(r.dt, '{}')) x order by x),
      drive_url = coalesce(r.kd, r.dd),
      notes = case when r.kn is null then r.dn
                   when r.dn is null or r.dn = r.kn then r.kn
                   else r.kn || E'\n' || r.dn end
    where id = r.kid;
    delete from my_books where id = r.did;
  end loop;
  update my_books set book_id = keep where book_id = dup;

  -- 3) everything else that points at a book (pages, planned pages, finished, inspiration…)
  for fk in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.books'::regclass
      and array_length(c.conkey, 1) = 1
      and c.conrelid <> 'public.my_books'::regclass
  loop
    execute format('update %s set %I = $1 where %I = $2', fk.tbl, fk.col, fk.col) using keep, dup;
  end loop;

  -- 4) the duplicate is empty now
  delete from books where id = dup;
end $$;

revoke all on function public.merge_books(uuid, uuid) from public, anon;
grant execute on function public.merge_books(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
