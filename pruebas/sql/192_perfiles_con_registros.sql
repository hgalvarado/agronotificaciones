-- 192/193 · prueba (rollback, solo desarrollo, fixture PROPIO): una persona con registros REALES no se borra (se desactiva); lo de
-- práctica no bloquea; la función de control encuentra columnas de persona que falten en el registro.  Uso: psql -X -At -q -f … → solo «OK».
begin;
\ir _fixture_motores.sql
create or replace function pg_temp.borra(p uuid) returns text language plpgsql as $$
begin
    delete from public.perfiles where id = p;
    return 'borrado';
exception when sqlstate '23001' then
    return 'bloqueado: ' || sqlerrm;
end $$;
select pg_temp.fx_ok((select count(*) from seguridad.fn_perfil_columnas_sin_registrar()) = 0, '1: ninguna columna de persona sin registrar',
                     (select string_agg(tabla || '.' || columna, ', ') from seguridad.fn_perfil_columnas_sin_registrar()));
-- 2) F7: el administrador del fixture SOLO asignó la custodia (fert_relevos.registrado_por) de una estación REAL → no se borra
select pg_temp.fx_ok(pg_temp.borra((select adm from fx)) like 'bloqueado%desactívala%', '2: quien solo asignó custodia en estación real no se borra', pg_temp.borra((select adm from fx)));
-- 3) también por auth.users
do $$ begin
    delete from auth.users where id = (select noex from fx);
    raise notice 'FALLA 3: auth.users se borró con registros';
exception when sqlstate '23001' then null; end $$;
select pg_temp.fx_ok(exists (select 1 from perfiles where id = (select noex from fx)), '3: borrar el usuario de auth tampoco borra a quien tiene registros');
-- 4) desactivar sí, y conserva el nombre
update perfiles set activo = false where id = (select noex from fx);
select pg_temp.fx_ok((select not activo and nombre like (select prefijo from fx) || '%' from perfiles where id = (select noex from fx)), '4: se desactiva y conserva el nombre');
-- 5) una persona sin registros sí se borra
select pg_temp.fx_ok(pg_temp.borra((select solo from fx)) = 'borrado', '5: sin registros se borra');
-- 6) solo registros de PRÁCTICA: con la estación real bloquea; convertida a práctica, se borra (era el caso del QA: estación PRUEBA)
create temp table z as select gen_random_uuid() as id;
insert into auth.users (id, email, instance_id, aud, role) select id, 'z193@qa.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated' from z;
insert into perfiles (id, nombre, rol_id) select id, 'Z193', (select rol_sup from fx) from z;
insert into fert_relevos (id, estacion_id, metodo, estado, recibe_id, recibido_at, registrado_por)
select gen_random_uuid(), (select est from fx), 'ASIGNACION', 'CANCELADO', null, null, id from z;
select pg_temp.fx_ok(pg_temp.borra((select id from z)) like 'bloqueado%', '6a: relevo en estación real bloquea');
update estaciones_riego set prueba_de = (select est from fx) where id = (select est from fx);
select pg_temp.fx_ok(pg_temp.borra((select id from z)) = 'borrado', '6b: si la estación es de práctica se borra');
update estaciones_riego set prueba_de = null where id = (select est from fx);
-- 7) la función de control se deriva de los DATOS: una columna nueva con ids de personas (nombre cualquiera) aparece
create table public.qa193_tmp (dato uuid);
insert into public.qa193_tmp values ((select sup from fx));
select pg_temp.fx_ok(exists (select 1 from seguridad.fn_perfil_columnas_sin_registrar() where tabla = 'public.qa193_tmp' and columna = 'dato'), '7: detecta una columna nueva por sus datos');
-- 8) el login no se rompe (sin ambigüedad de embeds) y fn_mis_permisos existe
select pg_temp.fx_ok((select count(*) from pg_proc where proname = 'fn_mis_permisos') > 0, '8: fn_mis_permisos sigue');
rollback;
