begin;
do $$
declare v_admin uuid; v_e jsonb; v_n int;
begin
  for v_admin in select p.id from public.perfiles p loop
     perform set_config('request.jwt.claim.sub', v_admin::text, true);
     if public.fn_es_admin() then exit; end if;
     v_admin := null;
  end loop;
  v_e := public.fn_mot_estado_campo(null);
  assert v_e ? 'mantenimientos_hist', 'trae mantenimientos_hist';
  select count(*) into v_n from public.mot_mantenimientos;
  raise notice 'mantenimientos en base: %, en estado: %', v_n, jsonb_array_length(v_e -> 'mantenimientos_hist');
  assert jsonb_array_length(v_e -> 'mantenimientos_hist') >= jsonb_array_length(v_e -> 'mantenimientos'), 'la historia incluye al ultimo';
end $$;
rollback;
