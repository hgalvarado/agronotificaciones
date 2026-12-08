-- 218: las horas de una línea en SAP no las mueve el reparto. Todo en rollback.
begin;
set local client_min_messages = notice;
create or replace function pg_temp.como(p_uid uuid) returns void language sql as $$
    select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
           set_config('request.jwt.claim.sub', p_uid::text, true)
$$;
do $$
declare
    v_tec uuid; v_tk uuid := gen_random_uuid(); v_h uuid := gen_random_uuid(); v_r uuid := gen_random_uuid();
    v_d1 uuid := gen_random_uuid(); v_d2 uuid := gen_random_uuid();
    v_eq uuid; v_op uuid; v_lab uuid; v_tar uuid; v_l1 uuid; v_l2 uuid; v_antes numeric;
begin
    select id into v_tec from public.perfiles where rol_id = 8 limit 1;
    select id into v_eq from public.equipos order by id limit 1;
    select id into v_op from public.operadores order by id limit 1;
    select id into v_lab from public.labores order by id limit 1;
    select id into v_tar from public.tareas_sap order by id limit 1;
    select id into v_l1 from public.lotes_temporada order by id limit 1;
    select id into v_l2 from public.lotes_temporada where id <> v_l1 order by id limit 1;
    perform pg_temp.como(v_tec);
    perform set_config('app.maq_agl', 'on', true);
    insert into public.tickets (id, codigo, fecha, usuario_id, departamento, estado, proceso) values (v_tk, 'T218-2', current_date - 3, v_tec, 'PRUEBA', 'ABIERTO', 'PENDIENTE_APROBACION');
    insert into public.horometros (id, ticket_id, fecha, turno, equipo_id, horometro_inicial, horometro_final, horas_hombre, operador_id, usuario_id)
    values (v_h, v_tk, current_date - 3, 'DIURNO', v_eq, 1000, 1010, 8, v_op, v_tec);
    insert into public.registros (id, ticket_id, horometro_id, fecha, labor_id, tarea_id, usuario_id) values (v_r, v_tk, v_h, current_date - 3, v_lab, v_tar, v_tec);
    insert into public.registro_detalle (id, registro_id, lote_temporada_id, avance_mz, ciclo, usuario_id, fecha)
    values (v_d1, v_r, v_l1, 3, 1, v_tec, current_date - 3), (v_d2, v_r, v_l2, 2, 1, v_tec, current_date - 3);
    perform public.fn_prorratear_horas_horometro(v_h);
    assert (select horas_maquina from public.registro_detalle where id = v_d1) = 6, 'reparto inicial';

    perform public.fn_maq_agl_notificaciones(jsonb_build_object('asientos', jsonb_build_array(jsonb_build_object(
        'llave', v_d1 || ':E', 'documento', 'T218-1-1', 'detalle_id', v_d1, 'ticket_id', v_tk, 'horas', 6))));
    assert (select horas_manual from public.registro_detalle where id = v_d1), 'no quedó fija';

    update public.horometros set horometro_final = 1012 where id = v_h;
    assert (select horas_maquina from public.registro_detalle where id = v_d1) = 6, 'la línea en SAP se movió';
    assert (select horas_maquina from public.registro_detalle where id = v_d2) = 6, 'la otra no absorbió';
    raise notice 'ok subir el horómetro mueve solo lo que no está en SAP';
    update public.registro_detalle set avance_mz = 9 where id = v_d2;
    assert (select horas_maquina from public.registro_detalle where id = v_d1) = 6, 'cambiar mz de otro lote movió la de SAP';
    raise notice 'ok cambiar otro lote no la toca';
    begin
        update public.horometros set horometro_final = 1004 where id = v_h;
        raise exception 'FALLA: bajó el horómetro por debajo de lo notificado';
    exception when others then if sqlerrm like 'FALLA%' then raise; end if; raise notice 'ok no deja bajar: %', left(sqlerrm, 90); end;

    begin
        perform public.fn_horas_de_linea(v_d1, null);
        raise exception 'FALLA: campo devolvió al reparto una línea en SAP';
    exception when others then if sqlerrm like 'FALLA%' then raise; end if; raise notice 'ok campo no la devuelve: %', left(sqlerrm, 130); end;
    begin
        update public.registro_detalle set horas_manual = false where id = v_d1;
        raise exception 'FALLA: se quitó la marca fija';
    exception when others then if sqlerrm like 'FALLA%' then raise; end if; raise notice 'ok AGL no la devuelve'; end;
    perform public.fn_maq_agl_notificaciones(jsonb_build_object('anulados', jsonb_build_array('T218-1-1')));
    assert not (select horas_manual from public.registro_detalle where id = v_d1), 'al anular debe volver al reparto';
    raise notice 'ok anulado en SAP vuelve al reparto';
end $$;
rollback;
