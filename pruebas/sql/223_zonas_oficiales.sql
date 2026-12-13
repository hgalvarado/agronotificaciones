-- =====================================================================
-- PRUEBAS de sql/223 · zonas oficiales (solo reportes) y adopción de «Zona 2B/2C/3C» al publicar desde AGL
-- Correr en DESARROLLO (o réplica) DESPUÉS de la 223, desde la raíz del repo:
--   psql "$SUPABASE_DB_URL_DESARROLLO" -v ON_ERROR_STOP=1 -q -f pruebas/sql/223_zonas_oficiales.sql
-- Todo corre dentro de UNA transacción que se deshace: la base queda como estaba. NUNCA en producción.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = notice;

begin;

create function pg_temp.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
    if p_cond is distinct from true then raise exception 'FALLA: %', p_msg; end if;
    raise notice 'ok  %', p_msg;
end $$;

create function pg_temp.pub(p jsonb) returns jsonb language plpgsql as $$
declare v jsonb := public.fn_agl_publicar_catalogos(p || '{"simular": true}');
begin
    return public.fn_agl_publicar_catalogos(p || jsonb_build_object('simular', false, 'huella', v->>'huella'));
end $$;

-- Administrador cualquiera de la base (la función pide sesión y permiso)
select set_config('request.jwt.claim.sub',
       (select p.id::text from public.perfiles p join public.roles r on r.id = p.rol_id where r.acceso_total and p.activo limit 1), true);

-- Escenario de PRODUCCIÓN: zonas viejas con espacio, inactivas, sin agl_id y sin oficial
update public.zonas set nombre = 'Zona 2B', activo = false, agl_id = null, zona_oficial_id = null
 where public._fert_llave(nombre) = 'zona2b';
update public.zonas set nombre = 'Zona 2C', activo = false, agl_id = null, zona_oficial_id = null
 where public._fert_llave(nombre) = 'zona2c';
insert into public.zonas (nombre, activo) select 'Zona 2B', false where not exists (select 1 from public.zonas where public._fert_llave(nombre) = 'zona2b');
insert into public.zonas (nombre, activo) select 'Zona 2C', false where not exists (select 1 from public.zonas where public._fert_llave(nombre) = 'zona2c');
insert into public.zonas (nombre, activo) select 'Zona 3A', true where not exists (select 1 from public.zonas where public._fert_llave(nombre) = 'zona3a');
insert into public.zonas (nombre, activo) select 'Zona 2A', true where not exists (select 1 from public.zonas where public._fert_llave(nombre) = 'zona2a');
create temp table antes as select count(*) n from public.zonas;

-- 1 · fn_zona_oficial: la propia si no tiene otra
select pg_temp.ok(public.fn_zona_oficial((select id from public.zonas where nombre = 'Zona 3A'))
                  = (select id from public.zonas where nombre = 'Zona 3A'), 'fn_zona_oficial: sin oficial devuelve la propia');
select pg_temp.ok(public.fn_zona_oficial(null) is null, 'fn_zona_oficial(null) es nulo');

-- 2 · AGL VIEJO (sin los campos nuevos): adopta por nombre y NO toca zona_oficial_id
select pg_temp.pub(jsonb_build_object('zonas', jsonb_build_array(
    jsonb_build_object('agl_id', 'QA-Z2B', 'nombre', 'Zona-2B'),
    jsonb_build_object('agl_id', 'QA-Z3A', 'nombre', 'Zona 3A'))));
select pg_temp.ok((select count(*) from public.zonas where public._fert_llave(nombre) = 'zona2b') = 1, 'no se duplica «Zona 2B»');
select pg_temp.ok((select nombre || '|' || activo::text || '|' || agl_id from public.zonas where agl_id = 'QA-Z2B') = 'Zona-2B|true|QA-Z2B',
                  'AGL viejo: adopta «Zona 2B» (renombra, activa y le pone agl_id)');
select pg_temp.ok((select zona_oficial_id from public.zonas where agl_id = 'QA-Z2B') is null, 'AGL viejo: zona_oficial_id queda como estaba');

-- 3 · AGL NUEVO: todo por id de AGL de la oficial; Zona-3A y Zona 2A se publican con su agl_id
create function pg_temp.paquete(p_2b text, p_2c text) returns jsonb language sql as $$
    select jsonb_build_object('zonas', jsonb_build_array(
        jsonb_build_object('agl_id', 'QA-Z2B', 'nombre', 'Zona-2B', 'zona_oficial', 'x', 'zona_oficial_agl_id', p_2b),
        jsonb_build_object('agl_id', 'QA-Z2C', 'nombre', 'Zona-2C', 'zona_oficial', 'x', 'zona_oficial_agl_id', p_2c),
        jsonb_build_object('agl_id', 'QA-Z3A', 'nombre', 'Zona-3A', 'zona_oficial', 'Zona-3A', 'zona_oficial_agl_id', 'QA-Z3A'),
        jsonb_build_object('agl_id', 'QA-Z2A', 'nombre', 'Zona 2A', 'zona_oficial', 'Zona-2A', 'zona_oficial_agl_id', 'QA-Z2A')))
