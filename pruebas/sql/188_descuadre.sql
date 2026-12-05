-- 188 · prueba (con rollback, solo desarrollo): alerta descuadre_combustible + «Alinear con el visor».
-- NOTA: depende de datos DEMO de desarrollo («DEMO Tanque C», con registros). Uso: run.sh pruebas/sql/188_descuadre.sql -At  → todas las líneas «OK».
begin;
create temp table tt as select t.id as tanque, t.estacion_id as est from mot_tanques t where t.id = '81d0a8ef-ee65-40a2-8a94-677180c533ca';
create temp table pd as select prueba_de from estaciones_riego where id = (select est from tt);
-- persona NO exenta: ni administrador ni «motor_sin_alerta_cuadre»
create temp table quien as
  select p.id from perfiles p
   where p.activo
     and not exists (select 1 from seguridad.perfiles_roles pr join roles r on r.id = pr.rol_id where pr.perfil_id = p.id and (r.acceso_total or r.codigo = 'ADMIN'))
     and not exists (select 1 from permisos pm where pm.recurso = 'motores' and pm.accion = 'motor_sin_alerta_cuadre' and pm.permitido
                      and (pm.rol_id = p.rol_id or pm.rol_id in (select pr.rol_id from seguridad.perfiles_roles pr where pr.perfil_id = p.id)))
     and coalesce(p.rol_id, 0) not in (select id from roles where acceso_total or codigo = 'ADMIN')
   limit 1;
create temp table adm as select pr.perfil_id as id from seguridad.perfiles_roles pr join roles r on r.id = pr.rol_id where r.codigo = 'ADMIN' limit 1;
-- la estación DEMO pasa a «real» dentro de la transacción (se deshace con el rollback)
update estaciones_riego set prueba_de = null where id = (select est from tt);
select set_config('request.jwt.claim.sub', (select id::text from quien), true);
select case when not public.fn_es_admin() and not public.fn_tiene_permiso('motores', 'motor_sin_alerta_cuadre') then 'OK: la persona de prueba no es exenta'
            else 'FALLA: la persona de prueba es exenta' end;
-- punto de partida: el tanque cuadra
select public._mot_realinear_tanque((select tanque from tt));
create temp table mat as select material_id from mot_tanques where id = (select tanque from tt);
-- 1) diferencia ≠ 0 SIN alinear (+5): crea 1 alerta
create temp table op1 as select gen_random_uuid() as id;
insert into fert_operaciones (id, tipo, estacion_id, perfil_id, resultado, inmediato) select id, 'diesel_recibir', (select est from tt), (select auth.uid()), 'ACEPTADO', true from op1;
select public._mot_mover((select id from op1), (select tanque from tt), (select material_id from mat), 'AJUSTE_VISOR', 5, now(), 'motor_realineo', null);
-- el suministro de hoy cuenta como posterior; para forzar una diferencia real se mueve en el pasado (queda «incluido en el visor»)
select public._mot_verificar_cuadre((select tanque from tt), gen_random_uuid()) as dif1;
select case when (select count(*) from alertas where clave = 'cuadre|' || (select tanque from tt) and tipo = 'descuadre_combustible' and estado = 'abierta') = 1
            then 'OK 1: una alerta abierta' else 'FALLA 1: no hay una alerta (diferencia ' || (select diferencia from public._mot_cuadre_tanque((select tanque from tt))) || ')' end;
