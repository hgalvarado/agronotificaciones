-- 189 · prueba (rollback, solo desarrollo, fixture PROPIO): corregir registro diario en UNA operación (corrige_id), letras del motivo, recibido_en.
-- Uso: psql -X -At -q -f pruebas/sql/189_menores.sql → solo líneas «OK».
begin;
\ir _fixture_motores.sql
-- recepción del mismo día DESPUÉS del registro (el caso que rompía el saldo, F4)
select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy - 1 from fx), 20))->>'estado';
select pg_temp.fx_atrasar(60);
create temp table antes as select pg_temp.fx_saldo() as saldo;
create temp table res as select pg_temp.fx_enviar('motor_registro_diario', pg_temp.fx_registro((select hoy - 1 from fx), 1005, 1010, 90, 80,
    jsonb_build_object('rpm', 1700, 'corrige_id', (select reg2 from fx), 'motivo', 'Corrección: se escribió mal el rpm del día'))) as r;
select pg_temp.fx_ok((select anulado_at is not null from mot_registros where id = (select reg2 from fx)), '1a: el viejo quedó anulado', (select r::text from res));
select pg_temp.fx_ok((select count(*) from mot_registros where tanque_id = (select tanque from fx) and fecha = (select hoy - 1 from fx) and anulado_at is null) = 1, '1b: un solo registro vigente ese día');
select pg_temp.fx_ok(pg_temp.fx_saldo() = (select saldo from antes) and (select saldo from antes) = 100, '1c: el saldo no cambió (100)', pg_temp.fx_saldo()::text || ' antes ' || (select saldo from antes));
-- motivo corto de un NO administrador: se rechaza (cuenta letras)
select pg_temp.fx_ok(pg_temp.fx_enviar('motor_registro_diario', pg_temp.fx_registro((select hoy - 1 from fx), 1005, 1010, 90, 80,
    jsonb_build_object('corrige_id', (select (r->>'id')::uuid from res), 'motivo', 'abc 123456789 !!')))->>'mensaje' like '%10 letras%', '1d: motivo con menos de 10 letras se rechaza');
select pg_temp.fx_ok(public._letras('a b c.   1234 ñÁ') = 5, '2: _letras cuenta letras (incl. ñ y acentos)');
select pg_temp.fx_ok(position('189:motivo' in pg_get_functiondef('public._mot_op_diesel_recibir(uuid, jsonb, timestamp with time zone, boolean, uuid)'::regprocedure)) > 0, '3: motivo sin duplicar «Corrección:»');
select pg_temp.fx_ok((select bool_and(e ? 'recibido_en') from jsonb_array_elements(public.fn_mot_estado_campo(null)->'registros') e), '4a: registros con recibido_en');
select pg_temp.fx_ok((select bool_and(e ? 'recibido_en') from jsonb_array_elements(public.fn_mot_estado_campo(null)->'recepciones') e), '4b: recepciones con recibido_en');
rollback;
