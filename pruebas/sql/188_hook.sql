-- 188 · prueba por el CAMINO REAL (fn_fert_sincronizar → _fert_procesar → gancho). Con rollback, solo desarrollo, datos DEMO («DEMO Tanque C»).
-- El administrador hace la operación (el gancho no alerta por él) y luego se llama _mot_verificar_cuadre_op como una persona NO exenta.
begin;
create temp table tt as select t.id as tanque, t.estacion_id as est, t.motor_equipo_id as eq from mot_tanques t where t.id = '81d0a8ef-ee65-40a2-8a94-677180c533ca';
create temp table adm as select pr.perfil_id as id from seguridad.perfiles_roles pr join roles r on r.id = pr.rol_id where r.codigo = 'ADMIN' limit 1;
create temp table quien as
  select p.id from perfiles p
   where p.activo
     and not exists (select 1 from seguridad.perfiles_roles pr join roles r on r.id = pr.rol_id where pr.perfil_id = p.id and (r.acceso_total or r.codigo = 'ADMIN'))
     and not exists (select 1 from permisos pm where pm.recurso = 'motores' and pm.accion = 'motor_sin_alerta_cuadre' and pm.permitido
                      and (pm.rol_id = p.rol_id or pm.rol_id in (select pr.rol_id from seguridad.perfiles_roles pr where pr.perfil_id = p.id)))
     and coalesce(p.rol_id, 0) not in (select id from roles where acceso_total or codigo = 'ADMIN')
   limit 1;
update estaciones_riego set prueba_de = null where id = (select est from tt);
update mot_motores set prueba_de = null where prueba_de is not null and equipo_id in (select equipo_id from mot_registros where tanque_id = (select tanque from tt));
select set_config('request.jwt.claim.sub', (select id::text from adm), true);
select set_config('fert.corregir', (select est::text from tt), true);
select public._mot_realinear_tanque((select tanque from tt));
delete from alertas where clave = 'cuadre|' || (select tanque from tt);
create temp table ult as select r.id, r.fecha, r.equipo_id, r.horo_ini, r.horo_fin, r.visor_ini, r.visor_fin
  from mot_registros r where r.tanque_id = (select tanque from tt) and r.anulado_at is null order by r.fecha desc, r.fecha_hora desc limit 1;
create temp table motor0 as select fecha_ultimo, horo_ultimo, visor_ultimo, horas_desde_mant from mot_motores where equipo_id = (select equipo_id from ult);

-- (b) (se corre primero: una recepción del mismo día guardada ANTES de corregir el registro se asumiría ya incluida en su visor) corregir un registro con el MISMO contenido: sin alerta, sin FUERA_DE_ORDEN, el motor no cambia
select set_config('request.jwt.claim.sub', (select id::text from adm), true);
create temp table o2 as select gen_random_uuid() as id;
create temp table d2 as select jsonb_build_object('equipo_id', (select equipo_id from ult), 'estacion_id', (select est from tt), 'tanque_id', (select tanque from tt),
  'fecha', (select fecha from ult)::text, 'fecha_hora', now()::text, 'horo_ini', (select horo_ini from ult), 'horo_fin', (select horo_fin from ult),
  'visor_ini', (select visor_ini from ult), 'visor_fin', (select visor_fin from ult), 'horo_cambiado', false, 'visor_cambiado', false, 'comentario', '', 'rpm', 1600,
  'corrige_id', (select id from ult), 'motivo', 'Corrección: se escribió mal el rpm del día') as d;
create temp table r2 as select x->>'estado' as estado, x->>'mensaje' as mensaje from (select fn_fert_sincronizar(jsonb_build_array(jsonb_build_object('id', (select id from o2), 'tipo', 'motor_registro_diario', 'creado_en', now(), 'enviado_en', now(), 'inmediato', true,
  'ubicacion', jsonb_build_object('lat', 13.3, 'lon', -87.2), 'datos', (select d from d2))))->0 as x) q;