$$;
select pg_temp.pub(pg_temp.paquete('QA-Z3A', 'QA-Z2A'));
select pg_temp.ok((select count(*) from public.zonas where public._fert_llave(nombre) = 'zona2c') = 1, 'no se duplica «Zona 2C»');
select pg_temp.ok((select nombre || '|' || activo::text from public.zonas where agl_id = 'QA-Z2C') = 'Zona-2C|true', 'adopta «Zona 2C» (renombra y activa)');
select pg_temp.ok((select o.agl_id from public.zonas z join public.zonas o on o.id = z.zona_oficial_id where z.agl_id = 'QA-Z2B') = 'QA-Z3A', 'Zona-2B apunta a Zona-3A');
select pg_temp.ok((select o.agl_id from public.zonas z join public.zonas o on o.id = z.zona_oficial_id where z.agl_id = 'QA-Z2C') = 'QA-Z2A', 'Zona-2C apunta a Zona 2A');
select pg_temp.ok((select zona_oficial_id from public.zonas where agl_id in ('QA-Z3A') ) is null
                  and (select zona_oficial_id from public.zonas where agl_id = 'QA-Z2A') is null, 'una zona que es su propia oficial queda en nulo');
select pg_temp.ok(public.fn_zona_oficial((select id from public.zonas where agl_id = 'QA-Z2B')) = (select id from public.zonas where agl_id = 'QA-Z3A'), 'fn_zona_oficial(Zona-2B) = Zona-3A');

-- 4 · Mapa para reportes (sin filtro RLS): trae las zonas con su oficial
select pg_temp.ok((select oficial_nombre || '|' || zona_nombre from public.fn_mapa_zona_oficial() where zona_id = (select id from public.zonas where agl_id = 'QA-Z2B')) = 'Zona-3A|Zona-2B', 'fn_mapa_zona_oficial: 2B -> Zona-3A (con el nombre de la zona)');
select pg_temp.ok((select oficial_id from public.fn_mapa_zona_oficial() where zona_id = (select id from public.zonas where agl_id = 'QA-Z3A')) = (select id from public.zonas where agl_id = 'QA-Z3A'), 'fn_mapa_zona_oficial: la propia si no tiene otra');
select pg_temp.ok(not has_function_privilege('anon', 'public.fn_mapa_zona_oficial()', 'execute') and has_function_privilege('authenticated', 'public.fn_mapa_zona_oficial()', 'execute'), 'mapa: solo authenticated');
select pg_temp.ok(not has_function_privilege('anon', 'public.fn_zona_oficial(uuid)', 'execute'), 'fn_zona_oficial: anon sin acceso');

-- 5 · Republicar lo mismo: nada cambia
create temp table foto as select md5(string_agg(z::text, '|' order by z.id)) h from public.zonas z;
select pg_temp.pub(pg_temp.paquete('QA-Z3A', 'QA-Z2A'));
select pg_temp.ok((select h from foto) = (select md5(string_agg(z::text, '|' order by z.id)) from public.zonas z), 'republicar lo mismo no cambia ninguna fila');
select pg_temp.ok((select (r->'resumen'->'zonas'->>'actualizar')::int is null from (select public.fn_agl_publicar_catalogos(pg_temp.paquete('QA-Z3A', 'QA-Z2A') || '{"simular": true}') r) q),
                  'la vista previa de lo mismo no trae «actualizar» en zonas');

-- 6 · Cambia SOLO la oficial: aparece como actualizar, entra en la huella y se aplica
select pg_temp.ok((select (r->'resumen'->'zonas'->>'actualizar')::int = 1 from (select public.fn_agl_publicar_catalogos(pg_temp.paquete('QA-Z2A', 'QA-Z2A') || '{"simular": true}') r) q),
                  'cambiar solo la oficial de la 2B (3A -> 2A) sale como «actualizar» en la vista previa');
select pg_temp.pub(pg_temp.paquete('QA-Z2A', 'QA-Z2A'));
select pg_temp.ok((select o.agl_id from public.zonas z join public.zonas o on o.id = z.zona_oficial_id where z.agl_id = 'QA-Z2B') = 'QA-Z2A', 'cambio solo de oficial aplicado');

-- 7 · No se pisa una oficial con vacío ni con una que no existe
select pg_temp.pub(pg_temp.paquete(null, ''));
select pg_temp.ok((select o.agl_id from public.zonas z join public.zonas o on o.id = z.zona_oficial_id where z.agl_id = 'QA-Z2B') = 'QA-Z2A', 'oficial vacía/nula no borra la actual (2B)');
select pg_temp.ok((select o.agl_id from public.zonas z join public.zonas o on o.id = z.zona_oficial_id where z.agl_id = 'QA-Z2C') = 'QA-Z2A', 'oficial vacía no borra la actual (2C)');
select pg_temp.pub(pg_temp.paquete('NO-EXISTE', 'NO-EXISTE'));
select pg_temp.ok((select o.agl_id from public.zonas z join public.zonas o on o.id = z.zona_oficial_id where z.agl_id = 'QA-Z2B') = 'QA-Z2A', 'oficial que no existe no borra la actual');

select pg_temp.ok((select count(*) from public.zonas) = (select n from antes), 'no se crearon zonas de más');

rollback;
