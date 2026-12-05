-- 180 · prueba (con rollback, solo desarrollo): una recepción con fecha ANTERIOR al último registro deja el tanque = visor + posteriores.
-- Uso: psql <desarrollo> -At -v ON_ERROR_STOP=1 -f pruebas/sql/180_realinear_recepcion.sql   (esperado: «OK» al final)
begin;
select set_config('request.jwt.claim.sub', (select pr.perfil_id::text from seguridad.perfiles_roles pr join roles r on r.id = pr.rol_id where r.acceso_total limit 1), true);
select set_config('fert.corregir','cdc7f282-c3ba-4a7d-8da7-5d7b6381eabe', true);
create temp table tt as
  select t.id as tanque, r.fecha
    from mot_tanques t
    join lateral (select x.fecha from mot_registros x left join fert_operaciones o on o.id = x.id
                   where x.tanque_id = t.id and x.anulado_at is null and not coalesce('REGISTRO_HISTORICO' = any(o.observaciones), false)
                   order by x.fecha desc, x.fecha_hora desc limit 1) r on true
   where t.activo and t.estacion_id = 'cdc7f282-c3ba-4a7d-8da7-5d7b6381eabe' limit 1;
-- punto de partida limpio: que el tanque ya cuadre con el visor
select public._mot_realinear_tanque((select tanque from tt));
create temp table antes as select public._mot_saldo_actual((select tanque from tt)) as saldo;
-- recepción de 100 gal con fecha un día ANTES del último registro
create temp table op as select gen_random_uuid() as id;
insert into fert_operaciones (id, tipo, estacion_id, perfil_id, resultado, inmediato)
  select id, 'diesel_recibir', 'cdc7f282-c3ba-4a7d-8da7-5d7b6381eabe', (select auth.uid()), 'ACEPTADO', true from op;
select public._mot_op_diesel_recibir((select id from op),
  jsonb_build_object('tanque_id', (select tanque from tt), 'galones', 100, 'fecha_hora', ((select fecha from tt) - 1)::text || ' 14:20:00-06'),
  now(), true, null);
select case when abs(public._mot_saldo_actual((select tanque from tt)) - (select saldo from antes)) < 0.005
            then 'OK: el saldo sigue igual (la recepción atrasada ya estaba en el visor)'
            else 'FALLA: el saldo quedó en ' || public._mot_saldo_actual((select tanque from tt)) || ' y debía seguir en ' || (select saldo from antes) end;
rollback;