select set_config('request.jwt.claim.sub', (select id::text from quien), true);
select public._mot_verificar_cuadre_op((select id from o2), (select d from d2));
select case when (select estado from r2) like 'ACEPTADO%' then 'OK b1: la corrección se aceptó' else 'FALLA b1: ' || (select estado || ' ' || coalesce(mensaje, '') from r2) end;
select case when (select count(*) from alertas where clave = 'cuadre|' || (select tanque from tt)) = 0 then 'OK b2: corregir con el mismo contenido no alerta' else 'FALLA b2: alertó' end;
select case when not coalesce((select observaciones from fert_operaciones where id = (select id from o2)) @> array['FUERA_DE_ORDEN'], false) then 'OK b3: sin FUERA_DE_ORDEN' else 'FALLA b3: FUERA_DE_ORDEN' end;
select case when exists (select 1 from mot_motores m, motor0 z where m.equipo_id = (select equipo_id from ult) and m.fecha_ultimo is not distinct from z.fecha_ultimo
                          and m.horo_ultimo is not distinct from z.horo_ultimo and m.horas_desde_mant = z.horas_desde_mant)
            then 'OK b4: el motor no cambió (fecha, horómetro y horas)' else 'FALLA b4: ' || (select row(m.fecha_ultimo, m.horo_ultimo, m.horas_desde_mant)::text || ' vs ' || (select row(z.fecha_ultimo, z.horo_ultimo, z.horas_desde_mant)::text from motor0 z) from mot_motores m where m.equipo_id = (select equipo_id from ult)) end;
select case when coalesce((select observaciones from fert_operaciones where id = (select id from o2)) @> array['CORREGIDO'], false) then 'OK b5: marca CORREGIDO (hecha por no admin)' else 'NOTA b5: sin CORREGIDO (la hizo el administrador: es silenciosa por diseño)' end;

-- (a) recepción normal de hoy sobre un tanque cuadrado → no hay alerta
select set_config('request.jwt.claim.sub', (select id::text from adm), true);
create temp table o1 as select gen_random_uuid() as id;
create temp table d1 as select jsonb_build_object('tanque_id', (select tanque from tt), 'estacion_id', (select est from tt), 'galones', 20, 'fecha_hora', (now() + interval '1 day')::text) as d;   -- día posterior al último registro (dentro de una transacción todos los now() son iguales: el «mismo día» no se puede distinguir)
create temp table r1 as select fn_fert_sincronizar(jsonb_build_array(jsonb_build_object('id', (select id from o1), 'tipo', 'diesel_recibir', 'creado_en', now(), 'enviado_en', now(), 'inmediato', true,
  'ubicacion', jsonb_build_object('lat', 13.3, 'lon', -87.2), 'datos', (select d from d1))))->0->>'estado' as estado;
select (select estado from r1) as estado_a;
select set_config('request.jwt.claim.sub', (select id::text from quien), true);
select public._mot_verificar_cuadre_op((select id from o1), (select d from d1));
select case when (select estado from r1) like 'ACEPTADO%' and (select count(*) from alertas where clave = 'cuadre|' || (select tanque from tt)) = 0
            then 'OK a: recepción normal, sin alerta' else 'FALLA a: ' || (select estado from r1) end;

-- (c) caso Espino: recepción con fecha ANTERIOR al último registro → el sistema alinea y la persona NO exenta dispara la alerta
select set_config('request.jwt.claim.sub', (select id::text from adm), true);
create temp table o3 as select gen_random_uuid() as id;
create temp table d3 as select jsonb_build_object('tanque_id', (select tanque from tt), 'estacion_id', (select est from tt), 'galones', 100,
  'fecha_hora', ((select fecha from ult) - 1)::text || ' 14:20:00-06') as d;
create temp table r3 as select fn_fert_sincronizar(jsonb_build_array(jsonb_build_object('id', (select id from o3), 'tipo', 'diesel_recibir', 'creado_en', now(), 'enviado_en', now(), 'inmediato', true,
  'ubicacion', jsonb_build_object('lat', 13.3, 'lon', -87.2), 'datos', (select d from d3))))->0->>'estado' as estado;
select set_config('request.jwt.claim.sub', (select id::text from quien), true);
select public._mot_verificar_cuadre_op((select id from o3), (select d from d3));
select case when (select count(*) from alertas where clave = 'cuadre|' || (select tanque from tt) and estado = 'abierta' and tipo = 'descuadre_combustible') = 1
             and (select cuerpo from alertas where clave = 'cuadre|' || (select tanque from tt)) like '+100.00%'
            then 'OK c: la recepción atrasada dispara la alerta (+100)' else 'FALLA c: ' || coalesce((select cuerpo from alertas where clave = 'cuadre|' || (select tanque from tt)), 'sin alerta') end;
rollback;
