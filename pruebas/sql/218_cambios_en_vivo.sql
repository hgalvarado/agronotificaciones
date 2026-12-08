-- 218: lo que cambia o se borra en campo se entrega por número. Todo en rollback.
begin;
set local client_min_messages = notice;

create or replace function pg_temp.como(p_uid uuid) returns void language sql as $$
    select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
           set_config('request.jwt.claim.sub', p_uid::text, true)
$$;

do $$
declare
    v_tec uuid; v_sin uuid; v_tk uuid := gen_random_uuid(); v_h uuid := gen_random_uuid(); v_r uuid := gen_random_uuid(); v_d uuid := gen_random_uuid();
    v_eq uuid; v_op uuid; v_lab uuid; v_tar uuid; v_lote uuid; v_desde bigint; r jsonb; n int;
begin
    select id into v_tec from public.perfiles where rol_id = 8 limit 1;
    select id into v_sin from public.perfiles where rol_id = 3 limit 1;
    select id into v_eq from public.equipos order by id limit 1;
    select id into v_op from public.operadores order by id limit 1;
    select id into v_lab from public.labores order by id limit 1;
    select id into v_tar from public.tareas_sap order by id limit 1;
    select id into v_lote from public.lotes_temporada order by id limit 1;

    perform pg_temp.como(v_sin);
    begin
        perform public.fn_maq_cambios('{}');
        raise exception 'FALLA: sin permiso leyó';
    exception when others then if sqlerrm like 'FALLA%' then raise; end if; raise notice 'ok sin permiso: %', sqlerrm; end;

    perform pg_temp.como(v_tec);
    v_desde := (public.fn_maq_cambios('{}') ->> 'hasta')::bigint;
    insert into public.tickets (id, codigo, fecha, usuario_id, departamento, estado, proceso) values (v_tk, 'T218-1', current_date - 3, v_tec, 'PRUEBA', 'ABIERTO', 'REGISTRADO');
    insert into public.horometros (id, ticket_id, fecha, turno, equipo_id, horometro_inicial, horometro_final, horas_hombre, operador_id, usuario_id)
    values (v_h, v_tk, current_date - 3, 'DIURNO', v_eq, 1000, 1010, 8, v_op, v_tec);
    insert into public.registros (id, ticket_id, horometro_id, fecha, labor_id, tarea_id, usuario_id) values (v_r, v_tk, v_h, current_date - 3, v_lab, v_tar, v_tec);
    insert into public.registro_detalle (id, registro_id, lote_temporada_id, avance_mz, ciclo, usuario_id, fecha) values (v_d, v_r, v_lote, 2, 1, v_tec, current_date - 3);

    r := public.fn_maq_cambios(jsonb_build_object('desde', v_desde));
    assert (r -> 'filas' -> 'tickets')::text like '%T218-1%', 'no llegó el ticket';
    assert (r -> 'filas' -> 'horometros')::text like '%' || v_h || '%', 'no llegó el horómetro';
    assert (r -> 'filas' -> 'registro_detalle')::text like '%' || v_d || '%', 'no llegó la línea';
    assert (r ->> 'hasta')::bigint > v_desde, 'no avanzó el número';
    raise notice 'ok altas';

    perform set_config('app.maq_agl', 'on', true);   -- como lo hacen las funciones de AGL
    update public.horometros set horometro_final = 1012 where id = v_h;
    r := public.fn_maq_cambios(jsonb_build_object('desde', (r ->> 'hasta')::bigint));
    assert exists (select 1 from jsonb_array_elements_text(r -> 'filas' -> 'horometros') f where (f::jsonb ->> 'id')::uuid = v_h and (f::jsonb ->> 'horometro_final')::numeric = 1012), 'no llegó el cambio';
    select count(*) into n from public.maq_cambios where fila_id = v_h;
    assert n = 1, 'debe haber una sola fila por registro';
    raise notice 'ok cambio';

    delete from public.horometros where id = v_h;
    r := public.fn_maq_cambios(jsonb_build_object('desde', (r ->> 'hasta')::bigint));
    assert (r -> 'eliminados' -> 'horometros')::text like '%' || v_h || '%', 'no llegó el borrado del horómetro';
    assert (r -> 'eliminados' -> 'registros')::text like '%' || v_r || '%', 'no llegó el borrado en cascada de la labor';
    assert (r -> 'eliminados' -> 'registro_detalle')::text like '%' || v_d || '%', 'no llegó el borrado de la línea';
    raise notice 'ok borrados';
end $$;
rollback;
