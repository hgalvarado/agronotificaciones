-- =====================================================================
-- PRUEBAS de sql/173 · AgroMétricas · Análisis · arreglos de producción.
-- Réplica local (pg_qa) con 91–172. Correr DESDE LA RAÍZ DEL REPO (usa \i):
--   psql -d <base> -v ON_ERROR_STOP=1 -f pruebas/sql/173_agrometricas_analisis_arreglos.sql
-- Órdenes de corrida a probar aparte: 173>173, 171>172>173, 125>171>172>173 (ver encabezado de la 173).
-- Cubre: reparación ('*',0) → estándar; DDT 0 / vacío rechazado; «*» vacío → estándar; responsable del turno
-- (publicar con y sin la clave); variedades excluidas (solo catálogo; ocultan turno en turnos/seguimiento/listar);
-- AGL manda: borrar un rango en AGL tras un cambio de campo no reaparece; cambio de campo posterior a leido_at sí;
-- lo mismo con la variedad excluida; listar usa la temporada activa.
-- Todo dentro de una transacción que se deshace al final.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;
begin;
create or replace function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function pg_temp.como(p uuid) returns void language sql as
$$ select set_config('request.jwt.claim.sub', coalesce(p::text, ''), true) $$;
create or replace function pg_temp.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
    if p_cond is distinct from true then raise exception 'FALLA: %', p_msg; end if;
    raise notice 'ok  %', p_msg;
end $$;
create or replace function pg_temp.falla(p_sql text, p_msg text) returns void language plpgsql as $$
begin
    begin
        execute p_sql;
    exception when others then
        raise notice 'ok  % (%)', p_msg, sqlerrm;
        return;
    end;
    raise exception 'FALLA: % (no dio error)', p_msg;
end $$;

-- ---------------------------------------------------------------- reparación del dato malo de producción
alter table public.agm_analisis_ddt_plan drop constraint if exists agm_analisis_ddt_plan_ddt_check;
delete from public.agm_analisis_ddt_plan where variedad is not null;
insert into public.agm_analisis_ddt_plan (variedad, ddt) values ('*', 0), ('Gallicum', 0), ('Gallicum', 30);
set client_min_messages = warning;
\i sql/173_agrometricas_analisis_arreglos.sql
\i sql/173_agrometricas_analisis_arreglos.sql
set client_min_messages = notice;
select pg_temp.ok((select array_agg(ddt order by ddt) = array[24,29,35,41,45,49,55] from agm_analisis_ddt_plan where variedad = '*'),
                  'reparación: («*», 0) → estándar 24…55');
select pg_temp.ok((select array_agg(ddt) = array[30] from agm_analisis_ddt_plan where variedad = 'Gallicum'), 'reparación: DDT 0 borrado, 30 queda');
select pg_temp.ok(not exists (select 1 from agm_analisis_ddt_plan where ddt < 1), 'no queda ningún DDT < 1');
select pg_temp.falla($$insert into agm_analisis_ddt_plan (variedad, ddt) values ('X173', 0)$$, 'la tabla rechaza DDT 0');

