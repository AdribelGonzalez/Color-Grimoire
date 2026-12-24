-- =====================================================================
-- Color Grimoire — update 038: my import key — run once; safe to re-run
--   • More > Import key makes a private key tied to my account (only a hash is stored,
--     so the key shows once; making a new one stops the old one)
--   • with that key, Claude can save blends and book pages straight into my library
--     (no SQL to run by hand): blends skip ones I already have (same codes, same order)
--   • page pictures go into my own folder, so I can change or delete them as usual
-- =====================================================================
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.import_keys (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  key_hash     text not null unique,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);
alter table public.import_keys enable row level security;
drop policy if exists "import_keys owner read" on public.import_keys;
create policy "import_keys owner read" on public.import_keys for select to authenticated using (user_id = auth.uid());
grant select on public.import_keys to authenticated;

-- one-time upload slots for page pictures (made with the key, used within 15 minutes)
create table if not exists public.import_uploads (
  path       text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '15 minutes'
);
alter table public.import_uploads enable row level security;   -- no policies: only the functions below touch it

-- make (or replace) my key; returns it once
create or replace function public.import_key_new() returns text
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  k := 'cg_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into import_keys (user_id, key_hash) values (auth.uid(), encode(extensions.digest(k, 'sha256'), 'hex'))
  on conflict (user_id) do update set key_hash = excluded.key_hash, created_at = now(), last_used_at = null;
  return k;
end $$;

create or replace function public.import_key_off() returns void
language sql security definer set search_path = public as $$
  delete from import_keys where user_id = auth.uid();
$$;

