-- =====================================================================
-- Color Grimoire — update 043: my Color Catalog — run once; safe to re-run
--   • a private place for the palettes from my Color Catalog and Companion PDFs,
--     apart from my Palettes. Only I can see it: there is no sharing switch
--   • which pencils of a brand I have, for when I own a smaller set than its list
--   • with my import key, Claude can fill both in; the pictures go in my own folder
-- =====================================================================
create table if not exists public.companion_palettes (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  n           int not null,                          -- the palette's number in the book
  volume      int not null default 1,
  collection  text,
  keywords    text[] not null default '{}',
  names       text[] not null default '{}',          -- the color names listed for the palette (not in color order)
  hexes       text[] not null,
  exact       boolean not null default true,         -- false: colors read off a small picture
  codes       jsonb not null default '{}',           -- {brand: [{"code": "903", "weak": true} or null, one per color]}
  image_path  text,
  created_at  timestamptz not null default now(),
  primary key (user_id, n)
);
create table if not exists public.companion_have (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  brand       text not null,
  codes       text[] not null,
  primary key (user_id, brand)
);

alter table public.companion_palettes enable row level security;
alter table public.companion_have enable row level security;
drop policy if exists "companion palettes mine" on public.companion_palettes;
create policy "companion palettes mine" on public.companion_palettes for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "companion have mine" on public.companion_have;
create policy "companion have mine" on public.companion_have for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.companion_palettes, public.companion_have from anon;
grant select, insert, update, delete on public.companion_palettes, public.companion_have to authenticated;

-- a one-time upload slot for a palette's picture; null when it already has one
create or replace function public.import_companion_slot(p_key text, p_n int, p_ext text default 'webp') returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := import_key_user(p_key); p text;
begin
  if p_ext not in ('png', 'jpg', 'webp') then raise exception 'Use png, jpg or webp'; end if;
  if exists (select 1 from companion_palettes where user_id = me and n = p_n and image_path is not null) then return null; end if;
  p := me || '/companion/' || p_n || '-' || encode(extensions.gen_random_bytes(4), 'hex') || '.' || p_ext;
  delete from import_uploads where expires_at < now();
  insert into import_uploads (path, user_id) values (p, me);
  return p;
end $$;

-- save palettes: [{n, volume, collection?, keywords?, names?, hexes, exact?, codes?, image_path?}]
-- (one I already have is updated; its picture stays unless a new one is given)
create or replace function public.import_companion(p_key text, p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare me uuid := import_key_user(p_key); r jsonb; v_img text; done int := 0;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    v_img := nullif(r->>'image_path', '');
    if v_img is not null then
      if v_img not like me || '/companion/%' then raise exception 'That picture is not in your folder'; end if;
      if not exists (select 1 from storage.objects where bucket_id = 'grimoire' and name = v_img) then
        raise exception 'Upload the picture first';
      end if;
    end if;
    insert into companion_palettes as c (user_id, n, volume, collection, keywords, names, hexes, exact, codes, image_path)
    values (me, (r->>'n')::int, coalesce((r->>'volume')::int, 1), nullif(r->>'collection', ''),
            coalesce((select array_agg(t) from jsonb_array_elements_text(r->'keywords') t), '{}'),
            coalesce((select array_agg(t) from jsonb_array_elements_text(r->'names') t), '{}'),
            (select array_agg(lower(t) order by o) from jsonb_array_elements_text(r->'hexes') with ordinality x(t, o)),
            coalesce((r->>'exact')::boolean, true), coalesce(r->'codes', '{}'::jsonb), v_img)
    on conflict (user_id, n) do update set
      volume = excluded.volume, collection = excluded.collection, keywords = excluded.keywords, names = excluded.names,
      hexes = excluded.hexes, exact = excluded.exact, codes = c.codes || excluded.codes,
      image_path = coalesce(excluded.image_path, c.image_path);
    delete from import_uploads where path = v_img;
    done := done + 1;
  end loop;
  return done;
end $$;

-- the pencils of a brand I have
create or replace function public.import_companion_have(p_key text, p_brand text, p_codes text[]) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := import_key_user(p_key);
begin
  insert into companion_have (user_id, brand, codes) values (me, p_brand, p_codes)
  on conflict (user_id, brand) do update set codes = excluded.codes;
end $$;

grant execute on function public.import_companion_slot(text, int, text) to anon, authenticated;
grant execute on function public.import_companion(text, jsonb) to anon, authenticated;
grant execute on function public.import_companion_have(text, text, text[]) to anon, authenticated;
notify pgrst, 'reload schema';
