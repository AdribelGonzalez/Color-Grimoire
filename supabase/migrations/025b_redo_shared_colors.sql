-- =====================================================================
-- Color Grimoire — update 025b: redo shared colors — run once, all of it
--   PART 1 undoes the first 025: brings back the 621 copies it removed (with
--   their own id, hex and old code), and puts my stash back on them.
--   PART 2 builds it again, stricter:
--   • a set belongs to a color system. Only sets of the same color system,
--     brand and kind of supply can share colors. The only system for now is
--     'ohuhu-alcohol': Honolulu 344, Honolulu B 320, Oahu 320 and the
--     Honolulu B 48 kits (groups taken from the same big chart)
--   • alcohol and acrylic never mix, and Akaka, Kahuku, Kaala, pencils and
--     every other set keep their own colors, even when a code repeats
--   • a guard in the database refuses any color joining a set of another
--     brand, kind or color system, so it can't happen again
--   • new sets have no color system, so they never merge unless we give
--     them one on purpose
--   All in one transaction: if anything fails, nothing changes.
-- =====================================================================
begin;

-- ===================== PART 1: undo the first 025 =====================
-- the copies 025 removed: deleted rows whose id is gone and whose set now lists a color with that code
create temp table _undo on commit drop as
select h.row_id as id, h.old_row, h.changed_at,
       k.id as kept_id
  from public.catalog_history h
  join public.catalog_color_sets s on s.line_id = (h.old_row->>'line_id')::uuid
  join public.catalog_colors k on k.id = s.color_id and k.code = h.old_row->>'code'
 where h.table_name = 'catalog_colors' and h.action = 'DELETE'
   and not exists (select 1 from public.catalog_colors x where x.id = h.row_id);


-- stop the triggers 025 added
drop trigger if exists catalog_colors_join_set on public.catalog_colors;
drop trigger if exists catalog_color_sets_left on public.catalog_color_sets;
drop trigger if exists product_lines_rehome on public.product_lines;

-- 1) the copies come back, exactly as they were
insert into public.catalog_colors
select (jsonb_populate_record(null::public.catalog_colors, u.old_row)).* from _undo u
on conflict (id) do nothing;

-- 2) kept colors get back the values they had before 025 filled gaps
update public.catalog_colors c set
  hex = o.hex, paper_hex = o.paper_hex, name = o.name, alt_code = o.alt_code, family = o.family,
  color_family = o.color_family, lightfastness = o.lightfastness, tags = o.tags
from (
  select distinct on (h.row_id) h.row_id, (jsonb_populate_record(null::public.catalog_colors, h.old_row)).*
    from public.catalog_history h
   where h.table_name = 'catalog_colors' and h.action = 'UPDATE'
     and h.changed_at in (select changed_at from _undo)
     and h.row_id in (select kept_id from _undo)
   order by h.row_id, h.id
) o
where c.id = o.row_id;

-- 3) stash rows saved from a set go back to that set's copy (they remember brand, set and code)
update public.stash_items s set catalog_color_id = c.id
  from public.catalog_colors c
  join public.product_lines pl on pl.id = c.line_id
  join public.brands b on b.id = pl.brand_id
 where s.catalog_color_id in (select kept_id from _undo)
   and c.id in (select id from _undo)
   and s.line = pl.name and s.brand = b.name and s.code = c.code
   and not exists (select 1 from public.stash_items x where x.user_id = s.user_id and x.catalog_color_id = c.id);

-- 4) remove what 025 added
drop function if exists public.merge_shared_colors();
drop function if exists public.cg_remap_ids(text);
drop function if exists public.catalog_color_join_set();
drop function if exists public.catalog_color_left_set();
drop function if exists public.product_line_rehome_colors();
drop table if exists public.catalog_color_sets;

-- ===================== PART 2: shared colors, stricter =====================

-- 1) color systems: sets that pick their colors from the same chart
alter table public.product_lines add column if not exists color_system text;
update public.product_lines pl set color_system = 'ohuhu-alcohol'
  from public.brands b
 where b.id = pl.brand_id and b.name = 'Ohuhu' and pl.medium = 'alcohol_marker'
   and pl.name ~* '^(honolulu|oahu)' and pl.color_system is null;

