-- =====================================================================
-- PRUEBAS de sql/200 · Labores Culturales: corregir y eliminar por completo.
-- Réplica local con 91–199 (incluida la 171). Correr DESDE LA RAÍZ DEL REPO (usa \i):
--   psql -d <base> -v ON_ERROR_STOP=1 -f pruebas/sql/200_labores_corregir_eliminar.sql
-- Cubre: 199>200>200 y 200>199>200; acciones sin concesiones; banderas de estado por persona; corregir (permiso, autor el
-- mismo día, motivo, idempotencia, fuera_plan, admin silencioso / visible); eliminar por completo (permiso, copia, huella,
-- no resucita, ya_eliminado); documento para AGL; bajar-confirmar-purgar la copia con la envoltura de purga.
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

-- ---------------------------------------------------------------- órdenes de corrida
\i sql/199_labores_culturales.sql
\i sql/200_labores_corregir_eliminar.sql
\i sql/200_labores_corregir_eliminar.sql
set client_min_messages = notice;
select pg_temp.ok((select count(*) = 1 from pg_proc where proname = 'fn_agm_purgar_bajadas'), '199>200>200: envoltura de purga única');
select pg_temp.ok((select position('200:labores-eliminadas' in pg_get_functiondef('public.fn_agm_purgar_bajadas(jsonb)'::regprocedure)) > 0
                     and position('199:labores' in pg_get_functiondef('public.fn_agm_purgar_bajadas(jsonb)'::regprocedure)) > 0
                     and position('171:envoltura' in pg_get_functiondef('public.fn_agm_purgar_bajadas(jsonb)'::regprocedure)) > 0),
                  'envoltura con las tres marcas');
select pg_temp.ok((select count(*) = 1 from pg_trigger where tgname = 'trg_lab_no_resucitar'), 'disparador único tras doble corrida');
\i sql/199_labores_culturales.sql
set client_min_messages = notice;
select pg_temp.ok((select position('200:estado' in pg_get_functiondef('public.fn_lab_estado()'::regprocedure)) = 0
                     and position('200:labores-eliminadas' in pg_get_functiondef('public.fn_agm_purgar_bajadas(jsonb)'::regprocedure)) = 0),
                  '200>199: la 199 deja estado y envoltura sin lo de la 200 (se avisa: correr 200)');
\i sql/200_labores_corregir_eliminar.sql
set client_min_messages = notice;
select pg_temp.ok((select position('200:estado' in pg_get_functiondef('public.fn_lab_estado()'::regprocedure)) > 0
                     and position('200:labores-eliminadas' in pg_get_functiondef('public.fn_agm_purgar_bajadas(jsonb)'::regprocedure)) > 0
                     and position('200:doc' in pg_get_functiondef('public._lab_doc(public.lab_registros)'::regprocedure)) > 0),
                  '200>199>200: todo vuelve');
select pg_temp.ok((select acciones @> array['ver','registrar','anular','corregir','eliminar_completo'] from pantallas where codigo = 'labores_culturales'), 'pantalla con las 5 acciones');
select pg_temp.ok((select count(*) = 2 from acciones where codigo in ('corregir','eliminar_completo')), 'acciones en el catálogo');
select pg_temp.ok((select not exists (select 1 from permisos where recurso = 'labores_culturales')), 'sin concesiones');
select pg_temp.ok((select not has_table_privilege('authenticated', 'public.lab_eliminaciones', 'select')), 'copias sin lectura directa');

-- ---------------------------------------------------------------- datos
create or replace function pg_temp.guardar(p_id text, p_tc uuid, p_lote text, p_labor text, p_dias int) returns jsonb language sql as $$
    select fn_lab_guardar(jsonb_build_object('id', p_id, 'turno_ciclo_id', p_tc, 'lote', p_lote, 'labor_id', p_labor,
        'fecha', (now() at time zone 'America/Tegucigalpa')::date - p_dias, 'personas', 5, 'area_mz', 2))
$$;
create or replace function pg_temp.reg(p_id text) returns jsonb language sql as $$
    select r from jsonb_array_elements(fn_lab_estado()->'registros') r where r->>'id' = p_id
