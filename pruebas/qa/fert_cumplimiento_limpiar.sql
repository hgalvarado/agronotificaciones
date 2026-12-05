select set_config('fert.libro_permitir', 'on', true);
delete from public.fert_movimientos where estacion_id in (select id from public.estaciones_riego where codigo = 'ZZ197');
-- Borra todo lo de fert_cumplimiento_fixture.sql (por códigos exactos ZZ197).
delete from public.alertas where clave like 'aplpend|%' and estacion_id in (select id from public.estaciones_riego where codigo = 'ZZ197');
delete from public.fert_aplicaciones_detalle where aplicacion_id in (select id from public.fert_aplicaciones where estacion_id in (select id from public.estaciones_riego where codigo = 'ZZ197'));
delete from public.fert_aplicaciones where estacion_id in (select id from public.estaciones_riego where codigo = 'ZZ197');
delete from public.fert_operaciones where estacion_id in (select id from public.estaciones_riego where codigo = 'ZZ197') and tipo = 'aplicacion';
delete from public.turnos_ciclo where agl_id = 'ZZ197-TC';
delete from public.turnos where codigo = 'ZZ197-T1';
delete from public.perfiles_estaciones where estacion_id in (select id from public.estaciones_riego where codigo = 'ZZ197');
delete from public.estaciones_riego where codigo = 'ZZ197';
select (select count(*) from public.estaciones_riego where codigo = 'ZZ197') as estaciones_restantes, (select count(*) from public.alertas where clave like 'aplpend|%' and titulo like '%ZZ197%') as alertas_restantes;
