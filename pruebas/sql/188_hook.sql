-- 188 · prueba por el CAMINO REAL (fn_fert_sincronizar → _fert_procesar → gancho). Rollback, solo desarrollo, fixture PROPIO.
-- Uso: psql -X -At -q -f pruebas/sql/188_hook.sql → solo líneas «OK».
begin;
\ir _fixture_motores.sql
create temp table k as select 'cuadre|' || (select tanque from fx) as clave;
create temp table motor0 as select fecha_ultimo, horo_ultimo, horas_desde_mant from mot_motores where equipo_id = (select eq from fx);
-- (a) recepción normal de hoy sobre un tanque cuadrado → sin alerta, 80 + 20 = 100
select pg_temp.fx_ok(pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 20))->>'estado' like 'ACEPTADO%'
                     and pg_temp.fx_saldo() = 100 and not exists (select 1 from alertas where clave = (select clave from k)), 'a: recepción normal suma y no alerta');
select pg_temp.fx_atrasar(30);
-- (b) corregir el registro de ayer con el MISMO contenido (otro rpm): sin alerta, sin FUERA_DE_ORDEN, el motor no cambia, saldo igual
create temp table rb as select pg_temp.fx_enviar('motor_registro_diario', pg_temp.fx_registro((select hoy - 1 from fx), 1005, 1010, 90, 80,
    jsonb_build_object('rpm', 1600, 'corrige_id', (select reg2 from fx), 'motivo', 'Corrección: se escribió mal el rpm del día'))) as r;
select pg_temp.fx_ok((select r->>'estado' from rb) like 'ACEPTADO%', 'b1: la corrección se aceptó', (select r::text from rb));
select pg_temp.fx_ok(not exists (select 1 from alertas where clave = (select clave from k)) and pg_temp.fx_saldo() = 100, 'b2: sin alerta y saldo igual (100)', pg_temp.fx_saldo()::text);
select pg_temp.fx_ok(not ((select r->'observaciones' from rb) ? 'FUERA_DE_ORDEN'), 'b3: sin FUERA_DE_ORDEN');
select pg_temp.fx_ok(exists (select 1 from mot_motores m, motor0 z where m.equipo_id = (select eq from fx) and m.fecha_ultimo = z.fecha_ultimo
                             and m.horo_ultimo = z.horo_ultimo and m.horas_desde_mant = z.horas_desde_mant), 'b4: el motor no cambió');
select pg_temp.fx_ok((select r->'observaciones' from rb) ? 'CORREGIDO', 'b5: marca CORREGIDO (no admin)');
-- (c) caso Espino: recepción de 100 con fecha ANTERIOR al último visor → no suma; el tanque ya cuadraba → sistema ajusta −100 y alerta
create temp table rc as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy - 2 from fx), 100)) as r;
select pg_temp.fx_ok(pg_temp.fx_saldo() = 100 and pg_temp.fx_dif() = 0, 'c1: no suma (sigue 100)', pg_temp.fx_saldo()::text);
select pg_temp.fx_ok((select estado = 'abierta' and (datos->>'cambio')::numeric = 0 and (datos->>'recibido')::numeric = 100 and (datos->>'dentro_visor')::numeric = 100
                             and (datos->>'ajuste')::numeric = -100 and (datos->>'sin_cuadrar')::numeric = 100 from alertas where clave = (select clave from k)),
                     'c2: alerta: cambio 0, recibió 100, 100 ya en el visor, ajuste −100', (select datos::text from alertas where clave = (select clave from k)));
rollback;
