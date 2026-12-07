begin;
do $$
declare v_admin uuid; v_e jsonb; v_tc uuid; v_lote text; v_lab text; v_id uuid := gen_random_uuid(); v_r jsonb;
begin
  select p.id into v_admin from public.perfiles p where p.activo limit 50 offset 0;
  for v_admin in select p.id from public.perfiles p loop
     perform set_config('request.jwt.claim.sub', v_admin::text, true);
     if public.fn_es_admin() then exit; end if;
     v_admin := null;
  end loop;
  if v_admin is null then raise exception 'sin admin en desarrollo'; end if;
  update public.turnos_ciclo set activo = true where id in (select turno_ciclo_id from public.turno_lotes limit 1); insert into public.lab_catalogo (id, nombre, ddt, jornal_mz) values ('T201','Prueba 201',0,1) on conflict do nothing; v_e := public.fn_lab_estado();
  raise notice 'temporada % % %', v_e->>'temporada', v_e->>'temporada_inicio', v_e->>'temporada_fin';
  select (x->>'turno_ciclo_id')::uuid, x->>'lote' into v_tc, v_lote from jsonb_array_elements(v_e->'lotes') x limit 1;
  select c->>'id' into v_lab from jsonb_array_elements(v_e->'catalogo') c limit 1;
  if v_tc is null or v_lab is null then raise notice 'sin lotes/catalogo en desarrollo: no se prueba anular'; return; end if;
  perform public.fn_lab_guardar(jsonb_build_object('id', v_id, 'turno_ciclo_id', v_tc, 'lote', v_lote, 'labor_id', v_lab, 'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'personas', 5, 'area_mz', 1));
  v_r := public.fn_lab_anular(jsonb_build_object('id', v_id));   -- admin sin motivo
  raise notice 'anulado admin sin motivo: %', v_r;
  raise notice 'motivo guardado: %', (select eliminado_motivo from public.lab_registros where id = v_id);
end $$;
rollback;