-- ---------------------------------------------------------------- datos
do $$
declare r_lab smallint; r_jefe smallint; r_agl smallint;
begin
    insert into roles (codigo, nombre) values ('T173_LAB', 'P173 Laboratorio'), ('T173_JEFE', 'P173 Jefe'), ('T173_AGL', 'P173 AGL')
    on conflict (codigo) do nothing;
    select id into r_lab from roles where codigo = 'T173_LAB';
    select id into r_jefe from roles where codigo = 'T173_JEFE';
    select id into r_agl from roles where codigo = 'T173_AGL';
    insert into zonas (id, nombre) values ('00000000-0000-0000-0000-0000001730a1', 'Z173-1') on conflict do nothing;
    insert into auth.users (id, email) values
        ('00000000-0000-0000-0000-000000017302', 'lab@173'), ('00000000-0000-0000-0000-000000017303', 'jefe@173'),
        ('00000000-0000-0000-0000-000000017304', 'agl@173')
    on conflict do nothing;
    insert into perfiles (id, nombre, rol_id, todas_las_zonas) values
        ('00000000-0000-0000-0000-000000017302', 'Ingeniera 173', r_lab, false),
        ('00000000-0000-0000-0000-000000017303', 'Jefe 173', r_jefe, false),
        ('00000000-0000-0000-0000-000000017304', 'AGL 173', r_agl, false)
    on conflict (id) do nothing;
    insert into seguridad.perfiles_roles (perfil_id, rol_id) values
        ('00000000-0000-0000-0000-000000017302', r_lab), ('00000000-0000-0000-0000-000000017303', r_jefe),
        ('00000000-0000-0000-0000-000000017304', r_agl)
    on conflict do nothing;
    insert into permisos (rol_id, recurso, accion, permitido, alcance) values
        (r_lab, 'agrometricas_analisis', 'ver', true, 'global'), (r_lab, 'agrometricas_analisis', 'registrar', true, 'global'),
        (r_lab, 'agrometricas_analisis', 'ver_resultados', true, 'global'), (r_lab, 'agrometricas_analisis', 'configurar', true, 'global'),
        (r_jefe, 'agrometricas_analisis', 'ver', true, 'global'),
        (r_agl, 'fertirriego_agl', 'ver', true, 'global'), (r_agl, 'fertirriego_agl', 'publicar', true, 'global')
    on conflict do nothing;
    insert into turnos (id, codigo) values ('00000000-0000-0000-0000-0000001730b1', 'T173-A'), ('00000000-0000-0000-0000-0000001730b2', 'T173-H')
    on conflict do nothing;
    insert into turnos_ciclo (id, agl_id, turno_id, temporada, ciclo, fecha_siembra, zona_id, activo) values
        ('00000000-0000-0000-0000-0000001730c1', 'TR-173-A', '00000000-0000-0000-0000-0000001730b1',
         coalesce((select nombre from temporadas where activa limit 1), 'Temporada 173'), 'Ciclo 1',
         (now() at time zone 'America/Tegucigalpa')::date - 30, '00000000-0000-0000-0000-0000001730a1', true),
        ('00000000-0000-0000-0000-0000001730c2', 'TR-173-H', '00000000-0000-0000-0000-0000001730b2',
         coalesce((select nombre from temporadas where activa limit 1), 'Temporada 173'), 'Ciclo 1',
         (now() at time zone 'America/Tegucigalpa')::date - 30, '00000000-0000-0000-0000-0000001730a1', true)
    on conflict do nothing;
    insert into variedades (nombre, activo) values ('Honeymoon 173', true), ('Sugar Kiss 173', true) on conflict (nombre) do nothing;
end $$;
create temp table k as select
    '00000000-0000-0000-0000-000000017302'::uuid as lab, '00000000-0000-0000-0000-000000017303'::uuid as jefe,
    '00000000-0000-0000-0000-000000017304'::uuid as agl,
    '00000000-0000-0000-0000-0000001730c1'::uuid as tca, '00000000-0000-0000-0000-0000001730c2'::uuid as tch;
grant select on k to public;

-- ---------------------------------------------------------------- C · responsable del turno
select pg_temp.como((select agl from k));
create temp table p1 as select fn_agm_publicar_turno_lotes(jsonb_build_object('turnos', jsonb_build_array(
    jsonb_build_object('turno_ciclo_id', 'TR-173-A', 'responsable', ' Marco Reyes ', 'lotes', jsonb_build_array(
        jsonb_build_object('lote', '173-01', 'variedad', 'Sugar Kiss 173', 'orden', 1))),
    jsonb_build_object('turno_ciclo_id', 'TR-173-H', 'responsable', 'Ana', 'lotes', jsonb_build_array(
        jsonb_build_object('lote', '173-09', 'variedad', 'Sugar Kiss 173', 'orden', 2),
        jsonb_build_object('lote', '173-05', 'variedad', 'Honeymoon 173', 'orden', 1)))))) as r;
select pg_temp.ok((select responsable = 'Marco Reyes' from turnos_ciclo where agl_id = 'TR-173-A'), 'responsable guardado en turnos_ciclo (sin espacios)');
select pg_temp.ok((select (r->>'responsables')::int = 2 from p1), 'publicar informa cuántos responsables cambió');
select fn_agm_publicar_turno_lotes(jsonb_build_object('turnos', jsonb_build_array(
    jsonb_build_object('turno_ciclo_id', 'TR-173-A', 'lotes', jsonb_build_array(jsonb_build_object('lote', '173-01', 'variedad', 'Sugar Kiss 173'))))));
