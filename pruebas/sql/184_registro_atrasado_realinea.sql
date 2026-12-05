-- 184 · prueba (rollback, solo desarrollo, fixture PROPIO): un registro diario que vuelve a ser el último del motor NO borra lo recibido después de su día.
-- Uso: psql -X -At -q -f pruebas/sql/184_registro_atrasado_realinea.sql → solo líneas «OK».
begin;
\ir _fixture_motores.sql
-- recepción de HOY (después del visor de ayer): 80 + 20 = 100
create temp table r as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 20)) as r;
select pg_temp.fx_atrasar(60);
select pg_temp.fx_ok(pg_temp.fx_saldo() = 100, 'a: la recepción de hoy suma (100)', pg_temp.fx_saldo()::text);
-- se anula el registro de ayer y se vuelve a registrar igual (pasa a ser el último): lo recibido HOY sigue contando
create temp table an as select pg_temp.fx_enviar('anulacion', jsonb_build_object('documento_tipo', 'motor_registro', 'documento_id', (select reg2 from fx),
    'motivo', 'Se registró con otra lectura de prueba')) as r;
select pg_temp.fx_ok((select r->>'estado' from an) like 'ACEPTADO%', 'b: anulación aceptada', (select r::text from an));
select pg_temp.fx_atrasar(30);
create temp table rg as select pg_temp.fx_enviar('motor_registro_diario', pg_temp.fx_registro((select hoy - 1 from fx), 1005, 1010, 90, 80)) as r;
select pg_temp.fx_ok((select r->>'estado' from rg) like 'ACEPTADO%', 'c: registro aceptado', (select r::text from rg));
select pg_temp.fx_ok(pg_temp.fx_saldo() = 100 and pg_temp.fx_dif() = 0, 'd: el saldo sigue en 100 (80 del visor + 20 de hoy)', pg_temp.fx_saldo()::text);
rollback;