-- whose key is this (internal)
create or replace function public.import_key_user(p_key text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid;
begin
  update import_keys set last_used_at = now()
   where key_hash = encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex')
  returning user_id into me;
  if me is null then raise exception 'Bad import key' using errcode = '28000'; end if;
  return me;
end $$;

-- blends (skips one I already have with the same spots in the same order):
--   [{name, codes: ["B21", {"code":"BV45","hex":"#aabbcc","name":""}, null…], tags?, card_label?, system?, shared?}]
--   system = product_lines.color_system to link codes to (default 'ohuhu-alcohol'); a code that isn't
--   there is kept unlinked with its hex when given, else an empty spot
create or replace function public.import_blends(p_key text, p_blends jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := import_key_user(p_key);
  b jsonb; spot jsonb; c jsonb; v_code text; sys text;
  spots jsonb; codes text[]; missing text[] := '{}'; added int := 0; skipped int := 0; i int := 0;
  m record;
begin
  for b in select * from jsonb_array_elements(p_blends) loop
    i := i + 1;
    sys := coalesce(b->>'system', 'ohuhu-alcohol');
    spots := '[]'::jsonb; codes := '{}';
    for c in select * from jsonb_array_elements(coalesce(b->'codes', '[]'::jsonb)) loop
      v_code := case jsonb_typeof(c) when 'string' then c #>> '{}' when 'object' then c->>'code' end;
      spot := null;
      if v_code is not null then
        select cc.id, cc.code, cc.name, coalesce(h.hex, cc.hex) as hex into m
        from catalog_colors cc
        join catalog_color_sets s on s.color_id = cc.id
        join product_lines pl on pl.id = s.line_id and pl.color_system = sys
        left join owned_lines ol on ol.line_id = s.line_id and ol.user_id = me and ol.status <> 'wishlist'
        left join my_color_hex h on h.catalog_color_id = cc.id and h.user_id = me
        where upper(cc.code) = upper(v_code) and cc.hex is not null
        order by (ol.id is null), cc.created_at
        limit 1;
        if found then
          spot := jsonb_build_object('key', 'c:' || m.id, 'code', m.code, 'hex', lower(m.hex), 'name', coalesce(m.name, ''));
        elsif jsonb_typeof(c) = 'object' and c->>'hex' is not null then
          spot := jsonb_build_object('key', null, 'code', v_code, 'hex', lower(c->>'hex'), 'name', coalesce(c->>'name', ''));
        else
          missing := missing || v_code;
        end if;
      end if;
      spots := spots || jsonb_build_array(spot);
      codes := codes || upper(coalesce(spot->>'code', ''));
    end loop;

    if exists (
      select 1 from blends x where x.user_id = me
        and (select array_agg(upper(coalesce(e->>'code', '')) order by n) from jsonb_array_elements(x.colors) with ordinality t(e, n)) = codes
    ) then
      skipped := skipped + 1;
      continue;
    end if;

    insert into blends (user_id, name, source, colors, card_label, tags, shared, updated_at)
    values (me, coalesce(nullif(b->>'name', ''), 'Blend'), 'made', spots, nullif(b->>'card_label', ''),
            coalesce((select array_agg(t) from jsonb_array_elements_text(b->'tags') t), '{}'),
            coalesce((b->>'shared')::boolean, true), now() - (i || ' seconds')::interval);
    added := added + 1;
  end loop;
  return jsonb_build_object('added', added, 'skipped', skipped, 'missing', to_jsonb(missing));
end $$;

-- find a book: my books first, then the shared catalog; pages = how many pages I have in it
create or replace function public.import_books(p_key text, p_q text default '')
returns table (id uuid, title text, artist text, mine boolean, pages int)
language sql security definer set search_path = public as $$
  with me as (select import_key_user(p_key) as uid)
  select b.id, b.title, b.artist, (mb.id is not null) as mine,
         (select count(*)::int from book_pages p, me where p.book_id = b.id and p.user_id = me.uid) as pages
  from books b cross join me
  left join my_books mb on mb.book_id = b.id and mb.user_id = me.uid
  where coalesce(p_q, '') = '' or b.title ilike '%' || p_q || '%' or b.artist ilike '%' || p_q || '%'
  order by (mb.id is null), b.title
  limit 50;
$$;

-- a one-time upload slot in my folder for a page picture; upload there, then call import_page
create or replace function public.import_page_slot(p_key text, p_book uuid, p_ext text default 'png') returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := import_key_user(p_key); p text;
begin
  if p_ext not in ('png', 'jpg', 'webp') then raise exception 'Use png, jpg or webp'; end if;
  p := me || '/books/' || coalesce(p_book::text, 'loose') || '/import-' || (extract(epoch from clock_timestamp()) * 1000)::bigint
       || '-' || encode(extensions.gen_random_bytes(3), 'hex') || '.' || p_ext;
  delete from import_uploads where expires_at < now();
  insert into import_uploads (path, user_id) values (p, me);
  return p;
end $$;

create or replace function public.import_upload_ok(p_name text) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from import_uploads where path = p_name and expires_at > now());
$$;

drop policy if exists "grimoire import uploads" on storage.objects;
create policy "grimoire import uploads" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'grimoire' and public.import_upload_ok(name));
drop policy if exists "grimoire import uploads read" on storage.objects;
create policy "grimoire import uploads read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'grimoire' and public.import_upload_ok(name));

-- save the uploaded picture as a page of the book
create or replace function public.import_page(p_key text, p_book uuid, p_path text, p_page_number int default null,
                                              p_tags text[] default '{}', p_shared boolean default true, p_title text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := import_key_user(p_key); new_id uuid;
begin
  if p_path not like me || '/%' then raise exception 'That picture is not in your folder'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'grimoire' and name = p_path) then
    raise exception 'Upload the picture first';
  end if;
  insert into book_pages (user_id, book_id, page_number, title, image_path, source, tags, shared)
  values (me, p_book, p_page_number, p_title, p_path, 'photo', coalesce(p_tags, '{}'), coalesce(p_shared, true))
  returning id into new_id;
  delete from import_uploads where path = p_path;
  return new_id;
end $$;

revoke all on function public.import_key_user(text) from public, anon, authenticated;
revoke all on function public.import_key_new() from public, anon;
revoke all on function public.import_key_off() from public, anon;
grant execute on function public.import_key_new() to authenticated;
grant execute on function public.import_key_off() to authenticated;
grant execute on function public.import_blends(text, jsonb) to anon, authenticated;
grant execute on function public.import_books(text, text) to anon, authenticated;
grant execute on function public.import_page_slot(text, uuid, text) to anon, authenticated;
grant execute on function public.import_upload_ok(text) to anon, authenticated;
grant execute on function public.import_page(text, uuid, text, int, text[], boolean, text) to anon, authenticated;

notify pgrst, 'reload schema';
