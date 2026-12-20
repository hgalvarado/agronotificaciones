-- 235 · prueba (rollback, solo desarrollo, fixture PROPIO): equipo de apoyo de la estación. Uso: psql -X -At -q -f pruebas/sql/235_equipo_apoyo.sql → líneas «OK»/«FALLA».
-- Estación A: titular noex; asignados noex, sup, solo, exento; adm (administrador) NO está asignado.
begin;
\ir _fixture_motores.sql
create or replace function pg_temp.intenta(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create temp table k235 as select (select est from fx) as est;

-- 1) quien no es titular ni apoyo no puede registrar (envío inmediato)
select pg_temp.fx_como('solo');
select pg_temp.fx_ok(pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 10))->>'estado' like 'RECHAZADO%', '1: sin ser titular ni apoyo se rechaza');
-- 2) solo quien arma equipos puede sumar: un asignado cualquiera no
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_apoyo_agregar(%L, %L)', (select est from k235), (select exento from fx))) like '%Solo el titular%', '2: un asignado sin permiso no suma apoyo');
-- 3) el titular suma a un asignado
select pg_temp.fx_como('noex');
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_apoyo_agregar(%L, %L)', (select est from k235), (select solo from fx))) = 'ok', '3: el titular suma apoyo');
-- 3b) quien no puede registrar (rol sin «Aplicar»/«Registrar») no entra al equipo aunque esté asignado: se prueba con una persona de otro rol
create temp table x3b as select p.id from public.perfiles p where p.activo and not public._fert_perfil_puede(p.id, 'aplicar') and p.id <> (select noex from fx) limit 1;
insert into public.perfiles_estaciones (perfil_id, estacion_id) select id, (select est from k235) from x3b on conflict do nothing;
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_apoyo_agregar(%L, %L)', (select est from k235), (select id from x3b))) like '%no puede registrar%', '3b: sin permiso de registrar no entra al equipo');
select pg_temp.fx_ok(public._fert_perfil_puede((select solo from fx), 'aplicar') and public._fert_perfil_puede((select noex from fx), 'aplicar'), '3c: Motores-solo y Motores+Fertirriego sí pueden');
-- 4) quien no está asignado a la estación no entra al equipo
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_apoyo_agregar(%L, %L)', (select est from k235), (select adm from fx))) like '%no está asignada%', '4: no asignado no entra');
-- 5) el titular no se suma a sí mismo
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_apoyo_agregar(%L, %L)', (select est from k235), (select noex from fx))) like '%ya es la titular%', '5: el titular no se suma');
-- 6) el apoyo registra y NO queda marcado fuera de custodia
select pg_temp.fx_como('solo');
create temp table r6 as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 10)) as r;
select pg_temp.fx_ok((select r->>'estado' from r6) like 'ACEPTADO%' and not coalesce((select r->'observaciones' from r6) ? 'FUERA_DE_CUSTODIA', false), '6: el apoyo registra sin FUERA_DE_CUSTODIA', (select r::text from r6));
-- 7) el estado liviano (Motores/Inyección) trae al apoyo y el titular puede armar el equipo
select pg_temp.fx_como('noex');
select pg_temp.fx_ok((select jsonb_array_length(e->'apoyos') = 1 from jsonb_array_elements(public.fn_fert_estado_campo_liviano('motores')->'estaciones') e where e->>'id' = (select est::text from k235))
                     and public._fert_puede_armar_equipo((select est from k235)), '7: el estado trae apoyos y el titular arma el equipo');
-- 8) la entrega de la estación es solo del titular: el apoyo no puede entregarla
select pg_temp.fx_como('solo');
select pg_temp.fx_ok(pg_temp.fx_enviar('relevo_entregar', jsonb_build_object('estacion_id', (select est from k235), 'codigo', '123456', 'turnos', '[]'::jsonb, 'saldos', '[]'::jsonb))->>'estado' like 'RECHAZADO%', '8: el apoyo no entrega la estación');
-- 9) el titular quita al apoyo: ya no registra
select pg_temp.fx_como('noex');
select public.fn_fert_apoyo_quitar((select est from k235), (select solo from fx));
select pg_temp.fx_como('solo');
select pg_temp.fx_ok(pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 5))->>'estado' like 'RECHAZADO%'
                     and exists (select 1 from fert_apoyos where perfil_id = (select solo from fx) and fin_motivo = 'QUITADO'), '9: quitado no registra y queda QUITADO');
-- 10) al cambiar el titular el equipo termina solo (RELEVO)
select pg_temp.fx_como('noex');
select public.fn_fert_apoyo_agregar((select est from k235), (select solo from fx));
select pg_temp.fx_como('adm');
select public.fn_fert_asignar_custodia((select est from k235), (select exento from fx), 'Prueba de equipo');
select pg_temp.fx_ok((select count(*) from fert_apoyos where estacion_id = (select est from k235) and hasta is null) = 0
                     and exists (select 1 from fert_apoyos where perfil_id = (select solo from fx) and fin_motivo = 'RELEVO'), '10: al cambiar el titular el equipo termina');
-- 11) el nuevo titular (exento) arma su equipo y el apoyo puede «Salir»
select pg_temp.fx_como('exento');
select public.fn_fert_apoyo_agregar((select est from k235), (select solo from fx));
select pg_temp.fx_como('solo');
create temp table q11 as select public.fn_fert_apoyo_quitar((select est from k235), (select solo from fx)) as ok;
select pg_temp.fx_ok((select ok from q11) and exists (select 1 from fert_apoyos where perfil_id = (select solo from fx) and fin_motivo = 'SALIO'), '11: el apoyo puede salir del equipo');
-- 12) quien no tiene el permiso ni es titular no puede quitar a otro
select pg_temp.fx_como('exento');
select public.fn_fert_apoyo_agregar((select est from k235), (select solo from fx));
select pg_temp.fx_como('noex');
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_apoyo_quitar(%L, %L)', (select est from k235), (select solo from fx))) like '%Solo el titular%', '12: sin permiso no quita a otro');
-- 13) con la estación EN ENTREGA el apoyo tampoco registra
select pg_temp.fx_como('adm');
update fert_custodia set estado = 'EN_ENTREGA' where estacion_id = (select est from k235);
select pg_temp.fx_como('solo');
select pg_temp.fx_ok(pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 5))->>'estado' like 'RECHAZADO%', '13: en entrega el apoyo no registra');
rollback;