-- which sets each color is in
create table if not exists public.catalog_color_sets (
  color_id   uuid not null references public.catalog_colors(id) on delete cascade,
  line_id    uuid not null references public.product_lines(id) on delete cascade,
  alt_code   text,                                  -- this set's old code
  sort_order int,                                   -- place on this set's chart
  created_at timestamptz not null default now(),
  primary key (color_id, line_id)
);
create index if not exists catalog_color_sets_line_idx on public.catalog_color_sets(line_id);

alter table public.catalog_color_sets enable row level security;
drop policy if exists "catalog_color_sets read" on public.catalog_color_sets;
drop policy if exists "catalog_color_sets insert" on public.catalog_color_sets;
drop policy if exists "catalog_color_sets delete" on public.catalog_color_sets;
create policy "catalog_color_sets read" on public.catalog_color_sets for select to authenticated using (true);
create policy "catalog_color_sets insert" on public.catalog_color_sets for insert to authenticated with check (true);
create policy "catalog_color_sets delete" on public.catalog_color_sets for delete to authenticated using (true);

insert into public.catalog_color_sets (color_id, line_id, alt_code, sort_order)
  select id, line_id, alt_code, sort_order from public.catalog_colors
  on conflict do nothing;

-- a color can only join sets of its own brand, kind and color system
create or replace function public.catalog_color_sets_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare home record; target record;
begin
  select pl.id, pl.brand_id, pl.medium, pl.color_system into home
    from catalog_colors c join product_lines pl on pl.id = c.line_id where c.id = new.color_id;
  if home.id is null or home.id = new.line_id then return new; end if;
  select brand_id, medium, color_system into target from product_lines where id = new.line_id;
  if home.color_system is null or target.color_system is distinct from home.color_system
     or target.brand_id <> home.brand_id or target.medium <> home.medium then
    raise exception 'A color can only be in sets of the same brand, kind and color system';
  end if;
  return new;
end $$;
drop trigger if exists catalog_color_sets_guard on public.catalog_color_sets;
create trigger catalog_color_sets_guard before insert or update on public.catalog_color_sets
  for each row execute function public.catalog_color_sets_guard();

-- 2) a new color joins its set on its own
create or replace function public.catalog_color_join_set() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into catalog_color_sets (color_id, line_id, alt_code, sort_order)
    values (new.id, new.line_id, new.alt_code, new.sort_order) on conflict do nothing;
  return new;
end $$;
drop trigger if exists catalog_colors_join_set on public.catalog_colors;
create trigger catalog_colors_join_set after insert or update of line_id on public.catalog_colors
  for each row execute function public.catalog_color_join_set();

-- 3) a color taken out of its home set moves home to another set it's in
create or replace function public.catalog_color_left_set() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update catalog_colors c set line_id = s.line_id
    from (select line_id from catalog_color_sets
           where color_id = old.color_id and line_id <> old.line_id
           order by created_at limit 1) s
   where c.id = old.color_id and c.line_id = old.line_id
     and not exists (select 1 from catalog_colors x where x.line_id = s.line_id and x.code = c.code and x.id <> c.id);
  return old;
end $$;
drop trigger if exists catalog_color_sets_left on public.catalog_color_sets;
create trigger catalog_color_sets_left after delete on public.catalog_color_sets
  for each row execute function public.catalog_color_left_set();

-- deleting a set keeps colors that other sets still have
create or replace function public.product_line_rehome_colors() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update catalog_colors c set line_id = (
      select s.line_id from catalog_color_sets s
       where s.color_id = c.id and s.line_id <> old.id
         and not exists (select 1 from catalog_colors x where x.line_id = s.line_id and x.code = c.code and x.id <> c.id)
       order by s.created_at limit 1)
   where c.line_id = old.id
     and exists (select 1 from catalog_color_sets s
                  where s.color_id = c.id and s.line_id <> old.id
                    and not exists (select 1 from catalog_colors x where x.line_id = s.line_id and x.code = c.code and x.id <> c.id));
  return old;
end $$;
drop trigger if exists product_lines_rehome on public.product_lines;
create trigger product_lines_rehome before delete on public.product_lines
  for each row execute function public.product_line_rehome_colors();

-- 4) merge copies of the same color (the app runs this again after adding codes to a set)
create or replace function public.cg_remap_ids(s text) returns text
language plpgsql as $$
declare r record;
begin
  if s is null then return null; end if;
  for r in select old_id, new_id from _cg_ids where strpos(s, old_id) > 0 loop
    s := replace(s, r.old_id, r.new_id);
  end loop;
  return s;
