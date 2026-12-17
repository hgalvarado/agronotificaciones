-- 229 · prueba (rollback, solo desarrollo, fixture PROPIO): alertas de saldo negativo con cierre automático.
-- Uso: psql -X -At -q -f pruebas/sql/229_alertas_limpieza.sql → solo líneas «OK» (o «FALLA …»).
begin;
create temp table fx (est uuid, estp uuid, mA uuid, mB uuid) on commit drop;
create function pg_temp.ok(c boolean, t text, d text default '') returns void language plpgsql as $$
begin raise notice '%', case when c then 'OK ' || t else 'FALLA ' || t || ' ' || d end; end $$;
create function pg_temp.estado(p_mat uuid, p_est uuid) returns text language sql as $$
  select coalesce((select a.estado from public.alertas a where a.clave = 'saldoneg|' || p_est || '|' || p_mat), 'ninguna') $$;

insert into fx select gen_random_uuid(), gen_random_uuid(),
       (select id from public.materiales order by codigo limit 1),
       (select id from public.materiales order by codigo offset 1 limit 1);
insert into public.estaciones_riego (id, codigo, nombre, activo, zona_id)
select est, 'ZZ229', 'ZZ229 Estación', true, (select id from public.zonas limit 1) from fx;
insert into public.estaciones_riego (id, codigo, nombre, activo, zona_id, prueba_de)
select estp, 'ZZ229P', 'ZZ229 Práctica', true, (select id from public.zonas limit 1), est from fx;

-- 1 · saldo que queda negativo → una alerta abierta
insert into public.fert_saldos (estacion_id, material_id, disponible) select est, mA, -5 from fx;
select pg_temp.ok(pg_temp.estado(mA, est) = 'abierta', '1 saldo negativo abre alerta', pg_temp.estado(mA, est)) from fx;

-- 2 · empeora: sigue UNA sola alerta
update public.fert_saldos set disponible = -9 where estacion_id = (select est from fx) and material_id = (select mA from fx);
select pg_temp.ok((select count(*) from public.alertas where clave = 'saldoneg|' || est || '|' || mA) = 1, '2 una sola alerta por estación y producto') from fx;

-- 3 · otro producto negativo = otra alerta
insert into public.fert_saldos (estacion_id, material_id, disponible) select est, mB, -1 from fx;
select pg_temp.ok(pg_temp.estado(mB, est) = 'abierta', '3 otro producto, otra alerta') from fx;

-- 4 · se arregla uno: SOLO ese se cierra
update public.fert_saldos set disponible = 4 where estacion_id = (select est from fx) and material_id = (select mA from fx);
select pg_temp.ok(pg_temp.estado(mA, est) = 'resuelta' and pg_temp.estado(mB, est) = 'abierta', '4 al arreglarse se cierra solo ese',
                  pg_temp.estado(mA, est) || '/' || pg_temp.estado(mB, est)) from fx;

-- 5 · vuelve a fallar: se reabre
update public.fert_saldos set disponible = -2 where estacion_id = (select est from fx) and material_id = (select mA from fx);
select pg_temp.ok(pg_temp.estado(mA, est) = 'abierta', '5 vuelve a quedar negativo y se reabre', pg_temp.estado(mA, est)) from fx;

-- 6 · atendida y sigue negativo: no se reabre ni se duplica
update public.alertas set estado = 'atendida' where clave = (select 'saldoneg|' || est || '|' || mA from fx);
update public.fert_saldos set disponible = -3 where estacion_id = (select est from fx) and material_id = (select mA from fx);
select pg_temp.ok(pg_temp.estado(mA, est) = 'atendida', '6 atendida no se reabre mientras siga igual', pg_temp.estado(mA, est)) from fx;

-- 7 · atendida y se arregla: se cierra; si vuelve a fallar, se abre
update public.fert_saldos set disponible = 0 where estacion_id = (select est from fx) and material_id = (select mA from fx);
select pg_temp.ok(pg_temp.estado(mA, est) = 'resuelta', '7 atendida que se arregla pasa a resuelta', pg_temp.estado(mA, est)) from fx;
update public.fert_saldos set disponible = -1 where estacion_id = (select est from fx) and material_id = (select mA from fx);
select pg_temp.ok(pg_temp.estado(mA, est) = 'abierta', '7b y si falla otra vez, se abre', pg_temp.estado(mA, est)) from fx;

-- 8 · estación de práctica: no avisa
insert into public.fert_saldos (estacion_id, material_id, disponible) select estp, mA, -50 from fx;
select pg_temp.ok(pg_temp.estado(mA, estp) = 'ninguna', '8 estación de práctica no avisa') from fx;

-- 9 · revisión completa: cierra lo que ya no es negativo aunque nadie lo haya tocado
update public.alertas set estado = 'abierta', resuelta_at = null where clave = (select 'saldoneg|' || est || '|' || mA from fx);
update public.fert_saldos set disponible = 7 where estacion_id = (select est from fx) and material_id = (select mA from fx);
select pg_temp.ok(pg_temp.estado(mA, est) = 'resuelta', '9 el disparador cierra al subir el saldo', pg_temp.estado(mA, est)) from fx;
update public.alertas set estado = 'abierta', resuelta_at = null where clave = (select 'saldoneg|' || est || '|' || mA from fx);
select public._alerta_saldo_sync();
select pg_temp.ok(pg_temp.estado(mA, est) = 'resuelta', '9b la revisión completa también la cierra', pg_temp.estado(mA, est)) from fx;

-- 10 · ya no hay disparadores de capacidad ni de aplicación pendiente
select pg_temp.ok(not exists (select 1 from pg_trigger where not tgisinternal and tgname in
       ('trg_alerta_operacion', 'trg_fert_plan_pendientes', 'trg_fert_aplicaciones_pendientes', 'trg_fert_aplicaciones_detalle_pendientes')),
       '10 sin disparadores de capacidad ni de aplicación pendiente');

-- 11 · la función vieja de pendientes ya no crea alertas (solo cierra)
select public._fert_revisar_pendientes();
select pg_temp.ok(not exists (select 1 from public.alertas where tipo = 'aplicacion_pendiente' and estado = 'abierta'), '11 no quedan abiertas de aplicación pendiente');
rollback;
