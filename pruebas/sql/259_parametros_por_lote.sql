-- Prueba de la 259 sobre una copia/réplica: psql -v uid=<id de un administrador> -f este_archivo. Todo se deshace (rollback).
\set ON_ERROR_STOP 1
begin;
select set_config('request.jwt.claim.sub', :'uid', true) \g NUL
create temp table x as
select tc.id as tc, tc.agl_id, (now() at time zone 'America/Tegucigalpa')::date as hoy
  from public.turnos_ciclo tc join public.turnos tu on tu.id = tc.turno_id where tu.codigo = 'T1003-T11' and tc.activo limit 1;

create or replace function pg_temp.ok(p_nombre text, p_cond boolean) returns text language sql as
$$ select case when coalesce(p_cond, false) then 'OK   ' else 'FALLA ' end || p_nombre $$;

-- 1 · AGL marca el turno
select pg_temp.ok('publicar confirma la marca', (public.fn_agm_publicar_turno_lotes(jsonb_build_object('turnos', jsonb_build_array(jsonb_build_object(
    'turno_ciclo_id', agl_id, 'por_lote', true, 'lotes', jsonb_build_array(
        jsonb_build_object('lote', '1003-030', 'nombre', 'Santa Teresa-3', 'area_mz', 6.14, 'variedad', 'Fonseca', 'sub', 'ST3'),
        jsonb_build_object('lote', '1003-040', 'nombre', 'Santa Teresa-4', 'area_mz', 13, 'variedad', 'Fonseca', 'sub', 'ST4')))))) ->> 'admite_por_lote') = 'true') from x;
select pg_temp.ok('el teléfono recibe ST3 y ST4',
    (select string_agg(l ->> 'sub', ',' order by l ->> 'sub') from jsonb_array_elements(public.fn_agm_mis_turnos() -> 'turnos') t,
            jsonb_array_elements(t -> 'lotes') l where t ->> 'id' = x.tc::text) = 'ST3,ST4') from x;
select pg_temp.ok('solo los turnos marcados llevan lotes',
    (select count(*) from jsonb_array_elements(public.fn_agm_mis_turnos() -> 'turnos') t where t ? 'lotes') = 1);
select public.fn_agm_publicar_turno_lotes(jsonb_build_object('turnos', jsonb_build_array(jsonb_build_object('turno_ciclo_id', agl_id,
    'lotes', jsonb_build_array(jsonb_build_object('lote', '1003-030', 'sub', 'ST3'), jsonb_build_object('lote', '1003-040', 'sub', 'ST4')))))) from x \g NUL
select pg_temp.ok('un AGL anterior (sin la clave) conserva la marca', parametros_por_lote) from public.turnos_ciclo where id = (select tc from x);

