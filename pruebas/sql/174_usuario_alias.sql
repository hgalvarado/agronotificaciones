-- =====================================================================
-- PRUEBAS de sql/174 · «Usuario (AGL)» · SOLO EN LA RÉPLICA LOCAL (pg_qa), dentro de una transacción que se deshace.
-- Correr: psql -p 5499 -d <clon> -v ON_ERROR_STOP=1 -f sql/174_usuario_alias_login.sql
--         psql -p 5499 -d <clon> -v ON_ERROR_STOP=1 -f pruebas/sql/174_usuario_alias.sql
-- Necesita en el clon los roles anon / authenticated / service_role (stubs de Supabase) y auth.users.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;
begin;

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

-- Datos: dos personas activas y una inactiva.
do $$
declare r smallint;
begin
    select id into r from roles order by id limit 1;
    insert into auth.users (id, email) values
        ('00000000-0000-0000-0000-000000017401', 'pedroestrella@p174.local'),
        ('00000000-0000-0000-0000-000000017402', 'otra@p174.local'),
        ('00000000-0000-0000-0000-000000017403', 'inactiva@p174.local')
    on conflict do nothing;
    insert into perfiles (id, nombre, rol_id, activo) values
        ('00000000-0000-0000-0000-000000017401', 'P174 Pedro', r, true),
        ('00000000-0000-0000-0000-000000017402', 'P174 Otra', r, true),
        ('00000000-0000-0000-0000-000000017403', 'P174 Inactiva', r, false)
    on conflict (id) do nothing;
end $$;

-- 1) Formato y normalización
update perfiles set usuario = '  PEstrella ' where id = '00000000-0000-0000-0000-000000017401';
select pg_temp.ok((select usuario from perfiles where id = '00000000-0000-0000-0000-000000017401') = 'pestrella',
    'se guarda recortado y en minúsculas');
update perfiles set usuario = '' where id = '00000000-0000-0000-0000-000000017402';
select pg_temp.ok((select usuario from perfiles where id = '00000000-0000-0000-0000-000000017402') is null, 'vacío = null');
update perfiles set usuario = 'a.b_c-1' where id = '00000000-0000-0000-0000-000000017402';
select pg_temp.ok((select usuario from perfiles where id = '00000000-0000-0000-0000-000000017402') = 'a.b_c-1', 'punto, guion y guion bajo valen');
select pg_temp.falla($q$update perfiles set usuario = 'ab' where id = '00000000-0000-0000-0000-000000017402'$q$, 'menos de 3 se rechaza');
select pg_temp.falla($q$update perfiles set usuario = repeat('a', 41) where id = '00000000-0000-0000-0000-000000017402'$q$, 'más de 40 se rechaza');
update perfiles set usuario = repeat('a', 40) where id = '00000000-0000-0000-0000-000000017402';
select pg_temp.ok((select length(usuario) from perfiles where id = '00000000-0000-0000-0000-000000017402') = 40, '40 caracteres valen');
select pg_temp.falla($q$update perfiles set usuario = 'pedro@agl.com' where id = '00000000-0000-0000-0000-000000017402'$q$, 'con «@» se rechaza');
select pg_temp.falla($q$update perfiles set usuario = 'pedro estrella' where id = '00000000-0000-0000-0000-000000017402'$q$, 'con espacio se rechaza');
select pg_temp.falla($q$update perfiles set usuario = 'peña' where id = '00000000-0000-0000-0000-000000017402'$q$, 'con ñ se rechaza');

-- 2) Unicidad sin importar mayúsculas
select pg_temp.falla($q$update perfiles set usuario = 'PESTRELLA' where id = '00000000-0000-0000-0000-000000017402'$q$, 'PESTRELLA choca con pestrella');
select pg_temp.falla($q$update perfiles set usuario = 'pestrella' where id = '00000000-0000-0000-0000-000000017402'$q$, 'el mismo usuario en otra persona se rechaza');
select pg_temp.ok((select count(*) from pg_indexes where indexname = 'perfiles_usuario_unico' and indexdef ilike '%lower(usuario)%') = 1,
    'índice único sobre lower(usuario)');

-- 3) Usuario → correo (solo service_role, solo activos)
select pg_temp.ok(public.fn_correo_por_usuario('pestrella') = 'pedroestrella@p174.local', 'resuelve el correo');
select pg_temp.ok(public.fn_correo_por_usuario('  PEstrella ') = 'pedroestrella@p174.local', 'resuelve sin importar mayúsculas ni espacios');
select pg_temp.ok(public.fn_correo_por_usuario('noexiste') is null, 'usuario inexistente = null');
select pg_temp.ok(public.fn_correo_por_usuario('pedroestrella@p174.local') is null, 'un correo no se resuelve (lleva «@»)');
select pg_temp.ok(public.fn_correo_por_usuario(null) is null, 'null = null');
update perfiles set usuario = 'inactiva1' where id = '00000000-0000-0000-0000-000000017403';
select pg_temp.ok(public.fn_correo_por_usuario('inactiva1') is null, 'cuenta inactiva no se resuelve');

-- 4) Permisos: anon y authenticated NO pueden llamar la función (enumerar correos); service_role sí.
select pg_temp.ok(not has_function_privilege('anon', 'public.fn_correo_por_usuario(text)', 'execute'), 'anon no ejecuta fn_correo_por_usuario');
select pg_temp.ok(not has_function_privilege('authenticated', 'public.fn_correo_por_usuario(text)', 'execute'), 'authenticated no ejecuta fn_correo_por_usuario');
select pg_temp.ok(has_function_privilege('service_role', 'public.fn_correo_por_usuario(text)', 'execute'), 'service_role ejecuta fn_correo_por_usuario');
select pg_temp.ok(not has_function_privilege('public', 'public.fn_correo_por_usuario(text)', 'execute'), 'PUBLIC no ejecuta fn_correo_por_usuario');
set local role anon;
select pg_temp.falla($q$select public.fn_correo_por_usuario('pestrella')$q$, 'anon recibe «permission denied» al llamarla');
reset role;
set local role authenticated;
select pg_temp.falla($q$select public.fn_correo_por_usuario('pestrella')$q$, 'authenticated recibe «permission denied» al llamarla');
reset role;

-- 5) Idempotencia: la 174 se puede volver a correr (se prueba corriéndola dos veces antes de este archivo);
--    aquí se comprueba que no quedaron duplicados de disparador ni de restricción.
select pg_temp.ok((select count(*) from pg_trigger where tgname = 'trg_perfiles_normalizar_usuario') = 1, 'un solo disparador');
select pg_temp.ok((select count(*) from pg_constraint where conname = 'perfiles_usuario_formato') = 1, 'una sola restricción de formato');

rollback;
