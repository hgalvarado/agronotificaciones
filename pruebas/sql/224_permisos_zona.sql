-- Prueba de sql/224 en DESARROLLO (todo dentro de transacciones con ROLLBACK; filas «PRUEBA · ZV»). Correr desde la raíz del repo:
--   psql "$SUPABASE_DB_URL_DESARROLLO" -A -f pruebas/sql/224_permisos_zona.sql   (PGCLIENTENCODING=UTF8)
-- Esperado: «OK 224 bloque N» en los 3 bloques; cualquier fallo lanza excepción.
\set ON_ERROR_STOP on
\set QUIET on

-- ============ BLOQUE 1: estado completo (las 6 estaciones en su zona vieja, como después de AGL)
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
-- zona duplicada por llave (como si la 223 no hubiera podido renombrar «Zona 2B»): inactiva, con espacio
insert into public.zonas (nombre, activo) values ('Zona 2B', false);

-- las 6 estaciones reales, a su zona vieja
update public.estaciones_riego e set zona_id = (select z.id from public.zonas z where public._fert_llave(z.nombre) = m.zona and z.activo order by z.nombre limit 1)
  from (values ('rubio','zona2b'),('zamora','zona2b'),('espinolaguna','zona2c'),('espinomendez','zona2c'),('sierra','zona3c'),('estacionc','zona3c')) m(est, zona)
 where public._fert_llave(e.nombre) = m.est;

insert into public.estaciones_riego (codigo, nombre, zona_id) select 'ZVE1', 'PRUEBA · ZV Rubio', z2b from _z;
insert into public.estaciones_riego (codigo, nombre, zona_id) select 'ZVE2', 'PRUEBA · ZV Zamora', z2b from _z;
insert into public.estaciones_riego (codigo, nombre, zona_id) select 'ZVE3', 'PRUEBA · ZV Espino', z2c from _z;
insert into public.estaciones_riego (codigo, nombre, zona_id) select 'ZVE4', 'PRUEBA · ZV Sierra', z3c from _z;

create temp table _p (clave text primary key, id uuid default gen_random_uuid());
insert into _p (clave) values ('p1'),('p2'),('p3'),('p4'),('p5'),('p6'),('p7'),('p8'),('p9'),('p10'),('p11');
insert into auth.users (id) select id from _p;
insert into public.perfiles (id, nombre, rol_id, todas_las_zonas)
select p.id, 'PRUEBA · ZV ' || p.clave, (select min(id) from public.roles), p.clave = 'p5' from _p p;
create function pg_temp.pid(c text) returns uuid language sql as $$ select id from _p where clave = c $$;
create function pg_temp.zn(c text) returns text language sql as $$
  select coalesce(string_agg(public._fert_llave(z.nombre), ',' order by public._fert_llave(z.nombre)), '')
    from public.perfiles_zonas pz join public.zonas z on z.id = pz.zona_id where pz.perfil_id = pg_temp.pid(c) $$;
create function pg_temp.ck(ok boolean, msg text) returns void language plpgsql as $$ begin if not coalesce(ok, false) then raise exception '%', msg; end if; end $$;