select pg_temp.ok((select responsable = 'Marco Reyes' from turnos_ciclo where agl_id = 'TR-173-A'), 'sin la clave responsable no se borra');
select pg_temp.ok((select variedad = 'Sugar Kiss 173' from turno_lotes where lote = '173-01'), 'variedad guardada en turno_lotes');

-- ---------------------------------------------------------------- A · DDT plan desde campo
select pg_temp.como((select lab from k));
select pg_temp.falla($$select fn_agm_analisis_config_guardar('{"ddt_plan":[{"variedad":"*","ddts":[0, 24]}]}'::jsonb)$$, 'DDT 0 rechazado');
select pg_temp.falla($$select fn_agm_analisis_config_guardar('{"ddt_plan":[{"variedad":"*","ddts":[""]}]}'::jsonb)$$, 'DDT vacío rechazado');
select pg_temp.falla($$select fn_agm_analisis_config_guardar('{"ddt_plan":[{"variedad":"*","ddts":[201]}]}'::jsonb)$$, 'DDT 201 rechazado');
select fn_agm_analisis_config_guardar('{"ddt_plan":[{"variedad":"*","ddts":[]}]}'::jsonb);
select pg_temp.ok((select count(*) = 7 from agm_analisis_ddt_plan where variedad = '*'), '«*» borrado desde campo → vuelve al estándar');

-- ---------------------------------------------------------------- F · variedades excluidas
select pg_temp.falla($$select fn_agm_analisis_config_guardar('{"variedades_excluidas":["Inventada 173"]}'::jsonb)$$, 'variedad fuera del catálogo rechazada');
create temp table e1 as select fn_agm_analisis_config_guardar('{"variedades_excluidas":["honeymoon 173"]}'::jsonb) as r;
select pg_temp.ok((select r->'config'->'variedades_excluidas' = '["Honeymoon 173"]'::jsonb from e1), 'excluida con el nombre del catálogo');
select pg_temp.ok((select count(*) = 1 from agm_analisis_config_cambios where objeto = 'variedad_excluida' and clave = 'Honeymoon 173'), 'queda en la bitácora');
select pg_temp.ok((select r->'config'->'variedades_catalogo' ? 'Honeymoon 173' from e1), 'catálogo de variedades en la configuración');
create temp table t1 as select fn_agm_analisis_turnos() as r;
select pg_temp.ok((select not exists (select 1 from jsonb_array_elements(r->'turnos') x where x->>'id' = (select tch::text from k))
                     and exists (select 1 from jsonb_array_elements(r->'turnos') x where x->>'id' = (select tca::text from k) and x->>'responsable' = 'Marco Reyes')
                     from t1), 'turnos: sin el de primera variedad excluida; con responsable');
select pg_temp.como((select jefe from k));
create temp table s1 as select fn_agm_analisis_seguimiento('{}'::jsonb) as r;
select pg_temp.ok((select not exists (select 1 from jsonb_array_elements(r->'filas') x where x->>'turno' = 'T173-H')
                     and exists (select 1 from jsonb_array_elements(r->'filas') x where x->>'turno' = 'T173-A' and x->>'responsable' = 'Marco Reyes')
                     from s1), 'seguimiento: sin turno excluido; con responsable');
select pg_temp.como((select lab from k));
select fn_agm_analisis_guardar(jsonb_build_object('id', '173a0000-0000-4000-8000-000000000001', 'tipo', 'SAVIA',
    'turno_ciclo_id', (select tch from k), 'fecha', (now() at time zone 'America/Tegucigalpa')::date - 1, 'k', 3000));
select fn_agm_analisis_guardar(jsonb_build_object('id', '173a0000-0000-4000-8000-000000000002', 'tipo', 'SAVIA',
    'turno_ciclo_id', (select tca from k), 'fecha', (now() at time zone 'America/Tegucigalpa')::date - 1, 'k', 3000));
