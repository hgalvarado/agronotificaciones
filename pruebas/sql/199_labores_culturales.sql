-- =====================================================================
-- PRUEBAS de sql/199 · Labores Culturales.
-- Réplica local con 91–198 (incluida la 171). Correr DESDE LA RAÍZ DEL REPO (usa \i):
--   psql -d <base> -v ON_ERROR_STOP=1 -f pruebas/sql/199_labores_culturales.sql
-- Cubre: 171>199>199 y 199>171>199 sin error; publicar catálogo (solo AGL, reemplazar); estado por zona; guardar
-- (idempotente por id, fuera_plan por regla tolerante, lote ajeno, fecha futura, zona ajena, sin permiso);
-- anular (permiso / autor el mismo día / otro sin permiso); exportar-confirmar-purgar con la envoltura de purga.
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

-- ---------------------------------------------------------------- corridas dobles y órdenes
\i sql/199_labores_culturales.sql
\i sql/199_labores_culturales.sql
select pg_temp.ok((select count(*) = 1 from pg_proc where proname = 'fn_agm_purgar_bajadas'), '199>199: envoltura de purga única');
select pg_temp.ok((select position('199:labores' in pg_get_functiondef('public.fn_agm_purgar_bajadas(jsonb)'::regprocedure)) > 0
                     and position('171:envoltura' in pg_get_functiondef('public.fn_agm_purgar_bajadas(jsonb)'::regprocedure)) > 0),
                  'envoltura con las dos marcas');
\i sql/171_agrometricas_analisis.sql
select pg_temp.ok((select position('199:labores' in pg_get_functiondef('public.fn_agm_purgar_bajadas(jsonb)'::regprocedure)) = 0), '171 tras 199 deja la envoltura sin labores (se avisa: correr 199)');
\i sql/199_labores_culturales.sql
select pg_temp.ok((select position('199:labores' in pg_get_functiondef('public.fn_agm_purgar_bajadas(jsonb)'::regprocedure)) > 0
                     and (select count(*) from pg_proc where proname = '_agm_purgar_bajadas_125') = 1), '171>199: envoltura vuelve a purgar labores');
select pg_temp.ok((select acciones @> array['ver','registrar','anular'] from pantallas where codigo = 'labores_culturales'), 'pantalla labores con ver/registrar/anular');
select pg_temp.ok((select not exists (select 1 from permisos where recurso = 'labores_culturales')), 'sin concesiones');
select pg_temp.ok((select not has_table_privilege('authenticated', 'public.lab_registros', 'select')
                     and not has_table_privilege('authenticated', 'public.lab_catalogo', 'select')), 'sin lectura directa de tablas');
select pg_temp.ok((select relrowsecurity from pg_class where oid = 'public.lab_registros'::regclass), 'RLS encendida en lab_registros');