-- 2) mismo tanque, mismo valor: no duplica
create temp table op2 as select gen_random_uuid() as id;
insert into fert_operaciones (id, tipo, estacion_id, perfil_id, resultado, inmediato) select id, 'diesel_recibir', (select est from tt), (select auth.uid()), 'ACEPTADO', true from op2;
select public._mot_verificar_cuadre((select tanque from tt), gen_random_uuid());
select case when (select count(*) from alertas where clave = 'cuadre|' || (select tanque from tt)) = 1 then 'OK 2: no duplica' else 'FALLA 2: hay varias' end;
-- 3) cambia el valor: se reabre/re-notifica (reenviar = true, reaperturas +1, diferencia nueva en el destino)
update alertas set notificada_at = now(), reenviar = false where clave = 'cuadre|' || (select tanque from tt);
select public._mot_mover((select id from op2), (select tanque from tt), (select material_id from mat), 'AJUSTE_VISOR', 3, now(), 'motor_realineo', null);
select public._mot_verificar_cuadre((select tanque from tt), gen_random_uuid());
select case when (select reenviar and notificada_at is null and reaperturas >= 1 from alertas where clave = 'cuadre|' || (select tanque from tt))
            then 'OK 3: re-notifica al cambiar el valor' else 'FALLA 3' end;
select set_config('fert.corregir', (select est::text from tt), true);   -- (en desarrollo el administrador puede estar en modo pruebas)
-- 6) alinear deja diferencia 0, atiende la alerta y asienta AJUSTE_VISOR (como administrador)
select set_config('request.jwt.claim.sub', (select id::text from adm), true);
create temp table antes as select (select diferencia from public._mot_cuadre_tanque((select tanque from tt))) as dif;
select public.fn_mot_alinear_tanque((select tanque from tt)) as ajuste;
select case when (select diferencia from public._mot_cuadre_tanque((select tanque from tt))) = 0 and (select dif from antes) <> 0
            then 'OK 6a: alinear deja la diferencia en 0' else 'FALLA 6a' end;
select case when (select estado from alertas where clave = 'cuadre|' || (select tanque from tt)) = 'atendida' then 'OK 6b: alerta atendida' else 'FALLA 6b' end;
-- 4) cuadra y nadie alineó: resuelve sola (la alerta se reabre a mano para probarlo)
update alertas set estado = 'abierta', atendida_at = null where clave = 'cuadre|' || (select tanque from tt);
select set_config('request.jwt.claim.sub', (select id::text from quien), true);
create temp table op4 as select gen_random_uuid() as id;
insert into fert_operaciones (id, tipo, estacion_id, perfil_id, resultado, inmediato) select id, 'diesel_recibir', (select est from tt), (select auth.uid()), 'ACEPTADO', true from op4;
select public._mot_verificar_cuadre((select tanque from tt), (select id from op4));
select case when (select estado from alertas where clave = 'cuadre|' || (select tanque from tt)) = 'resuelta' then 'OK 4: cuadra → se resuelve' else 'FALLA 4' end;
-- 5a) exento (administrador) no crea
delete from alertas where clave = 'cuadre|' || (select tanque from tt);
select set_config('request.jwt.claim.sub', (select id::text from adm), true);
create temp table op5 as select gen_random_uuid() as id;
insert into fert_operaciones (id, tipo, estacion_id, perfil_id, resultado, inmediato) select id, 'diesel_recibir', (select est from tt), (select auth.uid()), 'ACEPTADO', true from op5;
select public._mot_mover((select id from op5), (select tanque from tt), (select material_id from mat), 'AJUSTE_VISOR', 4, now(), 'motor_realineo', null);
select public._mot_verificar_cuadre((select tanque from tt), gen_random_uuid());
select case when (select count(*) from alertas where clave = 'cuadre|' || (select tanque from tt)) = 0 then 'OK 5a: el administrador no crea alerta' else 'FALLA 5a' end;
-- 5b) estación de PRÁCTICA no crea (no exento, pero prueba_de puesto)
select set_config('request.jwt.claim.sub', (select id::text from quien), true);
update estaciones_riego set prueba_de = (select prueba_de from pd) where id = (select est from tt);
select public._mot_verificar_cuadre((select tanque from tt), gen_random_uuid());
select case when (select count(*) from alertas where clave = 'cuadre|' || (select tanque from tt)) = 0 then 'OK 5b: estación de práctica no alerta' else 'FALLA 5b' end;
rollback;
