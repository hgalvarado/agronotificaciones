-- =====================================================================
-- PRUEBAS de sql/175 · versión de acceso (menú y permisos en vivo)
-- Base: réplica local con 92, 93 y 103. Correr: sql/175 (dos veces) → este archivo.
-- Todo corre dentro de una transacción que se deshace: no deja datos.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;
begin;
create or replace function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function pg_temp.como(p uuid) returns void language sql as
$$ select set_config('request.jwt.claim.sub', coalesce(p::text, ''), false) $$;
create or replace function pg_temp.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
    if p_cond is distinct from true then raise exception 'FALLA: %', p_msg; end if;
    raise notice 'ok  %', p_msg;
end $$;
create or replace function pg_temp.falla(p_sql text, p_msg text) returns void language plpgsql as $$
begin
    execute p_sql;
    raise exception 'FALLA: %', p_msg;
exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
    raise notice 'ok  % (%)', p_msg, left(sqlerrm, 90);
end $$;
set client_min_messages = notice;

-- Personas: P1 solo rol A; P2 solo rol B; P3 roles A y B
do $$
declare r_a smallint; r_b smallint;
begin
    insert into roles (codigo, nombre) values ('T175_A', 'P175 A') on conflict (codigo) do nothing;
    insert into roles (codigo, nombre) values ('T175_B', 'P175 B') on conflict (codigo) do nothing;
    select id into r_a from roles where codigo = 'T175_A';
    select id into r_b from roles where codigo = 'T175_B';
    insert into auth.users (id, email) values
        ('00000000-0000-0000-0000-000000017501', 'uno@175'),
        ('00000000-0000-0000-0000-000000017502', 'dos@175'),
        ('00000000-0000-0000-0000-000000017503', 'tres@175')
    on conflict do nothing;
    insert into perfiles (id, nombre, rol_id) values
        ('00000000-0000-0000-0000-000000017501', 'P1 175', r_a),
        ('00000000-0000-0000-0000-000000017502', 'P2 175', r_b),
        ('00000000-0000-0000-0000-000000017503', 'P3 175', r_a)
    on conflict (id) do nothing;
    insert into seguridad.perfiles_roles (perfil_id, rol_id) values
        ('00000000-0000-0000-0000-000000017501', r_a),
        ('00000000-0000-0000-0000-000000017502', r_b),
        ('00000000-0000-0000-0000-000000017503', r_a),
        ('00000000-0000-0000-0000-000000017503', r_b)
    on conflict do nothing;
end $$;

\set P1 '''00000000-0000-0000-0000-000000017501'''
\set P2 '''00000000-0000-0000-0000-000000017502'''
\set P3 '''00000000-0000-0000-0000-000000017503'''
create or replace function pg_temp.rol(p text) returns smallint language sql as $$ select id from roles where codigo = p $$;

-- Versión que ve una persona
create or replace function pg_temp.v(p uuid) returns bigint language plpgsql as $$
declare r bigint;
begin
    perform pg_temp.como(p);
    r := public.fn_mi_version_acceso();
    perform pg_temp.como(null);
    return r;
end $$;

-- Ejecuta un cambio y comprueba a quién le cambia la versión y a quién no
create or replace function pg_temp.efecto(p_sql text, p_msg text, p_cambian uuid[], p_no_cambian uuid[])
returns void language plpgsql as $$
declare u uuid; antes jsonb := '{}'; despues bigint;
begin
    foreach u in array p_cambian || p_no_cambian loop
        antes := antes || jsonb_build_object(u::text, pg_temp.v(u));
    end loop;
    execute p_sql;
    foreach u in array p_cambian loop
        despues := pg_temp.v(u);
        perform pg_temp.ok(despues is distinct from (antes ->> u::text)::bigint, p_msg || ' · cambia para ' || right(u::text, 2));
    end loop;
    foreach u in array p_no_cambian loop
        despues := pg_temp.v(u);
        perform pg_temp.ok(despues is not distinct from (antes ->> u::text)::bigint, p_msg || ' · NO cambia para ' || right(u::text, 2));
    end loop;
end $$;

-- 1 · permiso de A: cambia P1 y P3 (tienen A), no P2 (solo B)
select pg_temp.efecto(
  format($q$insert into permisos (rol_id, recurso, accion, permitido) values (%s, 'tickets', 'ver', true)$q$, pg_temp.rol('T175_A')),
  'permiso nuevo del rol A', array[:P1, :P3]::uuid[], array[:P2]::uuid[]);