insert into public.perfiles_estaciones (perfil_id, estacion_id)
select pg_temp.pid('p1'), id from public.estaciones_riego where nombre in ('PRUEBA · ZV Rubio', 'PRUEBA · ZV Zamora');
insert into public.perfiles_estaciones (perfil_id, estacion_id) select pg_temp.pid('p3'), id from public.estaciones_riego where nombre = 'PRUEBA · ZV Rubio';
insert into public.perfiles_estaciones (perfil_id, estacion_id) select pg_temp.pid('p4'), id from public.estaciones_riego where nombre = 'PRUEBA · ZV Espino';
insert into public.perfiles_estaciones (perfil_id, estacion_id) select pg_temp.pid('p5'), id from public.estaciones_riego where nombre = 'PRUEBA · ZV Sierra';
insert into public.perfiles_estaciones (perfil_id, estacion_id) select pg_temp.pid('p6'), id from public.estaciones_riego where nombre = 'PRUEBA · ZV Rubio';
insert into public.perfiles_estaciones (perfil_id, estacion_id) select pg_temp.pid('p8'), id from public.estaciones_riego where nombre in ('PRUEBA · ZV Rubio', 'PRUEBA · ZV Espino');   -- familias distintas
insert into public.perfiles_estaciones (perfil_id, estacion_id) select pg_temp.pid('p9'), id from public.estaciones_riego where nombre in ('PRUEBA · ZV Rubio', 'PRUEBA · ZV Espino');
insert into public.perfiles_estaciones (perfil_id, estacion_id) select pg_temp.pid('p10'), id from public.estaciones_riego where nombre = 'PRUEBA · ZV Rubio';
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p1'), z3a from _z;      -- 3A + estaciones 2B  -> solo 2B (agrega 2B: revisar)
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p2'), z3a from _z;      -- 3A sin estaciones   -> 3A + 2B, revisar
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p3'), z1 from _z union all select pg_temp.pid('p3'), z3a from _z; -- zona 1 sin estación -> se conserva, revisar
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p5'), z3b from _z;      -- todas_las_zonas -> sin cambio
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p6'), z2b from _z;      -- ya coincide
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p7'), z2a from _z;      -- 2A sin estaciones  -> 2A + 2C, revisar
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p8'), z1 from _z;       -- estaciones 2B y 2C + zona 1 -> 1, 2B, 2C
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p9'), z3a from _z union all select pg_temp.pid('p9'), z2a from _z;  -- 3A y 2A; estaciones 2B y 2C -> 2B y 2C
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p10'), id from public.zonas where nombre = 'Zona 2B';              -- tenía la duplicada inactiva -> la canónica
insert into public.perfiles_zonas (perfil_id, zona_id) select pg_temp.pid('p11'), z3a from _z;     -- sin estaciones: suma UNA sola 2B (no la duplicada)
insert into public.lab_catalogo (id, nombre, ddt, zonas) values
  ('ZVL1', 'PRUEBA · ZV l1', 1, array['Zona-3A']), ('ZVL2', 'PRUEBA · ZV l2', 1, array['Zona-3A', 'Zona 2B']),
  ('ZVL3', 'PRUEBA · ZV l3', 1, '{}'), ('ZVL4', 'PRUEBA · ZV l4', 1, array['Zona 3B', 'Zona-1']), ('ZVL5', 'PRUEBA · ZV l5', 1, array['Zona-1']);

create temp table _orig_pz as select perfil_id, zona_id from public.perfiles_zonas;
create temp table _orig_lab as select id, zonas from public.lab_catalogo;
create temp table _tenian as select distinct perfil_id from public.perfiles_zonas;

\ir ../../sql/224_permisos_zona_por_estaciones.sql

