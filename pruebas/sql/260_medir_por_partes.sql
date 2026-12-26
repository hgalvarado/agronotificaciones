-- Prueba de la 260 (desarrollo o réplica): psql -v uid=<id de un administrador> -f este_archivo. Todo se deshace (rollback).
\set ON_ERROR_STOP 1
begin;
select set_config('request.jwt.claim.sub', :'uid', true) \g NUL
create temp table x as
select tc.id as tc, tc.agl_id, (now() at time zone 'America/Tegucigalpa')::date as hoy, l.lote
  from public.turnos_ciclo tc join public.turno_lotes l on l.turno_ciclo_id = tc.id
 where tc.activo and (select count(*) from public.turno_lotes o where o.turno_ciclo_id = tc.id) = 1
   and not exists (select 1 from public.agm_parametros p where p.turno_ciclo_id = tc.id and p.fecha = (now() at time zone 'America/Tegucigalpa')::date)
 limit 1;
create or replace function pg_temp.ok(p_nombre text, p_cond boolean) returns text language sql as
$$ select case when coalesce(p_cond, false) then 'OK   ' else 'FALLA ' end || p_nombre $$;
create or replace function pg_temp.publicar(p_agl text, p_lote text, p_extra jsonb) returns jsonb language sql as
$$ select public.fn_agm_publicar_turno_lotes(jsonb_build_object('turnos', jsonb_build_array(jsonb_build_object(
     'turno_ciclo_id', p_agl, 'lotes', jsonb_build_array(jsonb_build_object('lote', p_lote, 'sub', p_lote))) || p_extra))) $$;
create or replace function pg_temp.subs(p_tc uuid) returns text language sql as
$$ select string_agg(l ->> 'sub', ',' order by l ->> 'sub') from jsonb_array_elements(public.fn_agm_mis_turnos() -> 'turnos') t,
     jsonb_array_elements(t -> 'lotes') l where t ->> 'id' = p_tc::text $$;

select pg_temp.ok('publicar confirma las partes', (pg_temp.publicar(agl_id, lote, jsonb_build_object('por_lote', true, 'partes',
    jsonb_build_array(jsonb_build_object('lote', lote, 'sub', 'Pista-3'), jsonb_build_object('lote', lote, 'sub', 'Pista-4')))) ->> 'admite_partes') = 'true') from x;
select pg_temp.ok('el teléfono recibe las dos partes', pg_temp.subs(tc) = 'Pista-3,Pista-4') from x;
select pg_temp.publicar(agl_id, lote, '{"por_lote": false}') from x \g NUL
select pg_temp.ok('un AGL anterior (por_lote falso, sin partes) no las quita', pg_temp.subs(tc) = 'Pista-3,Pista-4') from x;

select public.fn_agm_guardar_parametros(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', tc, 'fecha', hoy, 'lote', lote || '#' || p, 'ce_agua', 1))
  from x, unnest(array['Pista-3', 'Pista-4']) p \g NUL
select public.fn_agm_ic_registrar(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', tc, 'fecha', hoy, 'lote', lote || '#' || p, 'hojas', 10))
  from x, unnest(array['Pista-3', 'Pista-4']) p \g NUL
select public.fn_agm_guardar_calicata(jsonb_build_object('turno_ciclo_id', tc, 'lote', lote || '#Pista-3', 'latitud', 14.1, 'longitud', -87.2, 'precision_m', 5)) from x \g NUL

select pg_temp.ok('registros: cada parte con su nombre y el lote completo, filtrando por el lote',
    (select string_agg((r ->> 'sub') || '/' || jsonb_array_length(r -> 'lotes'), ',' order by r ->> 'sub')
       from jsonb_array_elements(public.fn_agm_mis_registros(jsonb_build_object('turno_ciclo_id', tc, 'desde', hoy, 'lote', lote)) -> 'registros') r)
    = 'Pista-3/1,Pista-4/1') from x;
select pg_temp.ok('índice: igual',
    (select string_agg((r ->> 'sub') || '/' || jsonb_array_length(r -> 'lotes'), ',' order by r ->> 'sub')
       from jsonb_array_elements(public.fn_agm_ic_mis_registros(jsonb_build_object('turno_ciclo_id', tc, 'desde', hoy, 'lote', lote)) -> 'registros') r)
    = 'Pista-3/1,Pista-4/1') from x;

create temp table ex as select public.fn_agm_exportar(jsonb_build_object('desde', hoy, 'limite', 1000)) as e from x;
create temp table conf as select public.fn_agm_confirmar_bajada(jsonb_build_object('cuantos', e -> 'cuantos', 'sha256_lote', e -> 'sha256_lote',
    'lote', (select jsonb_agg(jsonb_build_object('tabla', f ->> 'tabla', 'id', f ->> 'id', 'huella', f ->> 'huella') order by (f ->> 'cursor') collate "C")
               from jsonb_array_elements(e -> 'filas') f))) as c from ex;
select pg_temp.ok('AGL baja y confirma las partes', jsonb_array_length(c -> 'rechazadas') = 0 and jsonb_array_length(c -> 'confirmadas') >= 3) from conf;

select pg_temp.publicar(agl_id, lote, '{"por_lote": false, "partes": []}') from x \g NUL
select pg_temp.ok('turno completo: se quitan las partes y lo registrado queda',
    pg_temp.subs(tc) is null and (select count(*) from public.agm_parametros p where p.turno_ciclo_id = x.tc and p.fecha = x.hoy) = 2) from x;
rollback;
