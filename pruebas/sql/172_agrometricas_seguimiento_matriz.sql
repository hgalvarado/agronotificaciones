-- =====================================================================
-- PRUEBAS de sql/172 · AgroMétricas · Seguimiento en matriz (sin semanas).
-- Réplica local (pg_qa) con 91–171. Correr DESDE LA RAÍZ DEL REPO (usa \i):
--   psql -d <base> -v ON_ERROR_STOP=1 -f pruebas/sql/172_agrometricas_seguimiento_matriz.sql
-- Cubre: 172>172 sin error y sin la firma vieja (date); una fila por turno con lotes (nombre o código), primera variedad,
-- DDT actual, celdas = DDT plan de la primera variedad (o '*'); estados hecho / pendiente / toca / futuro con sus bordes
-- (fecha plan − 3 y + 3); el tipo manda (la muestra de Savia no marca Extractor); tipo por defecto = primer activo;
-- filtro de zonas; el jefe solo ve su zona; turno sin siembra = celdas «futuro» y DDT actual nulo; valores de la muestra.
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
set client_min_messages = notice;

-- ---------------------------------------------------------------- corrida doble
\i sql/172_agrometricas_seguimiento_matriz.sql
\i sql/172_agrometricas_seguimiento_matriz.sql
select pg_temp.ok((select count(*) = 1 from pg_proc where proname = 'fn_agm_analisis_seguimiento'), '172>172: una sola firma');
select pg_temp.ok((select count(*) = 0 from pg_proc where oid::regprocedure::text = 'fn_agm_analisis_seguimiento(date)'), 'la firma vieja (date) ya no está');

-- ---------------------------------------------------------------- datos
do $$
declare r_lab smallint; r_jefe smallint; v_temp text;
begin
    v_temp := coalesce((select nombre from temporadas where activa order by fecha_inicio desc nulls last limit 1), 'Temporada 172');
    insert into roles (codigo, nombre) values ('T172_LAB', 'P172 Laboratorio'), ('T172_JEFE', 'P172 Jefe') on conflict (codigo) do nothing;
    select id into r_lab from roles where codigo = 'T172_LAB';
    select id into r_jefe from roles where codigo = 'T172_JEFE';
    insert into zonas (id, nombre) values ('00000000-0000-0000-0000-0000001720a1', 'Z172-1'), ('00000000-0000-0000-0000-0000001720a2', 'Z172-2')
    on conflict do nothing;
    insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000017202', 'lab@172'), ('00000000-0000-0000-0000-000000017203', 'jefe@172')
    on conflict do nothing;
    insert into perfiles (id, nombre, rol_id, todas_las_zonas) values
        ('00000000-0000-0000-0000-000000017202', 'Ingeniera 172', r_lab, false),
        ('00000000-0000-0000-0000-000000017203', 'Jefe Z1 172', r_jefe, false)
    on conflict (id) do nothing;
    insert into seguridad.perfiles_roles (perfil_id, rol_id) values
        ('00000000-0000-0000-0000-000000017202', r_lab), ('00000000-0000-0000-0000-000000017203', r_jefe)
    on conflict do nothing;
    insert into permisos (rol_id, recurso, accion, permitido, alcance) values
        (r_lab, 'agrometricas_analisis', 'ver', true, 'global'), (r_lab, 'agrometricas_analisis', 'registrar', true, 'global'),
        (r_jefe, 'agrometricas_analisis', 'ver', true, 'zonal')
    on conflict do nothing;
    insert into perfiles_zonas (perfil_id, zona_id) values ('00000000-0000-0000-0000-000000017203', '00000000-0000-0000-0000-0000001720a1')
    on conflict do nothing;
    insert into turnos (id, codigo) values ('00000000-0000-0000-0000-0000001720b1', 'T172-A'), ('00000000-0000-0000-0000-0000001720b2', 'T172-B'),
        ('00000000-0000-0000-0000-0000001720b3', 'T172-C')
    on conflict do nothing;
    insert into turnos_ciclo (id, agl_id, turno_id, temporada, ciclo, fecha_siembra, zona_id, activo) values
        ('00000000-0000-0000-0000-0000001720c1', 'TR-172-A', '00000000-0000-0000-0000-0000001720b1', v_temp, 'Ciclo 1',
         (now() at time zone 'America/Tegucigalpa')::date - 30, '00000000-0000-0000-0000-0000001720a1', true),
        ('00000000-0000-0000-0000-0000001720c2', 'TR-172-B', '00000000-0000-0000-0000-0000001720b2', v_temp, 'Ciclo 1',
         (now() at time zone 'America/Tegucigalpa')::date - 40, '00000000-0000-0000-0000-0000001720a2', true),
        ('00000000-0000-0000-0000-0000001720c3', 'TR-172-C', '00000000-0000-0000-0000-0000001720b3', v_temp, 'Ciclo 2',
         null, '00000000-0000-0000-0000-0000001720a1', true)
    on conflict do nothing;
    -- A: dos lotes; el de orden 1 (Sugar Kiss) manda el plan; uno con nombre y otro solo código
    insert into turno_lotes (turno_ciclo_id, lote, nombre, variedad, orden) values
        ('00000000-0000-0000-0000-0000001720c1', '172-02', 'Arenales 2', 'Sugar Kiss', 1),
        ('00000000-0000-0000-0000-0000001720c1', '172-01', null, 'Gallicum', 2)
    on conflict do nothing;
    -- Plan: Sugar Kiss 21, 28, 32, 40; '*' (B y C, sin variedad) 36, 37, 43, 44
    delete from agm_analisis_ddt_plan where true;
    insert into agm_analisis_ddt_plan (variedad, ddt) values
        ('sugar kiss', 21), ('sugar kiss', 28), ('sugar kiss', 32), ('sugar kiss', 40),
        ('*', 36), ('*', 37), ('*', 43), ('*', 44);
    update agm_analisis_tipos set activo = true where codigo in ('SAVIA', 'EXTRACTOR');