$$;
do $$
declare r_adm smallint; r_sup smallint; r_ver smallint; r_cor smallint; r_eli smallint; r_agl smallint;
begin
    insert into roles (codigo, nombre, acceso_total) values ('T200_ADM', 'P200 Admin', true) on conflict (codigo) do nothing;
    insert into roles (codigo, nombre) values ('T200_SUP', 'P200 Supervisor'), ('T200_VER', 'P200 Jefe'),
        ('T200_COR', 'P200 Corrige'), ('T200_ELI', 'P200 Elimina'), ('T200_AGL', 'P200 AGL') on conflict (codigo) do nothing;
    select id into r_adm from roles where codigo = 'T200_ADM';
    select id into r_sup from roles where codigo = 'T200_SUP';
    select id into r_ver from roles where codigo = 'T200_VER';
    select id into r_cor from roles where codigo = 'T200_COR';
    select id into r_eli from roles where codigo = 'T200_ELI';
    select id into r_agl from roles where codigo = 'T200_AGL';
    insert into zonas (id, nombre) values ('00000000-0000-0000-0000-0000002000a1', 'Zona-1 200'), ('00000000-0000-0000-0000-0000002000a2', 'Zona-2 200')
    on conflict do nothing;
    insert into auth.users (id, email) values
        ('00000000-0000-0000-0000-000000020001', 'adm@200'), ('00000000-0000-0000-0000-000000020002', 'sup@200'),
        ('00000000-0000-0000-0000-000000020003', 'ver@200'), ('00000000-0000-0000-0000-000000020004', 'cor@200'),
        ('00000000-0000-0000-0000-000000020005', 'eli@200'), ('00000000-0000-0000-0000-000000020006', 'agl@200'),
        ('00000000-0000-0000-0000-000000020007', 'sup2@200')
    on conflict do nothing;
    insert into perfiles (id, nombre, rol_id, todas_las_zonas) values
        ('00000000-0000-0000-0000-000000020001', 'Admin 200', r_adm, true),
        ('00000000-0000-0000-0000-000000020002', 'Supervisor 200', r_sup, false),
        ('00000000-0000-0000-0000-000000020003', 'Jefe 200', r_ver, false),
        ('00000000-0000-0000-0000-000000020004', 'Corrige 200', r_cor, false),
        ('00000000-0000-0000-0000-000000020005', 'Elimina 200', r_eli, false),
        ('00000000-0000-0000-0000-000000020006', 'AGL 200', r_agl, false),
        ('00000000-0000-0000-0000-000000020007', 'Supervisor2 200', r_sup, false)
    on conflict (id) do nothing;
    insert into seguridad.perfiles_roles (perfil_id, rol_id) values
        ('00000000-0000-0000-0000-000000020001', r_adm), ('00000000-0000-0000-0000-000000020002', r_sup),
        ('00000000-0000-0000-0000-000000020003', r_ver), ('00000000-0000-0000-0000-000000020004', r_cor),
        ('00000000-0000-0000-0000-000000020005', r_eli), ('00000000-0000-0000-0000-000000020006', r_agl),
        ('00000000-0000-0000-0000-000000020007', r_sup)
    on conflict do nothing;
    insert into permisos (rol_id, recurso, accion, permitido, alcance) values
        (r_sup, 'labores_culturales', 'ver', true, 'zonal'), (r_sup, 'labores_culturales', 'registrar', true, 'zonal'),
        (r_ver, 'labores_culturales', 'ver', true, 'zonal'),
        (r_cor, 'labores_culturales', 'ver', true, 'zonal'), (r_cor, 'labores_culturales', 'corregir', true, 'zonal'),
        (r_eli, 'labores_culturales', 'ver', true, 'zonal'), (r_eli, 'labores_culturales', 'eliminar_completo', true, 'zonal'),
        (r_agl, 'fertirriego_agl', 'ver', true, 'global'), (r_agl, 'fertirriego_agl', 'publicar', true, 'global')
    on conflict do nothing;
    insert into perfiles_zonas (perfil_id, zona_id) values
        ('00000000-0000-0000-0000-000000020002', '00000000-0000-0000-0000-0000002000a1'),
        ('00000000-0000-0000-0000-000000020003', '00000000-0000-0000-0000-0000002000a1'),
        ('00000000-0000-0000-0000-000000020004', '00000000-0000-0000-0000-0000002000a1'),
        ('00000000-0000-0000-0000-000000020005', '00000000-0000-0000-0000-0000002000a1'),
        ('00000000-0000-0000-0000-000000020007', '00000000-0000-0000-0000-0000002000a1')
    on conflict do nothing;
    insert into turnos (id, codigo) values ('00000000-0000-0000-0000-0000002000b1', 'T200-A'), ('00000000-0000-0000-0000-0000002000b2', 'T200-B')
    on conflict do nothing;
    insert into turnos_ciclo (id, agl_id, turno_id, temporada, ciclo, fecha_siembra, zona_id, activo) values
        ('00000000-0000-0000-0000-0000002000c1', 'TR-200-A', '00000000-0000-0000-0000-0000002000b1',
         coalesce((select nombre from temporadas where activa limit 1), 'Temporada 200'), 'Ciclo 1',
         (now() at time zone 'America/Tegucigalpa')::date - 30, '00000000-0000-0000-0000-0000002000a1', true),
        ('00000000-0000-0000-0000-0000002000c2', 'TR-200-B', '00000000-0000-0000-0000-0000002000b2',
         coalesce((select nombre from temporadas where activa limit 1), 'Temporada 200'), 'Ciclo 1',
         (now() at time zone 'America/Tegucigalpa')::date - 40, '00000000-0000-0000-0000-0000002000a2', true)
    on conflict do nothing;
    insert into turno_lotes (turno_ciclo_id, lote, nombre, area_mz, variedad, orden) values
        ('00000000-0000-0000-0000-0000002000c1', '200-01', 'Lote uno', 10, 'Sugar Kiss', 1),
        ('00000000-0000-0000-0000-0000002000c1', '200-02', 'Lote dos', 5, 'Gallicum', 2),
        ('00000000-0000-0000-0000-0000002000c2', '200-09', 'Lote nueve', 8, 'Sugar Kiss', 1)
    on conflict do nothing;
