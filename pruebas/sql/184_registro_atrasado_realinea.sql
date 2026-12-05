-- NOTA: depende de datos DEMO de desarrollo (puede quedar obsoleta si esos datos cambian).
-- 184 · prueba (rollback, solo desarrollo): un registro diario que pasa a ser el último del motor NO borra lo recibido después de su día.
-- Usa el «DEMO Tanque C» (registro 03-dic + recepciones del 04-dic). Esperado: «OK».
begin;
select set_config('request.jwt.claim.sub', (select pr.perfil_id::text from seguridad.perfiles_roles pr join roles r on r.id = pr.rol_id where r.acceso_total limit 1), true);
create temp table esp as select public._mot_saldo_actual('81d0a8ef-ee65-40a2-8a94-677180c533ca') as saldo;
update mot_registros set anulado_at = now() where id = '9b26155b-bc9c-4d5b-9501-32492edbd1da';
update mot_motores set fecha_ultimo = '2026-11-23' where equipo_id = 'd9c29ac8-9e7b-4ce6-be5f-098ee48317c7';
select (fn_fert_sincronizar(jsonb_build_array(jsonb_build_object(
  'id', gen_random_uuid(), 'tipo', 'motor_registro_diario', 'creado_en', now(), 'enviado_en', now(), 'inmediato', true,
  'ubicacion', jsonb_build_object('lat', 13.3, 'lon', -87.2),
  'datos', jsonb_build_object('equipo_id','d9c29ac8-9e7b-4ce6-be5f-098ee48317c7','estacion_id','89b5b681-39f6-4b33-84fd-edfd49a90eb2',
     'tanque_id','81d0a8ef-ee65-40a2-8a94-677180c533ca','fecha','2026-12-03','fecha_hora','2026-12-03T18:00:00Z','horo_ini',824,'horo_fin',826,
     'visor_ini',76.8,'visor_fin',72.8,'horo_cambiado',false,'visor_cambiado',false,'comentario','')))))->0->>'estado' as estado;
select case when abs(public._mot_saldo_actual('81d0a8ef-ee65-40a2-8a94-677180c533ca') - 180.8) < 0.005 then 'OK: el saldo sigue en 180.8'
            else 'FALLA: saldo ' || public._mot_saldo_actual('81d0a8ef-ee65-40a2-8a94-677180c533ca') || ' y debía ser 180.8' end;
rollback;