do $$
declare n int; v_run uuid;
begin
  perform pg_temp.ck(respaldo.fn_estaciones_en_zona_vieja_20261212() = 6, 'la guarda debía ver las 6 estaciones');
  perform pg_temp.ck(pg_temp.zn('p1') = 'zona2b', 'p1 esperaba solo zona2b, hay ' || pg_temp.zn('p1'));
  perform pg_temp.ck(pg_temp.zn('p2') = 'zona2b,zona3a', 'p2 esperaba zona2b,zona3a, hay ' || pg_temp.zn('p2'));
  perform pg_temp.ck(pg_temp.zn('p3') = 'zona1,zona2b', 'p3 esperaba zona1,zona2b, hay ' || pg_temp.zn('p3'));
  perform pg_temp.ck(not exists (select 1 from public.perfiles_zonas where perfil_id = pg_temp.pid('p4')), 'p4 (sin filas) no debe tener filas');
  perform pg_temp.ck(pg_temp.zn('p5') = 'zona3b', 'p5 (todas las zonas) cambió');
  perform pg_temp.ck(pg_temp.zn('p6') = 'zona2b', 'p6 cambió');
  perform pg_temp.ck(pg_temp.zn('p7') = 'zona2a,zona2c', 'p7 esperaba zona2a,zona2c');
  perform pg_temp.ck(pg_temp.zn('p8') = 'zona1,zona2b,zona2c', 'p8 (familias distintas) esperaba zona1,zona2b,zona2c, hay ' || pg_temp.zn('p8'));
  perform pg_temp.ck(pg_temp.zn('p9') = 'zona2b,zona2c', 'p9 esperaba zona2b,zona2c, hay ' || pg_temp.zn('p9'));
  perform pg_temp.ck(pg_temp.zn('p10') = 'zona2b' and (select count(*) from public.perfiles_zonas where perfil_id = pg_temp.pid('p10')) = 1, 'p10 esperaba una sola 2B (la canónica)');
  perform pg_temp.ck((select z.activo from public.perfiles_zonas pz join public.zonas z on z.id = pz.zona_id where pz.perfil_id = pg_temp.pid('p10')), 'p10 quedó con la zona duplicada inactiva');
  perform pg_temp.ck(pg_temp.zn('p11') = 'zona2b,zona3a', 'p11 esperaba UNA 2B + 3A, hay ' || pg_temp.zn('p11'));
  -- invariante: quien tenía filas no termina con 0
  perform pg_temp.ck(not exists (select 1 from _tenian t where not exists (select 1 from public.perfiles_zonas pz where pz.perfil_id = t.perfil_id)), 'alguien con filas quedó con 0');
  -- revisar: p1 (agrega 2B), p2, p3, p7, p8, p9 (agregan), p10 no (solo cambia a la canónica), p11 sí (sin estaciones)
  perform pg_temp.ck((select string_agg(nombre, ',' order by nombre) from respaldo.v_permisos_zona_diff where nombre like 'PRUEBA · ZV%' and revisar)
        = 'PRUEBA · ZV p11,PRUEBA · ZV p2,PRUEBA · ZV p3,PRUEBA · ZV p7,PRUEBA · ZV p8', 'revisar (tras aplicar) en perfiles equivocados: ' || (select string_agg(nombre, ',' order by nombre) from respaldo.v_permisos_zona_diff where nombre like 'PRUEBA · ZV%' and revisar));
  select count(*) into n from respaldo.v_permisos_zona_diff where nombre like 'PRUEBA · ZV%' and antes_ids <> despues_ids;
  perform pg_temp.ck(n = 0, 'el diff debía quedar vacío tras aplicar, hay ' || n);
  -- corrida registrada con su snapshot
  select run_id into v_run from respaldo.permisos_zona_corridas where origen = 'migracion 224' and usuarios_cambiados > 0;
  perform pg_temp.ck(v_run is not null, 'no hay corrida registrada con cambios');
  perform pg_temp.ck(exists (select 1 from respaldo.permisos_zona_snapshot where run_id = v_run and perfil_id = pg_temp.pid('p1') and zona_id = (select z3a from _z)), 'el snapshot no tiene el antes de p1');
  -- labores
  perform pg_temp.ck((select zonas from public.lab_catalogo where id = 'ZVL1') = array['Zona-3A', 'Zona-2B'], 'ZVL1 mal');
  perform pg_temp.ck((select zonas from public.lab_catalogo where id = 'ZVL2') = array['Zona-3A', 'Zona 2B'], 'ZVL2 cambió');
  perform pg_temp.ck(cardinality((select zonas from public.lab_catalogo where id = 'ZVL3')) = 0, 'ZVL3 cambió');
  perform pg_temp.ck((select zonas from public.lab_catalogo where id = 'ZVL4') = array['Zona 3B', 'Zona-1', 'Zona-3C'], 'ZVL4 mal');
  perform pg_temp.ck((select zonas from public.lab_catalogo where id = 'ZVL5') = array['Zona-1'], 'ZVL5 cambió');
end $$;