create temp table l1 as select fn_agm_analisis_listar(jsonb_build_object('turnos', jsonb_build_array((select tca from k), (select tch from k)))) as r;
select pg_temp.ok((select (r->>'total')::int = 1 and r->'filas'->0->>'responsable' = 'Marco Reyes' from l1), 'listar: sin excluido; responsable del turno');
select pg_temp.ok((select r->>'temporada' is not distinct from (select nombre from temporadas where activa order by fecha_inicio desc nulls last limit 1) from l1),
                  'listar sin temporada = la activa');
select fn_agm_analisis_config_guardar('{"variedades_excluidas":[]}'::jsonb);
select pg_temp.ok(not exists (select 1 from agm_analisis_variedades_excluidas), 'lista vacía: ya no hay excluidas');

-- ---------------------------------------------------------------- H · AGL manda
-- cambio de campo (rango Ca de Savia) ANTES de la lectura de AGL; AGL lo quita y publica con leido_at = ahora → no reaparece
select fn_agm_analisis_config_guardar('{"rangos":[{"tipo":"SAVIA","elemento":"CA","tramos":[{"ddt_desde":0,"ddt_hasta":61,"minimo":1,"maximo":2}]}]}'::jsonb);
select pg_temp.como((select agl from k));
create temp table h1 as select fn_agm_analisis_publicar_config(jsonb_build_object(
    'rangos', '[{"tipo":"SAVIA","elemento":"K","ddt_desde":0,"ddt_hasta":61,"minimo":1500,"maximo":5000}]'::jsonb,
    'variedades_excluidas', '[]'::jsonb,
    'leido_at', now())) as r;
select pg_temp.ok(not exists (select 1 from agm_analisis_rangos where tipo = 'SAVIA' and elemento = 'CA'), 'AGL borró el rango: al publicar no reaparece');
select pg_temp.ok((select (r->>'cambios_campo_respetados')::int = 0 from h1), 'nada que reponer (lectura posterior al cambio)');
-- cambio de campo DESPUÉS de la lectura de AGL → sí se repone (rango y variedad excluida)
select pg_temp.como((select lab from k));
select fn_agm_analisis_config_guardar('{"variedades_excluidas":["Honeymoon 173"]}'::jsonb);
select pg_temp.como((select agl from k));
create temp table h2 as select fn_agm_analisis_publicar_config(jsonb_build_object(
    'rangos', '[{"tipo":"SAVIA","elemento":"K","ddt_desde":0,"ddt_hasta":61,"minimo":1500,"maximo":5000}]'::jsonb,
    'variedades_excluidas', '[]'::jsonb,
    'leido_at', now() - interval '1 hour')) as r;
select pg_temp.ok(exists (select 1 from agm_analisis_rangos where tipo = 'SAVIA' and elemento = 'CA'), 'cambio de campo posterior a leido_at: rango repuesto');
select pg_temp.ok(exists (select 1 from agm_analisis_variedades_excluidas where variedad = 'Honeymoon 173'), 'cambio de campo posterior: variedad excluida repuesta');
-- AGL manda la lista de excluidas y el plan; DDT 0 de AGL se omite y «*» nunca queda vacío
create temp table h3 as select fn_agm_analisis_publicar_config(jsonb_build_object(
    'ddt_plan', '[{"variedad":"*","ddt":0}]'::jsonb, 'variedades_excluidas', '["Honeymoon 173","honeymoon 173"]'::jsonb)) as r;
select pg_temp.ok((select count(*) = 7 from agm_analisis_ddt_plan where variedad = '*'), 'AGL con («*», 0): se omite y queda el estándar');
select pg_temp.ok((select jsonb_array_length(r->'omitidos') = 1 from h3), 'el DDT 0 de AGL se informa como omitido');
select pg_temp.ok((select count(*) = 1 from agm_analisis_variedades_excluidas), 'AGL publica excluidas sin repetir');
select pg_temp.como((select lab from k));
create temp table c1 as select fn_agm_analisis_config('{}'::jsonb) as r;
select pg_temp.ok((select exists (select 1 from jsonb_array_elements(r->'cambios') x
                                   where x->>'objeto' = 'variedad_excluida' and (x->'despues'->>'excluida')::boolean) from c1),
                  'cambios para AGL: variedad_excluida {variedad, excluida}');

rollback;
\echo '173: todas las pruebas pasaron'
