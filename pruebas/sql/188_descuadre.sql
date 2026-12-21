-- 188 · prueba (rollback, solo desarrollo, fixture PROPIO): alerta descuadre_combustible + «Alinear con el visor». Comprueba NÚMEROS.
-- Uso: psql -X -At -q -f pruebas/sql/188_descuadre.sql → solo líneas «OK».
begin;
select set_config('fx.estaciones', 'ABC', true);
\ir _fixture_motores.sql
create temp table k as select 'cuadre|' || (select tanque from fx) as clave;
select pg_temp.fx_ok(not public.fn_es_admin() and not public.fn_tiene_permiso('motores', 'motor_sin_alerta_cuadre'), '0: noex no es exento');
-- 1) descuadre +5 y una recepción de hoy (suma, sin igualar): una alerta abierta con diferencia 5
select pg_temp.fx_descuadrar(5);
select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 10))->>'estado';
select pg_temp.fx_ok((select count(*) from alertas where clave = (select clave from k) and estado = 'abierta' and tipo = 'descuadre_combustible') = 1
                     and (select (datos->>'diferencia')::numeric from alertas where clave = (select clave from k)) = 5, '1: una alerta abierta, diferencia 5');
-- 2) otra recepción con la misma diferencia: no duplica ni re-notifica
update alertas set notificada_at = now(), reenviar = false where clave = (select clave from k);
select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 10))->>'estado';
select pg_temp.fx_ok((select count(*) from alertas where clave = (select clave from k)) = 1 and (select not reenviar from alertas where clave = (select clave from k)), '2: no duplica');
-- 3) cambia la diferencia (8): se re-notifica
select pg_temp.fx_descuadrar(3);
select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 10))->>'estado';
select pg_temp.fx_ok((select reenviar and notificada_at is null and reaperturas >= 1 and (datos->>'diferencia')::numeric = 8 from alertas where clave = (select clave from k)),
                     '3: re-notifica con la diferencia nueva (8)');
-- 4) el supervisor alinea: −8, diferencia 0, alerta atendida
select pg_temp.fx_como('sup');
create temp table al as select public.fn_mot_alinear_tanque((select tanque from fx)) as aj;
select pg_temp.fx_ok((select aj from al) = -8 and pg_temp.fx_dif() = 0 and (select estado from alertas where clave = (select clave from k)) = 'atendida',
                     '4: alinear asienta −8, diferencia 0, alerta atendida', (select aj::text from al));
-- 5) (234) alerta abierta que NADIE ha visto + operación que no cambia el cuadre (tanque ya cuadra): sigue abierta (para que la vea)
update alertas set estado = 'abierta', atendida_at = null where clave = (select clave from k);
delete from alertas_lecturas where alerta_id = (select id from alertas where clave = (select clave from k));
select pg_temp.fx_como('noex');
select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 10))->>'estado';
select pg_temp.fx_ok((select estado from alertas where clave = (select clave from k)) = 'abierta' and pg_temp.fx_dif() = 0, '5: sin leer y sin cambio de cuadre → sigue abierta');
-- 5a) (234) el supervisor la LEYÓ y el tanque ya cuadra: la siguiente operación sin cambio de cuadre la resuelve
select pg_temp.fx_como('sup');
select public.fn_alertas_marcar(array(select id from alertas where clave = (select clave from k)), 'leida', null);
select pg_temp.fx_como('noex');
select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 10))->>'estado';
select pg_temp.fx_ok((select estado from alertas where clave = (select clave from k)) = 'resuelta', '5a: leída + tanque cuadrado → resuelta');
-- 5b) la revisión sin operación (nocturna) con el tanque cuadrado deja resuelta una alerta que reapareció
update alertas set estado = 'abierta', resuelta_at = null where clave = (select clave from k);
select public._mot_verificar_cuadre((select tanque from fx), null);
select pg_temp.fx_ok((select estado from alertas where clave = (select clave from k)) = 'resuelta', '5b: revisión con el tanque cuadrado → resuelta');
-- 6) el administrador no crea alerta (registra con «corregir» de la estación porque no es su custodio)
delete from alertas where clave = (select clave from k);
select pg_temp.fx_descuadrar(4);
select pg_temp.fx_como('adm');
select set_config('fert.corregir', (select est::text from fx), false);
select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 10))->>'estado';
select set_config('fert.corregir', '', false);
select pg_temp.fx_ok(not exists (select 1 from alertas where clave = (select clave from k)) and pg_temp.fx_dif() = 4, '6: el administrador no crea alerta (diferencia sigue 4)');
-- 7) exento («Registrar sin alertas de cuadre») en su estación C: no crea alerta
select pg_temp.fx_descuadrar(6, 'C');
select pg_temp.fx_como('exento');
select pg_temp.fx_ok(pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 10, '{}'::jsonb, 'C'))->>'estado' like 'ACEPTADO%'
                     and not exists (select 1 from alertas where clave = 'cuadre|' || (select tanque from fx_est where letra = 'C')) and pg_temp.fx_dif('C') = 6,
                     '7: el exento registra y no crea alerta');
-- 8) solo-Motores (sin Fertirriego) en su estación B: PUEDE registrar y SÍ alerta
select pg_temp.fx_descuadrar(-7, 'B');
select pg_temp.fx_como('solo');
create temp table r8 as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 10, '{}'::jsonb, 'B')) as r;
select pg_temp.fx_ok((select r->>'estado' from r8) like 'ACEPTADO%'
                     and (select (datos->>'diferencia')::numeric from alertas where clave = 'cuadre|' || (select tanque from fx_est where letra = 'B')) = -7,
                     '8: solo-Motores registra y alerta (−7)', (select r::text from r8));
-- 9) estación de PRÁCTICA: no alerta
select pg_temp.fx_como('noex');
delete from alertas where clave = (select clave from k);
update estaciones_riego set prueba_de = (select est from fx_est where letra = 'B') where id = (select est from fx);
select public._mot_verificar_cuadre((select tanque from fx), null);
select pg_temp.fx_ok(not exists (select 1 from alertas where clave = (select clave from k)), '9: estación de práctica no alerta');
rollback;
