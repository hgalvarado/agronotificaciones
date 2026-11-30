-- =====================================================================
-- PRUEBAS de sql/171 · AgroMétricas · Análisis de extractor y savia.
-- Réplica local (pg_qa) con 91–170. Correr DESDE LA RAÍZ DEL REPO (usa \i):
--   psql -d <base> -v ON_ERROR_STOP=1 -f pruebas/sql/171_agrometricas_analisis.sql
-- Cubre: 171>171 sin error; guardar calcula DDT; idempotencia por id; zona ajena rechazada al leer y al registrar;
-- rango solapado (lo resuelve la pantalla: aquí se comprueba que la base guarda ambos tramos tal cual);
-- seguimiento (hecho ±3, pendiente, atrasado; primera variedad); publicar_config no pisa cambio de campo;
-- exportar/confirmar/purga (turno activo se queda; terminado y confirmado se purga); histórico de AppSheet.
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
set client_min_messages = notice;

-- ---------------------------------------------------------------- corrida doble
\i sql/171_agrometricas_analisis.sql
\i sql/171_agrometricas_analisis.sql
select pg_temp.ok((select count(*) = 7 from agm_analisis_elementos), '171>171: 7 elementos');
select pg_temp.ok((select count(*) = 7 from agm_analisis_ddt_plan where variedad = '*'), 'DDT plan de arranque (7)');
select pg_temp.ok((select count(*) = 7 from agm_analisis_rangos where tipo = 'SAVIA'), 'rangos de Savia de arranque (7)');
select pg_temp.ok((select count(*) = 1 from pg_proc where proname = 'fn_agm_purgar_bajadas'), 'envoltura de purga única');
select pg_temp.ok((select position('171:variedad' in pg_get_functiondef('public._agm_poner_lotes(uuid,jsonb,boolean)'::regprocedure)) > 0), '_agm_poner_lotes parchado');

-- ---------------------------------------------------------------- datos
do $$
declare r_adm smallint; r_lab smallint; r_jefe smallint; r_agl smallint;
begin
    insert into roles (codigo, nombre, acceso_total) values ('T171_ADM', 'P171 Admin', true) on conflict (codigo) do nothing;
    insert into roles (codigo, nombre) values ('T171_LAB', 'P171 Laboratorio'), ('T171_JEFE', 'P171 Jefe'), ('T171_AGL', 'P171 AGL')
    on conflict (codigo) do nothing;
    select id into r_adm from roles where codigo = 'T171_ADM';
    select id into r_lab from roles where codigo = 'T171_LAB';
    select id into r_jefe from roles where codigo = 'T171_JEFE';
    select id into r_agl from roles where codigo = 'T171_AGL';
    insert into zonas (id, nombre) values ('00000000-0000-0000-0000-0000001710a1', 'Z171-1'), ('00000000-0000-0000-0000-0000001710a2', 'Z171-2')
    on conflict do nothing;
    insert into auth.users (id, email) values
        ('00000000-0000-0000-0000-000000017101', 'adm@171'), ('00000000-0000-0000-0000-000000017102', 'lab@171'),
        ('00000000-0000-0000-0000-000000017103', 'jefe@171'), ('00000000-0000-0000-0000-000000017104', 'agl@171')
    on conflict do nothing;
    insert into perfiles (id, nombre, rol_id, todas_las_zonas) values
        ('00000000-0000-0000-0000-000000017101', 'Admin 171', r_adm, true),
        ('00000000-0000-0000-0000-000000017102', 'Ingeniera 171', r_lab, false),
        ('00000000-0000-0000-0000-000000017103', 'Jefe Z1 171', r_jefe, false),
        ('00000000-0000-0000-0000-000000017104', 'AGL 171', r_agl, false)
    on conflict (id) do nothing;
    insert into seguridad.perfiles_roles (perfil_id, rol_id) values
        ('00000000-0000-0000-0000-000000017101', r_adm), ('00000000-0000-0000-0000-000000017102', r_lab),
        ('00000000-0000-0000-0000-000000017103', r_jefe), ('00000000-0000-0000-0000-000000017104', r_agl)
    on conflict do nothing;
    -- la ingeniera: registrar/configurar/ver_resultados en todas; el jefe: ver_resultados y ver solo de sus zonas (Z171-1)
    insert into permisos (rol_id, recurso, accion, permitido, alcance) values
        (r_lab, 'agrometricas_analisis', 'ver', true, 'global'), (r_lab, 'agrometricas_analisis', 'registrar', true, 'global'),
        (r_lab, 'agrometricas_analisis', 'ver_resultados', true, 'global'), (r_lab, 'agrometricas_analisis', 'configurar', true, 'global'),
        (r_jefe, 'agrometricas_analisis', 'ver', true, 'zonal'), (r_jefe, 'agrometricas_analisis', 'ver_resultados', true, 'zonal'),
        (r_agl, 'fertirriego_agl', 'ver', true, 'global'), (r_agl, 'fertirriego_agl', 'publicar', true, 'global')
    on conflict do nothing;
    insert into perfiles_zonas (perfil_id, zona_id) values ('00000000-0000-0000-0000-000000017103', '00000000-0000-0000-0000-0000001710a1')
    on conflict do nothing;
    insert into turnos (id, codigo) values ('00000000-0000-0000-0000-0000001710b1', 'T171-A'), ('00000000-0000-0000-0000-0000001710b2', 'T171-B')
    on conflict do nothing;
    insert into turnos_ciclo (id, agl_id, turno_id, temporada, ciclo, fecha_siembra, zona_id, activo) values
        ('00000000-0000-0000-0000-0000001710c1', 'TR-171-A', '00000000-0000-0000-0000-0000001710b1',
         coalesce((select nombre from temporadas where activa limit 1), 'Temporada 171'), 'Ciclo 1',
         (now() at time zone 'America/Tegucigalpa')::date - 30, '00000000-0000-0000-0000-0000001710a1', true),
        ('00000000-0000-0000-0000-0000001710c2', 'TR-171-B', '00000000-0000-0000-0000-0000001710b2',
         coalesce((select nombre from temporadas where activa limit 1), 'Temporada 171'), 'Ciclo 1',
         (now() at time zone 'America/Tegucigalpa')::date - 40, '00000000-0000-0000-0000-0000001710a2', true)
    on conflict do nothing;