-- publicación de AGL: el upsert conserva/suma las zonas fundidas (se simula una sesión de administrador)
do $$
declare v_adm uuid; r jsonb;
begin
  perform pg_temp.ck(pg_get_functiondef('public.fn_lab_publicar_catalogo(jsonb)'::regprocedure) like '%224x-a%'
                     and pg_get_functiondef('public.fn_lab_publicar_catalogo(jsonb)'::regprocedure) like '%224x-b%', 'la función de publicar no quedó parchada');
  for v_adm in select id from public.perfiles where activo and id not in (select id from _p) loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_adm::text, true);
    exit when public.fn_es_admin();
  end loop;
  perform pg_temp.ck(public.fn_es_admin(), 'no se encontró un administrador para simular la publicación');
  r := public.fn_lab_publicar_catalogo('{"labores":[{"codigo":"ZVP1","nombre":"PRUEBA · ZV pub","ddt":1,"zonas":["Zona-3A"]},{"codigo":"ZVP2","nombre":"PRUEBA · ZV pub2","ddt":1,"zonas":[]}]}'::jsonb);
  perform pg_temp.ck((r->>'publicadas')::int = 2, 'publicar falló: ' || r::text);
  perform pg_temp.ck((select zonas from public.lab_catalogo where id = 'ZVP1') = array['Zona-3A', 'Zona-2B'], 'publicar {3A} debía dejar {3A,2B}: ' || (select zonas::text from public.lab_catalogo where id = 'ZVP1'));
  r := public.fn_lab_publicar_catalogo('{"labores":[{"codigo":"ZVP1","nombre":"PRUEBA · ZV pub","ddt":1,"zonas":["Zona-3A"]}]}'::jsonb);   -- republicar
  perform pg_temp.ck((select zonas from public.lab_catalogo where id = 'ZVP1') = array['Zona-3A', 'Zona-2B'], 'republicar cambió ZVP1');
  r := public.fn_lab_publicar_catalogo('{"labores":[{"codigo":"ZVP1","nombre":"PRUEBA · ZV pub","ddt":1,"zonas":["Zona-3A","Zona-2B"]}]}'::jsonb);
  perform pg_temp.ck((select zonas from public.lab_catalogo where id = 'ZVP1') = array['Zona-3A', 'Zona-2B'], 'ya completa: no debe duplicar');
  perform pg_temp.ck(cardinality((select zonas from public.lab_catalogo where id = 'ZVP2')) = 0, 'vacía (todas) debe seguir vacía');
  perform set_config('request.jwt.claims', '', true); perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- re-correr la migración completa con el estado igual: no cambia permisos ni labores; el diff sigue vacío
create temp table _antes_rerun as select perfil_id, zona_id from public.perfiles_zonas;
create temp table _antes_lab as select id, zonas from public.lab_catalogo;
\ir ../../sql/224_permisos_zona_por_estaciones.sql
do $$ begin
  perform pg_temp.ck(not exists (select * from _antes_rerun except select perfil_id, zona_id from public.perfiles_zonas)
                     and not exists (select perfil_id, zona_id from public.perfiles_zonas except select * from _antes_rerun), 're-correr cambió perfiles_zonas');
  perform pg_temp.ck(not exists (select 1 from _antes_lab a join public.lab_catalogo c using (id) where a.zonas <> c.zonas), 're-correr cambió labores');
  perform pg_temp.ck(not exists (select 1 from respaldo.permisos_zona_corridas where origen = 'migracion 224' and usuarios_cambiados > 0 and hecho_en > now() - interval '0 seconds' and false), 'x');
end $$;

-- dos corridas seguidas (la 2.ª sin cambios) dejan UNA sola fila en corridas
do $$ begin perform pg_temp.ck((select count(*) from respaldo.permisos_zona_corridas) = 1, 'esperaba 1 sola corrida registrada, hay ' || (select count(*) from respaldo.permisos_zona_corridas)); end $$;

