-- 236 · prueba (rollback, solo desarrollo, fixture PROPIO): una reparación/falla NO reinicia el contador; el mantenimiento programado sí.
begin;
\ir _fixture_motores.sql
create temp table h as select horas_desde_mant as antes from mot_motores where equipo_id = (select eq from fx);
-- 1) quien REGISTRA (noex) reporta una reparación: se acepta y el contador no se mueve
select pg_temp.fx_como('noex');
create temp table r1 as select pg_temp.fx_enviar('motor_mantenimiento', jsonb_build_object('equipo_id', (select eq from fx), 'estacion_id', (select est from fx),
    'fecha_hora', (now() - interval '2 minutes')::text, 'tipo', 'CORRECTIVO', 'nota', 'Cambié la banda')) as r;
select pg_temp.fx_ok((select r->>'estado' like 'ACEPTADO%' from r1), '1: quien registra puede reportar una reparación', (select r::text from r1));
select pg_temp.fx_ok((select horas_desde_mant = (select antes from h) from mot_motores where equipo_id = (select eq from fx)), '2: la reparación NO reinicia el contador');
-- 3) la reparación pide decir qué se hizo
select pg_temp.fx_ok(pg_temp.fx_enviar('motor_mantenimiento', jsonb_build_object('equipo_id', (select eq from fx), 'estacion_id', (select est from fx),
    'fecha_hora', (now() - interval '1 minutes')::text, 'tipo', 'CORRECTIVO'))->>'estado' like 'RECHAZADO%', '3: una reparación sin nota se rechaza');
-- 4) quien no tiene «Registrar mantenimiento» no puede hacer el programado
select pg_temp.fx_ok(pg_temp.fx_enviar('motor_mantenimiento', jsonb_build_object('equipo_id', (select eq from fx), 'estacion_id', (select est from fx),
    'fecha_hora', (now() - interval '1 minutes')::text, 'tipo', 'PREVENTIVO', 'nota', 'Aceite'))->>'estado' like 'RECHAZADO%'
    or public.fn_tiene_permiso('motores', 'motor_mantenimiento'), '4: el programado pide su permiso (o ya lo tiene el rol)');
-- 5) el administrador hace el programado: reinicia
select pg_temp.fx_como('adm');
create temp table r5 as select pg_temp.fx_enviar('motor_mantenimiento', jsonb_build_object('equipo_id', (select eq from fx), 'estacion_id', (select est from fx),
    'fecha_hora', (now() - interval '30 seconds')::text, 'tipo', 'PREVENTIVO', 'nota', 'Cambio de aceite')) as r;
select pg_temp.fx_ok((select r->>'estado' like 'ACEPTADO%' from r5) and (select horas_desde_mant = 0 from mot_motores where equipo_id = (select eq from fx)), '5: el programado reinicia el contador', (select r::text from r5));
-- 6) una reparación posterior no lo vuelve a tocar y «último mantenimiento» sigue siendo el programado
select pg_temp.fx_como('noex');
select pg_temp.fx_enviar('motor_mantenimiento', jsonb_build_object('equipo_id', (select eq from fx), 'estacion_id', (select est from fx),
    'fecha_hora', now()::text, 'tipo', 'CORRECTIVO', 'nota', 'Fuga de aceite'))->>'estado';
select pg_temp.fx_ok((select horas_desde_mant = 0 and ultimo_mant_at < now() - interval '10 seconds' from mot_motores where equipo_id = (select eq from fx)), '6: otra reparación no mueve el contador ni el último mantenimiento');
-- 7) «¿Quién lo hizo?» queda anotado al final de la nota
select pg_temp.fx_enviar('motor_mantenimiento', jsonb_build_object('equipo_id', (select eq from fx), 'estacion_id', (select est from fx),
    'fecha_hora', now()::text, 'tipo', 'CORRECTIVO', 'nota', 'Cambió la banda', 'hecho_por', 'Taller Mecánico Pérez'))->>'estado';
select pg_temp.fx_ok(exists (select 1 from mot_mantenimientos where equipo_id = (select eq from fx) and nota = 'Cambió la banda · Lo hizo: Taller Mecánico Pérez'), '7: quien lo hizo queda en la nota');
rollback;