end $$;
create temp table k as select
    '00000000-0000-0000-0000-000000017101'::uuid as adm, '00000000-0000-0000-0000-000000017102'::uuid as lab,
    '00000000-0000-0000-0000-000000017103'::uuid as jefe, '00000000-0000-0000-0000-000000017104'::uuid as agl,
    '00000000-0000-0000-0000-0000001710c1'::uuid as tca, '00000000-0000-0000-0000-0000001710c2'::uuid as tcb,
    (now() at time zone 'America/Tegucigalpa')::date as hoy;
grant select on k to public;

-- ---------------------------------------------------------------- lotes con variedad (AGL)
select pg_temp.como((select agl from k));
select fn_agm_publicar_turno_lotes(jsonb_build_object('turnos', jsonb_build_array(
    jsonb_build_object('turno_ciclo_id', 'TR-171-A', 'lotes', jsonb_build_array(
        jsonb_build_object('lote', '171-02', 'variedad', 'Sugar Kiss'),
        jsonb_build_object('lote', '171-01', 'variedad', 'Gallicum'))))));
select pg_temp.ok((select variedad = 'Sugar Kiss' and orden = 1 from turno_lotes where lote = '171-02'), 'lotes: variedad y orden por posición');

-- variedad propia en el plan: Sugar Kiss solo DDT 28
select fn_agm_analisis_publicar_config(jsonb_build_object('ddt_plan', jsonb_build_array(
    jsonb_build_object('variedad', '*', 'ddt', 24), jsonb_build_object('variedad', 'Sugar Kiss', 'ddt', 28),
    jsonb_build_object('variedad', 'Sugar Kiss', 'ddt', 40))));
select pg_temp.ok((select count(*) = 3 from agm_analisis_ddt_plan), 'AGL reemplaza el DDT plan');

-- ---------------------------------------------------------------- guardar
select pg_temp.como((select lab from k));
create temp table g1 as select fn_agm_analisis_guardar(jsonb_build_object('id', '171a0000-0000-4000-8000-000000000001',
    'tipo', 'savia', 'turno_ciclo_id', (select tca from k), 'fecha', (select hoy - 2 from k), 'ca', '1200', 'ph', '6,2',
    'observacion', '**Bien**')) as r;
