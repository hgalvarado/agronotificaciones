-- Prueba de la 267 (todo se deshace). Uso: psql -At -v uid=<admin> -v otro=<usuario NO admin> -f pruebas/sql/267_asistente.sql
\set ON_ERROR_STOP 1
set client_min_messages = warning;
begin;
create function pg_temp.ok(t text, c boolean) returns text language sql as $$ select case when c then 'OK   ' else 'FALLA ' end || t $$;
create function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $$;
create function pg_temp.ve() returns boolean language sql as $$
    select exists (select 1 from jsonb_array_elements(public.fn_alertas_listar('{}'::jsonb)) a where a ->> 'cuerpo' like '%prueba xyz sin respuesta') $$;

select pg_temp.como(:'otro') \g NUL
select public.fn_asistente_preguntar('00000000-0000-4000-8000-000000000001', 'xyz prueba', 'prueba xyz sin respuesta', '/fertirriego') \g NUL
select public.fn_asistente_preguntar('00000000-0000-4000-8000-000000000001', 'xyz prueba', 'prueba xyz sin respuesta', '/fertirriego') \g NUL
select public.fn_asistente_preguntar('00000000-0000-4000-8000-000000000002', 'xyz prueba', 'prueba xyz otra vez', '/motores') \g NUL
select pg_temp.ok('repetida suma, reintento no', (select veces from public.asistente_dudas where clave = 'xyz prueba') = 2);
select pg_temp.ok('una sola alerta', (select count(*) from public.alertas where clave like 'asistente|%' and cuerpo like '%prueba xyz sin respuesta') = 1);
select pg_temp.ok('quien pregunta la ve en «mías»', exists (select 1 from jsonb_array_elements(public.fn_asistente_bajar() -> 'mias') m where m ->> 'pregunta' = 'prueba xyz sin respuesta'));
select pg_temp.como(:'uid') \g NUL
select pg_temp.ok('el administrador ve la alerta', pg_temp.ve());
-- un no administrador con «Alertas · ver» global no la ve
insert into public.permisos (rol_id, recurso, accion, permitido, alcance)
select p.rol_id, 'alertas', 'ver', true, 'global' from public.perfiles p where p.id = :'otro'
on conflict do nothing;
update public.permisos set permitido = true, alcance = 'global' where recurso = 'alertas' and accion = 'ver' and rol_id = (select rol_id from public.perfiles where id = :'otro');
select pg_temp.como(:'otro') \g NUL
select pg_temp.ok('otro usuario con alertas globales NO la ve', not pg_temp.ve());
do $$ begin
    perform public.fn_asistente_admin_lista();
    raise exception 'FALLA un no administrador listó';
exception when others then if sqlerrm like 'FALLA%' then raise; end if; end $$;
select pg_temp.como(:'uid') \g NUL
select public.fn_asistente_responder((select id from public.asistente_dudas where clave = 'xyz prueba'), 'Se hace así.') \g NUL
select pg_temp.ok('respondida: la alerta se cierra', not exists (select 1 from public.alertas where cuerpo = 'prueba xyz sin respuesta' and estado = 'abierta'));
select pg_temp.como(:'otro') \g NUL
select pg_temp.ok('lo aprendido baja a todos', exists (select 1 from jsonb_array_elements(public.fn_asistente_bajar() -> 'aprendidas') m where m ->> 'respuesta' = 'Se hace así.'));
select pg_temp.ok('con la misma huella no baja', (public.fn_asistente_bajar(public.fn_asistente_bajar() ->> 'huella') ->> 'sin_cambios')::boolean);
select public.fn_asistente_preguntar('00000000-0000-4000-8000-000000000003', 'xyz prueba', 'no me sirvió', null, 'no_sirvio') \g NUL
select pg_temp.ok('«no me sirvió» la reabre', (select estado from public.asistente_dudas where clave = 'xyz prueba') = 'pendiente');
rollback;