end $$;
create temp table k as select
    '00000000-0000-0000-0000-000000017202'::uuid as lab, '00000000-0000-0000-0000-000000017203'::uuid as jefe,
    '00000000-0000-0000-0000-0000001720c1'::uuid as tca, (now() at time zone 'America/Tegucigalpa')::date as hoy;
grant select on k to public;

-- muestra de Savia en A, DDT 29 (fecha hoy − 1): cubre el DDT plan 28 (±3) y también el 32 (±3), el más cercano manda en cada uno
select pg_temp.como((select lab from k));
select fn_agm_analisis_guardar(jsonb_build_object('id', '172a0000-0000-4000-8000-000000000001', 'tipo', 'SAVIA',
    'turno_ciclo_id', (select tca from k), 'fecha', (select hoy - 1 from k), 'ca', 1200, 'ph', 6.2));

-- ---------------------------------------------------------------- Savia, ingeniera (todas las zonas)
create temp table s1 as select fn_agm_analisis_seguimiento('{"tipo":"savia"}'::jsonb) as r;
create temp table f1 as select f from s1, jsonb_array_elements(r->'filas') f where f->>'turno' like 'T172-%';
create temp table c1 as select f->>'turno' as turno, (c->>'ddt')::int as ddt, c->>'estado' as estado, c from f1, jsonb_array_elements(f->'celdas') c;
select pg_temp.ok((select r->>'tipo' = 'SAVIA' and r->>'tipo_nombre' is not null and jsonb_array_length(r->'tipos') >= 2 from s1), 'tipo pedido en minúsculas: SAVIA');
select pg_temp.ok((select count(*) = 3 from f1), 'una fila por turno (A, B, C)');
select pg_temp.ok((select f->'lotes' = '["Arenales 2", "172-01"]'::jsonb from f1 where f->>'turno' = 'T172-A'), 'lotes: nombre o código, en orden');
select pg_temp.ok((select f->>'variedad' = 'Sugar Kiss' and (f->>'ddt_actual')::int = 30 and f->>'agl_id' = 'TR-172-A' from f1 where f->>'turno' = 'T172-A'), 'A: primera variedad, DDT actual 30, agl_id');
select pg_temp.ok((select array_agg(ddt order by ddt) = array[21, 28, 32, 40] from c1 where turno = 'T172-A'), 'A: celdas = plan de Sugar Kiss (sin distinguir mayúsculas)');
select pg_temp.ok((select array_agg(ddt order by ddt) = array[36, 37, 43, 44] from c1 where turno = 'T172-B'), 'B sin variedad: plan «*»');
select pg_temp.ok((select estado = 'pendiente' from c1 where turno = 'T172-A' and ddt = 21), 'A DDT 21 (plan hoy−9, sin muestra): pendiente');
select pg_temp.ok((select estado = 'hecho' and (c->>'ddt_muestra')::int = 29 and c->'valores'->>'ca' is not null and c->>'muestra_id' is not null
                     from c1 where turno = 'T172-A' and ddt = 28), 'A DDT 28: hecho con la muestra DDT 29 y sus valores');
