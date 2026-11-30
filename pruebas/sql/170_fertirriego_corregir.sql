-- =====================================================================
-- PRUEBAS de sql/170 · Fertirriego: «Corregir» (anular + nuevo en una transacción; silenciosa si es el administrador)
-- Réplica local con 91–170 y los datos de prueba de 96/99/115 (estación Papalon-1, e1 = estacionero, chofer 10000000-...-0001).
-- Correr DESDE LA RAÍZ DEL REPO con:
--   psql -d <base> -v ON_ERROR_STOP=1 -f pruebas/sql/170_fertirriego_corregir.sql
-- Autosuficiente: todo dentro de begin … rollback (no deja nada). ESCRITA por Sonnet; la corre Opus.
-- Órdenes a probar aparte: 170 > 170; 169 > 170 > 169 > 170; 98 > 170 (fn_fert_puede); 100 > 131 > 134 > 152 > 170.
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
create or replace function pg_temp.op(p_id uuid, p_tipo text, p_datos jsonb, p_dias_atras integer default 0) returns jsonb language sql as $$
    select (fn_fert_sincronizar(jsonb_build_array(jsonb_build_object(
        'id', p_id, 'tipo', p_tipo, 'creado_en', now() - make_interval(days => p_dias_atras), 'enviado_en', now(),
        'inmediato', false, 'ubicacion', jsonb_build_object('lat', 13.3, 'lon', -87.2), 'datos', p_datos))))->0