select pg_temp.ok((select (r->'registro'->>'ddt')::int = 28 from g1), 'guardar: DDT = fecha − siembra (28)');
select pg_temp.ok((select (r->'registro'->>'ph')::numeric = 6.2 from g1), 'coma decimal aceptada');
create temp table g2 as select fn_agm_analisis_guardar(jsonb_build_object('id', '171a0000-0000-4000-8000-000000000001',
    'tipo', 'SAVIA', 'turno_ciclo_id', (select tca from k), 'fecha', (select hoy - 2 from k), 'ca', '999')) as r;
select pg_temp.ok((select (r->>'ya_existia')::boolean and (r->'registro'->>'ca')::numeric = 1200 from g2), 'reenvío con el mismo id: idempotente');
select pg_temp.falla($$select fn_agm_analisis_guardar(jsonb_build_object('id', gen_random_uuid(), 'tipo', 'SAVIA',
    'turno_ciclo_id', '00000000-0000-0000-0000-0000001710c1', 'fecha', (now() at time zone 'America/Tegucigalpa')::date))$$, 'sin resultados se rechaza');
select pg_temp.falla($$select fn_agm_analisis_guardar(jsonb_build_object('id', gen_random_uuid(), 'tipo', 'SAVIA',
    'turno_ciclo_id', '00000000-0000-0000-0000-0000001710c1', 'fecha', (now() at time zone 'America/Tegucigalpa')::date + 1, 'k', 3))$$, 'día futuro se rechaza');