select pg_temp.ok((select estado = 'hecho' from c1 where turno = 'T172-A' and ddt = 32), 'A DDT 32: hecho (misma muestra a 3 días)');
select pg_temp.ok((select estado = 'futuro' and c->'valores' = 'null'::jsonb from c1 where turno = 'T172-A' and ddt = 40), 'A DDT 40 (plan hoy+10): futuro, sin valores');
select pg_temp.ok((select estado = 'pendiente' from c1 where turno = 'T172-B' and ddt = 36), 'borde: plan hoy−4 → pendiente');
select pg_temp.ok((select estado = 'toca' from c1 where turno = 'T172-B' and ddt = 37), 'borde: plan hoy−3 → toca');
select pg_temp.ok((select estado = 'toca' from c1 where turno = 'T172-B' and ddt = 43), 'borde: plan hoy+3 → toca');
select pg_temp.ok((select estado = 'futuro' from c1 where turno = 'T172-B' and ddt = 44), 'borde: plan hoy+4 → futuro');
select pg_temp.ok((select (f->>'ddt_actual') is null and f->>'fecha_siembra' is null from f1 where f->>'turno' = 'T172-C'), 'C sin siembra: DDT actual nulo');
select pg_temp.ok((select bool_and(estado = 'futuro' and c->>'fecha_plan' is null) from c1 where turno = 'T172-C'), 'C sin siembra: celdas futuro sin fecha');
select pg_temp.ok((select bool_and((f->>'puede_registrar')::boolean) from f1), 'la ingeniera puede registrar en todas');

-- ---------------------------------------------------------------- el tipo manda; por defecto el primer activo
create temp table s2 as select fn_agm_analisis_seguimiento('{}'::jsonb) as r;
select pg_temp.ok((select r->>'tipo' = (select codigo from agm_analisis_tipos where activo order by orden, codigo limit 1) from s2), 'sin tipo: el primer tipo activo');
create temp table s3 as select fn_agm_analisis_seguimiento('{"tipo":"EXTRACTOR"}'::jsonb) as r;
select pg_temp.ok((select c->>'estado' = 'toca' and c->>'muestra_id' is null from s3, jsonb_array_elements(r->'filas') f, jsonb_array_elements(f->'celdas') c
                    where f->>'turno' = 'T172-A' and (c->>'ddt')::int = 28), 'Extractor: la muestra de Savia no cuenta (DDT 28 sin muestra)');

-- ---------------------------------------------------------------- filtro de zonas
create temp table s4 as select fn_agm_analisis_seguimiento('{"tipo":"SAVIA","zonas":["00000000-0000-0000-0000-0000001720a2"]}'::jsonb) as r;
select pg_temp.ok((select count(*) = 1 and bool_and(f->>'turno' = 'T172-B') from s4, jsonb_array_elements(r->'filas') f where f->>'turno' like 'T172-%'), 'filtro de zonas: solo Z172-2');

-- ---------------------------------------------------------------- el jefe solo ve su zona y no registra
select pg_temp.como((select jefe from k));
create temp table s5 as select fn_agm_analisis_seguimiento('{"tipo":"SAVIA"}'::jsonb) as r;
select pg_temp.ok((select bool_and(f->>'zona' = 'Z172-1') and count(*) >= 2 from s5, jsonb_array_elements(r->'filas') f), 'jefe: solo Z172-1 (A y C)');
select pg_temp.ok((select bool_and(not (f->>'puede_registrar')::boolean) from s5, jsonb_array_elements(r->'filas') f), 'jefe: no registra');
-- pide otra zona por filtro: igual no la ve
create temp table s6 as select fn_agm_analisis_seguimiento('{"tipo":"SAVIA","zonas":["00000000-0000-0000-0000-0000001720a2"]}'::jsonb) as r;
select pg_temp.ok((select jsonb_array_length(r->'filas') = 0 from s6), 'jefe: filtrar por zona ajena no da nada');

select pg_temp.como(null);
rollback;