$$;
create or replace function pg_temp.uid(n integer) returns uuid language sql as $$ select ('170a0000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.hoy() returns date language sql as $$ select (now() at time zone 'America/Tegucigalpa')::date $$;
create or replace function pg_temp.ts(p_atras integer) returns text language sql as $$
    select ((pg_temp.hoy() - p_atras)::timestamp + time '09:00')::text || '-06' $$;
set client_min_messages = notice;

-- ---------------------------------------------------------------- datos
do $$
declare r_adm smallint; r_sup smallint;
begin
    insert into roles (codigo, nombre, acceso_total) values ('T170_ADM', 'P170 Admin', true) on conflict (codigo) do nothing;
    insert into roles (codigo, nombre, acceso_total) values ('T170_SUP', 'P170 Supervisor', false) on conflict (codigo) do nothing;
    select id into r_adm from roles where codigo = 'T170_ADM';
    select id into r_sup from roles where codigo = 'T170_SUP';
    insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000017001', 'adm@170'), ('00000000-0000-0000-0000-000000017002', 'sup@170') on conflict do nothing;
    insert into perfiles (id, nombre, rol_id, todas_las_zonas) values
        ('00000000-0000-0000-0000-000000017001', 'Admin 170', r_adm, true),
        ('00000000-0000-0000-0000-000000017002', 'Supervisor 170', r_sup, true) on conflict (id) do nothing;
    insert into seguridad.perfiles_roles (perfil_id, rol_id) values
        ('00000000-0000-0000-0000-000000017001', r_adm), ('00000000-0000-0000-0000-000000017002', r_sup) on conflict do nothing;
    -- el supervisor: «Ver» y «Corregir» de Fertirriego, global (no es administrador)
    insert into permisos (rol_id, recurso, accion, permitido, alcance) values
        (r_sup, 'fertirriego', 'ver', true, 'global'), (r_sup, 'fertirriego', 'corregir', true, 'global')
    on conflict do nothing;
    insert into materiales (codigo, descripcion, grupo, unidad, fertirriego, fert_analisis, origen, activo)
    values ('QA-170-A', 'Producto A 170', 'FERT', 'KG', true, true, 'MARA', true),
           ('QA-170-B', 'Producto B 170', 'FERT', 'KG', true, true, 'MARA', true) on conflict (codigo) do nothing;
end $$;

create temp table k as select
    (select id from estaciones_riego where nombre = 'Papalon-1') as est,
    (select tc.id from turnos_ciclo tc join estaciones_riego e on e.id = tc.estacion_id where e.nombre = 'Papalon-1' and tc.activo order by tc.id limit 1) as turno,
    (select tc.id from turnos_ciclo tc join estaciones_riego e on e.id = tc.estacion_id where e.nombre = 'Papalon-1' and tc.activo order by tc.id offset 1 limit 1) as turno2,
    '00000000-0000-0000-0000-0000000000e1'::uuid as e1,
    '00000000-0000-0000-0000-000000017001'::uuid as adm,
    '00000000-0000-0000-0000-000000017002'::uuid as sup,
    '10000000-0000-0000-0000-000000000001'::uuid as chofer,
    (select id from materiales where codigo = 'QA-170-A') as ma,
    (select id from materiales where codigo = 'QA-170-B') as mb;
create or replace function pg_temp.saldo(p_mat uuid) returns numeric language sql as $$
    select coalesce((select disponible from fert_saldos where estacion_id = (select est from k) and material_id = p_mat), 0) $$;
create or replace function pg_temp.libro(p_mat uuid) returns numeric language sql as $$
    select coalesce((select sum(cantidad) from fert_movimientos where estacion_id = (select est from k) and material_id = p_mat), 0) $$;

-- ---------------------------------------------------------------- 0 · estructura y parches
select pg_temp.ok(to_regclass('public.fert_correcciones') is not null, 'existe fert_correcciones');
select pg_temp.ok(exists (select 1 from acciones where codigo = 'corregir')
              and exists (select 1 from pantallas where codigo = 'fertirriego' and 'corregir' = any(acciones)), 'acción «corregir» en Fertirriego');
select pg_temp.ok(not exists (select 1 from permisos p join roles r on r.id = p.rol_id
                              where p.recurso = 'fertirriego' and p.accion = 'corregir' and r.codigo <> 'T170_SUP'),
                  'la 170 no concede «Corregir» a ningún rol (solo acceso total)');
select pg_temp.ok(position('170:corregir' in pg_get_functiondef('public.fn_fert_puede(uuid,text)'::regprocedure)) > 0
              and position('170:corregir' in pg_get_functiondef('public._fert_autorizar(uuid,text,timestamptz,boolean,uuid)'::regprocedure)) > 0
              and position('170:corregir' in pg_get_functiondef('public._fert_historico_vigente(uuid,uuid,date)'::regprocedure)) > 0
              and position('170:permiso' in pg_get_functiondef('public._fert_estado_campo_base(date)'::regprocedure)) > 0
              and position('170:correcciones' in pg_get_functiondef('public.fn_fert_estado_campo(date)'::regprocedure)) > 0
              and position('170:correcciones' in pg_get_functiondef('public.fn_fert_exportar(bigint,integer)'::regprocedure)) > 0,
                  'los 6 parches de la 170 están puestos');

-- custodia del estacionero (para registrar los originales)
do $$
begin
    perform pg_temp.como((select adm from k));
    if not exists (select 1 from fert_custodia where estacion_id = (select est from k) and custodio_id = (select e1 from k) and estado = 'ACTIVA') then
        perform fn_fert_asignar_custodia((select est from k), (select e1 from k), 'Prueba 170');
    end if;
    update fert_custodia set desde = now() - interval '30 days' where estacion_id = (select est from k);
end $$;

-- ---------------------------------------------------------------- 1 · originales (el estacionero)
select pg_temp.como((select e1 from k));
create temp table o1 as select
    pg_temp.op(pg_temp.uid(1), 'recepcion', jsonb_build_object('estacion_id', (select est from k), 'chofer_id', (select chofer from k),
        'fecha_hora', pg_temp.ts(5), 'lineas', jsonb_build_array(jsonb_build_object('material_id', (select ma from k), 'cantidad', 100),
                                                                 jsonb_build_object('material_id', (select mb from k), 'cantidad', 50))), 5) as rec,
    null::jsonb as apl, null::jsonb as con, null::jsonb as bit;
update o1 set apl = pg_temp.op(pg_temp.uid(2), 'aplicacion', jsonb_build_object('estacion_id', (select est from k), 'turno_ciclo_id', (select turno from k),
        'fecha', (pg_temp.hoy() - 3)::text, 'fecha_hora', pg_temp.ts(3), 'extra', true, 'ejecutor_id', (select e1 from k),
        'lineas', jsonb_build_array(jsonb_build_object('material_id', (select ma from k), 'cantidad', 10))), 3) where true;
update o1 set con = pg_temp.op(pg_temp.uid(3), 'conteo', jsonb_build_object('estacion_id', (select est from k), 'fecha_hora', pg_temp.ts(2),
        'lineas', jsonb_build_array(jsonb_build_object('material_id', (select mb from k), 'cantidad_real', 45))), 2) where true;
update o1 set bit = pg_temp.op(pg_temp.uid(4), 'bitacora', jsonb_build_object('turno_ciclo_id', (select turno from k), 'fecha', (pg_temp.hoy() - 3)::text,
        'horas_riego', 5, 'horas_fertilizacion', 2, 'pct_fertilizacion', 40, 'ppm_cloro_campo', 3), 3) where true;
select pg_temp.ok((select rec->>'estado' like 'ACEPTADO%' and apl->>'estado' like 'ACEPTADO%' and con->>'estado' like 'ACEPTADO%'
                          and bit->>'estado' like 'ACEPTADO%' from o1), 'originales aceptados: ' || (select row_to_json(o1)::text from o1));
select pg_temp.ok(pg_temp.saldo((select ma from k)) = 90 and pg_temp.saldo((select mb from k)) = 45, 'saldos A=90, B=45 antes de corregir');

-- ---------------------------------------------------------------- 2 · validaciones
select pg_temp.como((select e1 from k));
do $$ begin
    perform fn_fert_corregir('aplicacion', pg_temp.uid(2), '{}'::jsonb, 'Dosis mal', pg_temp.uid(90));
    raise exception 'FALLA: el estacionero sin «Corregir» corrigió';
exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
    raise notice 'ok  sin «Corregir» se rechaza: %', sqlerrm;
end $$;
select pg_temp.como((select adm from k));
do $$ begin
    perform fn_fert_corregir('aplicacion', pg_temp.uid(2), '{}'::jsonb, '  ', pg_temp.uid(91));
    raise exception 'FALLA: sin motivo se aceptó';
exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
    raise notice 'ok  sin motivo se rechaza: %', sqlerrm;
end $$;
do $$ begin
    perform fn_fert_corregir('relevo', pg_temp.uid(2), '{}'::jsonb, 'Motivo', pg_temp.uid(92));
    raise exception 'FALLA: se aceptó un tipo no corregible';
exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
    raise notice 'ok  relevo no se corrige aquí: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------- 3 · aplicación corregida por el ADMINISTRADOR (silenciosa)
select pg_temp.como((select adm from k));
create temp table c1 as select fn_fert_corregir('aplicacion', pg_temp.uid(2),
    jsonb_build_object('turno_ciclo_id', (select turno from k), 'fecha', (pg_temp.hoy() - 4)::text, 'extra', true, 'ejecutor_id', (select e1 from k),
                       'lineas', jsonb_build_array(jsonb_build_object('material_id', (select ma from k), 'cantidad', 12))),
    'Era 12 y el día anterior', pg_temp.uid(12)) as r;
select pg_temp.ok((select (r->>'silenciosa')::boolean and not (r->>'ya_existia')::boolean from c1), 'el administrador corrige en silencio: ' || (select r::text from c1));
select pg_temp.ok((select anulado_at is not null and motivo_anulacion like 'Corrección:%' from fert_aplicaciones where id = pg_temp.uid(2)), 'el original queda anulado');
select pg_temp.ok((select fecha = pg_temp.hoy() - 4 and registrado_por = (select adm from k) and ejecutor_id = (select e1 from k)
                   from fert_aplicaciones where id = pg_temp.uid(12)), 'el corregido: otro día, mismo ejecutor');
select pg_temp.ok(pg_temp.saldo((select ma from k)) = 88 and pg_temp.libro((select ma from k)) = 88, 'saldo A = 100 − 12 = 88 (libro y saldo cuadran)');
select pg_temp.ok((select fecha_hora = (pg_temp.ts(3))::timestamptz from fert_movimientos
                    where documento_id = pg_temp.uid(2) and tipo = 'ANULACION'), 'la anulación se fecha a la hora del original');
select pg_temp.ok((select silenciosa and 'fecha' = any(campos) and 'lineas' = any(campos) and huella = encode(sha256(convert_to(antes::text || '|' || despues::text, 'UTF8')), 'hex')
                   from fert_correcciones where documento_nuevo = pg_temp.uid(12)), 'fila de corrección: silenciosa, campos y huella');
-- reintento con el mismo id
select pg_temp.ok((fn_fert_corregir('aplicacion', pg_temp.uid(2), '{}'::jsonb, 'Otra vez', pg_temp.uid(12))->>'ya_existia')::boolean
              and (select count(*) from fert_correcciones where documento_original = pg_temp.uid(2)) = 1, 'repetir con el mismo id no repite nada');

-- el teléfono: el original y su anulación salen en «ocultos», nada en «visibles»
create temp table est1 as select fn_fert_estado_campo(null) as e;
select pg_temp.ok((select (e->'correcciones'->'ocultos') @> to_jsonb(array[pg_temp.uid(2)::text])
                         and jsonb_array_length(e->'correcciones'->'visibles') = 0 from est1), 'silenciosa: el teléfono oculta el original');
select pg_temp.ok((select bool_or(coalesce((x->'permisos'->>'corregir')::boolean, false)) from est1, jsonb_array_elements(e->'estaciones') x),
                  'el estado trae permisos.corregir');

-- ---------------------------------------------------------------- 4 · recepción corregida por OTRA persona con «Corregir» (visible)
select pg_temp.como((select sup from k));
create temp table c2 as select fn_fert_corregir('recepcion', pg_temp.uid(1),
    jsonb_build_object('chofer_id', (select chofer from k), 'fecha_hora', pg_temp.ts(5),
                       'lineas', jsonb_build_array(jsonb_build_object('material_id', (select ma from k), 'cantidad', 80),
                                                   jsonb_build_object('material_id', (select mb from k), 'cantidad', 50))),
    'Llegaron 80 de A', pg_temp.uid(11)) as r;
select pg_temp.ok((select not (r->>'silenciosa')::boolean from c2), 'otra persona: corrección visible ' || (select r::text from c2));
select pg_temp.ok(pg_temp.saldo((select ma from k)) = 68 and pg_temp.libro((select ma from k)) = 68, 'saldo A = 80 − 12 = 68');
select pg_temp.ok((select campos = array['lineas'] from fert_correcciones where documento_nuevo = pg_temp.uid(11)), 'solo cambiaron las líneas');
create temp table est2 as select fn_fert_estado_campo(null) as e;
select pg_temp.ok((select exists (select 1 from jsonb_array_elements(e->'correcciones'->'visibles') v
                                  where v->>'documento_nuevo' = pg_temp.uid(11)::text and v->>'motivo' = 'Llegaron 80 de A') from est2),
                  'visible: el teléfono recibe antes → después');

-- ---------------------------------------------------------------- 5 · conteo corregido (la diferencia se calcula sin el original)
select pg_temp.como((select adm from k));
create temp table c3 as select fn_fert_corregir('conteo', pg_temp.uid(3),
    jsonb_build_object('fecha_hora', pg_temp.ts(2), 'lineas', jsonb_build_array(jsonb_build_object('material_id', (select mb from k), 'cantidad_real', 40))),
    'Contaron 40', pg_temp.uid(13)) as r;
select pg_temp.ok((select saldo_sistema = 50 and cantidad_real = 40 and diferencia = -10 from fert_conteos_detalle where conteo_id = pg_temp.uid(13)),
                  'conteo corregido: sistema 50 (sin el ajuste original), real 40');
select pg_temp.ok(pg_temp.saldo((select mb from k)) = 40 and pg_temp.libro((select mb from k)) = 40, 'saldo B = 40');

-- ---------------------------------------------------------------- 6 · horas corregidas (cambia el día y se vacía el cloro)
create temp table c4 as select fn_fert_corregir('bitacora', null,
    jsonb_build_object('original_turno_ciclo_id', (select turno from k), 'original_fecha', (pg_temp.hoy() - 3)::text,
                       'turno_ciclo_id', (select turno from k), 'fecha', (pg_temp.hoy() - 4)::text, 'horas_riego', 6, 'horas_fertilizacion', 2,
                       'pct_fertilizacion', 40),
    'Era el día anterior', pg_temp.uid(14)) as r;
select pg_temp.ok(not exists (select 1 from fert_bitacora_riego where turno_ciclo_id = (select turno from k) and fecha = pg_temp.hoy() - 3)
              and exists (select 1 from fert_bitacora_riego where turno_ciclo_id = (select turno from k) and fecha = pg_temp.hoy() - 4
                            and horas_riego = 6 and ppm_cloro_campo is null and operacion_id = pg_temp.uid(14)),
                  'horas: se movieron de día y el cloro quedó vacío');
select pg_temp.ok((select 'fecha' = any(campos) and 'ppm_cloro_campo' = any(campos) from fert_correcciones where documento_nuevo = pg_temp.uid(14)),
                  'horas: campos fecha y cloro');

-- ---------------------------------------------------------------- 7 · RLS y exportación a AGL
select pg_temp.como((select sup from k));
set local role authenticated;
select pg_temp.ok((select count(*) from fert_correcciones where silenciosa) = 0
              and (select count(*) from fert_correcciones where documento_nuevo = pg_temp.uid(11)) = 1, 'RLS: el supervisor ve las visibles y no las silenciosas');
reset role;
select pg_temp.como((select adm from k));
create temp table ex as select fn_fert_exportar(0, 5000) as x;
select pg_temp.ok((select jsonb_array_length(x->'correcciones') >= 4
                          and exists (select 1 from jsonb_array_elements(x->'correcciones') c
                                      where (c->>'silenciosa')::boolean and c->>'documento_original' = pg_temp.uid(2)::text
                                        and encode(sha256(convert_to(c->>'firmado', 'UTF8')), 'hex') = c->>'huella') from ex),
                  'AGL recibe `correcciones` con silenciosa, firmado y huella');
create temp table cf as select fn_fert_correcciones_confirmar((select jsonb_agg(jsonb_build_object('id', c->>'id', 'huella', c->>'huella'))
                                                                from ex, jsonb_array_elements(x->'correcciones') c)) as r;
select pg_temp.ok((select jsonb_array_length(r->'rechazadas') = 0 from cf)
              and not exists (select 1 from fert_correcciones where bajado_at is null), 'AGL confirma: ya no salen como pendientes');
select pg_temp.ok((select jsonb_array_length(fn_fert_exportar(0, 5000)->'correcciones')) = 0, 'confirmadas: la exportación no las repite');
select pg_temp.ok((select jsonb_array_length(fn_fert_correcciones_confirmar(('[{"id":"' || (select id from fert_correcciones limit 1) || '","huella":"mala"}]')::jsonb)->'rechazadas')) = 1,
                  'huella que no coincide: rechazada');

rollback;
