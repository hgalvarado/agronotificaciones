-- 190/193 · prueba (rollback, solo desarrollo, fixture PROPIO): aviso CUADRE_AJUSTADO al autor NO exento, con los números de la explicación.
-- Uso: psql -X -At -q -f pruebas/sql/190_aviso.sql → solo líneas «OK».
begin;
select set_config('fx.estaciones', 'AC', true);
\ir _fixture_motores.sql
-- noex: recepción de 100 con fecha anterior al visor → no suma, ajuste −100 → aviso «sigue en 80», 100 ya en el visor
create temp table r1 as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy - 2 from fx), 100)) as r;
select pg_temp.fx_ok((select r->'observaciones' from r1) @> jsonb_build_array('CUADRE_AJUSTADO|' || (select nombre from mot_tanques where id = (select tanque from fx))
                       || '|0.00|80.00|80.00|' || to_char((select hoy - 1 from fx), 'DD/MM/YYYY') || '|100.00'), '1: noex recibe el aviso (cambio 0, 100 ya en el visor)', (select r::text from r1));
-- exento: mismo caso en su estación C → sin aviso
select pg_temp.fx_como('exento');
create temp table r2 as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy - 2 from fx), 100, '{}'::jsonb, 'C')) as r;
select pg_temp.fx_ok((select r->>'estado' from r2) like 'ACEPTADO%' and not exists (select 1 from jsonb_array_elements_text((select r->'observaciones' from r2)) o where o like 'CUADRE_AJUSTADO%'),
                     '2: el exento no recibe aviso', (select r::text from r2));
-- administrador: sin aviso
select pg_temp.fx_como('adm');
select set_config('fert.corregir', (select est::text from fx), false);
create temp table r3 as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy - 2 from fx), 50)) as r;
select pg_temp.fx_ok((select r->>'estado' from r3) like 'ACEPTADO%' and not exists (select 1 from jsonb_array_elements_text((select r->'observaciones' from r3)) o where o like 'CUADRE_AJUSTADO%'),
                     '3: el administrador no recibe aviso', (select r::text from r3));
select pg_temp.fx_ok(pg_temp.fx_saldo() = 80 and pg_temp.fx_saldo('C') = 80, '4: los saldos siguen en 80 (lo de antes del visor no suma)');
rollback;