-- 2 · parámetros: ST3, ST4 y turno completo el mismo día
create temp table ids as select gen_random_uuid() as a, gen_random_uuid() as b, gen_random_uuid() as c;
select public.fn_agm_guardar_parametros(jsonb_build_object('id', a, 'turno_ciclo_id', tc, 'fecha', hoy, 'lote', '1003-030', 'ce_agua', 1.1)) from x, ids \g NUL
select public.fn_agm_guardar_parametros(jsonb_build_object('id', b, 'turno_ciclo_id', tc, 'fecha', hoy, 'lote', '1003-040', 'ce_agua', 2.2)) from x, ids \g NUL
select public.fn_agm_guardar_parametros(jsonb_build_object('id', c, 'turno_ciclo_id', tc, 'fecha', hoy, 'ce_agua', 3.3)) from x, ids \g NUL
select pg_temp.ok('tres lecturas el mismo día', count(*) = 3 and sum(ce_agua) = 6.6) from public.agm_parametros, x where turno_ciclo_id = tc and fecha = hoy and eliminado_en is null;
select public.fn_agm_guardar_parametros(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', tc, 'fecha', hoy, 'lote', '1003-040', 'ph_agua', 7)) from x \g NUL
select pg_temp.ok('otro teléfono completa la del mismo lote, no crea otra', count(*) = 3 and max(ph_agua) filter (where lote = '1003-040') = 7) from public.agm_parametros, x where turno_ciclo_id = tc and fecha = hoy and eliminado_en is null;
select public.fn_agm_guardar_parametros(jsonb_build_object('id', a, 'turno_ciclo_id', tc, 'fecha', hoy, 'ph_agua', 6)) from x, ids \g NUL
select pg_temp.ok('teléfono viejo reenvía sin lote y conserva ST3', lote = '1003-030' and ph_agua = 6 and ce_agua = 1.1) from public.agm_parametros, ids where id = a;

-- 3 · índice de crecimiento
select public.fn_agm_ic_registrar(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', tc, 'fecha', hoy, 'lote', '1003-030', 'hojas', 10)) from x \g NUL
select public.fn_agm_ic_registrar(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', tc, 'fecha', hoy, 'lote', '1003-040', 'hojas', 12)) from x \g NUL
select public.fn_agm_ic_registrar(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', tc, 'fecha', hoy, 'hojas', 14)) from x \g NUL
select pg_temp.ok('tres índices el mismo día', count(*) = 3 and sum(hojas) = 36) from public.agm_ic_registros, x where turno_ciclo_id = tc and fecha = hoy and eliminado_en is null;

-- 4 · calicata por lote
select public.fn_agm_guardar_calicata(jsonb_build_object('turno_ciclo_id', tc, 'lote', l, 'latitud', 14.1, 'longitud', -87.2, 'precision_m', 5)) from x, unnest(array['1003-030', '1003-040']) l \g NUL
select public.fn_agm_guardar_calicata(jsonb_build_object('turno_ciclo_id', tc, 'latitud', 14.3, 'longitud', -87.3, 'precision_m', 4)) from x \g NUL
select pg_temp.ok('tres calicatas, cada una con su identificador', count(*) = 3 and count(distinct public._agm_calicata_id(turno_ciclo_id, lote)) = 3) from public.agm_calicatas, x where turno_ciclo_id = tc;

-- 5 · mis registros: filtrar y mostrar el lote
create temp table mr as select r from x, jsonb_array_elements(public.fn_agm_mis_registros(jsonb_build_object('turno_ciclo_id', tc, 'desde', hoy)) -> 'registros') r;
select pg_temp.ok('salen ST3, ST4 y turno completo', (select string_agg(coalesce(r ->> 'sub', '-'), ',' order by r ->> 'sub' nulls first) from mr) = '-,ST3,ST4');
select pg_temp.ok('cada subturno muestra solo su lote', (select bool_and(jsonb_array_length(r -> 'lotes') = 1) from mr where r ->> 'sub' is not null));
select pg_temp.ok('filtrar el lote ST4 trae el suyo y el turno completo',
    (select string_agg(coalesce(r ->> 'sub', '-'), ',' order by r ->> 'sub' nulls first)
       from x, jsonb_array_elements(public.fn_agm_mis_registros(jsonb_build_object('turno_ciclo_id', tc, 'desde', hoy, 'lote', '1003-040')) -> 'registros') r) = '-,ST4');
select pg_temp.ok('índice: filtrar ST3 trae el suyo y el turno completo',
    jsonb_array_length(public.fn_agm_ic_mis_registros(jsonb_build_object('turno_ciclo_id', tc, 'desde', hoy, 'lote', '1003-030')) -> 'registros') = 2) from x;

-- 6 · bajada a AGL: exportar, confirmar y que no vuelva a salir
create temp table ex as select public.fn_agm_exportar(jsonb_build_object('desde', hoy, 'limite', 1000)) as e from x;
create temp table conf as select public.fn_agm_confirmar_bajada(jsonb_build_object('cuantos', e -> 'cuantos', 'sha256_lote', e -> 'sha256_lote',
    'lote', (select jsonb_agg(jsonb_build_object('tabla', f ->> 'tabla', 'id', f ->> 'id', 'huella', f ->> 'huella') order by (f ->> 'cursor') collate "C")
               from jsonb_array_elements(e -> 'filas') f))) as c from ex;
select pg_temp.ok('AGL confirma todo, incluidas las calicatas por lote', jsonb_array_length(c -> 'rechazadas') = 0 and jsonb_array_length(c -> 'confirmadas') >= 6) from conf;
select pg_temp.ok('lo confirmado no vuelve a bajar', (public.fn_agm_exportar(jsonb_build_object('desde', hoy, 'limite', 1000)) ->> 'cuantos')::int = 0) from x;
select pg_temp.ok('la huella enviada es la del texto', bool_and(encode(sha256(convert_to(f.texto, 'UTF8')), 'hex') = f.huella)) from public._agm_filas() f;
select pg_temp.ok('índice: la huella es la del texto', bool_and(encode(sha256(convert_to(texto, 'UTF8')), 'hex') = huella)) from public._agm_ic_filas();

-- 7 · quitar la marca conserva lo registrado
select public.fn_agm_publicar_turno_lotes(jsonb_build_object('turnos', jsonb_build_array(jsonb_build_object('turno_ciclo_id', agl_id, 'por_lote', false,
    'lotes', jsonb_build_array(jsonb_build_object('lote', '1003-030'), jsonb_build_object('lote', '1003-040')))))) from x \g NUL
select pg_temp.ok('sin marca: el teléfono ya no pide lote y las lecturas siguen',
    not exists (select 1 from jsonb_array_elements(public.fn_agm_mis_turnos() -> 'turnos') t where t ? 'lotes')
    and (select count(*) from public.agm_parametros, x where turno_ciclo_id = tc and fecha = hoy) = 3);
rollback;
