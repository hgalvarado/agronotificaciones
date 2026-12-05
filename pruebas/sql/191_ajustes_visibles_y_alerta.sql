-- 191 · prueba (rollback, solo desarrollo, fixture PROPIO): ajustes del visor en el estado (manual con quién, automático con «por»), números
-- sin «.00», anular exige 10 letras, estaciones con es_prueba.  Uso: psql -X -At -q -f … → solo líneas «OK».
begin;
\ir _fixture_motores.sql
-- automático: descuadre −5 (75) + recepción de 10 con fecha anterior al visor (85) → se iguala al visor (80): ajuste −5 originado por noex
select pg_temp.fx_descuadrar(-5);
select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy - 2 from fx), 10))->>'estado';
-- manual: el supervisor alinea tras otro descuadre +3 → −3 con su nombre
select pg_temp.fx_descuadrar(3);
select pg_temp.fx_como('sup');
select public.fn_mot_alinear_tanque((select tanque from fx));
create temp table aj as select jsonb_array_elements(public.fn_mot_estado_campo(null)->'ajustes') as j;
select pg_temp.fx_ok((select count(*) from aj where j->>'tanque_id' = (select tanque::text from fx) and j->>'origen' = 'MANUAL' and (j->>'cantidad')::numeric = -3
                        and j->>'quien' = (select nombre from perfiles where id = (select sup from fx))) = 1, 'a1: ajuste manual −3 con quién');
select pg_temp.fx_ok((select count(*) from aj where j->>'tanque_id' = (select tanque::text from fx) and j->>'origen' = 'AUTO' and (j->>'cantidad')::numeric = -5
                        and not (j ? 'quien') and j->>'por' = (select nombre from perfiles where id = (select noex from fx))) = 1, 'a2: ajuste automático −5 (la recepción de antes del visor no suma) = Sistema, por noex');
select pg_temp.fx_ok(public._mot_num_txt(3) = '3' and public._mot_num_txt(3.5) = '3.5' and public._mot_num_txt(3.25) = '3.25' and public._mot_num_txt(0) = '0', 'b: números sin .00');
select pg_temp.fx_como('noex');
select pg_temp.fx_ok(pg_temp.fx_enviar('anulacion', jsonb_build_object('documento_tipo', 'motor_registro', 'documento_id', (select reg2 from fx), 'motivo', '12345 ab'))->>'mensaje'
                     like '%mínimo 10 letras%', 'c: anular exige 10 letras');
select pg_temp.fx_ok((select bool_and(e ? 'es_prueba') and bool_or((e->>'id')::uuid = (select est from fx) and not (e->>'es_prueba')::boolean)
                        from jsonb_array_elements(public.fn_fert_estado_campo_liviano('motores')->'estaciones') e), 'd: estaciones con es_prueba (la propia es real)');
rollback;