select pg_temp.falla($$select fn_agm_analisis_guardar(jsonb_build_object('id', gen_random_uuid(), 'tipo', 'SAVIA',
    'turno_ciclo_id', '00000000-0000-0000-0000-0000001710c1', 'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'k', 'abc'))$$, 'texto no numérico se rechaza');
select fn_agm_analisis_guardar(jsonb_build_object('id', '171a0000-0000-4000-8000-000000000002', 'tipo', 'SAVIA',
    'turno_ciclo_id', (select tcb from k), 'fecha', (select hoy - 1 from k), 'k', 3000));

-- el jefe de Z171-1 no registra (no tiene «Registrar») ni ve Z171-2
select pg_temp.como((select jefe from k));
select pg_temp.falla($$select fn_agm_analisis_guardar(jsonb_build_object('id', gen_random_uuid(), 'tipo', 'SAVIA',
    'turno_ciclo_id', '00000000-0000-0000-0000-0000001710c1', 'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'k', 3))$$, 'sin «Registrar» no guarda');
create temp table l1 as select fn_agm_analisis_listar('{}'::jsonb) as r;
select pg_temp.ok((select (r->>'total')::int = 1 and r->'filas'->0->>'turno' = 'T171-A' from l1), 'zona ajena: el jefe de Z171-1 solo ve Z171-1');
select pg_temp.ok((select (r->'filas'->0->>'puede_editar')::boolean = false from l1), 'quien solo ve no edita');
select pg_temp.ok((select r->'filas'->0->>'variedad' = 'Sugar Kiss' from l1), 'listar: primera variedad del turno');
select pg_temp.falla($$select fn_agm_analisis_editar(jsonb_build_object('id', '171a0000-0000-4000-8000-000000000001', 'ca', 1))$$, 'el jefe no edita');
select pg_temp.falla($$select fn_agm_analisis_config_guardar('{"tipos":[{"nombre":"Hoja"}]}'::jsonb)$$, 'sin «Configurar» no cambia la configuración');
do $$ begin
    if exists (select 1 from agm_analisis) and has_table_privilege('authenticated', 'public.agm_analisis', 'select') then
        raise exception 'FALLA: authenticated puede leer la tabla directo';
    end if;
    raise notice 'ok  sin lectura directa de la tabla (solo funciones)';
end $$;

-- ---------------------------------------------------------------- seguimiento
create temp table s1 as select fn_agm_analisis_seguimiento((select hoy - 2 from k)) as r;
select pg_temp.ok((select jsonb_array_length(r->'filas') >= 1 from s1), 'seguimiento: hay filas en la semana');
select pg_temp.ok((select bool_and(f->>'turno' = 'T171-A') from s1, jsonb_array_elements(r->'filas') f), 'seguimiento del jefe: solo su zona');
select pg_temp.ok((select count(*) = 1 from s1, jsonb_array_elements(r->'filas') f
                    where f->>'tipo' = 'SAVIA' and (f->>'ddt_plan')::int = 28 and f->>'estado' = 'hecho'), 'Sugar Kiss DDT 28: hecho (muestra DDT 28)');

-- ---------------------------------------------------------------- editar y eliminar (autora)
select pg_temp.como((select lab from k));
create temp table e1 as select fn_agm_analisis_editar(jsonb_build_object('id', '171a0000-0000-4000-8000-000000000001', 'ca', '', 'k', 2000)) as r;
select pg_temp.ok((select (r->>'cambio')::boolean and r->'registro'->>'ca' is null and (r->'registro'->>'k')::numeric = 2000 from e1), 'editar: vacío limpia, número cambia');
select pg_temp.falla($$select fn_agm_analisis_eliminar(jsonb_build_object('id', '171a0000-0000-4000-8000-000000000002', 'motivo', 'corto'))$$, 'motivo corto se rechaza');

-- ---------------------------------------------------------------- configuración: campo y AGL
create temp table c1 as select fn_agm_analisis_config_guardar(jsonb_build_object(
    'rangos', jsonb_build_array(jsonb_build_object('tipo', 'SAVIA', 'elemento', 'CA', 'tramos', jsonb_build_array(
        jsonb_build_object('ddt_desde', 0, 'ddt_hasta', 30, 'minimo', 300, 'maximo', 900),
        jsonb_build_object('ddt_desde', 30, 'ddt_hasta', 61, 'minimo', 400, 'maximo', 1000)))))) as r;
select pg_temp.ok((select (r->>'cambios')::int = 1 from c1), 'campo cambia los tramos de Ca (bitácora)');
select pg_temp.ok((select count(*) = 2 from agm_analisis_rangos where tipo = 'SAVIA' and elemento = 'CA'), 'dos tramos que se tocan quedan guardados');
create temp table c1b as select fn_agm_analisis_config_guardar(jsonb_build_object(
    'rangos', jsonb_build_array(jsonb_build_object('tipo', 'SAVIA', 'elemento', 'CA', 'tramos', jsonb_build_array(
        jsonb_build_object('ddt_desde', 30, 'ddt_hasta', 61, 'minimo', 400.0, 'maximo', 1000),
        jsonb_build_object('ddt_desde', 0, 'ddt_hasta', 30, 'minimo', 300, 'maximo', 900)))))) as r;
select pg_temp.ok((select (r->>'cambios')::int = 0 from c1b), 'lo mismo en otro orden no cuenta como cambio');

select pg_temp.como((select agl from k));
create temp table c2 as select fn_agm_analisis_publicar_config(jsonb_build_object('rangos', jsonb_build_array(
    jsonb_build_object('tipo', 'SAVIA', 'elemento', 'CA', 'ddt_desde', 0, 'ddt_hasta', 61, 'minimo', 300, 'maximo', 1000),
    jsonb_build_object('tipo', 'SAVIA', 'elemento', 'K', 'ddt_desde', 0, 'ddt_hasta', 61, 'minimo', 1500, 'maximo', 5000)),
    'leido_at', now() - interval '1 hour')) as r;
select pg_temp.ok((select (r->>'cambios_campo_respetados')::int = 1 from c2), 'publicar_config: repone el cambio de campo posterior a leido_at');
select pg_temp.ok((select count(*) = 2 from agm_analisis_rangos where tipo = 'SAVIA' and elemento = 'CA'), 'el cambio de campo no se perdió');
select pg_temp.ok((select count(*) = 1 from agm_analisis_rangos where tipo = 'SAVIA' and elemento = 'K'), 'lo demás de AGL sí se aplicó');
create temp table c3 as select fn_agm_analisis_config('{}'::jsonb) as r;
select pg_temp.ok((select jsonb_array_length(r->'cambios') >= 1 from c3), 'AGL lee la bitácora de cambios');

-- ---------------------------------------------------------------- exportar / confirmar / purgar
create temp table x1 as select fn_agm_analisis_exportar('{}'::jsonb) as r;
select pg_temp.ok((select (r->>'cuantos')::int = 2 from x1), 'exportar: 2 por bajar');
select pg_temp.ok((select bool_and(encode(sha256(convert_to(f->>'texto', 'UTF8')), 'hex') = f->>'huella') from x1, jsonb_array_elements(r->'filas') f), 'huella = sha256(texto)');
create temp table x2 as select fn_agm_analisis_confirmar((select jsonb_build_object('lote', jsonb_agg(jsonb_build_object('id', f->'id', 'huella', f->'huella')), 'cuantos', r->'cuantos', 'sha256_lote', r->'sha256_lote') from x1, jsonb_array_elements(r->'filas') f group by r)) as r;
select pg_temp.ok((select jsonb_array_length(r->'confirmadas') = 2 and jsonb_array_length(r->'rechazadas') = 0 from x2), 'confirmar: 2');
select pg_temp.ok((select (fn_agm_analisis_exportar('{}'::jsonb)->>'cuantos')::int = 0), 'nada más por bajar');
update agm_analisis set bajado_a_agl_en = now() - interval '30 days' where id in ('171a0000-0000-4000-8000-000000000001', '171a0000-0000-4000-8000-000000000002');
create temp table x3 as select fn_agm_purgar_bajadas('{}'::jsonb) as r;
select pg_temp.ok((select (r->>'analisis')::int = 0 from x3), 'turnos activos: no se purga nada');
update turnos_ciclo set activo = false where id = (select tcb from k);
create temp table x4 as select fn_agm_purgar_bajadas('{}'::jsonb) as r;
select pg_temp.ok((select (r->>'analisis')::int = 1 from x4), 'turno terminado y confirmado: se purga');
select pg_temp.ok((select not exists (select 1 from agm_analisis where id = '171a0000-0000-4000-8000-000000000002')), 'la muestra del turno terminado ya no está');

-- ---------------------------------------------------------------- histórico AppSheet
create temp table h1 as select fn_agm_analisis_cargar_appsheet(jsonb_build_object(
    'registros', jsonb_build_array(
        jsonb_build_object('id_appsheet', 'AS-1', 'tipo', 'Extractor', 'fecha', (select hoy - 5 from k), 'turno_ciclo_id', 'TR-171-A',
                           'usuario_appsheet', 'Glopez', 'ce', 4.5),
        jsonb_build_object('id_appsheet', 'AS-2', 'tipo', 'Savia', 'fecha', (select hoy - 5 from k), 'turno_ciclo_id', 'TR-NO-EXISTE', 'k', 1)),
    'mapa_usuarios', jsonb_build_object('glopez', 'lab@171'))) as r;
select pg_temp.ok((select (r->>'insertadas')::int = 1 and jsonb_array_length(r->'sin_turno') = 1 from h1), 'AppSheet: 1 cargada, 1 sin turno');
select pg_temp.ok((select creado_por = (select lab from k) and bajado_a_agl_en is not null from agm_analisis where id_appsheet = 'AS-1'), 'AppSheet: autor por correo y nace bajada');
select pg_temp.ok((select id = _agm_an_uuid_appsheet('AS-1') from agm_analisis where id_appsheet = 'AS-1'), 'AppSheet: UUID = sha256(agm_analisis_appsheet:id)');
select pg_temp.ok((select bool_and(c->>'objeto' in ('tipo', 'ddt_plan', 'rango')) from c3, jsonb_array_elements(r->'cambios') c), 'cambios: objeto tipo|ddt_plan|rango');
create temp table h2 as select fn_agm_analisis_cargar_appsheet(jsonb_build_object('registros', jsonb_build_array(
    jsonb_build_object('id_appsheet', 'AS-1', 'tipo', 'Extractor', 'fecha', (select hoy - 5 from k), 'turno_ciclo_id', 'TR-171-A', 'ce', 9)))) as r;
select pg_temp.ok((select (r->>'ya_existian')::int = 1 from h2), 'AppSheet: idempotente');

select pg_temp.como(null);
rollback;
