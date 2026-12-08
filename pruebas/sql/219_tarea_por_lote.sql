-- 219: dar otra tarea SAP a un lote de una labor. Todo en rollback.
begin;
set local client_min_messages = notice;
create or replace function pg_temp.como(p_uid uuid) returns void language sql as $$
    select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
           set_config('request.jwt.claim.sub', p_uid::text, true)
$$;
do $$
declare
    v_tec uuid; v_sin uuid; v_tk uuid := gen_random_uuid(); v_h uuid := gen_random_uuid(); v_r uuid := gen_random_uuid();
    v_d1 uuid := gen_random_uuid(); v_d2 uuid := gen_random_uuid();
    v_eq uuid; v_op uuid; v_lab uuid; v_ta uuid; v_tb uuid; v_l1 uuid; v_l2 uuid; res jsonb; v_nuevo uuid; n int;
begin
    select id into v_tec from public.perfiles where rol_id = 8 limit 1;
    select id into v_sin from public.perfiles where rol_id = 3 limit 1;
    select id into v_eq from public.equipos order by id limit 1;
    select id into v_op from public.operadores order by id limit 1;
    select id into v_lab from public.labores order by id limit 1;
    select id into v_ta from public.tareas_sap order by id limit 1;
    select id into v_tb from public.tareas_sap where id <> v_ta order by id limit 1;
    insert into public.labores_tareas (labor_id, tarea_id) values (v_lab, v_ta), (v_lab, v_tb) on conflict do nothing;
    select id into v_l1 from public.lotes_temporada order by id limit 1;
    select id into v_l2 from public.lotes_temporada where id <> v_l1 order by id limit 1;
    perform pg_temp.como(v_tec);
    perform set_config('app.maq_agl', 'on', true);
    insert into public.tickets (id, codigo, fecha, usuario_id, departamento, estado, proceso) values (v_tk, 'T219-1', current_date - 3, v_tec, 'PRUEBA', 'ABIERTO', 'REVISANDO');
    insert into public.horometros (id, ticket_id, fecha, turno, equipo_id, horometro_inicial, horometro_final, horas_hombre, operador_id, usuario_id)
    values (v_h, v_tk, current_date - 3, 'DIURNO', v_eq, 1000, 1007, 8, v_op, v_tec);
    insert into public.registros (id, ticket_id, horometro_id, fecha, labor_id, tarea_id, usuario_id) values (v_r, v_tk, v_h, current_date - 3, v_lab, v_ta, v_tec);
    insert into public.registro_detalle (id, registro_id, lote_temporada_id, avance_mz, ciclo, usuario_id, fecha)
    values (v_d1, v_r, v_l1, 3, 1, v_tec, current_date - 3), (v_d2, v_r, v_l2, 5, 1, v_tec, current_date - 3);
    perform public.fn_prorratear_horas_horometro(v_h);

    perform pg_temp.como(v_sin);
    begin
        perform public.fn_maq_agl_linea_tarea(jsonb_build_object('op', gen_random_uuid(), 'detalle_id', v_d2, 'tarea_id', v_tb));
        raise exception 'FALLA: sin permiso cambió';
    exception when others then if sqlerrm like 'FALLA%' then raise; end if; assert sqlerrm ilike '%permiso%', 'falló por otra cosa: ' || sqlerrm; raise notice 'ok sin permiso'; end;

    perform pg_temp.como(v_tec);
    res := public.fn_maq_agl_linea_tarea(jsonb_build_object('op', gen_random_uuid(), 'detalle_id', v_d2, 'tarea_id', v_tb, 'agl_usuario', 'prueba'));
    v_nuevo := (res ->> 'registro_id')::uuid;
    assert v_nuevo <> v_r, 'no separó la línea';
    assert (select tarea_id from public.registros where id = v_r) = v_ta, 'cambió la tarea del otro lote';
    assert (select tarea_id from public.registros where id = v_nuevo) = v_tb, 'la nueva no tiene la tarea';
    assert (select registro_id from public.registro_detalle where id = v_d2) = v_nuevo, 'el lote no se movió (o cambió de id)';
    assert (select horas_maquina from public.registro_detalle where id = v_d1) = 2.63 and (select horas_maquina from public.registro_detalle where id = v_d2) = 4.37, 'cambiaron las horas';
    assert (select horas_notificadas from public.registros where id = v_nuevo) = 4.37, 'las horas de la labor nueva';
    raise notice 'ok un lote a otra tarea, horas intactas';

    res := public.fn_maq_agl_linea_tarea(jsonb_build_object('op', gen_random_uuid(), 'detalle_id', v_d2, 'tarea_id', v_ta));
    assert (res ->> 'registro_id')::uuid = v_r, 'no volvió a la labor original';
    select count(*) into n from public.registros where horometro_id = v_h;
    assert n = 1, 'quedó una labor vacía';
    assert (res -> 'eliminados' -> 'registros')::text like '%' || v_nuevo || '%', 'no avisa la labor quitada';
    raise notice 'ok vuelve a juntarse y no deja labores vacías';

    perform public.fn_maq_agl_notificaciones(jsonb_build_object('asientos', jsonb_build_array(jsonb_build_object(
        'llave', v_d1 || ':E', 'documento', 'T219-1-1', 'detalle_id', v_d1, 'ticket_id', v_tk, 'horas', 2.63))));
    begin
        perform public.fn_maq_agl_linea_tarea(jsonb_build_object('op', gen_random_uuid(), 'detalle_id', v_d1, 'tarea_id', v_tb));
        raise exception 'FALLA: movió una línea notificada';
    exception when others then if sqlerrm like 'FALLA%' then raise; end if; raise notice 'ok no toca lo notificado'; end;
    res := public.fn_maq_agl_linea_tarea(jsonb_build_object('op', gen_random_uuid(), 'detalle_id', v_d2, 'tarea_id', v_tb));
    assert (select horas_maquina from public.registro_detalle where id = v_d1) = 2.63, 'movió las horas de la notificada';
    raise notice 'ok la otra línea sí se puede separar';
end $$;
rollback;