-- ---------------------------------------------------------------- datos
do $$
declare r_adm smallint; r_sup smallint; r_ver smallint; r_anu smallint; r_agl smallint;
begin
    insert into roles (codigo, nombre, acceso_total) values ('T199_ADM', 'P199 Admin', true) on conflict (codigo) do nothing;
    insert into roles (codigo, nombre) values ('T199_SUP', 'P199 Supervisor'), ('T199_VER', 'P199 Jefe'),
        ('T199_ANU', 'P199 Anula'), ('T199_AGL', 'P199 AGL') on conflict (codigo) do nothing;
    select id into r_adm from roles where codigo = 'T199_ADM';
    select id into r_sup from roles where codigo = 'T199_SUP';
    select id into r_ver from roles where codigo = 'T199_VER';
    select id into r_anu from roles where codigo = 'T199_ANU';
    select id into r_agl from roles where codigo = 'T199_AGL';
    insert into zonas (id, nombre) values ('00000000-0000-0000-0000-0000001990a1', 'Zona-1 199'), ('00000000-0000-0000-0000-0000001990a2', 'Zona-2 199')
    on conflict do nothing;
    insert into auth.users (id, email) values
        ('00000000-0000-0000-0000-000000019901', 'adm@199'), ('00000000-0000-0000-0000-000000019902', 'sup@199'),
        ('00000000-0000-0000-0000-000000019903', 'ver@199'), ('00000000-0000-0000-0000-000000019904', 'anu@199'),
        ('00000000-0000-0000-0000-000000019905', 'agl@199'), ('00000000-0000-0000-0000-000000019906', 'sup2@199')
    on conflict do nothing;
    insert into perfiles (id, nombre, rol_id, todas_las_zonas) values
        ('00000000-0000-0000-0000-000000019901', 'Admin 199', r_adm, true),
        ('00000000-0000-0000-0000-000000019902', 'Supervisor Z1 199', r_sup, false),
        ('00000000-0000-0000-0000-000000019903', 'Jefe Z1 199', r_ver, false),
        ('00000000-0000-0000-0000-000000019904', 'Anula Z1 199', r_anu, false),
        ('00000000-0000-0000-0000-000000019905', 'AGL 199', r_agl, false),
        ('00000000-0000-0000-0000-000000019906', 'Supervisor2 Z1 199', r_sup, false)
    on conflict (id) do nothing;
    insert into seguridad.perfiles_roles (perfil_id, rol_id) values
        ('00000000-0000-0000-0000-000000019901', r_adm), ('00000000-0000-0000-0000-000000019902', r_sup),
        ('00000000-0000-0000-0000-000000019903', r_ver), ('00000000-0000-0000-0000-000000019904', r_anu),
        ('00000000-0000-0000-0000-000000019905', r_agl), ('00000000-0000-0000-0000-000000019906', r_sup)
    on conflict do nothing;
    insert into permisos (rol_id, recurso, accion, permitido, alcance) values
        (r_sup, 'labores_culturales', 'ver', true, 'zonal'), (r_sup, 'labores_culturales', 'registrar', true, 'zonal'),
        (r_ver, 'labores_culturales', 'ver', true, 'zonal'),
        (r_anu, 'labores_culturales', 'ver', true, 'zonal'), (r_anu, 'labores_culturales', 'anular', true, 'zonal'),
        (r_agl, 'fertirriego_agl', 'ver', true, 'global'), (r_agl, 'fertirriego_agl', 'publicar', true, 'global')
    on conflict do nothing;
    insert into perfiles_zonas (perfil_id, zona_id) values
        ('00000000-0000-0000-0000-000000019902', '00000000-0000-0000-0000-0000001990a1'),
        ('00000000-0000-0000-0000-000000019903', '00000000-0000-0000-0000-0000001990a1'),
        ('00000000-0000-0000-0000-000000019904', '00000000-0000-0000-0000-0000001990a1'),
        ('00000000-0000-0000-0000-000000019906', '00000000-0000-0000-0000-0000001990a1')
    on conflict do nothing;
    insert into turnos (id, codigo) values ('00000000-0000-0000-0000-0000001990b1', 'T199-A'), ('00000000-0000-0000-0000-0000001990b2', 'T199-B')
    on conflict do nothing;
    insert into turnos_ciclo (id, agl_id, turno_id, temporada, ciclo, fecha_siembra, zona_id, activo) values
        ('00000000-0000-0000-0000-0000001990c1', 'TR-199-A', '00000000-0000-0000-0000-0000001990b1',
         coalesce((select nombre from temporadas where activa limit 1), 'Temporada 199'), 'Ciclo 1',
         (now() at time zone 'America/Tegucigalpa')::date - 30, '00000000-0000-0000-0000-0000001990a1', true),
        ('00000000-0000-0000-0000-0000001990c2', 'TR-199-B', '00000000-0000-0000-0000-0000001990b2',
         coalesce((select nombre from temporadas where activa limit 1), 'Temporada 199'), 'Ciclo 1',
         (now() at time zone 'America/Tegucigalpa')::date - 40, '00000000-0000-0000-0000-0000001990a2', true)
    on conflict do nothing;
    insert into turno_lotes (turno_ciclo_id, lote, nombre, area_mz, variedad, orden) values
        ('00000000-0000-0000-0000-0000001990c1', '199-01', 'Lote uno', 10, 'Sugar Kiss', 1),
        ('00000000-0000-0000-0000-0000001990c1', '199-02', 'Lote dos', 5, 'Gallicum', 2),
        ('00000000-0000-0000-0000-0000001990c2', '199-09', 'Lote nueve', 8, 'Sugar Kiss', 1)
    on conflict do nothing;
