-- Prueba de sql/224 en DESARROLLO (todo dentro de transacciones con ROLLBACK; filas «PRUEBA · ZV»). Correr desde la raíz del repo:
--   psql "$SUPABASE_DB_URL_DESARROLLO" -A -f pruebas/sql/224_permisos_zona.sql   (PGCLIENTENCODING=UTF8)
-- Esperado: termina con «OK 224» en cada bloque; cualquier fallo lanza excepción.
\set ON_ERROR_STOP on
\set QUIET on

-- ============ BLOQUE 1: con estaciones ya en zonas viejas (el caso real después de AGL)
begin;
create temp table _z as
select (max(id::text) filter (where public._fert_llave(nombre) = 'zona3a'))::uuid z3a,
       (max(id::text) filter (where public._fert_llave(nombre) = 'zona2b'))::uuid z2b,
       (max(id::text) filter (where public._fert_llave(nombre) = 'zona2c'))::uuid z2c,
       (max(id::text) filter (where public._fert_llave(nombre) = 'zona2a'))::uuid z2a,
       (max(id::text) filter (where public._fert_llave(nombre) = 'zona3b'))::uuid z3b,
       (max(id::text) filter (where public._fert_llave(nombre) = 'zona3c'))::uuid z3c,
       (max(id::text) filter (where public._fert_llave(nombre) = 'zona1'))::uuid z1
  from public.zonas;
do $$ begin if exists (select 1 from _z where z3a is null or z2b is null or z2c is null or z2a is null or z3b is null or z3c is null or z1 is null) then raise exception 'faltan zonas en desarrollo'; end if; end $$;

insert into public.estaciones_riego (codigo, nombre, zona_id) select 'ZVE1', 'PRUEBA · ZV Rubio', z2b from _z;
insert into public.estaciones_riego (codigo, nombre, zona_id) select 'ZVE2', 'PRUEBA · ZV Zamora', z2b from _z;
insert into public.estaciones_riego (codigo, nombre, zona_id) select 'ZVE3', 'PRUEBA · ZV Espino', z2c from _z;
insert into public.estaciones_riego (codigo, nombre, zona_id) select 'ZVE4', 'PRUEBA · ZV Sierra', z3c from _z;

create temp table _p (clave text primary key, id uuid default gen_random_uuid());
insert into _p (clave) values ('p1'),('p2'),('p3'),('p4'),('p5'),('p6'),('p7');
insert into auth.users (id) select id from _p;
insert into public.perfiles (id, nombre, rol_id, todas_las_zonas)
select p.id, 'PRUEBA · ZV ' || p.clave, (select min(id) from public.roles), p.clave = 'p5' from _p p;
create function pg_temp.pid(c text) returns uuid language sql as $$ select id from _p where clave = c $$;
create function pg_temp.zn(a uuid[]) returns text language sql as $$ select coalesce(string_agg(public._fert_llave(nombre), ',' order by public._fert_llave(nombre)), '') from public.zonas where id = any (a) $$;

-- estaciones
insert into public.perfiles_estaciones (perfil_id, estacion_id)
select pg_temp.pid('p1'), id from public.estaciones_riego where nombre in ('PRUEBA · ZV Rubio', 'PRUEBA · ZV Zamora');
insert into public.perfiles_estaciones (perfil_id, estacion_id) select pg_temp.pid('p3'), id from public.estaciones_riego where nombre = 'PRUEBA · ZV Rubio';
insert into public.perfiles_estaciones (perfil_id, estacion_id) select pg_temp.pid('p4'), id from public.estaciones_riego where nombre = 'PRUEBA · ZV Espino';
insert into public.perfiles_estaciones (perfil_id, estacion_id) select pg_temp.pid('p5'), id from public.estaciones_riego where nombre = 'PRUEBA · ZV Sierra';
insert into public.perfiles_estaciones (perfil_id, estacion_id) select pg_temp.pid('p6'), id from public.estaciones_riego where nombre = 'PRUEBA · ZV Rubio';
-- zonas
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p1'), z3a from _z;      -- 3A + estaciones 2B  -> solo 2B
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p2'), z3a from _z;      -- 3A sin estaciones   -> 3A + 2B, revisar
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p3'), z1 from _z union all select pg_temp.pid('p3'), z3a from _z; -- zona 1 sin estación propia -> se conserva, revisar
-- p4: sin filas (ve todo) pero con estación 2C -> sin cambio
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p5'), z3b from _z;      -- todas_las_zonas -> sin cambio
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p6'), z2b from _z;      -- ya coincide
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p7'), z2a from _z;      -- 2A sin estaciones  -> 2A + 2C, revisar
-- labores
insert into public.lab_catalogo (id, nombre, ddt, zonas) values
  ('ZVL1', 'PRUEBA · ZV l1', 1, array['Zona-3A']), ('ZVL2', 'PRUEBA · ZV l2', 1, array['Zona-3A', 'Zona 2B']),
  ('ZVL3', 'PRUEBA · ZV l3', 1, '{}'), ('ZVL4', 'PRUEBA · ZV l4', 1, array['Zona 3B', 'Zona-1']), ('ZVL5', 'PRUEBA · ZV l5', 1, array['Zona-1']);