end $$;
create temp table k as select
    '00000000-0000-0000-0000-000000020001'::uuid as adm, '00000000-0000-0000-0000-000000020002'::uuid as sup,
    '00000000-0000-0000-0000-000000020003'::uuid as jef, '00000000-0000-0000-0000-000000020004'::uuid as cor,
    '00000000-0000-0000-0000-000000020005'::uuid as eli, '00000000-0000-0000-0000-000000020006'::uuid as agl,
    '00000000-0000-0000-0000-000000020007'::uuid as sup2,
    '00000000-0000-0000-0000-0000002000c1'::uuid as tca, '00000000-0000-0000-0000-0000002000c2'::uuid as tcb,
    (now() at time zone 'America/Tegucigalpa')::date as hoy;
grant select on k to public;

select pg_temp.como((select agl from k));
select fn_lab_publicar_catalogo(jsonb_build_object('reemplazar', false, 'labores', jsonb_build_array(
    jsonb_build_object('codigo', 'L200-DES', 'nombre', 'Deshije', 'ddt', 10, 'jornal_mz', 0.8),
    jsonb_build_object('codigo', 'L200-AMA', 'nombre', 'Amarre', 'ddt', 20, 'jornal_mz', 1.5, 'variedades', jsonb_build_array('Sugar Kiss')),
    jsonb_build_object('codigo', 'L200-CIC2', 'nombre', 'Solo ciclo 2', 'ddt', 30, 'jornal_mz', 1, 'ciclos', jsonb_build_array('Ciclo 2')),
    jsonb_build_object('codigo', 'L200-OFF', 'nombre', 'Apagada', 'ddt', 5, 'jornal_mz', 1, 'activo', false))));

-- registros de partida (supervisor de Zona-1; el 2.º lo hace «hace 3 días»; admin registra uno en Zona-2)
select pg_temp.como((select sup from k));
select pg_temp.guardar('200a0000-0000-4000-8000-000000000001', (select tca from k), '200-01', 'L200-DES', 1);
select pg_temp.guardar('200a0000-0000-4000-8000-000000000002', (select tca from k), '200-01', 'L200-AMA', 3);
select pg_temp.guardar('200a0000-0000-4000-8000-000000000003', (select tca from k), '200-02', 'L200-DES', 2);
select pg_temp.guardar('200a0000-0000-4000-8000-000000000004', (select tca from k), '200-02', 'L200-DES', 4);
select pg_temp.guardar('200a0000-0000-4000-8000-000000000005', (select tca from k), '200-01', 'L200-DES', 5);
select pg_temp.guardar('200a0000-0000-4000-8000-000000000006', (select tca from k), '200-01', 'L200-DES', 6);
select pg_temp.guardar('200a0000-0000-4000-8000-000000000007', (select tca from k), '200-02', 'L200-DES', 7);
update lab_registros set creado_en = now() - interval '3 days' where id = '200a0000-0000-4000-8000-000000000002';
select pg_temp.como((select adm from k));
select pg_temp.guardar('200a0000-0000-4000-8000-000000000009', (select tcb from k), '200-09', 'L200-DES', 1);