end $$;
revoke all on function public.cg_remap_ids(text) from public, anon, authenticated;

create or replace function public.merge_shared_colors() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int; r record;
begin
  create temp table if not exists _cg_map (old_id uuid primary key, new_id uuid not null);
  create temp table if not exists _cg_ids (old_id text primary key, new_id text not null);
  truncate _cg_map; truncate _cg_ids;

  with c as (
    select cc.id, pl.color_system, pl.brand_id, pl.medium, upper(btrim(cc.code)) code_key,
           nullif(lower(btrim(cc.name)), '') name_key, pl.set_size, cc.created_at, cc.hex
      from catalog_colors cc
      join product_lines pl on pl.id = cc.line_id
      join brands b on b.id = pl.brand_id
     where btrim(cc.code) <> '' and pl.color_system is not null
  ), names as (
    select color_system, brand_id, medium, code_key, count(distinct name_key) nn, min(name_key) one_name
      from c group by 1, 2, 3, 4
  ), k as (
    -- a copy with no name joins only when the code has a single name (or none, for letter codes)
    select c.*, case when c.name_key is not null then c.name_key
                     when n.nn = 1 then n.one_name
                     when n.nn = 0 and c.code_key ~ '[A-Z]' then ''
                end grp
      from c join names n using (color_system, brand_id, medium, code_key)
  ), ranked as (
    select id, first_value(id) over (partition by color_system, brand_id, medium, code_key, grp
             order by (hex is null), set_size desc nulls last, created_at, id) canon
      from k where grp is not null
  )
  insert into _cg_map select id, canon from ranked where id <> canon;
  get diagnostics n = row_count;
  if n = 0 then return 0; end if;
  insert into _cg_ids select old_id::text, new_id::text from _cg_map;

  -- the kept color joins every set its copies were in
  insert into catalog_color_sets (color_id, line_id, alt_code, sort_order)
    select m.new_id, s.line_id, s.alt_code, s.sort_order from _cg_map m join catalog_color_sets s on s.color_id = m.old_id
    on conflict (color_id, line_id) do update set
      alt_code = coalesce(catalog_color_sets.alt_code, excluded.alt_code),
      sort_order = coalesce(catalog_color_sets.sort_order, excluded.sort_order);
  insert into catalog_color_sets (color_id, line_id, alt_code, sort_order)
    select m.new_id, c.line_id, c.alt_code, c.sort_order from _cg_map m join catalog_colors c on c.id = m.old_id
    on conflict do nothing;

  -- fill gaps on the kept color from its copies
  update catalog_colors k set
    hex           = coalesce(k.hex, t.hex),
    paper_hex     = coalesce(k.paper_hex, t.paper_hex),
    name          = coalesce(nullif(k.name, ''), t.name),
    alt_code      = coalesce(k.alt_code, t.alt_code),
    family        = coalesce(k.family, t.family),
    color_family  = coalesce(k.color_family, t.color_family),
    lightfastness = coalesce(k.lightfastness, t.lightfastness),
    tags          = array(select distinct x from unnest(k.tags || t.tags) x where x is not null)
  from (
    select m.new_id,
           (array_agg(c.hex) filter (where c.hex is not null))[1] hex,
           (array_agg(c.paper_hex) filter (where c.paper_hex is not null))[1] paper_hex,
           (array_agg(c.name) filter (where nullif(c.name, '') is not null))[1] name,
           (array_agg(c.alt_code) filter (where c.alt_code is not null))[1] alt_code,
           (array_agg(c.family) filter (where c.family is not null))[1] family,
           (array_agg(c.color_family) filter (where c.color_family is not null))[1] color_family,
           (array_agg(c.lightfastness) filter (where c.lightfastness is not null))[1] lightfastness,
           array(select distinct x from _cg_map m2 join catalog_colors c2 on c2.id = m2.old_id, unnest(c2.tags) x
                  where m2.new_id = m.new_id) tags
      from _cg_map m join catalog_colors c on c.id = m.old_id
     group by m.new_id
  ) t
  where k.id = t.new_id;

  -- my stash: one row per color per person; extra rows fold into the kept one
  for r in
    with g as (
      select s.id, s.user_id, coalesce(m.new_id, s.catalog_color_id) target,
             row_number() over (partition by s.user_id, coalesce(m.new_id, s.catalog_color_id)
                                order by (m.old_id is null) desc, s.created_at, s.id) rn
        from stash_items s left join _cg_map m on m.old_id = s.catalog_color_id
       where s.catalog_color_id in (select old_id from _cg_map union select new_id from _cg_map)
    )
    select t.id twin_row, k.id keep_row
      from g t join g k on k.user_id = t.user_id and k.target = t.target and k.rn = 1
     where t.rn > 1
  loop
    update stash_items k set
      paper_hex = coalesce(k.paper_hex, t.paper_hex),
      tags      = array(select distinct x from unnest(k.tags || t.tags) x where x is not null),
      notes     = case when nullif(t.notes, '') is null or k.notes = t.notes then k.notes
                       when nullif(k.notes, '') is null then t.notes
                       else k.notes || E'\n' || t.notes end,
      quantity  = greatest(k.quantity, t.quantity),
      name      = coalesce(nullif(k.name, ''), t.name)
      from stash_items t
     where k.id = r.keep_row and t.id = r.twin_row;
    update project_pins set stash_item_id = r.keep_row where stash_item_id = r.twin_row;
    update paper_tests  set stash_item_id = r.keep_row where stash_item_id = r.twin_row;
    insert into _cg_ids values (r.twin_row::text, r.keep_row::text) on conflict do nothing;
    delete from stash_items where id = r.twin_row;
  end loop;
  update stash_items s set catalog_color_id = m.new_id from _cg_map m where s.catalog_color_id = m.old_id;
  -- any other table pointing at a color (match ratings, per-person overrides…); a person's row on a
  -- removed copy gives way to their row on the kept color when only one is allowed
  for r in
    select c.table_name from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and c.column_name = 'catalog_color_id' and c.table_name <> 'stash_items'
  loop
    begin
      execute format('update public.%I x set catalog_color_id = m.new_id from _cg_map m where x.catalog_color_id = m.old_id', r.table_name);
    exception when unique_violation then
      execute format(
        'delete from public.%1$I a using _cg_map m where a.catalog_color_id = m.old_id and exists (
           select 1 from public.%1$I b where b.user_id = a.user_id and (b.catalog_color_id = m.new_id
             or (b.catalog_color_id in (select old_id from _cg_map where new_id = m.new_id) and b.ctid < a.ctid)))',
        r.table_name);
      execute format('update public.%I x set catalog_color_id = m.new_id from _cg_map m where x.catalog_color_id = m.old_id', r.table_name);
    end;
  end loop;

  -- notes on pairs: keys are 'c:<id>', kept in order (key_a < key_b)
  delete from pair_notes where cg_remap_ids(key_a) = cg_remap_ids(key_b);
  update pair_notes p set key_a = least(x.na, x.nb), key_b = greatest(x.na, x.nb)
    from (select id, cg_remap_ids(key_a) na, cg_remap_ids(key_b) nb from pair_notes) x
   where p.id = x.id and (x.na <> p.key_a or x.nb <> p.key_b);

  -- every other saved reference (blends, patterns, palettes, sessions, print sheets…)
  for r in
    select c.table_name, c.column_name, c.data_type
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and c.data_type in ('text', 'jsonb', 'json')
       and c.table_name not in ('catalog_history', 'pair_notes', 'catalog_colors', 'catalog_color_sets',
                                'product_lines', 'brands', 'papers', 'books', 'profiles')
  loop
    execute format(
      'update public.%1$I set %2$I = public.cg_remap_ids(%2$I::text)::%3$s
        where exists (select 1 from _cg_ids i where strpos(%2$I::text, i.old_id) > 0)',
      r.table_name, r.column_name, r.data_type);
  end loop;

  -- the copies go (their old rows are saved in catalog_history)
  delete from catalog_colors where id in (select old_id from _cg_map);
  return n;
end $$;
revoke all on function public.merge_shared_colors() from public, anon;
grant execute on function public.merge_shared_colors() to authenticated;

select public.merge_shared_colors() as colors_merged;

-- what changed: for each set, how many of its colors are shared with another set
select pl.color_system, pl.name as set_name, count(*) as colors,
       count(*) filter (where c.line_id <> pl.id) as shared_from_bigger_set
  from public.catalog_color_sets s
  join public.product_lines pl on pl.id = s.line_id
  join public.catalog_colors c on c.id = s.color_id
 where exists (select 1 from public.catalog_color_sets x where x.color_id = s.color_id and x.line_id <> s.line_id)
 group by 1, 2 order by 1, 3 desc;

commit;