-- 2 · menú diseñado de A (directo en la tabla: el trigger no depende del camino)
select pg_temp.efecto(
  format($q$insert into seguridad.menu_rol (rol_id, nodos) values (%s, '[]'::jsonb)$q$, pg_temp.rol('T175_A')),
  'menú diseñado del rol A', array[:P1, :P3]::uuid[], array[:P2]::uuid[]);

-- 3 · barra del teléfono de A
select pg_temp.efecto(
  format($q$insert into navegacion_rol (rol_id, pantalla, orden) values (%s, 'tickets', 1)$q$, pg_temp.rol('T175_A')),
  'navegación del rol A', array[:P1, :P3]::uuid[], array[:P2]::uuid[]);

-- 4 · quitarle el rol B a P3: DEBE cambiar para P3 aunque la clave rol:B haya subido solo una vez
--     (una SUMA de versiones deja igual el total y no refresca: por eso la función usa MAX con secuencia)
select pg_temp.efecto(
  format($q$delete from seguridad.perfiles_roles where perfil_id = %L and rol_id = %s$q$, :P3, pg_temp.rol('T175_B')),
  'P3 pierde el rol B', array[:P3]::uuid[], array[:P1]::uuid[]);
-- y al volver a dárselo también cambia
select pg_temp.efecto(
  format($q$insert into seguridad.perfiles_roles (perfil_id, rol_id) values (%L, %s)$q$, :P3, pg_temp.rol('T175_B')),
  'P3 recupera el rol B', array[:P3]::uuid[], array[:P1]::uuid[]);

-- 5 · desactivar a P1 cambia solo para P1; un cambio de nombre no cambia nada
select pg_temp.efecto(
  format($q$update perfiles set activo = false where id = %L$q$, :P1),
  'P1 se desactiva', array[:P1]::uuid[], array[:P2, :P3]::uuid[]);
select pg_temp.efecto(
  format($q$update perfiles set nombre = 'otro nombre' where id = %L$q$, :P1),
  'cambio de nombre', array[]::uuid[], array[:P1, :P2, :P3]::uuid[]);

-- 6 · una pantalla cambia el menú de todos
select pg_temp.efecto(
  $q$update pantallas set icono = 'zz-175' where codigo = 'tickets'$q$,
  'pantalla cambiada', array[:P1, :P2, :P3]::uuid[], array[]::uuid[]);

-- 6b · un UPDATE que no cambia nada no sube versiones (la API de Usuarios manda las columnas aunque sean iguales)
select pg_temp.efecto(
  format($q$update perfiles set activo = activo, rol_id = rol_id, todas_las_zonas = todas_las_zonas where id = %L$q$, :P2),
  'UPDATE de perfil sin cambios', array[]::uuid[], array[:P1, :P2, :P3]::uuid[]);
select pg_temp.efecto(
  $q$update pantallas set icono = icono where codigo = 'tickets'$q$,
  'UPDATE de pantalla sin cambios', array[]::uuid[], array[:P1, :P2, :P3]::uuid[]);

-- 6c · carrera de commits: si el cambio del rol A llega con un número MENOR que el máximo ya visto (otra transacción
--      tomó un número más alto y confirmó primero), la versión de la persona DEBE cambiar igual (con MAX no cambiaba)
select pg_temp.efecto(
  format($q$update seguridad.version_acceso set version = 1 where clave = 'rol:' || %s$q$, pg_temp.rol('T175_A')),
  'cambio del rol A confirmado fuera de orden', array[:P1, :P3]::uuid[], array[:P2]::uuid[]);

-- 7 · sin sesión no hay versión
select pg_temp.ok(pg_temp.v(null) is null, 'sin sesión → null');

-- 8 · quien inicia sesión (rol authenticated) la puede pedir; la tabla no se toca directo
select pg_temp.como(:P1);
set local role authenticated;
select pg_temp.ok(public.fn_mi_version_acceso() is not null, 'authenticated puede pedir su versión');
reset role;
select pg_temp.como(null);
select pg_temp.falla($q$do $x$ begin set local role authenticated; perform count(*) from seguridad.version_acceso; end $x$$q$,
                     'authenticated no lee la tabla directo');

-- 9 · idempotencia: volver a correr la 175 no cambia versiones ni duplica triggers
create temp table _antes as
    select (select count(*) from pg_trigger where tgname like 'trg_version_acceso%') as triggers,
           (select coalesce(max(version), 0) from seguridad.version_acceso) as maximo;
\ir ../../sql/175_version_acceso.sql
select pg_temp.ok((select triggers from _antes) = (select count(*) from pg_trigger where tgname like 'trg_version_acceso%'),
                  're-correr no duplica triggers');
select pg_temp.ok((select maximo from _antes) = (select coalesce(max(version), 0) from seguridad.version_acceso),
                  're-correr no sube versiones');

rollback;