-- ---------------------------------------------------------------- estado: banderas por persona
select pg_temp.como((select sup from k));
select pg_temp.ok((select (r->>'puede_anular')::boolean and (r->>'puede_corregir')::boolean and not (r->>'puede_eliminar')::boolean
                     from (select pg_temp.reg('200a0000-0000-4000-8000-000000000001') r) x), 'autor el mismo día: puede anular y corregir lo suyo, no eliminar');
select pg_temp.ok((select not (r->>'puede_anular')::boolean and not (r->>'puede_corregir')::boolean
                     from (select pg_temp.reg('200a0000-0000-4000-8000-000000000002') r) x), 'autor otro día sin permisos: no anula ni corrige');
select pg_temp.ok((select fn_lab_estado()->'permisos' = '{"anular": false, "corregir": false, "eliminar_completo": false, "es_admin": false}'::jsonb), 'estado.permisos del supervisor: todo falso');
select pg_temp.ok((select bool_and(r ? 'corregido' and r ? 'motivo_correccion' and r ? 'corrige_id' and r ? 'creado_por_nombre' and r ? 'fuera_plan')
                     from jsonb_array_elements(fn_lab_estado()->'registros') r), 'forma anterior intacta + campos nuevos');
select pg_temp.como((select jef from k));
select pg_temp.ok((select bool_and(not (r->>'puede_anular')::boolean and not (r->>'puede_corregir')::boolean and not (r->>'puede_eliminar')::boolean)
                     from jsonb_array_elements(fn_lab_estado()->'registros') r), 'quien solo ve: ninguna bandera');
select pg_temp.como((select cor from k));
select pg_temp.ok((select bool_and((r->>'puede_corregir')::boolean and not (r->>'puede_anular')::boolean and not (r->>'puede_eliminar')::boolean)
                     from jsonb_array_elements(fn_lab_estado()->'registros') r)
                   and (fn_lab_estado()->'permisos'->>'corregir')::boolean and not (fn_lab_estado()->'permisos'->>'anular')::boolean, 'con «Corregir»: solo corregir (en toda su zona)');
select pg_temp.como((select eli from k));
select pg_temp.ok((select bool_and((r->>'puede_eliminar')::boolean and not (r->>'puede_corregir')::boolean)
                     from jsonb_array_elements(fn_lab_estado()->'registros') r)
                   and (fn_lab_estado()->'permisos'->>'eliminar_completo')::boolean, 'con «Eliminar por completo»: solo eliminar');
select pg_temp.como((select adm from k));
select pg_temp.ok((select bool_and((r->>'puede_anular')::boolean and (r->>'puede_corregir')::boolean and (r->>'puede_eliminar')::boolean)
                     from jsonb_array_elements(fn_lab_estado()->'registros') r)
                   and (fn_lab_estado()->'permisos'->>'es_admin')::boolean, 'admin: todo (incluye otras zonas)');

-- ---------------------------------------------------------------- corregir
select pg_temp.como((select sup2 from k));
select pg_temp.falla($$select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000001', 'nuevo_id', gen_random_uuid(),
    'personas', 9, 'motivo', 'se contaron mal las personas'))$$, 'otro supervisor sin «Corregir» no corrige lo ajeno');
select pg_temp.como((select jef from k));
select pg_temp.falla($$select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000001', 'nuevo_id', gen_random_uuid(),
    'personas', 9, 'motivo', 'se contaron mal las personas'))$$, 'quien solo ve no corrige');
select pg_temp.como((select sup from k));
select pg_temp.falla($$select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000002', 'nuevo_id', gen_random_uuid(),
    'personas', 9, 'motivo', 'se contaron mal las personas'))$$, 'el autor otro día no corrige');
