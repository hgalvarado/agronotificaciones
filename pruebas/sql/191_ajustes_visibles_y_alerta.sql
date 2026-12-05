-- NOTA: depende de datos DEMO de desarrollo (puede quedar obsoleta si esos datos cambian).
-- 191 · prueba (rollback, solo desarrollo): (a) los AJUSTE_VISOR salen en `ajustes` del estado de Motores (manual con nombre, automático = Sistema,
-- anulado no sale); (b) `_mot_num_txt`; (c) el cuerpo de la alerta de descuadre en palabras simples. Usa el «DEMO Tanque C». Esperado: todo «OK».
begin;
select set_config('request.jwt.claim.sub', (select pr.perfil_id::text from seguridad.perfiles_roles pr join roles r on r.id = pr.rol_id where r.acceso_total limit 1), true);
create temp table t as select '81d0a8ef-ee65-40a2-8a94-677180c533ca'::uuid as tanque, '89b5b681-39f6-4b33-84fd-edfd49a90eb2'::uuid as est,
  (select c.material_diesel_id from mot_bajada_config c where c.id) as mat;
create temp table ops as select public._mot_op_realineo('Alinear con el visor') as manual, public._mot_op_realineo('Realineo del tanque con el visor') as auto_;
select public._mot_mover((select manual from ops), (select tanque from t), (select mat from t), 'AJUSTE_VISOR', -5, now(), 'motor_realineo', null);
select public._mot_mover((select auto_ from ops), (select tanque from t), (select mat from t), 'AJUSTE_VISOR', 2.5, now(), 'motor_realineo', null);
-- (a)
create temp table aj as select jsonb_array_elements(public.fn_mot_estado_campo()->'ajustes') as j;
select case when (select count(*) from aj where j->>'tanque_id' = (select tanque::text from t) and j->>'origen' = 'MANUAL' and (j->>'cantidad')::numeric = -5 and j ? 'quien') = 1
            then 'OK: ajuste manual con quién' else 'FALLA: ajuste manual' end;
select case when (select count(*) from aj where j->>'origen' = 'AUTO' and (j->>'cantidad')::numeric = 2.5 and not (j ? 'quien')) = 1
            then 'OK: ajuste automático = Sistema (sin quién)' else 'FALLA: ajuste automático' end;
-- (b)
select case when public._mot_num_txt(3) = '3' and public._mot_num_txt(3.5) = '3.5' and public._mot_num_txt(3.25) = '3.25' and public._mot_num_txt(0) = '0'
            then 'OK: números sin .00' else 'FALLA: _mot_num_txt ' || public._mot_num_txt(3) || '/' || public._mot_num_txt(3.5) end;
-- (c) estación real (no práctica) y alguien SIN permiso de exención
update estaciones_riego set prueba_de = null where id = (select est from t);
select set_config('request.jwt.claim.sub', (select p.id::text from perfiles p where p.activo and not exists (select 1 from seguridad.perfiles_roles pr join roles r on r.id = pr.rol_id where pr.perfil_id = p.id and r.acceso_total) limit 1), true);
select public._mot_mover((select auto_ from ops), (select tanque from t), (select mat from t), 'CONSUMO_MOTOR', -7, now(), 'motor_registro', null);
select public._mot_verificar_cuadre((select tanque from t), (select manual from ops));
select case when (select cuerpo from alertas where clave = 'cuadre|' || (select tanque::text from t)) ~ 'no cuadra con el visor'
              and (select cuerpo from alertas where clave = 'cuadre|' || (select tanque::text from t)) !~ '\.00'
            then 'OK: cuerpo claro: ' || (select cuerpo from alertas where clave = 'cuadre|' || (select tanque::text from t))
            else 'FALLA cuerpo: ' || coalesce((select cuerpo from alertas where clave = 'cuadre|' || (select tanque::text from t)), '(sin alerta)') end;
-- (d) anular exige 10 letras al no administrador
do $$
begin
    perform public._mot_op_anulacion(gen_random_uuid(), jsonb_build_object('motivo', '12345 ab', 'documento_tipo', 'motor_registro', 'documento_id', gen_random_uuid()), now(), true);
    raise notice 'FALLA: aceptó un motivo de 2 letras';
exception when others then
    if sqlerrm like '%mínimo 10 letras%' then raise notice 'OK: anular exige 10 letras'; else raise notice 'FALLA anular: %', sqlerrm; end if;
end $$;
-- (e) las estaciones traen es_prueba
select set_config('request.jwt.claim.sub', (select pr.perfil_id::text from seguridad.perfiles_roles pr join roles r on r.id = pr.rol_id where r.acceso_total limit 1), true);
select case when (select bool_and(e ? 'es_prueba') from jsonb_array_elements(public.fn_fert_estado_campo_liviano('motores')->'estaciones') e) then 'OK: estaciones con es_prueba' else 'FALLA: es_prueba' end;
rollback;
