-- Prueba de la 266 (desarrollo): psql -v uid=<id de un administrador> -f este_archivo. Todo se deshace (rollback).
\set ON_ERROR_STOP 1
begin;
select set_config('request.jwt.claim.sub', :'uid', true) \g NUL
create temp table x as
select tc.id as tc, tc.estacion_id as est, tc.area_mz, (now() at time zone 'America/Tegucigalpa')::date as hoy,
       gen_random_uuid() as r1, gen_random_uuid() as r2, gen_random_uuid() as r3, gen_random_uuid() as r4
  from public.turnos_ciclo tc where tc.activo and tc.estacion_id is not null and tc.archivado_at is null and tc.area_mz > 0 limit 1;
delete from public.fert_turno_cinta where turno_ciclo_id in (select tc from x);
create or replace function pg_temp.ok(p_nombre text, p_cond boolean) returns text language sql as
$$ select case when coalesce(p_cond, false) then 'OK   ' else 'FALLA ' end || p_nombre $$;
create or replace function pg_temp.regar(p_id uuid, p_tc uuid, p_fecha date, p_horas numeric, p_motivo text) returns jsonb language sql as
$$ select public.fn_fert_sincronizar(jsonb_build_array(jsonb_build_object('id', p_id, 'tipo', 'riego', 'creado_en', now(),
     'datos', jsonb_build_object('turno_ciclo_id', p_tc, 'fecha', p_fecha, 'horas', p_horas, 'motivo', p_motivo)))) -> 0 $$;
create or replace function pg_temp.fila(p_id uuid) returns jsonb language sql as
$$ select f from jsonb_array_elements(public.fn_riego_datos() -> 'filas') f where f ->> 'id' = p_id::text $$;

select pg_temp.ok('entra por la cola', pg_temp.regar(r1, tc, hoy, 1.5, 'Refrecamiento') ->> 'estado' like 'ACEPTADO%') from x;
select pg_temp.ok('reintento no duplica', pg_temp.regar(r1, tc, hoy, 1.5, 'Refrecamiento') ->> 'estado' = 'YA_EXISTIA') from x;
select pg_temp.ok('segundo riego el mismo día se suma', pg_temp.regar(r2, tc, hoy, 1, 'refrescamiento ') ->> 'estado' like 'ACEPTADO%') from x;
select pg_temp.ok('fecha futura se rechaza', pg_temp.regar(gen_random_uuid(), tc, hoy + 1, 1, 'Refrescamiento') ->> 'estado' = 'RECHAZADO') from x;
select pg_temp.ok('25 horas se rechazan', pg_temp.regar(gen_random_uuid(), tc, hoy, 25, 'Refrescamiento') ->> 'estado' = 'RECHAZADO') from x;
select pg_temp.ok('sin motivo se rechaza', pg_temp.regar(gen_random_uuid(), tc, hoy, 1, '') ->> 'estado' = 'RECHAZADO') from x;
select pg_temp.ok('sin excepción: 1.80 m', (pg_temp.fila(r1) ->> 'cama_m')::numeric = 1.8 and pg_temp.fila(r1) ->> 'motivo' = 'Refrecamiento') from x;
select pg_temp.ok('melón 1.80: 19.68 m³ por hora y mz', (pg_temp.fila(r1) ->> 'm3_hora_mz')::numeric = 19.68
    and abs((pg_temp.fila(r1) ->> 'm3')::numeric - 1.5 * area_mz * 7000 / 1.8 * 5 * 1.012 / 1000) < 0.1) from x;
-- la distancia llega de AGL por turno (agl_id); el segundo turno sirve de testigo: nunca viene en el envío
create temp table y as select tc.id as tc from public.turnos_ciclo tc, x where tc.id <> x.tc and tc.agl_id is not null limit 1;
insert into public.fert_turno_cinta (turno_ciclo_id, cama_m) select tc, 1.5 from y on conflict (turno_ciclo_id) do update set cama_m = 1.5;
create or replace function pg_temp.publicar(p_tc uuid, p_cama numeric) returns jsonb language sql as
$$ select public.fn_riego_publicar_camas(jsonb_build_object('turnos', jsonb_build_array(jsonb_build_object(
     'agl_id', (select agl_id from public.turnos_ciclo where id = p_tc), 'cama_m', p_cama)))) $$;
