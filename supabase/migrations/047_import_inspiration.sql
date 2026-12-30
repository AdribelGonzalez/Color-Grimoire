-- =====================================================================
-- Color Grimoire — update 047: inspiration with my import key — run once; safe to re-run
--   • with my key, Claude can save a picture to my Inspiration and link it to
--     my palettes, blends, patterns or planned pages
--   • only adds: nothing is changed or removed
-- =====================================================================

-- a one-time upload slot in my inspiration folder (used within 15 minutes)
create or replace function public.import_inspiration_slot(p_key text, p_ext text default 'webp') returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := import_key_user(p_key); p text;
begin
  if p_ext not in ('png', 'jpg', 'webp') then raise exception 'Use png, jpg or webp'; end if;
  p := me || '/inspiration/import-' || (extract(epoch from clock_timestamp()) * 1000)::bigint
       || '-' || encode(extensions.gen_random_bytes(3), 'hex') || '.' || p_ext;
  delete from import_uploads where expires_at < now();
  insert into import_uploads (path, user_id) values (p, me);
  return p;
end $$;

-- save it: {image_path, thumb_path?, note?, source?, colors?, category?, tags?, shared?,
--           links?: [{kind: palette|blend|pattern, name} or {kind: page, name (its title)}]}
create or replace function public.import_inspiration(p_key text, p_insp jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := import_key_user(p_key);
  l jsonb; v_img text := p_insp->>'image_path'; v_thumb text := nullif(p_insp->>'thumb_path', '');
  new_id uuid; v_target uuid; missing text[] := '{}';
begin
  if v_img is null or v_img not like me || '/%' or (v_thumb is not null and v_thumb not like me || '/%') then
    raise exception 'That picture is not in your folder';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'grimoire' and name = v_img)
     or (v_thumb is not null and not exists (select 1 from storage.objects where bucket_id = 'grimoire' and name = v_thumb)) then
    raise exception 'Upload the pictures first';
  end if;
  insert into inspirations (user_id, image_path, thumb_path, note, source, colors, category, tags, shared)
  values (me, v_img, v_thumb, nullif(p_insp->>'note', ''), nullif(p_insp->>'source', ''),
          coalesce((select array_agg(c) from jsonb_array_elements_text(p_insp->'colors') c), '{}'),
          coalesce(nullif(p_insp->>'category', ''), 'finished_page'),
          coalesce((select array_agg(t) from jsonb_array_elements_text(p_insp->'tags') t), '{}'),
          coalesce((p_insp->>'shared')::boolean, true))
  returning id into new_id;
  for l in select * from jsonb_array_elements(coalesce(p_insp->'links', '[]'::jsonb)) loop
    v_target := case l->>'kind'
      when 'palette' then (select id from palettes where user_id = me and name = l->>'name' order by updated_at desc limit 1)
      when 'blend'   then (select id from blends   where user_id = me and name = l->>'name' order by created_at desc limit 1)
      when 'pattern' then (select id from patterns where user_id = me and name = l->>'name' order by created_at desc limit 1)
      when 'page'    then (select id from projects where user_id = me and title = l->>'name' order by created_at desc limit 1)
    end;
    if v_target is null then missing := missing || coalesce(l->>'name', '?'); continue; end if;
    insert into inspiration_links (user_id, inspiration_id, kind, target_id)
    values (me, new_id, l->>'kind', v_target) on conflict do nothing;
  end loop;
  delete from import_uploads where path in (v_img, v_thumb);
  return jsonb_build_object('id', new_id, 'missing', to_jsonb(missing));
end $$;

grant execute on function public.import_inspiration_slot(text, text) to anon, authenticated;
grant execute on function public.import_inspiration(text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