end $$;
create temp table k as select
    '00000000-0000-0000-0000-000000019901'::uuid as adm, '00000000-0000-0000-0000-000000019902'::uuid as sup,
    '00000000-0000-0000-0000-000000019903'::uuid as jef, '00000000-0000-0000-0000-000000019904'::uuid as anu,
    '00000000-0000-0000-0000-000000019905'::uuid as agl, '00000000-0000-0000-0000-000000019906'::uuid as sup2,
    '00000000-0000-0000-0000-0000001990c1'::uuid as tca, '00000000-0000-0000-0000-0000001990c2'::uuid as tcb,
    (now() at time zone 'America/Tegucigalpa')::date as hoy;
grant select on k to public;

-- ---------------------------------------------------------------- catálogo: solo AGL
select pg_temp.como((select sup from k));
select pg_temp.falla($$select fn_lab_publicar_catalogo('{"labores":[]}'::jsonb)$$, 'un supervisor no publica el catálogo');
select pg_temp.como((select agl from k));
create temp table p1 as select fn_lab_publicar_catalogo(jsonb_build_object('reemplazar', false, 'labores', jsonb_build_array(
    jsonb_build_object('codigo', 'L199-DES', 'nombre', 'Deshije', 'ddt', 10, 'jornal_mz', 0.8),
    jsonb_build_object('codigo', 'L199-AMA', 'nombre', 'Amarre', 'ddt', 20, 'jornal_mz', 1.5,
                       'ciclos', jsonb_build_array('ciclo-1'), 'variedades', jsonb_build_array('SUGAR  KISS'),
                       'zonas', jsonb_build_array('zona 1 199')),
    jsonb_build_object('codigo', 'L199-FLO', 'nombre', 'Flor', 'ddt', 25, 'jornal_mz', 1, 'variedades', jsonb_build_array('Melón Piel de Sapo')),
    jsonb_build_object('codigo', 'L199-CIC2', 'nombre', 'Solo ciclo 2', 'ddt', 30, 'jornal_mz', 1, 'ciclos', jsonb_build_array('Ciclo 2')),
    jsonb_build_object('codigo', 'L199-OFF', 'nombre', 'Apagada', 'ddt', 5, 'jornal_mz', 1, 'activo', false),
    jsonb_build_object('codigo', '', 'nombre', 'Sin código', 'ddt', 5),
    jsonb_build_object('codigo', 'L199-MAL', 'nombre', 'DDT malo', 'ddt', 'x')))) as r;
select pg_temp.ok((select (r->>'publicadas')::int = 5 and jsonb_array_length(r->'omitidos') = 2 from p1), 'publicar: 5 buenas, 2 omitidas con motivo');
create temp table p2 as select fn_lab_publicar_catalogo(jsonb_build_object('reemplazar', false, 'labores', jsonb_build_array(
    jsonb_build_object('codigo', 'L199-DES', 'nombre', 'Deshije', 'ddt', 10, 'jornal_mz', 0.8)))) as r;
select pg_temp.ok((select count(*) = 5 from lab_catalogo where id like 'L199-%'), 'publicar es idempotente (sin duplicar)');
select pg_temp.ok((select ciclos = '{ciclo-1}' and zonas = '{"zona 1 199"}' from lab_catalogo where id = 'L199-AMA'), 'listas guardadas como llegan');

-- ---------------------------------------------------------------- estado por zona
select pg_temp.como((select sup from k));
create temp table e1 as select fn_lab_estado() as r;
select pg_temp.ok((select jsonb_array_length(r->'lotes') = 2 and bool_and(l->>'turno' = 'T199-A')
                     from e1, jsonb_array_elements(r->'lotes') l group by r), 'estado: el supervisor de Zona-1 solo ve sus 2 lotes');