select pg_temp.falla($$select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000001', 'nuevo_id', gen_random_uuid(), 'personas', 9))$$, 'no admin sin motivo se rechaza');
select pg_temp.falla($$select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000001', 'nuevo_id', gen_random_uuid(), 'personas', 9, 'motivo', 'corto'))$$, 'motivo corto se rechaza');
select pg_temp.falla($$select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000001', 'motivo', 'se contaron mal las personas'))$$, 'sin nuevo_id se rechaza');
select pg_temp.falla($$select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000001', 'nuevo_id', gen_random_uuid(), 'personas', -3, 'motivo', 'se contaron mal las personas'))$$, 'personas negativas se rechazan');
select pg_temp.falla($$select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000001', 'nuevo_id', gen_random_uuid(), 'labor_id', 'L200-OFF', 'motivo', 'se contaron mal las personas'))$$, 'labor inactiva se rechaza');
select pg_temp.falla($$select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000001', 'nuevo_id', gen_random_uuid(),
    'fecha', (now() at time zone 'America/Tegucigalpa')::date + 1, 'motivo', 'se contaron mal las personas'))$$, 'fecha futura se rechaza');
select pg_temp.ok((select count(*) = 0 from lab_registros where corrige_id is not null), 'los rechazos no dejaron nada a medias');
-- bueno: el autor corrige lo suyo el mismo día, cambiando personas, fecha y labor (a una que no aplica por ciclo)
create temp table c1 as select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000001', 'nuevo_id', '200b0000-0000-4000-8000-000000000001',
    'personas', '8', 'area_mz', '2,5', 'labor_id', 'L200-CIC2', 'fecha', (select hoy - 2 from k), 'nota', 'corregido',
    'motivo', 'se contaron mal las personas')) as r;
select pg_temp.ok((select not (r->>'ya_existia')::boolean and not (r->>'silenciosa')::boolean and (r->'registro'->>'corregido')::boolean
                     and (r->'registro'->>'corrige_id') = '200a0000-0000-4000-8000-000000000001' from c1), 'corregir: respuesta {ya_existia false, corregido true, corrige_id}');
select pg_temp.ok((select (r->'registro'->>'personas')::numeric = 8 and (r->'registro'->>'area_mz')::numeric = 2.5
                     and (r->'registro'->>'labor_id') = 'L200-CIC2' and (r->'registro'->>'fecha')::date = (select hoy - 2 from k)
                     and (r->'registro'->>'fuera_plan')::boolean from c1), 'nuevo: valores, coma decimal y fuera_plan recalculado');
select pg_temp.ok((select eliminado_at is not null and eliminado_motivo = 'Corrección: se contaron mal las personas' and not silenciosa
                     from lab_registros where id = '200a0000-0000-4000-8000-000000000001'), 'original anulado con «Corrección: motivo»');
select pg_temp.ok((select pg_temp.reg('200a0000-0000-4000-8000-000000000001') is null), 'el original ya no sale en el estado');
select pg_temp.ok((select (r->>'corregido')::boolean and r->>'motivo_correccion' = 'Corrección: se contaron mal las personas'
                     from (select pg_temp.reg('200b0000-0000-4000-8000-000000000001') r) x), 'estado: el nuevo sale corregido=true con el motivo');
create temp table c1b as select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000001', 'nuevo_id', '200b0000-0000-4000-8000-000000000001',
    'personas', 99, 'motivo', 'otro intento distinto')) as r;
select pg_temp.ok((select (r->>'ya_existia')::boolean and (r->'registro'->>'personas')::numeric = 8 from c1b), 'reenvío con el mismo nuevo_id: idempotente');
select pg_temp.ok((select count(*) = 1 from lab_registros where corrige_id = '200a0000-0000-4000-8000-000000000001'), 'sin duplicados');
select pg_temp.falla($$select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000003', 'nuevo_id', '200b0000-0000-4000-8000-000000000001', 'motivo', 'identificador repetido'))$$, 'nuevo_id usado por otra corrección se rechaza');
select pg_temp.falla($$select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000001', 'nuevo_id', gen_random_uuid(), 'motivo', 'ya estaba corregido'))$$, 'corregir lo ya anulado se rechaza');
-- encadenar: corregir el corregido
select pg_temp.ok((select (fn_lab_corregir(jsonb_build_object('id', '200b0000-0000-4000-8000-000000000001', 'nuevo_id', '200b0000-0000-4000-8000-000000000011',
    'personas', 7, 'labor_id', 'L200-DES', 'motivo', 'segunda corrección del día'))->'registro'->>'fuera_plan')::boolean is false), 'corregir el corregido; en plan otra vez');

-- «Corregir» en la zona: lo ajeno de otro día
select pg_temp.como((select cor from k));
create temp table c2 as select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000002', 'nuevo_id', '200b0000-0000-4000-8000-000000000002',
    'personas', 3, 'motivo', 'las manzanas eran otras')) as r;