\ir ../../sql/224_permisos_zona_por_estaciones.sql

do $$
declare r record; n int;
begin
  -- resultado del apply (la migración ya lo ejecutó porque hay estaciones en 2B/2C/3C)
  if pg_temp.zn(array(select zona_id from public.perfiles_zonas where perfil_id = pg_temp.pid('p1'))) <> 'zona2b' then raise exception 'p1 esperaba solo zona2b, hay %', pg_temp.zn(array(select zona_id from public.perfiles_zonas where perfil_id = pg_temp.pid('p1'))); end if;
  if pg_temp.zn(array(select zona_id from public.perfiles_zonas where perfil_id = pg_temp.pid('p2'))) <> 'zona2b,zona3a' then raise exception 'p2 esperaba zona2b,zona3a'; end if;
  if pg_temp.zn(array(select zona_id from public.perfiles_zonas where perfil_id = pg_temp.pid('p3'))) <> 'zona1,zona2b' then raise exception 'p3 esperaba zona1,zona2b, hay %', pg_temp.zn(array(select zona_id from public.perfiles_zonas where perfil_id = pg_temp.pid('p3'))); end if;
  if exists (select 1 from public.perfiles_zonas where perfil_id = pg_temp.pid('p4')) then raise exception 'p4 (sin filas) no debe tener filas'; end if;
  if pg_temp.zn(array(select zona_id from public.perfiles_zonas where perfil_id = pg_temp.pid('p5'))) <> 'zona3b' then raise exception 'p5 (todas las zonas) cambió'; end if;
  if pg_temp.zn(array(select zona_id from public.perfiles_zonas where perfil_id = pg_temp.pid('p6'))) <> 'zona2b' then raise exception 'p6 cambió'; end if;
  if pg_temp.zn(array(select zona_id from public.perfiles_zonas where perfil_id = pg_temp.pid('p7'))) <> 'zona2a,zona2c' then raise exception 'p7 esperaba zona2a,zona2c'; end if;
  -- el diff ya no muestra pendientes de estos (idempotencia); el revisar sigue marcado para p2, p3, p7
  select count(*) into n from respaldo.v_permisos_zona_diff where nombre like 'PRUEBA · ZV%' and antes_ids <> despues_ids;
  if n <> 0 then raise exception 'el diff debería quedar vacío, hay %', n; end if;
  select count(*) into n from respaldo.v_permisos_zona_diff where nombre like 'PRUEBA · ZV%' and revisar;
  if n <> 3 then raise exception 'revisar esperaba 3 (p2,p3,p7), hay %', n; end if;
  if exists (select 1 from respaldo.v_permisos_zona_diff where nombre like 'PRUEBA · ZV%' and revisar and nombre not in ('PRUEBA · ZV p2','PRUEBA · ZV p3','PRUEBA · ZV p7')) then raise exception 'revisar en perfiles equivocados'; end if;
  -- respaldo: contiene el ANTES (p1 con 3A) y no cambia al re-correr
  if not exists (select 1 from respaldo.perfiles_zonas_20261212 b where b.perfil_id = pg_temp.pid('p1') and b.zona_id = (select z3a from _z)) then raise exception 'respaldo no tiene el antes de p1'; end if;
  select count(*) into n from respaldo.perfiles_zonas_20261212; create temp table _n_resp as select n;
  -- segundo apply = no-op
  select quitadas + agregadas into n from respaldo.fn_aplicar_permisos_zona_20261212(); if n <> 0 then raise exception 'segundo apply movió % filas', n; end if;
  -- labores
  if (select zonas from public.lab_catalogo where id = 'ZVL1') <> array['Zona-3A', 'Zona-2B'] then raise exception 'ZVL1 mal: %', (select zonas from public.lab_catalogo where id = 'ZVL1'); end if;
  if (select zonas from public.lab_catalogo where id = 'ZVL2') <> array['Zona-3A', 'Zona 2B'] then raise exception 'ZVL2 cambió'; end if;
  if cardinality((select zonas from public.lab_catalogo where id = 'ZVL3')) <> 0 then raise exception 'ZVL3 cambió'; end if;
  if (select zonas from public.lab_catalogo where id = 'ZVL4') <> array['Zona 3B', 'Zona-1', 'Zona-3C'] then raise exception 'ZVL4 mal'; end if;
  if (select zonas from public.lab_catalogo where id = 'ZVL5') <> array['Zona-1'] then raise exception 'ZVL5 cambió'; end if;
  if (select zonas_antes from respaldo.lab_catalogo_zonas_20261212 where id = 'ZVL1') <> array['Zona-3A'] then raise exception 'respaldo labor mal'; end if;