select pg_temp.ok((select (select count(*) from jsonb_array_elements(r->'catalogo')) = 4 from e1), 'estado: catálogo solo con activas (4)');
select pg_temp.ok((select bool_and((l->>'puede_registrar')::boolean) from e1, jsonb_array_elements(r->'lotes') l), 'estado: puede_registrar en su zona');
select pg_temp.ok((select r->>'hoy' = (select hoy::text from k) from e1), 'estado: hoy en Honduras');
select pg_temp.como((select jef from k));
select pg_temp.ok((select bool_and(not (l->>'puede_registrar')::boolean) from (select fn_lab_estado() r) x, jsonb_array_elements(r->'lotes') l), 'estado: quien solo ve no puede registrar');
select pg_temp.como((select adm from k));
select pg_temp.ok((select jsonb_array_length(fn_lab_estado()->'lotes') >= 3), 'estado: admin ve todas las zonas');
select pg_temp.como(null);
select pg_temp.falla($$select fn_lab_estado()$$, 'sin sesión se rechaza');
-- sin ningún permiso de Labores
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000019907', 'nada@199') on conflict do nothing;
insert into perfiles (id, nombre, rol_id) values ('00000000-0000-0000-0000-000000019907', 'Sin permisos 199', (select id from roles where codigo = 'T199_AGL')) on conflict (id) do nothing;
insert into seguridad.perfiles_roles (perfil_id, rol_id) values ('00000000-0000-0000-0000-000000019907', (select id from roles where codigo = 'T199_AGL')) on conflict do nothing;
select pg_temp.como('00000000-0000-0000-0000-000000019907');
select pg_temp.falla($$select fn_lab_estado()$$, 'sin «Ver»/«Registrar» no abre el estado');

-- ---------------------------------------------------------------- guardar
select pg_temp.como((select sup from k));
create temp table g1 as select fn_lab_guardar(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000001',
    'turno_ciclo_id', (select tca from k), 'lote', '199-01', 'labor_id', 'L199-AMA', 'fecha', (select hoy - 1 from k),
    'personas', '6', 'area_mz', '3,5', 'nota', 'primer día')) as r;
select pg_temp.ok((select not (r->>'ya_existia')::boolean and not (r->'registro'->>'fuera_plan')::boolean from g1),
                  'guardar: Amarre aplica a Ciclo-1 / SUGAR  KISS / zona (comparación tolerante) → en plan');
select pg_temp.ok((select (r->'registro'->>'area_mz')::numeric = 3.5 from g1), 'coma decimal aceptada');
create temp table g2 as select fn_lab_guardar(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000001',
    'turno_ciclo_id', (select tca from k), 'lote', '199-01', 'labor_id', 'L199-AMA', 'fecha', (select hoy - 1 from k),
    'personas', 99, 'area_mz', 99)) as r;
select pg_temp.ok((select (r->>'ya_existia')::boolean and (r->'registro'->>'personas')::numeric = 6 from g2), 'reenvío con el mismo id: idempotente');
select pg_temp.ok((select count(*) = 1 from lab_registros where id = '199a0000-0000-4000-8000-000000000001'), 'sin duplicado');
-- Amarre en el lote 199-02 (Gallicum): no aplica por variedad → fuera de plan
create temp table g3 as select fn_lab_guardar(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000002',
    'turno_ciclo_id', (select tca from k), 'lote', '199-02', 'labor_id', 'L199-AMA', 'fecha', (select hoy - 3 from k),
    'personas', 2, 'area_mz', 1)) as r;
select pg_temp.ok((select (r->'registro'->>'fuera_plan')::boolean from g3), 'variedad que no aplica → fuera de plan');
-- Solo ciclo 2 en un turno de Ciclo 1 → fuera de plan
create temp table g4 as select fn_lab_guardar(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000003',
    'turno_ciclo_id', (select tca from k), 'lote', '199-01', 'labor_id', 'L199-CIC2', 'fecha', (select hoy - 2 from k),
    'personas', 1, 'area_mz', 1)) as r;
select pg_temp.ok((select (r->'registro'->>'fuera_plan')::boolean from g4), 'ciclo que no aplica → fuera de plan');
-- Deshije (listas vacías = todas) → en plan; fecha de hoy permitida
create temp table g5 as select fn_lab_guardar(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000004',
    'turno_ciclo_id', (select tca from k), 'lote', '199-02', 'labor_id', 'L199-DES', 'fecha', (select hoy from k),
    'personas', 4, 'area_mz', 2)) as r;
select pg_temp.ok((select not (r->'registro'->>'fuera_plan')::boolean from g5), 'listas vacías = todas → en plan (fecha de hoy ok)');
select pg_temp.falla($$select fn_lab_guardar(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', '00000000-0000-0000-0000-0000001990c1',
    'lote', '199-01', 'labor_id', 'L199-DES', 'fecha', (now() at time zone 'America/Tegucigalpa')::date + 1, 'personas', 1, 'area_mz', 1))$$, 'día futuro se rechaza');
