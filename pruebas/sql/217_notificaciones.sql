-- 217: documento de SAP por línea, ticket «Notificado», candado y autorización con motivo. Todo en rollback.
begin;
set local client_min_messages = notice;
do $$
declare
    v_tec uuid; v_sin uuid; v_eq uuid; v_eq2 uuid; v_op uuid; v_lab uuid; v_tar uuid; v_lote uuid; v_lote2 uuid;
    v_tk uuid := gen_random_uuid(); v_h uuid := gen_random_uuid(); v_r uuid := gen_random_uuid(); v_d uuid := gen_random_uuid();
    v_res jsonb; v_txt text;
begin
    select id into v_tec from public.perfiles where rol_id = 8 limit 1;
    select id into v_sin from public.perfiles where rol_id = 3 limit 1;
    select id into v_eq from public.equipos order by id limit 1;
    select id into v_eq2 from public.equipos where id <> v_eq order by id limit 1;
    select id into v_op from public.operadores order by id limit 1;
    select id into v_lab from public.labores order by id limit 1;
    select id into v_tar from public.tareas_sap order by id limit 1;
    select id into v_lote from public.lotes_temporada order by id limit 1;
    select id into v_lote2 from public.lotes_temporada where id <> v_lote order by id limit 1;
    insert into public.tickets (id, codigo, fecha, usuario_id, departamento, estado, proceso)
    values (v_tk, 'T217-1', current_date - 3, v_sin, 'PRUEBA', 'ABIERTO', 'REVISANDO');
    insert into public.horometros (id, ticket_id, fecha, turno, equipo_id, horometro_inicial, horometro_final, horas_hombre, operador_id, usuario_id)
    values (v_h, v_tk, current_date - 3, 'DIURNO', v_eq, 1000, 1010, 8, v_op, v_sin);
    insert into public.registros (id, ticket_id, horometro_id, fecha, labor_id, tarea_id, usuario_id, horas_notificadas)
    values (v_r, v_tk, v_h, current_date - 3, v_lab, v_tar, v_sin, 10);
    insert into public.registro_detalle (id, registro_id, lote_temporada_id, avance_mz, ciclo, horas_maquina, usuario_id, fecha)
    values (v_d, v_r, v_lote, 2, 1, 10, v_sin, current_date - 3);

    -- sin permiso no registra
    perform set_config('request.jwt.claim.sub', v_sin::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_sin, 'role', 'authenticated')::text, true);
    begin
        perform public.fn_maq_agl_notificaciones('{"asientos": []}');
        raise exception 'FALLA: sin permiso registró';
    exception when others then if sqlerrm like 'FALLA%' then raise; end if; raise notice 'ok sin permiso: %', sqlerrm; end;

    perform set_config('request.jwt.claim.sub', v_tec::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_tec, 'role', 'authenticated')::text, true);
    v_res := public.fn_maq_agl_notificaciones(jsonb_build_object('agl_usuario', 'prueba', 'asientos', jsonb_build_array(
        jsonb_build_object('llave', v_d || ':E', 'documento', '999-1', 'detalle_id', v_d, 'ticket_id', v_tk, 'orden_sap', '1', 'operacion', '0050', 'fecha', current_date - 3, 'horas', 10))));
    assert (v_res ->> 'guardadas')::int = 1 and (v_res ->> 'tickets_notificados')::int = 1, 'registro ' || v_res::text;
    assert (select proceso from public.tickets where id = v_tk) = 'NOTIFICADO', 'ticket no pasó a notificado';
    raise notice 'ok registrar: %', v_res;

    -- candado (como dueño de la base: los disparadores valen para todos)
    foreach v_txt in array array[
        format('delete from public.registro_detalle where id = %L', v_d),
        format('update public.registro_detalle set horas_maquina = 8 where id = %L', v_d),
        format('update public.registro_detalle set horas_maquina = 12 where id = %L', v_d),
        format('update public.registro_detalle set lote_temporada_id = %L where id = %L', v_lote2, v_d),
        format('update public.registros set implemento_id = null, labor_id = (select id from public.labores where id <> %L limit 1) where id = %L', v_lab, v_r),
        format('update public.horometros set equipo_id = %L where id = %L', v_eq2, v_h),
        format('delete from public.registros where id = %L', v_r)]
    loop
        begin
            execute v_txt;
            raise exception 'FALLA: dejó %', v_txt;
        exception when others then if sqlerrm like 'FALLA%' then raise; end if; raise notice 'ok bloquea: %', left(sqlerrm, 150); end;
    end loop;
    update public.registro_detalle set comentarios = 'nota' where id = v_d;   -- un comentario sí
    raise notice 'ok comentario';

    -- subir horas exige motivo
    begin
        perform public.fn_maq_agl_autorizar(jsonb_build_object('detalle_ids', jsonb_build_array(v_d), 'motivo', 'corto'));
        raise exception 'FALLA: motivo corto';
    exception when others then if sqlerrm like 'FALLA%' then raise; end if; raise notice 'ok motivo corto: %', sqlerrm; end;
    perform public.fn_maq_agl_autorizar(jsonb_build_object('detalle_ids', jsonb_build_array(v_d), 'motivo', 'Faltaban dos horas del turno', 'agl_usuario', 'prueba'));
    update public.registro_detalle set horas_maquina = 12 where id = v_d;
    raise notice 'ok subir con motivo';
    begin
        update public.registro_detalle set horas_maquina = 9 where id = v_d;
        raise exception 'FALLA: bajó por debajo de SAP';
    exception when others then if sqlerrm like 'FALLA%' then raise; end if; raise notice 'ok no baja ni autorizado'; end;

    -- anulada en SAP: queda libre
    v_res := public.fn_maq_agl_notificaciones('{"anulados": ["999-1"], "motivo": "CO13"}');
    assert (v_res ->> 'anuladas')::int = 1, 'anular ' || v_res::text;
    update public.registro_detalle set horas_maquina = 8 where id = v_d;
    delete from public.registro_detalle where id = v_d;
    raise notice 'ok tras anular se puede cambiar';