select pg_temp.ok((select (r->'registro'->>'corregido')::boolean and (r->'registro'->>'area_mz')::numeric = 2 from c2), 'con «Corregir» en la zona se corrige lo ajeno (lo que no viene queda igual)');
select pg_temp.ok((select creado_por = (select cor from k) from lab_registros where id = '200b0000-0000-4000-8000-000000000002'), 'corrección visible: el nuevo queda a nombre de quien corrige');
select pg_temp.falla($$select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000009', 'nuevo_id', gen_random_uuid(), 'personas', 3, 'motivo', 'no es de su zona nunca'))$$, '«Corregir» no vale en otra zona');

-- administrador: sin motivo = silenciosa
select pg_temp.como((select adm from k));
create temp table c3 as select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000003', 'nuevo_id', '200b0000-0000-4000-8000-000000000003', 'personas', 11)) as r;
select pg_temp.ok((select (r->>'silenciosa')::boolean and not (r->'registro'->>'corregido')::boolean from c3), 'admin sin motivo: silenciosa, el nuevo no sale marcado');
select pg_temp.ok((select silenciosa and eliminado_at is not null from lab_registros where id = '200a0000-0000-4000-8000-000000000003')
                   and (select silenciosa from lab_registros where id = '200b0000-0000-4000-8000-000000000003'), 'ambas filas con silenciosa = true');
select pg_temp.ok((select creado_por = (select sup from k) and (creado_en at time zone 'America/Tegucigalpa')::date = (select hoy from k)
                     from lab_registros where id = '200b0000-0000-4000-8000-000000000003'), 'silenciosa conserva autor y creado_en del original');
select pg_temp.ok((select pg_temp.reg('200a0000-0000-4000-8000-000000000003') is null
                     and not (pg_temp.reg('200b0000-0000-4000-8000-000000000003')->>'corregido')::boolean
                     and (pg_temp.reg('200b0000-0000-4000-8000-000000000003')->>'motivo_correccion') is null), 'estado: original oculto y el nuevo sin marca');
-- administrador con motivo: visible
create temp table c4 as select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000004', 'nuevo_id', '200b0000-0000-4000-8000-000000000004',
    'personas', 12, 'motivo', 'revisado en campo')) as r;