select pg_temp.falla($$select fn_lab_guardar(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', '00000000-0000-0000-0000-0000001990c1',
    'lote', '199-09', 'labor_id', 'L199-DES', 'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'personas', 1, 'area_mz', 1))$$, 'lote de otro turno se rechaza');
select pg_temp.falla($$select fn_lab_guardar(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', '00000000-0000-0000-0000-0000001990c1',
    'lote', '199-01', 'labor_id', 'L199-OFF', 'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'personas', 1, 'area_mz', 1))$$, 'labor inactiva se rechaza');
select pg_temp.falla($$select fn_lab_guardar(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', '00000000-0000-0000-0000-0000001990c1',
    'lote', '199-01', 'labor_id', 'NO-EXISTE', 'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'personas', 1, 'area_mz', 1))$$, 'labor fuera del catálogo se rechaza');
select pg_temp.falla($$select fn_lab_guardar(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', '00000000-0000-0000-0000-0000001990c1',
    'lote', '199-01', 'labor_id', 'L199-DES', 'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'personas', -1, 'area_mz', 1))$$, 'personas negativas se rechazan');
select pg_temp.falla($$select fn_lab_guardar(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', '00000000-0000-0000-0000-0000001990c1',
    'lote', '199-01', 'labor_id', 'L199-DES', 'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'personas', 'abc', 'area_mz', 1))$$, 'texto no numérico se rechaza');
select pg_temp.falla($$select fn_lab_guardar(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', '00000000-0000-0000-0000-0000001990c1',
    'lote', '199-01', 'labor_id', 'L199-DES', 'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'personas', 1))$$, 'sin manzanas se rechaza');
select pg_temp.falla($$select fn_lab_guardar(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', '00000000-0000-0000-0000-0000001990c2',
    'lote', '199-09', 'labor_id', 'L199-DES', 'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'personas', 1, 'area_mz', 1))$$, 'zona ajena (Zona-2) se rechaza');
select pg_temp.como((select jef from k));
select pg_temp.falla($$select fn_lab_guardar(jsonb_build_object('id', gen_random_uuid(), 'turno_ciclo_id', '00000000-0000-0000-0000-0000001990c1',
    'lote', '199-01', 'labor_id', 'L199-DES', 'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'personas', 1, 'area_mz', 1))$$, 'sin «Registrar» no guarda');
select pg_temp.como((select adm from k));
select fn_lab_guardar(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000009', 'turno_ciclo_id', (select tcb from k),
    'lote', '199-09', 'labor_id', 'L199-DES', 'fecha', (select hoy - 1 from k), 'personas', 3, 'area_mz', 2));
select pg_temp.ok((select count(*) = 1 from lab_registros where id = '199a0000-0000-4000-8000-000000000009'), 'admin registra en cualquier zona');

-- estado ve los registros de su zona
select pg_temp.como((select sup from k));
select pg_temp.ok((select jsonb_array_length(fn_lab_estado()->'registros') = 4), 'estado: 4 registros de Zona-1 (el de Zona-2 no)');
select pg_temp.ok((select bool_and(r ? 'creado_por_nombre') from jsonb_array_elements(fn_lab_estado()->'registros') r), 'estado: registros traen autor');

-- ---------------------------------------------------------------- anular
select pg_temp.como((select jef from k));
select pg_temp.falla($$select fn_lab_anular(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000001', 'motivo', 'registro duplicado por error'))$$, 'quien solo ve no anula');
select pg_temp.como((select sup2 from k));
select pg_temp.falla($$select fn_lab_anular(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000001', 'motivo', 'registro duplicado por error'))$$, 'otro supervisor sin «Anular» no anula el ajeno');
select pg_temp.como((select sup from k));
select pg_temp.falla($$select fn_lab_anular(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000001', 'motivo', 'corto'))$$, 'motivo corto se rechaza');
create temp table a1 as select fn_lab_anular(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000001', 'motivo', 'personas mal contadas')) as r;
select pg_temp.ok((select r->>'eliminado_at' is not null and r->>'ya_anulado' is null from a1), 'el autor anula el mismo día');
create temp table a1b as select fn_lab_anular(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000001', 'motivo', 'personas mal contadas')) as r;
select pg_temp.ok((select (r->>'ya_anulado')::boolean from a1b), 'anular dos veces: ya_anulado');
select pg_temp.falla($$select fn_lab_guardar(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000001', 'turno_ciclo_id', '00000000-0000-0000-0000-0000001990c1',
    'lote', '199-01', 'labor_id', 'L199-AMA', 'fecha', (now() at time zone 'America/Tegucigalpa')::date, 'personas', 1, 'area_mz', 1))$$, 'lo anulado no se vuelve a guardar con el mismo id');
select pg_temp.ok((select jsonb_array_length(fn_lab_estado()->'registros') = 3), 'estado ya no trae lo anulado');
-- el autor otro día: ya no puede
update lab_registros set creado_en = now() - interval '3 days' where id = '199a0000-0000-4000-8000-000000000002';
select pg_temp.falla($$select fn_lab_anular(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000002', 'motivo', 'se equivocó de lote'))$$, 'el autor otro día no anula');
select pg_temp.como((select anu from k));
select pg_temp.ok((select (fn_lab_anular(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000002', 'motivo', 'se equivocó de lote'))->>'eliminado_at') is not null), 'con «Anular» en la zona se anula lo ajeno de otro día');
select pg_temp.falla($$select fn_lab_anular(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000009', 'motivo', 'no es de su zona nunca'))$$, '«Anular» no vale en otra zona');
select pg_temp.como((select adm from k));
select pg_temp.ok((select (fn_lab_anular(jsonb_build_object('id', '199a0000-0000-4000-8000-000000000009', 'motivo', 'prueba de administrador'))->>'eliminado_at') is not null), 'admin anula en cualquier zona');

-- ---------------------------------------------------------------- exportar / confirmar / purgar
select pg_temp.como((select sup from k));
select pg_temp.falla($$select fn_lab_exportar('{}'::jsonb)$$, 'un supervisor no exporta');
select pg_temp.como((select agl from k));
create temp table x1 as select fn_lab_exportar('{}'::jsonb) as r;
select pg_temp.ok((select (r->>'cuantos')::int = 5 from x1), 'exportar: 5 por bajar (3 anulados incluidos como tumbas + 2 vivos)');
select pg_temp.ok((select bool_and(encode(sha256(convert_to(f->>'texto', 'UTF8')), 'hex') = f->>'huella') from x1, jsonb_array_elements(r->'filas') f), 'huella = sha256(texto)');
select pg_temp.ok((select bool_and((f->>'texto')::jsonb ? 'turno_ciclo_id' and (f->>'texto')::jsonb->>'turno_ciclo_id' in ('TR-199-A','TR-199-B'))
                     from x1, jsonb_array_elements(r->'filas') f), 'documento trae turno_ciclo_id = agl_id');
select pg_temp.ok((select count(*) = 1 from x1, jsonb_array_elements(r->'filas') f
                    where (f->>'texto')::jsonb->>'lote' = '199-01' and (f->>'texto')::jsonb->>'labor' = 'Amarre'
                      and (f->>'texto')::jsonb->>'eliminado_at' is not null and (f->>'texto')::jsonb->>'creado_por_email' = 'sup@199'), 'documento: lote, labor, tumba y autor por correo');
-- lote mal formado: sha incorrecto se rechaza completo
create temp table x2 as select fn_lab_confirmar(jsonb_build_object('lote', (select jsonb_agg(jsonb_build_object('id', f->'id', 'huella', f->'huella')) from x1, jsonb_array_elements(r->'filas') f),
    'cuantos', 5, 'sha256_lote', 'mal')) as r;
select pg_temp.ok((select jsonb_array_length(r->'confirmadas') = 0 and r ? 'error' from x2), 'confirmar con sha256_lote mal: rechaza todo');
create temp table x3 as select fn_lab_confirmar((select jsonb_build_object('lote', jsonb_agg(jsonb_build_object('id', f->'id', 'huella', f->'huella')), 'cuantos', r->'cuantos', 'sha256_lote', r->'sha256_lote')
                                                   from x1, jsonb_array_elements(r->'filas') f group by r)) as r;
select pg_temp.ok((select jsonb_array_length(r->'confirmadas') = 5 and jsonb_array_length(r->'rechazadas') = 0 from x3), 'confirmar: 5');
select pg_temp.ok((select (fn_lab_exportar('{}'::jsonb)->>'cuantos')::int = 0), 'nada más por bajar');
-- un cambio después de confirmar vuelve a salir (cambia la huella)
update lab_registros set nota = 'cambió después' where id = '199a0000-0000-4000-8000-000000000004';
select pg_temp.ok((select (fn_lab_exportar('{}'::jsonb)->>'cuantos')::int = 1), 'un cambio posterior a la confirmación vuelve a bajar');
update lab_registros set nota = null where id = '199a0000-0000-4000-8000-000000000004';
select pg_temp.ok((select (fn_lab_exportar('{}'::jsonb)->>'cuantos')::int = 0), 'revertido: huella igual otra vez');

-- purga: retención; turnos activos conservan lo vivo, las tumbas se van
update lab_registros set bajado_a_agl_en = now() - interval '30 days' where id::text like '199a0000-%';
create temp table pu1 as select fn_agm_purgar_bajadas('{}'::jsonb) as r;
select pg_temp.ok((select (r->>'labores')::int = 3 from pu1), 'purga (envoltura): las 3 tumbas se van, lo vivo de turnos activos se queda');
select pg_temp.ok((select count(*) = 2 from lab_registros where id::text like '199a0000-%'), 'quedan los 2 registros vivos');
update turnos_ciclo set activo = false where id = (select tca from k);
create temp table pu2 as select fn_lab_purgar('{}'::jsonb) as r;
select pg_temp.ok((select (r->>'labores')::int = 2 from pu2), 'turno terminado y confirmado: se purga lo vivo');
select pg_temp.ok((select count(*) = 0 from lab_registros where id::text like '199a0000-%'), 'no queda nada confirmado');
-- lo no confirmado nunca se purga
update turnos_ciclo set activo = true where id = (select tca from k);
select pg_temp.como((select sup from k));
select fn_lab_guardar(jsonb_build_object('id', '199a0000-0000-4000-8000-0000000000aa', 'turno_ciclo_id', (select tca from k),
    'lote', '199-01', 'labor_id', 'L199-DES', 'fecha', (select hoy from k), 'personas', 2, 'area_mz', 1));
update turnos_ciclo set activo = false where id = (select tca from k);
select pg_temp.como((select agl from k));
select pg_temp.ok((select (fn_lab_purgar('{}'::jsonb)->>'labores')::int = 0), 'sin confirmar no se purga aunque el turno terminó');
select pg_temp.falla($$select fn_lab_estado()$$, 'AGL (sin permisos de Labores) no usa el estado');

-- reemplazar = true desactiva lo que no viene y conserva los registros
select pg_temp.como((select agl from k));
create temp table r1 as select fn_lab_publicar_catalogo(jsonb_build_object('reemplazar', true, 'labores', jsonb_build_array(
    jsonb_build_object('codigo', 'L199-DES', 'nombre', 'Deshije', 'ddt', 10, 'jornal_mz', 0.8)))) as r;
select pg_temp.ok((select (r->>'desactivadas')::int >= 3 from r1), 'reemplazar: lo que no viene queda inactivo');
select pg_temp.ok((select activo from lab_catalogo where id = 'L199-DES') and (select not activo from lab_catalogo where id = 'L199-AMA'), 'DES sigue activa, AMA inactiva');
select pg_temp.ok((select count(*) = 1 from lab_registros where id = '199a0000-0000-4000-8000-0000000000aa'), 'los registros no se pierden al desactivar');

-- DDT negativo: labores ANTES del trasplante (-7 = 7 días antes)
select pg_temp.como((select agl from k));
create temp table pn as select fn_lab_publicar_catalogo(jsonb_build_object('reemplazar', false, 'labores', jsonb_build_array(
    jsonb_build_object('codigo', 'L199-PRE', 'nombre', 'Preparacion', 'ddt', -7, 'jornal_mz', 2),
    jsonb_build_object('codigo', 'L199-FAR', 'nombre', 'Muy lejos', 'ddt', -500, 'jornal_mz', 1)))) as r;
select pg_temp.ok((select (r->>'publicadas')::int = 1 and jsonb_array_length(r->'omitidos') = 1 from pn), 'DDT -7 se publica; -500 se rechaza');
select pg_temp.ok((select ddt = -7 from lab_catalogo where id = 'L199-PRE'), 'el DDT negativo se guarda tal cual');

-- _lab_k = _k de AGL
select pg_temp.ok((select _lab_k(' Melón-Piel  de_Sapo ') = 'melonpieldesapo' and _lab_k('Ciclo 1') = _lab_k('ciclo-1') and _lab_k('Niño') = 'nino'), '_lab_k: sin tildes, mayúsculas, espacios ni guiones');

select pg_temp.como(null);
rollback;
