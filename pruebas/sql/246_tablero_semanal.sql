-- 246 · prueba (rollback, fixture PROPIO): tablero semanal. Uso: psql -X -At -q -f pruebas/sql/246_tablero_semanal.sql → «OK»/«FALLA».
begin;
\ir _fixture_motores.sql
create or replace function pg_temp.op(p_tipo text, p_res text, p_msg text default null) returns void language plpgsql as $$
begin
    insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, creado_en, inmediato, datos, resultado, mensaje)
    values (gen_random_uuid(), p_tipo, (select est from fx), (select auth.uid()), now(), false, '{}'::jsonb, p_res, p_msg);
end $$;
insert into public.permisos (rol_id, recurso, accion, permitido, alcance)
select (select rol_noex from fx), 'fertirriego', 'ver', true, 'global'::public.alcance_permiso
on conflict (rol_id, recurso, accion) do update set permitido = true, alcance = 'global';
insert into public.permisos (rol_id, recurso, accion, permitido, alcance)
select (select rol_sup from fx), 'fertirriego', a, true, 'global'::public.alcance_permiso from unnest(array['ver','revisar_saldos']) a
on conflict (rol_id, recurso, accion) do update set permitido = true, alcance = 'global';

select pg_temp.fx_como('noex');
select pg_temp.op('aplicacion', 'ACEPTADO');
select pg_temp.op('aplicacion', 'ACEPTADO');
select pg_temp.op('aplicacion', 'RECHAZADO', 'No alcanza el saldo de UREA en la bodega: hay 1 y se pidió 5.');
select pg_temp.op('anulacion', 'ACEPTADO');
select pg_temp.fx_como('sup');
select pg_temp.op('recepcion', 'ACEPTADO');

-- 1) el estacionero ve SU estación con sus números
select pg_temp.fx_como('noex');
create temp table t1 as select public.fn_fert_tablero(null) j;
select pg_temp.fx_ok((select (e->>'registros')::int from jsonb_array_elements((select j from t1)->'estaciones') e where e->>'id' = (select est::text from fx)) >= 3
    and (select (e->>'rechazos')::int from jsonb_array_elements((select j from t1)->'estaciones') e where e->>'id' = (select est::text from fx)) = 1
    and (select (e->>'anulaciones')::int from jsonb_array_elements((select j from t1)->'estaciones') e where e->>'id' = (select est::text from fx)) = 1, '1: la estación cuenta al menos 3 registros, 1 rechazo por saldo y 1 anulación');
-- 2) el estacionero solo ve su propia fila de personas
select pg_temp.fx_ok(jsonb_array_length((select j from t1)->'personas') = 1 and ((select j from t1)->'personas'->0->>'perfil_id') = (select noex::text from fx), '2: el estacionero solo ve su propia fila');
select pg_temp.fx_ok(((select j from t1)->>'ve_todo')::boolean = false, '3: el estacionero no «ve todo»');
-- 4) quien revisa saldos ve a todas las personas de la estación
select pg_temp.fx_como('sup');
create temp table t2 as select public.fn_fert_tablero(null) j;
select pg_temp.fx_ok(jsonb_array_length((select j from t2)->'personas') >= 2, '4: quien revisa ve a todas las personas de la estación');
-- 5) semana anterior: no trae el rechazo ni la anulación de esta semana (el fixture puede traer otros registros viejos)
select pg_temp.fx_como('noex');
select pg_temp.fx_ok(coalesce((select (e->>'rechazos')::int + (e->>'anulaciones')::int from jsonb_array_elements(public.fn_fert_tablero(current_date - 7)->'estaciones') e where e->>'id' = (select est::text from fx)), 0) = 0, '5: la semana anterior no tiene el rechazo ni la anulación de esta semana');
-- 6) lunes a domingo
select pg_temp.fx_ok(((select j from t1)->>'desde')::date = date_trunc('week', current_date)::date and ((select j from t1)->>'hasta')::date = date_trunc('week', current_date)::date + 6, '6: la semana va de lunes a domingo');
rollback;