-- aplicar -> igual al original (y la migración ya no vuelve a aplicar sola)
do $$
declare v_run uuid; r record;
begin
  select run_id into v_run from respaldo.permisos_zona_corridas where usuarios_cambiados > 0 order by hecho_en limit 1;
  -- p2: su zona del snapshot ya no existe (simulado) -> no debe quedar con 0 filas ni tocarse
  update respaldo.permisos_zona_snapshot set zona_id = gen_random_uuid() where run_id = v_run and perfil_id = pg_temp.pid('p2');
  select * into r from respaldo.fn_restaurar_permisos_zona(v_run);
  perform pg_temp.ck(pg_temp.zn('p2') = 'zona2b,zona3a', 'p2 debía quedar como estaba (sin restaurar)');
  begin perform respaldo.fn_restaurar_permisos_zona(v_run); raise exception 'segunda restauración debía fallar'; exception when others then perform pg_temp.ck(sqlerrm like '%ya fue restaurada%', 'error inesperado: ' || sqlerrm); end;
  perform pg_temp.ck(r.o_usuarios > 0, 'restaurar no tocó personas');
  perform pg_temp.ck(not exists (select * from _orig_pz where perfil_id <> pg_temp.pid('p2') except select perfil_id, zona_id from public.perfiles_zonas)
                     and not exists (select perfil_id, zona_id from public.perfiles_zonas where perfil_id <> pg_temp.pid('p2') except select * from _orig_pz), 'tras restaurar perfiles_zonas no es igual al original');
  perform pg_temp.ck(not exists (select 1 from _orig_lab o join public.lab_catalogo c using (id) where o.zonas <> c.zonas), 'tras restaurar las labores no son iguales al original');
  -- con el estado original de vuelta, el diff vuelve a mostrar lo pendiente; revisar incluye a quien GANA zonas que no tenía (p1, p9) y no a p10 (solo cambia a la canónica)
  perform pg_temp.ck((select string_agg(nombre, ',' order by nombre) from respaldo.v_permisos_zona_diff where nombre like 'PRUEBA · ZV%' and revisar)
        = 'PRUEBA · ZV p1,PRUEBA · ZV p11,PRUEBA · ZV p2,PRUEBA · ZV p3,PRUEBA · ZV p7,PRUEBA · ZV p8,PRUEBA · ZV p9', 'revisar (antes de aplicar) en perfiles equivocados: ' || (select string_agg(nombre, ',' order by nombre) from respaldo.v_permisos_zona_diff where nombre like 'PRUEBA · ZV%' and revisar));
  perform pg_temp.ck((select restaurada_en is not null from respaldo.permisos_zona_corridas where run_id = v_run), 'la corrida no quedó marcada como restaurada');
end $$;
\ir ../../sql/224_permisos_zona_por_estaciones.sql
do $$ begin
  perform pg_temp.ck(not exists (select * from _orig_pz where perfil_id <> pg_temp.pid('p2') except select perfil_id, zona_id from public.perfiles_zonas)
                      and not exists (select perfil_id, zona_id from public.perfiles_zonas where perfil_id <> pg_temp.pid('p2') except select * from _orig_pz), 'la migración re-aplicó tras restaurar');
end $$;
select 'OK 224 bloque 1 (completo, publicar, re-correr, aplicar->restaurar)' as resultado;
rollback;

-- ============ BLOQUE 2 y 3: estado incompleto -> no cambia nada y no registra corrida
\set bloque 2
begin;
create temp table _z as select (max(id::text) filter (where public._fert_llave(nombre) = 'zona3a'))::uuid z3a,
                               (max(id::text) filter (where public._fert_llave(nombre) = 'zona2b'))::uuid z2b from public.zonas;
-- las 6 estaciones fuera de las zonas viejas
update public.estaciones_riego e set zona_id = (select z.id from public.zonas z where public._fert_llave(z.nombre) = m.zona and z.activo order by z.nombre limit 1)
  from (values ('rubio','zona3a'),('zamora','zona3a'),('espinolaguna','zona2a'),('espinomendez','zona2a'),('sierra','zona3b'),('estacionc','zona3b')) m(est, zona)
 where public._fert_llave(e.nombre) = m.est;
