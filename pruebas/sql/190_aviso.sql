-- 190 · prueba (rollback, solo desarrollo, datos DEMO): CUADRE_AJUSTADO solo para quien NO es exento.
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

select set_config('request.jwt.claim.sub', (select id::text from adm), true);
create temp table o3 as select gen_random_uuid() as id;
create temp table d3 as select jsonb_build_object('tanque_id', (select tanque from tt), 'estacion_id', (select est from tt), 'galones', 100,
  'fecha_hora', ((select fecha from ult) - 1)::text || ' 14:20:00-06') as d;
create temp table r3 as select fn_fert_sincronizar(jsonb_build_array(jsonb_build_object('id', (select id from o3), 'tipo', 'diesel_recibir', 'creado_en', now(), 'enviado_en', now(), 'inmediato', true,
  'ubicacion', jsonb_build_object('lat', 13.3, 'lon', -87.2), 'datos', (select d from d3))))->0->>'estado' as estado;
create temp table obs_adm as select public._mot_obs_cuadre_ajustado((select id from o3), (select d from d3)) as o;
select set_config('request.jwt.claim.sub', (select id::text from quien), true);
create temp table obs_no as select public._mot_obs_cuadre_ajustado((select id from o3), (select d from d3)) as o;
select case when cardinality((select o from obs_adm)) = 0 then 'OK 1: el administrador no recibe aviso' else 'FALLA 1: ' || (select o::text from obs_adm) end;
select case when cardinality((select o from obs_no)) = 0 then 'FALLA 2: sin aviso (' || (select count(*) from mot_movimientos where operacion_id = (select id from o3) and tipo='AJUSTE_VISOR')::text || ' ajustes)'
            when (select o[1] from obs_no) like 'CUADRE_AJUSTADO|%|-100.00' then 'OK 2: ' || (select o[1] from obs_no) else 'FALLA 2: ' || (select o::text from obs_no) end;
select case when (select estado from r3) like 'ACEPTADO%' and exists (select 1 from fert_operaciones where id = (select id from o3) and 'CUADRE_AJUSTADO' is not null) then 'OK 3: la operacion se acepto' else 'FALLA 3: ' || (select estado from r3) end;
rollback;
