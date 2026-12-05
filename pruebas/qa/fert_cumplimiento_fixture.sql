-- Fixture de la QA de cumplimiento (sql/197): estación REAL (no PRUEBA, para que alerte) «ZZ197 QA», un turno, plan y 3 aplicaciones.
-- Uso: psql -v ON_ERROR_STOP=1 -q -f este.sql  (solo desarrollo). Se borra con fert_cumplimiento_limpiar.sql.
-- Plan (hoy = día de Honduras): -5 A100+B40 · -4 A100 · -3 A50 · -1 A10
-- Hecho: ap1 (-5, plan -5) A100 B40 → a tiempo, cumple · ap2 (-2, plan -4) A110 → +2 d, fuera · ap3 extra (-1) A20
-- Pendientes: -3 A50 (atraso 3, alta) y -1 A10 (atraso 1, media)
create temp table fx (hoy date, est uuid, tc uuid, mA uuid, mB uuid, yo uuid) on commit drop;
insert into fx select (now() at time zone 'America/Tegucigalpa')::date, gen_random_uuid(), gen_random_uuid(),
       (select id from public.materiales where fertirriego order by codigo limit 1), (select id from public.materiales where fertirriego order by codigo offset 1 limit 1),
       (select id from public.perfiles order by created_at limit 1);
insert into public.estaciones_riego (id, codigo, nombre, activo, zona_id) select est, 'ZZ197', 'ZZ197 QA', true, (select id from public.zonas order by nombre limit 1) from fx;
insert into public.turnos (codigo, nombre, activo) values ('ZZ197-T1', 'ZZ197', true);
insert into public.turnos_ciclo (id, agl_id, turno_id, temporada, ciclo, fecha_siembra, estacion_id, zona_id, activo)
select tc, 'ZZ197-TC', (select id from public.turnos where codigo = 'ZZ197-T1'), '2026-2027', 'Ciclo 1', hoy - 30, est, (select zona_id from public.estaciones_riego where id = est), true from fx;
insert into public.fert_plan (turno_ciclo_id, fecha, ddt, material_id, cantidad, unidad)
select tc, hoy + o, 30 + o, case p when 'A' then mA else mB end, c, 'KG' from fx, (values (-5,'A',100),(-5,'B',40),(-4,'A',100),(-3,'A',50),(-1,'A',10)) v(o,p,c);
create function pg_temp.ap(p_fecha date, p_fplan date, p_extra boolean, p_a numeric, p_b numeric) returns void language plpgsql as $$
declare v uuid := gen_random_uuid(); f record;
begin
  select * into f from fx;
  insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, recibido_en, inmediato, datos, resultado, observaciones)
  values (v, 'aplicacion', f.est, f.yo, now(), false, '{}'::jsonb, 'ACEPTADO', '{}');
  insert into public.fert_aplicaciones (id, estacion_id, turno_ciclo_id, fecha, fecha_hora, registrado_por, fecha_plan, ddt_plan, extra)
  values (v, f.est, f.tc, p_fecha, (p_fecha + time '12:00') at time zone 'America/Tegucigalpa', f.yo, p_fplan, case when p_fplan is null then null else 30 + (p_fplan - f.hoy) end, p_extra);
  if p_a > 0 then
    insert into public.fert_aplicaciones_detalle (aplicacion_id, material_id, cantidad, en_plan) values (v, f.mA, p_a, not p_extra);
    insert into public.fert_movimientos (operacion_id, estacion_id, material_id, tipo, cantidad, fecha_hora, turno_ciclo_id, documento_tipo, documento_id, registrado_por)
    values (v, f.est, f.mA, 'APLICACION', -p_a, (p_fecha + time '12:00') at time zone 'America/Tegucigalpa', f.tc, 'aplicacion', v, f.yo);
  end if;
  if p_b > 0 then
    insert into public.fert_aplicaciones_detalle (aplicacion_id, material_id, cantidad, en_plan) values (v, f.mB, p_b, not p_extra);
    insert into public.fert_movimientos (operacion_id, estacion_id, material_id, tipo, cantidad, fecha_hora, turno_ciclo_id, documento_tipo, documento_id, registrado_por)
    values (v, f.est, f.mB, 'APLICACION', -p_b, (p_fecha + time '12:00') at time zone 'America/Tegucigalpa', f.tc, 'aplicacion', v, f.yo);
  end if;
end $$;
select pg_temp.ap(hoy - 5, hoy - 5, false, 100, 40) from fx;
select pg_temp.ap(hoy - 2, hoy - 4, false, 110, 0) from fx;
select pg_temp.ap(hoy - 1, null, true, 20, 0) from fx;
select count(*) as alertas_abiertas from public.alertas a, fx where a.estado = 'abierta' and a.clave like 'aplpend|' || fx.tc || '|%';