end $$;
do $$
declare
    v_tec uuid; v_sin uuid; v_eq uuid; v_op uuid; v_lab uuid; v_tar uuid; v_lote uuid; v_lote2 uuid; v_txt text;
    v_tk uuid := gen_random_uuid(); v_h uuid := gen_random_uuid(); v_r uuid := gen_random_uuid();
    v_d uuid := gen_random_uuid(); v_d2 uuid := gen_random_uuid(); v_antes numeric;
begin
    select id into v_tec from public.perfiles where rol_id = 8 limit 1;
    select id into v_sin from public.perfiles where rol_id = 3 limit 1;
    select id into v_eq from public.equipos order by id limit 1;
    select id into v_op from public.operadores order by id limit 1;
    select id into v_lab from public.labores order by id limit 1;
    select id into v_tar from public.tareas_sap order by id limit 1;
    select id into v_lote from public.lotes_temporada order by id limit 1;
    select id into v_lote2 from public.lotes_temporada where id <> v_lote order by id limit 1;
    insert into public.tickets (id, codigo, fecha, usuario_id, departamento, estado, proceso)
    values (v_tk, 'T217-2', current_date - 3, v_sin, 'PRUEBA', 'ABIERTO', 'REVISANDO');
    insert into public.horometros (id, ticket_id, fecha, turno, equipo_id, horometro_inicial, horometro_final, horas_hombre, operador_id, usuario_id)
    values (v_h, v_tk, current_date - 3, 'DIURNO', v_eq, 1000, 1010, 8, v_op, v_sin);
    insert into public.registros (id, ticket_id, horometro_id, fecha, labor_id, tarea_id, usuario_id)
    values (v_r, v_tk, v_h, current_date - 3, v_lab, v_tar, v_sin);
    insert into public.registro_detalle (id, registro_id, lote_temporada_id, avance_mz, ciclo, horas_maquina, usuario_id, fecha)
    values (v_d, v_r, v_lote, 5, 1, 5, v_sin, current_date - 3), (v_d2, v_r, v_lote2, 5, 1, 5, v_sin, current_date - 3);
    perform set_config('request.jwt.claim.sub', v_tec::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_tec, 'role', 'authenticated')::text, true);
    select horas_maquina into v_antes from public.registro_detalle where id = v_d;
    perform public.fn_maq_agl_notificaciones(jsonb_build_object('asientos', jsonb_build_array(
        jsonb_build_object('llave', v_d || ':E', 'documento', '998-1', 'detalle_id', v_d, 'ticket_id', v_tk, 'fecha', current_date - 3, 'horas', v_antes))));
    assert (select proceso from public.tickets where id = v_tk) = 'REVISANDO', 'ticket parcial no debe quedar notificado';
    raise notice 'ok ticket parcial sigue en Revisando (línea notificada con % h)', v_antes;
    foreach v_txt in array array[
        format('delete from public.registro_detalle where id = %L', v_d2),
        format('update public.registro_detalle set avance_mz = 20 where id = %L', v_d2),
        format('update public.horometros set horometro_final = 1004 where id = %L', v_h),
        format('update public.horometros set horometro_final = 1030 where id = %L', v_h),
        format('delete from public.horometros where id = %L', v_h),
        format('delete from public.tickets where id = %L', v_tk)]
    loop
        begin
            execute v_txt;
            raise notice 'PERMITE: % -> la línea notificada queda en % h', left(v_txt, 70), (select horas_maquina from public.registro_detalle where id = v_d);
            raise exception using errcode = 'P0099';
        exception
            when sqlstate 'P0099' then null;
            when others then raise notice 'bloquea %: %', left(v_txt, 60), left(sqlerrm, 130);
        end;
    end loop;
end $$;
rollback;
