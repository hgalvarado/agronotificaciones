-- 189 · prueba (con rollback, solo desarrollo): corregir registro diario en UNA operación (corrige_id) y motivo por letras.
-- NOTA: depende de datos DEMO («DEMO Tanque C»). Uso: run.sh pruebas/sql/189_menores.sql -At → líneas «OK».
begin;
select set_config('request.jwt.claim.sub', (select pr.perfil_id::text from seguridad.perfiles_roles pr join roles r on r.id = pr.rol_id where r.acceso_total limit 1), true);
create temp table tt as
  select r.id as reg, r.equipo_id, r.estacion_id, r.tanque_id, r.fecha, r.horo_ini, r.horo_fin, r.visor_ini, r.visor_fin
    from mot_registros r where r.tanque_id = '81d0a8ef-ee65-40a2-8a94-677180c533ca' and r.anulado_at is null
   order by r.fecha desc limit 1;
select set_config('fert.corregir', (select estacion_id::text from tt), true);
create temp table antes as select public._mot_saldo_actual((select tanque_id from tt)) as saldo, (select count(*) from mot_registros where tanque_id = (select tanque_id from tt) and fecha = (select fecha from tt) and anulado_at is null) as n;
-- 1) corregir en UNA operación (mismo contenido, otro rpm)
create temp table res as
select fn_fert_sincronizar(jsonb_build_array(jsonb_build_object(
  'id', gen_random_uuid(), 'tipo', 'motor_registro_diario', 'creado_en', now(), 'enviado_en', now(), 'inmediato', true,
  'ubicacion', jsonb_build_object('lat', 13.3, 'lon', -87.2),
  'datos', jsonb_build_object('equipo_id', (select equipo_id from tt), 'estacion_id', (select estacion_id from tt), 'tanque_id', (select tanque_id from tt),
     'fecha', (select fecha from tt)::text, 'fecha_hora', now()::text, 'horo_ini', (select horo_ini from tt), 'horo_fin', (select horo_fin from tt),
     'visor_ini', (select visor_ini from tt), 'visor_fin', (select visor_fin from tt), 'horo_cambiado', false, 'visor_cambiado', false,
     'comentario', '', 'rpm', 1700, 'corrige_id', (select reg from tt), 'motivo', 'Corrección: se escribió mal el rpm del día'))))->0 as r;
select (select r->>'estado' from res) as estado, (select r->>'mensaje' from res) as mensaje;
select case when (select anulado_at is not null from mot_registros where id = (select reg from tt)) then 'OK 1a: el viejo quedó anulado' else 'FALLA 1a' end;
select case when (select count(*) from mot_registros where tanque_id = (select tanque_id from tt) and fecha = (select fecha from tt) and anulado_at is null) = 1
            then 'OK 1b: un solo registro vigente ese día' else 'FALLA 1b' end;
select case when abs(public._mot_saldo_actual((select tanque_id from tt)) - (select saldo from antes)) < 0.005 then 'OK 1c: el saldo no cambió'
            else 'FALLA 1c: saldo ' || public._mot_saldo_actual((select tanque_id from tt)) || ' antes ' || (select saldo from antes) end;
-- 2) un administrador sin motivo: silencioso (sin error); un motivo de pura basura no cuenta letras
select case when public._letras('a b c.   1234 ñÁ') = 5 then 'OK 2: _letras cuenta letras (incl. ñ y acentos)' else 'FALLA 2: ' || public._letras('a b c.   1234 ñÁ') end;
-- 3) motivo: ya no duplica «Corrección:» (la función de recepción lo evita)
select case when position('189:motivo' in pg_get_functiondef('public._mot_op_diesel_recibir(uuid, jsonb, timestamp with time zone, boolean, uuid)'::regprocedure)) > 0 then 'OK 3: motivo sin duplicar (parche presente)' else 'FALLA 3' end;
-- 4) el estado trae recibido_en
select case when (select (public.fn_mot_estado_campo(null)->'registros'->0) ? 'recibido_en') then 'OK 4a: registros con recibido_en' else 'FALLA 4a' end;
select case when (select coalesce(bool_or(e ? 'recibido_en'), true) from jsonb_array_elements(public.fn_mot_estado_campo(null)->'recepciones') e) then 'OK 4b: recepciones con recibido_en' else 'FALLA 4b' end;
rollback;
