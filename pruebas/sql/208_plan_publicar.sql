-- Prueba de sql/208 (con rollback). Correr con psql -v ON_ERROR_STOP=1 -q -f. Imprime ok/FALLA por caso.
begin;
do $$
declare
  v_admin uuid; v_pl jsonb; v_r jsonb; v_t text := 'Temporada 2026-2027'; v_n int; v_ut text; v_ut_av text; v_err text;
begin
  -- admin real de desarrollo
  select pr.perfil_id into v_admin from seguridad.perfiles_roles pr join roles ro on ro.id = pr.rol_id join perfiles pf on pf.id = pr.perfil_id where ro.acceso_total and pf.activo limit 1;
  if v_admin is null then raise notice 'FALLA sin admin'; return; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role','authenticated')::text, true);
  set local role authenticated;

  select jsonb_agg(jsonb_build_object('ut', lo.nomenclatura, 'etapa', pl.etapa, 'area_plan', pl.area_plan, 'con_moto', pl.con_moto, 'comentario', pl.comentario))
    into v_pl from planes pl join lotes_temporada lt on lt.id = pl.lote_temporada_id join lotes lo on lo.id = lt.lote_id;
  v_n := jsonb_array_length(v_pl);

  -- 1 simular no escribe
  v_r := fn_plan_publicar(jsonb_build_object('temporada', v_t, 'simular', true, 'planes', v_pl));
  raise notice '% simular: actualizados=% (esperado %) y origen agl=%', case when (v_r->>'actualizados')::int = v_n and (select count(*) from planes where origen='agl')=0 then 'ok' else 'FALLA' end, v_r->>'actualizados', v_n, (select count(*) from planes where origen='agl');

  -- 2 publicar
  v_r := fn_plan_publicar(jsonb_build_object('temporada', v_t, 'planes', v_pl));
  raise notice '% publicar: publicados=% agl=%', case when (v_r->>'publicados')::int = v_n and (select count(*) from planes where origen='agl') = v_n then 'ok' else 'FALLA' end, v_r->>'publicados', (select count(*) from planes where origen='agl');

  -- 3 idempotente
  v_r := fn_plan_publicar(jsonb_build_object('temporada', v_t, 'planes', v_pl));
  raise notice '% repetir: sin_cambio=%', case when (v_r->>'sin_cambio')::int = v_n then 'ok' else 'FALLA' end, v_r->>'sin_cambio';

  -- 4 cambio de area y lote sin cruce + etapa mala + repetido
  v_r := fn_plan_publicar(jsonb_build_object('temporada', v_t, 'planes',
      v_pl || jsonb_build_array(jsonb_build_object('ut','ZZZ-999','etapa',1,'area_plan',1),
                                      jsonb_build_object('ut', v_pl->0->>'ut','etapa',(v_pl->0->>'etapa')::int,'area_plan',5),
                                      jsonb_build_object('ut', v_pl->1->>'ut','etapa',9,'area_plan',5))));
  raise notice '% sin_cruce=% omitidos=%', case when jsonb_array_length(v_r->'sin_cruce')=1 and jsonb_array_length(v_r->'omitidos')=2 then 'ok' else 'FALLA' end, v_r->'sin_cruce', jsonb_array_length(v_r->'omitidos');

  -- 5 retira uno sin avance y conserva uno con avance
  select lo.nomenclatura into v_ut_av from registro_detalle rd join registros r on r.id=rd.registro_id join labores lb on lb.id=r.labor_id
     join lotes_temporada lt on lt.id=rd.lote_temporada_id join lotes lo on lo.id=lt.lote_id
     join planes pl on pl.lote_temporada_id = lt.id where lb.seguimiento_emplasticado and rd.avance_mz>0 limit 1;
  select lo.nomenclatura into v_ut from planes pl join lotes_temporada lt on lt.id=pl.lote_temporada_id join lotes lo on lo.id=lt.lote_id
     where not exists (select 1 from registro_detalle rd where rd.lote_temporada_id=lt.id and rd.avance_mz>0) limit 1;
  v_r := fn_plan_publicar(jsonb_build_object('temporada', v_t, 'planes',
      (select jsonb_agg(e) from jsonb_array_elements(v_pl) e where e->>'ut' not in (v_ut, v_ut_av))));
  raise notice '% retirados=% conservados=%', case when v_r->'retirados' ? v_ut and v_r->'conservados_con_avance' ? v_ut_av then 'ok' else 'FALLA' end, v_r->'retirados', v_r->'conservados_con_avance';

  -- 6 solo lectura en AgroNoti
  begin
    update planes set area_plan = 1 where origen = 'agl';
    raise notice 'FALLA update permitido';
  exception when check_violation then raise notice 'ok update bloqueado: %', sqlerrm; end;
  begin
    delete from planes where origen = 'agl';
    raise notice 'FALLA delete permitido';
  exception when check_violation then raise notice 'ok delete bloqueado'; end;

  -- 7 SERVICIO no cuenta
  select count(*) into v_n from fn_plan_avance_lote((select id from temporadas where nombre = v_t), (select id from procesos_sap where codigo='APS'),
        (select id from labores where seguimiento_emplasticado limit 1)) where nomenclatura ilike '%BOMBA-6%' and mz_avance > 0;
  raise notice '% SERVICIO fuera del avance (filas con avance BOMBA-6=%)', case when v_n = 0 then 'ok' else 'FALLA' end, v_n;

  -- 8 etapa/plastico obligatorios
  begin
    insert into registro_detalle (registro_id, lote_temporada_id, avance_mz, fecha, ciclo)
    select r.id, rd.lote_temporada_id, 1, current_date, 1 from registro_detalle rd join registros r on r.id=rd.registro_id join labores lb on lb.id=r.labor_id
     where lb.seguimiento_emplasticado and lb.usa_proveedor_plastico limit 1;
    raise notice 'FALLA inserto sin etapa';
  exception when check_violation then raise notice 'ok sin etapa: %', sqlerrm; end;
  begin
    insert into registro_detalle (registro_id, lote_temporada_id, avance_mz, fecha, ciclo, etapa)
    select r.id, rd.lote_temporada_id, 1, current_date, 1, 1 from registro_detalle rd join registros r on r.id=rd.registro_id join labores lb on lb.id=r.labor_id
     where lb.seguimiento_emplasticado and lb.usa_proveedor_plastico limit 1;
    raise notice 'FALLA inserto sin plastico';
  exception when check_violation then raise notice 'ok sin plastico: %', sqlerrm; end;
  begin
    insert into registro_detalle (registro_id, lote_temporada_id, avance_mz, fecha, ciclo, etapa, proveedor_plastico_id)
    select r.id, rd.lote_temporada_id, 1, current_date, 1, 1, (select id from proveedores where tipo='PLASTICO' limit 1) from registro_detalle rd join registros r on r.id=rd.registro_id join labores lb on lb.id=r.labor_id
     where lb.seguimiento_emplasticado and lb.usa_proveedor_plastico limit 1;
    raise notice 'ok inserto completo';
  exception when others then raise notice 'FALLA inserto completo: %', sqlerrm; end;
end $$;
rollback;