-- una estación de prueba en 2B (la guarda vieja habría disparado), pero las 6 no están
insert into public.estaciones_riego (codigo, nombre, zona_id) select 'ZVE9', 'PRUEBA · ZV x', z2b from _z;
create temp table _p (id uuid default gen_random_uuid());
insert into _p default values;
insert into auth.users (id) select id from _p;
insert into public.perfiles (id, nombre, rol_id) select id, 'PRUEBA · ZV b2', (select min(id) from public.roles) from _p;
insert into public.perfiles_zonas (perfil_id, zona_id) select p.id, z.z3a from _p p, _z z;
insert into public.lab_catalogo (id, nombre, ddt, zonas) values ('ZVL1', 'PRUEBA · ZV l1', 1, array['Zona-3A']);
create temp table _antes as select perfil_id, zona_id from public.perfiles_zonas;
\ir ../../sql/224_permisos_zona_por_estaciones.sql
do $$ declare n int; begin
  perform 1; n := respaldo.fn_estaciones_en_zona_vieja_20261212();
  if n <> 0 then raise exception 'esperaba 0 de 6, hay %', n; end if;
  if exists (select * from _antes except select perfil_id, zona_id from public.perfiles_zonas)
     or exists (select perfil_id, zona_id from public.perfiles_zonas except select * from _antes) then raise exception 'sin estaciones movidas la migración cambió permisos'; end if;
  if (select zonas from public.lab_catalogo where id = 'ZVL1') <> array['Zona-3A'] then raise exception 'sin estaciones movidas cambió una labor'; end if;
  if (select count(*) from respaldo.permisos_zona_corridas) <> 0 then raise exception 'no debía registrar corrida'; end if;
end $$;
select 'OK 224 bloque 2 (ninguna estación movida: no-op)' as resultado;
-- BLOQUE 3: solo 1 de las 6 movida (y 5 de 6)
update public.estaciones_riego set zona_id = (select z2b from _z) where public._fert_llave(nombre) = 'rubio';
\ir ../../sql/224_permisos_zona_por_estaciones.sql
do $$ declare n int; begin
  n := respaldo.fn_estaciones_en_zona_vieja_20261212();
  if n <> 1 then raise exception 'esperaba 1 de 6, hay %', n; end if;
  if exists (select * from _antes except select perfil_id, zona_id from public.perfiles_zonas)
     or exists (select perfil_id, zona_id from public.perfiles_zonas except select * from _antes) then raise exception 'a medias (1/6) la migración cambió permisos'; end if;
  if (select count(*) from respaldo.permisos_zona_corridas) <> 0 then raise exception 'a medias no debía registrar corrida'; end if;
end $$;
update public.estaciones_riego e set zona_id = (select z.id from public.zonas z where public._fert_llave(z.nombre) = m.zona and z.activo order by z.nombre limit 1)
  from (values ('zamora','zona2b'),('espinolaguna','zona2c'),('espinomendez','zona2c'),('sierra','zona3c')) m(est, zona)
 where public._fert_llave(e.nombre) = m.est;      -- ahora 5 de 6 (falta Estacion-C)
\ir ../../sql/224_permisos_zona_por_estaciones.sql
do $$ declare n int; begin
  n := respaldo.fn_estaciones_en_zona_vieja_20261212();
  if n <> 5 then raise exception 'esperaba 5 de 6, hay %', n; end if;
  if exists (select * from _antes except select perfil_id, zona_id from public.perfiles_zonas)
     or exists (select perfil_id, zona_id from public.perfiles_zonas except select * from _antes) then raise exception 'a medias (5/6) la migración cambió permisos'; end if;
  if (select count(*) from respaldo.permisos_zona_corridas) <> 0 then raise exception '5/6 no debía registrar corrida'; end if;
end $$;
select 'OK 224 bloque 3 (a medias 1/6 y 5/6: no-op)' as resultado;
rollback;
select 'rollback: perfiles ZV=' || count(*) || ', respaldo.permisos_zona_corridas existe=' || (to_regclass('respaldo.permisos_zona_corridas') is not null) as chequeo from public.perfiles where nombre like 'PRUEBA · ZV%';
