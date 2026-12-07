-- 202: por lote desde el Plan de Siembra. Todo dentro de un rollback. Correr: psql -v ON_ERROR_STOP=1 -q -f
begin;
do $$
declare v_admin uuid; v_e jsonb; v_id uuid := gen_random_uuid(); v_n uuid := gen_random_uuid(); v_r jsonb; v_temp text; v_zona uuid;
begin
  for v_admin in select p.id from public.perfiles p loop
     perform set_config('request.jwt.claim.sub', v_admin::text, true);
     if public.fn_es_admin() then exit; end if;
     v_admin := null;
  end loop;
  if v_admin is null then raise exception 'sin admin'; end if;
  select nombre into v_temp from public.temporadas where activa limit 1;
  select id into v_zona from public.zonas limit 1;
  delete from public.lab_lotes where temporada = v_temp;
  insert into public.lab_lotes (temporada, ciclo, lote, variedad, nombre, lote_padre, zona, zona_id, area_mz, fecha_siembra, origen, terminado)
  values (v_temp, 'Ciclo 1', '1003-090', 'Fonseca', 'Gasolina-2', null, 'Zona-3B', v_zona, 17.83, '2027-01-05', 'plan', false),
         (v_temp, 'Ciclo 1', '1003-091', 'Valentina', 'Gasolina-2B', '1003-090', 'Zona-3B', v_zona, 3, '2026-12-01', 'trasplante', true);
  insert into public.lab_catalogo (id, nombre, ddt, jornal_mz) values ('T202', 'Prueba 202', -7, 1) on conflict (id) do nothing;
  v_e := public.fn_lab_estado();
  assert jsonb_array_length(v_e -> 'lotes') = 2, 'estado trae 2 lotes';
  assert (v_e -> 'lotes' -> 1 ->> 'origen') = 'trasplante' or (v_e -> 'lotes' -> 0 ->> 'origen') = 'trasplante', 'origen';
  perform public.fn_lab_guardar(jsonb_build_object('id', v_id, 'ciclo', 'Ciclo 1', 'lote', '1003-090', 'variedad', 'Fonseca', 'labor_id', 'T202',
          'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'personas', 10, 'area_mz', 5));
  assert (select count(*) from public.lab_registros where id = v_id and turno_ciclo_id is null and zona_id = v_zona and not fuera_plan) = 1, 'guardado por lote';
  v_r := public.fn_lab_guardar(jsonb_build_object('id', v_id, 'ciclo', 'Ciclo 1', 'lote', '1003-090', 'labor_id', 'T202',
          'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'personas', 10, 'area_mz', 5));
  assert (v_r ->> 'ya_existia')::boolean, 'idempotente';
  v_r := public.fn_lab_corregir(jsonb_build_object('id', v_id, 'nuevo_id', v_n, 'personas', 12));
  assert (v_r ->> 'silenciosa')::boolean, 'admin corrige en silencio';
  assert (public._lab_doc((select r from public.lab_registros r where r.id = v_n)) ->> 'ciclo') = 'Ciclo 1', 'doc con ciclo';
  assert jsonb_array_length((public.fn_lab_estado()) -> 'registros') = 1, 'estado solo el vigente';
  perform public.fn_lab_anular(jsonb_build_object('id', v_n));
  v_id := gen_random_uuid();
  perform public.fn_lab_guardar(jsonb_build_object('id', v_id, 'ciclo', 'Ciclo 1', 'lote', '1003-091', 'labor_id', 'T202',
          'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'personas', 1, 'area_mz', 1));
  perform public.fn_lab_eliminar_completo(jsonb_build_object('id', v_id));
  assert (select count(*) from public.lab_registros where id = v_id) = 0 and (select count(*) from public.lab_eliminaciones where registro_id = v_id) = 1, 'eliminado con copia';
  begin
    perform public.fn_lab_guardar(jsonb_build_object('id', gen_random_uuid(), 'ciclo', 'Ciclo 1', 'lote', '9999-999', 'labor_id', 'T202', 'fecha', current_date, 'personas', 1, 'area_mz', 1));
    raise exception 'debía rechazar un lote fuera del plan';
  exception when sqlstate '22023' then null; end;
  raise notice '202 OK';
end $$;
rollback;