end $$;

-- re-correr la migración completa: nada cambia (ni filas ni respaldo)
create temp table _antes_rerun as select perfil_id, zona_id from public.perfiles_zonas;
create temp table _antes_lab as select id, zonas from public.lab_catalogo;
\ir ../../sql/224_permisos_zona_por_estaciones.sql
do $$ begin
  if exists (select 1 from (select * from _antes_rerun except select perfil_id, zona_id from public.perfiles_zonas) q)
     or exists (select 1 from (select perfil_id, zona_id from public.perfiles_zonas except select * from _antes_rerun) q) then raise exception 're-correr cambió perfiles_zonas'; end if;
  if exists (select 1 from _antes_lab a join public.lab_catalogo c using (id) where a.zonas <> c.zonas) then raise exception 're-correr cambió labores'; end if;
  if (select count(*) from respaldo.perfiles_zonas_20261212) <> (select n from _n_resp) then raise exception 're-correr cambió el respaldo'; end if;
end $$;
select 'OK 224 bloque 1' as resultado;
rollback;

-- ============ BLOQUE 2: antes de AGL (ninguna estación en 2B/2C/3C): la migración no cambia permisos
begin;
create temp table _z as
select (max(id::text) filter (where public._fert_llave(nombre) = 'zona3a'))::uuid z3a from public.zonas;
-- estaciones fuera de zonas viejas (solo en la transacción)
update public.estaciones_riego set zona_id = (select z3a from _z)
 where zona_id in (select id from public.zonas where public._fert_llave(nombre) in ('zona2b','zona2c','zona3c'));
create temp table _p (id uuid default gen_random_uuid());
insert into _p default values;
insert into auth.users (id) select id from _p;
insert into public.perfiles (id, nombre, rol_id) select id, 'PRUEBA · ZV b2', (select min(id) from public.roles) from _p;
insert into public.perfiles_zonas (perfil_id, zona_id) select p.id, z.z3a from _p p, _z z;
create temp table _antes as select perfil_id, zona_id from public.perfiles_zonas;
\ir ../../sql/224_permisos_zona_por_estaciones.sql
do $$ begin
  if exists (select 1 from (select * from _antes except select perfil_id, zona_id from public.perfiles_zonas) q)
     or exists (select 1 from (select perfil_id, zona_id from public.perfiles_zonas except select * from _antes) q) then raise exception 'antes de AGL la migración cambió permisos'; end if;
end $$;
select 'OK 224 bloque 2 (no-op antes de AGL)' as resultado;
rollback;
-- verificación del rollback
select 'rollback: perfiles ZV=' || count(*) || ', tabla respaldo existe=' || (to_regclass('respaldo.perfiles_zonas_20261212') is not null) as chequeo from public.perfiles where nombre like 'PRUEBA · ZV%';