select pg_temp.publicar(tc, 0.8) from x \g NUL
select pg_temp.ok('AGL manda 0.80: 44.28', (pg_temp.fila(r1) ->> 'm3_hora_mz')::numeric = 44.28) from x;
select pg_temp.ok('el turno que no viene en el envío no cambia', (select cama_m from public.fert_turno_cinta k, y where k.turno_ciclo_id = y.tc) = 1.5);
select pg_temp.publicar(tc, null) from x \g NUL
select pg_temp.ok('AGL lo deja vacío: vuelve a 19.68', (pg_temp.fila(r1) ->> 'm3_hora_mz')::numeric = 19.68) from x;
select pg_temp.publicar(tc, 0.8) from x \g NUL

create temp table m as select (select id from public.fert_riego_motivos where clave = 'refrecamiento') as malo,
                              (select id from public.fert_riego_motivos where clave = 'refrescamiento') as bueno;
select public.fn_riego_publicar_motivos('{"motivos":[{"nombre":"Refrecamiento","destino":"Refrescamiento"}]}') from m \g NUL
select pg_temp.ok('unir pasa los registros y el viejo desaparece de la lista', pg_temp.fila(r1) ->> 'motivo' = 'Refrescamiento'
    and not exists (select 1 from jsonb_array_elements(public.fn_riego_datos() -> 'motivos') e where e ->> 'nombre' = 'Refrecamiento')) from x;
select pg_temp.ok('un teléfono atrasado manda el viejo y cae en el unido', pg_temp.regar(r3, tc, hoy, 1, 'Refrecamiento') ->> 'estado' like 'ACEPTADO%'
    and pg_temp.fila(r3) ->> 'motivo' = 'Refrescamiento') from x;
select public.fn_riego_publicar_motivos('{"motivos":[{"nombre":"Refrescar el cultivo"},{"nombre":"Refrescamiento","destino":"Refrescar el cultivo"},{"nombre":"Refrecamiento","destino":"Refrescar el cultivo"}]}') from m \g NUL
select pg_temp.ok('devuelve la lista completa con su destino', exists (select 1 from jsonb_array_elements(public.fn_riego_publicar_motivos('{}') -> 'motivos') e
    where e ->> 'nombre' = 'Refrescamiento' and e ->> 'destino' = 'Refrescar el cultivo'));
select pg_temp.ok('uno que no viene en el envío no se toca', exists (select 1 from public.fert_riego_motivos where clave = 'bajar temperatura' and unido_a is null));
select pg_temp.ok('renombrar cambia todo y reconoce el nombre anterior', pg_temp.regar(r4, tc, hoy, 1, 'Refrescamiento') ->> 'estado' like 'ACEPTADO%'
    and pg_temp.fila(r4) ->> 'motivo' = 'Refrescar el cultivo' and pg_temp.fila(r3) ->> 'motivo' = 'Refrescar el cultivo') from x;
insert into public.desinfeccion_ejecucion (temporada_id, turno_id, ciclo, fecha_preriego, hora_inicio_preriego, hora_fin_preriego)
select tp.id, tc.turno_id, regexp_replace(tc.ciclo, '\D', '', 'g')::smallint, x.hoy, '06:00', '08:00'
  from x join public.turnos_ciclo tc on tc.id = x.tc join public.temporadas tp on tp.nombre = tc.temporada
on conflict do nothing;
select pg_temp.ok('la desinfección (preriego de 2 h) suma agua', exists (
    select 1 from jsonb_array_elements(public.fn_riego_datos() -> 'filas') f
     where f ->> 'origen' = 'Desinfección' and f ->> 'turno_ciclo_id' = x.tc::text and (f ->> 'horas')::numeric = 2)) from x;
select public.fn_riego_anular(r2, null) from x \g NUL
select pg_temp.ok('anulado ya no suma', pg_temp.fila(r2) is null and pg_temp.fila(r1) is not null) from x;
rollback;