select pg_temp.ok((select not (r->>'silenciosa')::boolean and (r->'registro'->>'corregido')::boolean from c4), 'admin con motivo: queda visible');
select pg_temp.falla($$select fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000005', 'nuevo_id', gen_random_uuid(), 'motivo', 'x'))$$, 'admin con motivo de 1 letra se rechaza');
select pg_temp.ok((select (fn_lab_corregir(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000009', 'nuevo_id', '200b0000-0000-4000-8000-000000000009', 'area_mz', 4))->>'silenciosa')::boolean), 'admin corrige en cualquier zona');

-- ---------------------------------------------------------------- eliminar por completo
select pg_temp.como((select jef from k));
select pg_temp.falla($$select fn_lab_eliminar_completo(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000005', 'motivo', 'duplicado por error total'))$$, 'quien solo ve no elimina');
select pg_temp.como((select cor from k));
select pg_temp.falla($$select fn_lab_eliminar_completo(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000005', 'motivo', 'duplicado por error total'))$$, '«Corregir» no basta para eliminar por completo');
select pg_temp.como((select sup from k));
select pg_temp.falla($$select fn_lab_eliminar_completo(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000005', 'motivo', 'duplicado por error total'))$$, 'el autor tampoco elimina por completo sin el permiso');
select pg_temp.como((select eli from k));
select pg_temp.falla($$select fn_lab_eliminar_completo(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000005', 'motivo', 'corto'))$$, 'motivo corto se rechaza');
select pg_temp.falla($$select fn_lab_eliminar_completo(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000009', 'motivo', 'no es de su zona nunca'))$$, 'otra zona se rechaza');
create temp table e1 as select fn_lab_eliminar_completo(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000005', 'motivo', 'duplicado por error total')) as r;
select pg_temp.ok((select r->>'eliminacion_id' is not null and r->>'ya_eliminado' is null from e1), 'eliminar: respuesta con eliminacion_id');
select pg_temp.ok((select count(*) = 0 from lab_registros where id = '200a0000-0000-4000-8000-000000000005'), 'la fila real ya no existe');
select pg_temp.ok((select count(*) = 1 and bool_and(bajada_a_agl_en is null and motivo = 'duplicado por error total' and eliminado_por = (select eli from k)
                     and huella = encode(sha256(convert_to(documento::text, 'UTF8')), 'hex')
                     and documento->>'lote' = '200-01' and documento->>'turno_ciclo_id' = 'TR-200-A')
                     from lab_eliminaciones where registro_id = '200a0000-0000-4000-8000-000000000005'), 'copia: documento, huella sha256, quién y motivo');
select pg_temp.ok((select (fn_lab_eliminar_completo(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000005', 'motivo', 'duplicado por error total'))->>'ya_eliminado')::boolean), 'repetir: ya_eliminado');
select pg_temp.ok((select count(*) = 1 from lab_eliminaciones where registro_id = '200a0000-0000-4000-8000-000000000005'), 'sin copia duplicada');
select pg_temp.como((select sup from k));
select pg_temp.falla($$select pg_temp.guardar('200a0000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-0000002000c1', '200-01', 'L200-DES', 1)$$, 'lo eliminado por completo no se recrea al reenviar el mismo id');
select pg_temp.como((select adm from k));
create temp table e2 as select fn_lab_eliminar_completo(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000006')) as r;
select pg_temp.ok((select motivo = 'Eliminado por el administrador' from lab_eliminaciones where registro_id = '200a0000-0000-4000-8000-000000000006'), 'admin sin motivo: queda «Eliminado por el administrador»');
select pg_temp.falla($$select fn_lab_eliminar_completo(jsonb_build_object('id', gen_random_uuid()))$$, 'registro inexistente se rechaza');
-- eliminar un registro ya anulado también se puede (borra del todo)
select pg_temp.ok((select (fn_lab_eliminar_completo(jsonb_build_object('id', '200a0000-0000-4000-8000-000000000004'))->>'eliminacion_id') is not null), 'se elimina por completo lo ya anulado (original de una corrección)');
select pg_temp.ok((select (documento->>'eliminado_at') is not null from lab_eliminaciones where registro_id = '200a0000-0000-4000-8000-000000000004'), 'la copia de lo anulado trae su marca de anulación');

-- ---------------------------------------------------------------- documento para AGL
select pg_temp.como((select agl from k));
create temp table x1 as select fn_lab_exportar('{"limite":1000}'::jsonb) as r;
select pg_temp.ok((select count(*) = 1 from x1, jsonb_array_elements(r->'filas') f
                    where (f->>'texto')::jsonb->>'id' = '200b0000-0000-4000-8000-000000000001'
                      and (f->>'texto')::jsonb->>'corrige_id' = '200a0000-0000-4000-8000-000000000001'
                      and (f->>'texto')::jsonb->>'silenciosa' = 'false'), 'documento de una corrección visible: corrige_id + silenciosa=false');
select pg_temp.ok((select count(*) = 1 from x1, jsonb_array_elements(r->'filas') f
                    where (f->>'texto')::jsonb->>'id' = '200b0000-0000-4000-8000-000000000003'
                      and (f->>'texto')::jsonb->>'silenciosa' = 'true'), 'documento de la silenciosa: silenciosa=true');
select pg_temp.ok((select count(*) = 1 from x1, jsonb_array_elements(r->'filas') f
                    where (f->>'texto')::jsonb->>'id' = '200a0000-0000-4000-8000-000000000003'
                      and (f->>'texto')::jsonb->>'silenciosa' = 'true' and (f->>'texto')::jsonb->>'eliminado_at' is not null), 'documento del original silencioso: tumba con silenciosa=true');
select pg_temp.ok((select bool_and(not ((f->>'texto')::jsonb ? 'corrige_id'))
                     from x1, jsonb_array_elements(r->'filas') f
                    where (f->>'texto')::jsonb->>'id' in ('200a0000-0000-4000-8000-000000000007')), 'un registro normal NO cambia su documento (huellas estables)');
select pg_temp.ok((select bool_and(encode(sha256(convert_to(f->>'texto', 'UTF8')), 'hex') = f->>'huella') from x1, jsonb_array_elements(r->'filas') f), 'huella = sha256(texto)');

-- ---------------------------------------------------------------- AGL: bajar, confirmar y purgar las copias
select pg_temp.como((select sup from k));
select pg_temp.falla($$select fn_lab_eliminaciones_para_bajar('{}'::jsonb)$$, 'un supervisor no baja las copias');
select pg_temp.falla($$select fn_lab_eliminaciones_confirmar('[]'::jsonb)$$, 'un supervisor no confirma');
select pg_temp.falla($$select fn_lab_eliminaciones_purgar('{}'::jsonb)$$, 'un supervisor no purga');
select pg_temp.como((select agl from k));
create temp table b1 as select fn_lab_eliminaciones_para_bajar('{}'::jsonb) as r;
select pg_temp.ok((select (r->>'cuantos')::int = 3 and not (r->>'hay_mas')::boolean from b1), 'para_bajar: 3 copias pendientes');
select pg_temp.ok((select bool_and(encode(sha256(convert_to(e->>'texto', 'UTF8')), 'hex') = e->>'huella'
                                    and (e->>'texto')::jsonb->>'id' = e->>'registro_id' and e->>'turno_ciclo_id' like 'TR-200-%')
                     from b1, jsonb_array_elements(r->'eliminaciones') e), 'huella = sha256(texto), registro_id y turno_ciclo_id (agl_id)');
select pg_temp.ok((select (fn_lab_eliminaciones_para_bajar('{"limite":2}'::jsonb)->>'hay_mas')::boolean), 'límite: hay_mas');
create temp table b2 as select fn_lab_eliminaciones_confirmar((select jsonb_agg(jsonb_build_object('id', e->'id', 'huella', 'mala'))
                                                                 from b1, jsonb_array_elements(r->'eliminaciones') e)) as r;
select pg_temp.ok((select jsonb_array_length(r->'confirmadas') = 0 and jsonb_array_length(r->'rechazadas') = 3 from b2), 'huella mala: se rechaza todo');
create temp table b3 as select fn_lab_eliminaciones_confirmar((select jsonb_build_object('lote', jsonb_agg(jsonb_build_object('id', e->'id', 'huella', e->'huella')))
                                                                 from b1, jsonb_array_elements(r->'eliminaciones') e)) as r;
select pg_temp.ok((select jsonb_array_length(r->'confirmadas') = 3 and jsonb_array_length(r->'rechazadas') = 0 from b3), 'confirmar: 3');
select pg_temp.ok((select (fn_lab_eliminaciones_para_bajar('{}'::jsonb)->>'cuantos')::int = 0), 'nada más por bajar');
select pg_temp.ok((select jsonb_array_length(fn_lab_eliminaciones_confirmar((select jsonb_agg(jsonb_build_object('id', e->'id', 'huella', e->'huella'))
                     from b1, jsonb_array_elements(r->'eliminaciones') e))->'confirmadas') = 3), 'confirmar dos veces la misma: sigue ok');
-- purga: antes de 30 días no; luego sí (y por la envoltura)
create temp table pu0 as select fn_agm_purgar_bajadas('{}'::jsonb) as r;
select pg_temp.ok((select (r->>'labores_eliminadas')::int = 0 and (select count(*) = 3 from lab_eliminaciones) from pu0), 'purga antes de la retención: no se va nada');
update lab_eliminaciones set bajada_a_agl_en = now() - interval '29 days';
select pg_temp.ok((select (fn_lab_eliminaciones_purgar('{}'::jsonb)->>'eliminaciones')::int = 0), 'a los 29 días todavía no');
update lab_eliminaciones set bajada_a_agl_en = now() - interval '31 days' where registro_id <> '200a0000-0000-4000-8000-000000000006';
create temp table pu1 as select fn_agm_purgar_bajadas('{}'::jsonb) as r;
select pg_temp.ok((select (r->>'labores_eliminadas')::int = 2 from pu1), 'envoltura: se purgan las 2 copias de más de 30 días');
select pg_temp.ok((select count(*) = 1 and bool_and(registro_id = '200a0000-0000-4000-8000-000000000006') from lab_eliminaciones), 'queda la que no cumplió la retención');
-- una copia sin confirmar nunca se purga
select pg_temp.como((select sup from k));
select pg_temp.guardar('200a0000-0000-4000-8000-0000000000f1', (select tca from k), '200-01', 'L200-DES', 1);
select pg_temp.como((select adm from k));
select fn_lab_eliminar_completo(jsonb_build_object('id', '200a0000-0000-4000-8000-0000000000f1'));
update lab_eliminaciones set eliminado_en = now() - interval '90 days' where registro_id = '200a0000-0000-4000-8000-0000000000f1';
select pg_temp.como((select agl from k));
select pg_temp.ok((select (fn_lab_eliminaciones_purgar('{}'::jsonb)->>'eliminaciones')::int = 0), 'sin confirmar no se purga aunque sea vieja');
-- la purga de registros de la 199 sigue igual (los registros normales no se tocan)
select pg_temp.ok((select (fn_lab_purgar('{}'::jsonb)->>'labores')::int = 0), 'fn_lab_purgar de la 199 intacta');

select pg_temp.como(null);
rollback;
