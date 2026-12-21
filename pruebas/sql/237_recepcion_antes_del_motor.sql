-- 237: una recepción hecha ANTES de asignar el motor queda del primer motor que se asigne a ese tanque. Todo con rollback.
begin;
do $$
declare r record; v_cust uuid; v_equipo uuid; v_motor uuid;
begin
    select rr.id, rr.tanque_id, rr.fecha_hora into r from public.mot_recepciones rr
     where rr.tanque_id is not null and exists (select 1 from public.mot_custodias c where c.tanque_id = rr.tanque_id and c.ubicacion = 'ESTACION') limit 1;
    if r.id is null then raise notice 'SIN DATOS: no hay recepciones con custodia'; return; end if;
    select id, equipo_id into v_cust, v_equipo from public.mot_custodias where tanque_id = r.tanque_id and ubicacion = 'ESTACION' order by desde, creado_en limit 1;
    -- el motor «llega» 3 horas DESPUÉS de la recepción (las demás custodias del tanque, más tarde aún)
    update public.mot_custodias set desde = r.fecha_hora + interval '3 hours' where tanque_id = r.tanque_id and ubicacion = 'ESTACION' and desde < r.fecha_hora + interval '3 hours' and id = v_cust;
    perform public._mot_doc_motor_tanque(r.tanque_id);
    select motor_equipo_id into v_motor from public.mot_doc_motor where documento_id = r.id;
    if v_motor is not distinct from v_equipo and v_motor is not null then raise notice 'OK recepción previa atribuida al primer motor';
    else raise notice 'FALLA: motor=% esperado=%', v_motor, v_equipo; end if;
end $$;
rollback;
