-- =====================================================================
-- Color Grimoire — update 042: patterns with my import key — run once; safe to re-run
--   • with my key, Claude can save pattern pictures straight into my Patterns
--     (the square crop and the wide crop go into my own folder, like the app does)
--   • its colors link to my markers by code; a pattern whose name I already have is skipped
-- =====================================================================

-- a one-time upload slot in my patterns folder (used within 15 minutes, like page pictures)
create or replace function public.import_pattern_slot(p_key text, p_ext text default 'jpg') returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := import_key_user(p_key); p text;
begin
  if p_ext not in ('png', 'jpg', 'webp') then raise exception 'Use png, jpg or webp'; end if;
  p := me || '/patterns/import-' || (extract(epoch from clock_timestamp()) * 1000)::bigint
       || '-' || encode(extensions.gen_random_bytes(3), 'hex') || '.' || p_ext;
  delete from import_uploads where expires_at < now();
  insert into import_uploads (path, user_id) values (p, me);
  return p;
end $$;

-- save a pattern: {name, image_path, wide_path?, codes: [code or {code, hex, name, line, system}], found?: [{hex, share}],
--                  tags?, source? (online), link?, shared?}
create or replace function public.import_pattern(p_key text, p_pattern jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := import_key_user(p_key);
  pt jsonb := p_pattern; c jsonb; v_code text; sys text; v_line text; m record;
  cols jsonb := '[]'::jsonb; missing text[] := '{}'; v_sq text := p_pattern->>'image_path'; v_wide text := nullif(p_pattern->>'wide_path', '');
  new_id uuid;
begin
  if exists (select 1 from patterns where user_id = me and name = pt->>'name') then
    return jsonb_build_object('skipped', true);
  end if;
  if v_sq is null or v_sq not like me || '/%' or (v_wide is not null and v_wide not like me || '/%') then
    raise exception 'That picture is not in your folder';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'grimoire' and name = v_sq)
     or (v_wide is not null and not exists (select 1 from storage.objects where bucket_id = 'grimoire' and name = v_wide)) then
    raise exception 'Upload the pictures first';
  end if;

  for c in select * from jsonb_array_elements(coalesce(pt->'codes', '[]'::jsonb)) loop
    v_code := case jsonb_typeof(c) when 'string' then c #>> '{}' when 'object' then c->>'code' end;
    sys := coalesce(case when jsonb_typeof(c) = 'object' then c->>'system' end, pt->>'system', 'ohuhu-alcohol');
    v_line := coalesce(case when jsonb_typeof(c) = 'object' then c->>'line' end, pt->>'line');
    select cc.id, cc.code, cc.name, coalesce(h.hex, cc.hex) as hex into m
    from catalog_colors cc
    join catalog_color_sets s on s.color_id = cc.id
    join product_lines l on l.id = s.line_id and (case when v_line is not null then l.name = v_line else l.color_system = sys end)
    left join owned_lines ol on ol.line_id = s.line_id and ol.user_id = me and ol.status <> 'wishlist'
    left join my_color_hex h on h.catalog_color_id = cc.id and h.user_id = me
    where upper(cc.code) = upper(v_code) and cc.hex is not null
    order by (ol.id is null), cc.created_at
    limit 1;
    if found then
      cols := cols || jsonb_build_array(jsonb_build_object('key', 'c:' || m.id, 'code', m.code, 'hex', lower(m.hex), 'name', coalesce(m.name, '')));
    elsif jsonb_typeof(c) = 'object' and c->>'hex' ~* '^#[0-9a-f]{6}$' then
      cols := cols || jsonb_build_array(jsonb_build_object('key', null, 'code', coalesce(v_code, ''), 'hex', lower(c->>'hex'), 'name', coalesce(c->>'name', '')));
    else
      missing := missing || coalesce(v_code, '?');
    end if;
  end loop;

  insert into patterns (user_id, name, source, link, tags, image_path, wide_path, found, colors, shared)
  values (me, coalesce(nullif(pt->>'name', ''), 'Untitled pattern'),
          case when pt->>'source' in ('drew', 'online', 'book', 'other') then pt->>'source' else 'online' end,
          nullif(pt->>'link', ''),
          coalesce((select array_agg(t) from jsonb_array_elements_text(pt->'tags') t), '{}'),
          v_sq, v_wide, coalesce(pt->'found', '[]'::jsonb), cols, coalesce((pt->>'shared')::boolean, true))
  returning id into new_id;
  delete from import_uploads where path in (v_sq, v_wide);
  return jsonb_build_object('id', new_id, 'missing', to_jsonb(missing));
end $$;

grant execute on function public.import_pattern_slot(text, text) to anon, authenticated;
grant execute on function public.import_pattern(text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
