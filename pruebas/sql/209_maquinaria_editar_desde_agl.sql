-- 209: editar Maquinaria desde AGL. Todo en rollback; crea sus propios tickets de prueba (prefijo T209-).
-- Corre como el usuario técnico «Integración AGL» (rol 8) y como una persona sin permiso (rol 3).
begin;
set local client_min_messages = notice;

create temp table _t209 (k text primary key, v text) on commit drop;
grant all on _t209 to public;

do $$
declare
    v_tec uuid; v_sin uuid; v_cap uuid; v_eq uuid; v_eq2 uuid; v_op uuid; v_lab uuid; v_tar uuid; v_lote uuid; v_lote2 uuid;
    v_tk uuid := gen_random_uuid(); v_h uuid := gen_random_uuid(); v_r uuid := gen_random_uuid();
    v_d1 uuid := gen_random_uuid(); v_d2 uuid := gen_random_uuid();
begin
    select id into v_tec from public.perfiles where rol_id = 8 limit 1;
    select id into v_sin from public.perfiles where rol_id = 3 limit 1;
    select id into v_cap from public.perfiles where rol_id = 3 limit 1;
    select id into v_eq from public.equipos order by id limit 1;
    select id into v_eq2 from public.equipos where id <> v_eq order by id limit 1;
    select id into v_op from public.operadores order by id limit 1;
    select id into v_lab from public.labores order by id limit 1;
    select id into v_tar from public.tareas_sap order by id limit 1;
    select id into v_lote from public.lotes_temporada order by id limit 1;
    select id into v_lote2 from public.lotes_temporada where id <> v_lote order by id limit 1;
    -- datos de prueba (como postgres: sin RLS)
    insert into public.tickets (id, codigo, fecha, usuario_id, departamento, estado, proceso)
    values (v_tk, 'T209-1', current_date - 3, v_cap, 'PRUEBA', 'ABIERTO', 'REGISTRADO');
    insert into public.horometros (id, ticket_id, fecha, turno, equipo_id, horometro_inicial, horometro_final, horas_hombre, operador_id, usuario_id)
    values (v_h, v_tk, current_date - 3, 'DIURNO', v_eq, 1000, 1010, 8, v_op, v_cap);
    insert into public.registros (id, ticket_id, horometro_id, fecha, labor_id, tarea_id, usuario_id, horas_notificadas)
    values (v_r, v_tk, v_h, current_date - 3, v_lab, v_tar, v_cap, 10);
    insert into public.registro_detalle (id, registro_id, lote_temporada_id, avance_mz, ciclo, horas_maquina, usuario_id, fecha)
    values (v_d1, v_r, v_lote, 2, 1, 5, v_cap, current_date - 3), (v_d2, v_r, v_lote2, 3, 1, 5, v_cap, current_date - 3);
    insert into _t209 values ('tec', v_tec::text), ('sin', v_sin::text), ('tk', v_tk::text), ('h', v_h::text), ('r', v_r::text),
        ('d1', v_d1::text), ('d2', v_d2::text), ('eq2', v_eq2::text), ('lote', v_lote::text), ('lote2', v_lote2::text), ('op', v_op::text);
end $$;

create or replace function pg_temp.como(p_uid text) returns void language sql as $$
    select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
           set_config('request.jwt.claim.sub', p_uid, true)
$$;
create or replace function pg_temp.v(p_k text) returns text language sql as $$ select v from _t209 where k = p_k $$;

-- (se llama como postgres con la identidad del JWT: así los assert leen sin RLS; los privilegios se prueban al final)
do $$
declare r jsonb; r2 jsonb; n int; t text; hid uuid := pg_temp.v('h')::uuid; tk uuid := pg_temp.v('tk')::uuid; rid uuid := pg_temp.v('r')::uuid;
        d1 uuid := pg_temp.v('d1')::uuid; d2 uuid := pg_temp.v('d2')::uuid; ids_antes uuid[]; fila text;
begin
    -- ===== permiso denegado (persona sin permiso)
    perform pg_temp.como(pg_temp.v('sin'));
    begin
        perform public.fn_maq_agl_tickets_mover(jsonb_build_object('op', gen_random_uuid(), 'ids', jsonb_build_array(tk), 'proceso', 'REVISANDO'));
        raise exception 'debía negar al que no tiene permiso';
    exception when sqlstate '42501' then null; end;

    -- ===== técnico: proceso
    perform pg_temp.como(pg_temp.v('tec'));
    r := public.fn_maq_agl_tickets_mover(jsonb_build_object('op', gen_random_uuid(), 'agl_usuario', 'prueba', 'ids', jsonb_build_array(tk), 'proceso', 'REVISANDO'));
    assert (r -> 'resultados' -> 0 ->> 'ok')::boolean, 'mover a Revisando: ' || r::text;
    assert (select proceso from public.tickets where id = tk) = 'REVISANDO', 'el proceso no cambió';
    assert jsonb_array_length(r -> 'filas' -> 'tickets') = 1, 'no devolvió la fila';
    assert (r -> 'filas' -> 'tickets' ->> 0)::jsonb ->> 'proceso' = 'REVISANDO', 'la fila devuelta no trae el proceso nuevo';

    -- idempotencia por op
    t := gen_random_uuid()::text;
    r := public.fn_maq_agl_tickets_mover(jsonb_build_object('op', t, 'ids', jsonb_build_array(tk), 'proceso', 'PENDIENTE_APROBACION'));
    r2 := public.fn_maq_agl_tickets_mover(jsonb_build_object('op', t, 'ids', jsonb_build_array(tk), 'proceso', 'REGISTRADO'));
    assert (r2 ->> 'repetida')::boolean, 'el reintento no se reconoció';
    assert (select proceso from public.tickets where id = tk) = 'PENDIENTE_APROBACION', 'el reintento volvió a aplicar el cambio';

    -- Notificado exige el permiso de AGL
    r := public.fn_maq_agl_tickets_mover(jsonb_build_object('op', gen_random_uuid(), 'ids', jsonb_build_array(tk), 'proceso', 'NOTIFICADO'));
    assert not (r -> 'resultados' -> 0 ->> 'ok')::boolean, 'dejó notificar sin permiso';
    r := public.fn_maq_agl_tickets_mover(jsonb_build_object('op', gen_random_uuid(), 'ids', jsonb_build_array(tk), 'proceso', 'NOTIFICADO', 'puede_notificado', true));
    assert (r -> 'resultados' -> 0 ->> 'ok')::boolean, 'no dejó notificar con permiso: ' || r::text;
    -- un notificado no se toca sin permiso
    r := public.fn_maq_agl_tickets_mover(jsonb_build_object('op', gen_random_uuid(), 'ids', jsonb_build_array(tk), 'estado', 'CERRADO'));
    assert not (r -> 'resultados' -> 0 ->> 'ok')::boolean, 'cerró un notificado sin permiso';
    r := public.fn_maq_agl_tickets_mover(jsonb_build_object('op', gen_random_uuid(), 'ids', jsonb_build_array(tk), 'proceso', 'REGISTRADO', 'puede_notificado', true));
    assert (r -> 'resultados' -> 0 ->> 'ok')::boolean, 'no devolvió a Registrado: ' || r::text;

    -- cerrar y reabrir
    r := public.fn_maq_agl_tickets_mover(jsonb_build_object('op', gen_random_uuid(), 'ids', jsonb_build_array(tk), 'estado', 'CERRADO'));
    assert (select estado::text from public.tickets where id = tk) = 'CERRADO' and (select cerrado_at from public.tickets where id = tk) is not null, 'no cerró';
    r := public.fn_maq_agl_tickets_mover(jsonb_build_object('op', gen_random_uuid(), 'ids', jsonb_build_array(tk), 'estado', 'ABIERTO'));
    assert (select estado::text from public.tickets where id = tk) = 'ABIERTO' and (select cerrado_at from public.tickets where id = tk) is null, 'no reabrió';

    -- concurrencia en mover (esperado viejo)
    r := public.fn_maq_agl_tickets_mover(jsonb_build_object('op', gen_random_uuid(), 'ids', jsonb_build_array(tk), 'proceso', 'REVISANDO',
            'esperado', jsonb_build_object(tk::text, '2000-01-01T00:00:00+00:00')));
    assert (r -> 'resultados' -> 0 ->> 'conflicto')::boolean, 'no detectó el cambio en campo';
    assert (select proceso from public.tickets where id = tk) = 'REGISTRADO', 'aplicó pese al conflicto';
    -- varios, uno inexistente: los demás sí se hacen
    r := public.fn_maq_agl_tickets_mover(jsonb_build_object('op', gen_random_uuid(), 'ids', jsonb_build_array(tk, gen_random_uuid()), 'proceso', 'REVISANDO'));
    assert (r ->> 'hechos')::int = 1 and (r ->> 'pedidos')::int = 2, 'masivo con uno inexistente: ' || r::text;

    -- ===== horómetro
    fila := (select updated_at::text from public.horometros where id = hid);
    r := public.fn_maq_agl_horometro_editar(jsonb_build_object('op', gen_random_uuid(), 'agl_usuario', 'prueba', 'id', hid, 'esperado', fila,
            'cambios', jsonb_build_object('horometro_final', 1012.5, 'comentario', 'ajustado desde AGL', 'horas_hombre', 9, 'equipo_id', pg_temp.v('eq2'), 'turno', 'NOCTURNO')));
    assert (select horometro_final from public.horometros where id = hid) = 1012.5, 'no cambió HF';
    assert (select horas_maquina from public.horometros where id = hid) = 12.5, 'horas_maquina no se recalculó';
    assert (select equipo_id::text from public.horometros where id = hid) = pg_temp.v('eq2'), 'no cambió el equipo';
    assert (select sum(horas_maquina) from public.registro_detalle where registro_id = rid) = 12.5, 'el reparto de horas no se rehízo';
    assert (select count(*) from public.log_auditoria where registro_id = hid and accion like 'AGL%') >= 2, 'sin auditoría AGL';
    assert (select count(*) from public.log_auditoria where registro_id = hid and campo = 'horometro_final') = 1, 'auditoría duplicada de HF';
    assert jsonb_array_length(r -> 'filas' -> 'registro_detalle') = 2, 'no devolvió los renglones';
    -- concurrencia (esperado viejo)
    begin
        perform public.fn_maq_agl_horometro_editar(jsonb_build_object('op', gen_random_uuid(), 'id', hid, 'esperado', '2000-01-01T00:00:00+00:00', 'cambios', jsonb_build_object('comentario', 'x')));
        raise exception 'debía rechazar por cambio en campo';
    exception when sqlstate 'MQ409' then null; end;
    -- validaciones de la pantalla
    begin
        perform public.fn_maq_agl_horometro_editar(jsonb_build_object('op', gen_random_uuid(), 'id', hid, 'cambios', jsonb_build_object('horometro_final', 900)));
        raise exception 'debía rechazar HF menor al inicial';
    exception when sqlstate '22023' then null; end;
    begin
        perform public.fn_maq_agl_horometro_editar(jsonb_build_object('op', gen_random_uuid(), 'id', hid, 'cambios', jsonb_build_object('horas_hombre', 30)));
        raise exception 'debía rechazar horas hombre > 24';
    exception when sqlstate '22023' then null; end;
    begin
        perform public.fn_maq_agl_horometro_editar(jsonb_build_object('op', gen_random_uuid(), 'id', hid, 'cambios', jsonb_build_object('ticket_id', gen_random_uuid())));
        raise exception 'debía rechazar un campo no editable';
    exception when sqlstate '22023' then null; end;

    -- ===== labor en sitio
    fila := (select updated_at::text from public.registros where id = rid);
    r := public.fn_maq_agl_labor_editar(jsonb_build_object('op', gen_random_uuid(), 'agl_usuario', 'prueba', 'registro_id', rid, 'esperado', fila,
            'registro', jsonb_build_object('comentarios', 'labor editada en AGL'),
            'detalle', jsonb_build_array(
                jsonb_build_object('id', d1, 'avance_mz', 4, 'ciclo', 2),
                jsonb_build_object('lote_temporada_id', pg_temp.v('lote'), 'avance_mz', 1, 'ciclo', 1))));
    assert (select comentarios from public.registros where id = rid) = 'labor editada en AGL', 'no cambió el comentario';
    assert (select avance_mz from public.registro_detalle where id = d1) = 4, 'no actualizó el renglón en sitio';
    assert exists (select 1 from public.registro_detalle where id = d1), 'el renglón 1 perdió su id';
    assert not exists (select 1 from public.registro_detalle where id = d2), 'el renglón omitido no se quitó';
    assert jsonb_array_length(r -> 'detalle_nuevos') = 1, 'no devolvió el id del renglón nuevo';
    assert (select count(*) from public.registro_detalle where registro_id = rid) = 2, 'cantidad de renglones';
    assert round((select sum(horas_maquina) from public.registro_detalle where registro_id = rid), 2) = 12.5, 'el reparto no cuadra con el horómetro';
    -- renglón suelto: mover a otro lote y cambiar etapa/moto/horas sin mandar los demás (detalle_parcial)
    r := public.fn_maq_agl_labor_editar(jsonb_build_object('op', gen_random_uuid(), 'registro_id', rid, 'detalle_parcial', true,
            'detalle', jsonb_build_array(jsonb_build_object('id', d1, 'lote_temporada_id', pg_temp.v('lote2'), 'etapa', 2, 'con_moto', true, 'comentarios', 'movido'))));
    assert (select lote_temporada_id::text from public.registro_detalle where id = d1) = pg_temp.v('lote2') and (select etapa from public.registro_detalle where id = d1) = 2
           and (select con_moto from public.registro_detalle where id = d1), 'no movió el renglón de lote';
    assert (select count(*) from public.registro_detalle where registro_id = rid) = 2, 'el modo parcial borró renglones';
    begin
        perform public.fn_maq_agl_labor_editar(jsonb_build_object('op', gen_random_uuid(), 'registro_id', rid, 'esperado', '2000-01-01T00:00:00+00:00', 'registro', jsonb_build_object('comentarios', 'y')));
        raise exception 'debía rechazar por cambio en campo';
    exception when sqlstate 'MQ409' then null; end;
    begin
        perform public.fn_maq_agl_labor_editar(jsonb_build_object('op', gen_random_uuid(), 'registro_id', rid, 'detalle', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'avance_mz', 1))));
        raise exception 'debía rechazar un renglón ajeno';
    exception when sqlstate 'MQ409' then null; end;
    assert (select count(*) from public.registro_detalle where registro_id = rid) = 2, 'un rechazo dejó cambios a medias';

    -- ===== eliminar
    begin
        perform public.fn_maq_agl_eliminar(jsonb_build_object('op', gen_random_uuid(), 'tipo', 'ticket', 'id', tk));
        raise exception 'debía pedir confirmar el contenido';
    exception when sqlstate 'P0001' then null; end;
    select array_agg(id) into ids_antes from public.registro_detalle where registro_id = rid;
    r := public.fn_maq_agl_eliminar(jsonb_build_object('op', gen_random_uuid(), 'agl_usuario', 'prueba', 'tipo', 'detalle', 'id', ids_antes[1]));
    assert (select count(*) from public.registro_detalle where registro_id = rid) = 1, 'no quitó el renglón';
    begin
        perform public.fn_maq_agl_eliminar(jsonb_build_object('op', gen_random_uuid(), 'tipo', 'detalle', 'id', ids_antes[2]));
        perform public.fn_maq_agl_eliminar(jsonb_build_object('op', gen_random_uuid(), 'tipo', 'detalle', 'id', (select id from public.registro_detalle where registro_id = rid)));
        raise exception 'debía negar quitar el último renglón';
    exception when sqlstate 'P0001' then null; end;
    r := public.fn_maq_agl_eliminar(jsonb_build_object('op', gen_random_uuid(), 'tipo', 'registro', 'id', rid));
    assert not exists (select 1 from public.registros where id = rid), 'no eliminó la labor';
    r := public.fn_maq_agl_eliminar(jsonb_build_object('op', gen_random_uuid(), 'tipo', 'horometro', 'id', hid));
    assert not exists (select 1 from public.horometros where id = hid), 'no eliminó el horómetro';
    r := public.fn_maq_agl_eliminar(jsonb_build_object('op', gen_random_uuid(), 'tipo', 'ticket', 'id', tk));
    assert not exists (select 1 from public.tickets where id = tk), 'no eliminó el ticket';
    assert (select count(*) from public.maq_agl_operaciones) = 0 or true;   -- tabla cerrada a authenticated: se revisa abajo como postgres

    raise notice '209 técnico OK';
end $$;


-- ===== crear ticket, editar fecha, agregar horómetro y labor
do $$
declare r jsonb; tk uuid; h uuid; rg uuid; cap uuid := pg_temp.v('sin')::uuid; n int; f date := current_date - 9;
begin
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.v('tec'), 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', pg_temp.v('tec'), true);
    begin
        perform public.fn_maq_agl_ticket_crear(jsonb_build_object('op', gen_random_uuid(), 'fecha', current_date + 3, 'usuario_id', cap));
        raise exception 'debía rechazar fecha futura';
    exception when sqlstate '22023' then null; end;
    r := public.fn_maq_agl_ticket_crear(jsonb_build_object('op', gen_random_uuid(), 'agl_usuario', 'prueba', 'fecha', f, 'usuario_id', cap));
    tk := (r ->> 'id')::uuid;
    assert (select codigo from public.tickets where id = tk) ~ ('^' || to_char(f, 'YYYYMMDD') || '-.+-\[[0-9a-f]{8}\]$'), 'código con formato de AgroNotificaciones';
    assert (select proceso::text || estado::text from public.tickets where id = tk) = 'REGISTRADOABIERTO', 'ticket nuevo no quedó Registrado/Abierto';
    -- un ticket «Registrando» por persona y día
    begin
        perform public.fn_maq_agl_ticket_crear(jsonb_build_object('op', gen_random_uuid(), 'fecha', f, 'usuario_id', cap));
        raise exception 'debía frenar el segundo ticket Registrando del día';
    exception when sqlstate 'P0001' then null; end;
    -- horómetro nuevo
    begin
        perform public.fn_maq_agl_horometro_crear(jsonb_build_object('op', gen_random_uuid(), 'ticket_id', tk, 'valores', jsonb_build_object('equipo_id', pg_temp.v('eq2'), 'horometro_inicial', 50, 'horometro_final', 40)));
        raise exception 'debía rechazar HF < HI';
    exception when sqlstate '22023' then null; end;
    r := public.fn_maq_agl_horometro_crear(jsonb_build_object('op', gen_random_uuid(), 'agl_usuario', 'prueba', 'ticket_id', tk,
            'valores', jsonb_build_object('equipo_id', pg_temp.v('eq2'), 'horometro_inicial', 50, 'horometro_final', 58, 'horas_hombre', 8, 'turno', 'DIURNO')));
    h := (r ->> 'id')::uuid;
    assert (select horas_maquina from public.horometros where id = h) = 8 and (select fecha from public.horometros where id = h) = f, 'horómetro nuevo: horas o fecha del ticket';
    begin
        perform public.fn_maq_agl_horometro_crear(jsonb_build_object('op', gen_random_uuid(), 'ticket_id', tk,
            'valores', jsonb_build_object('equipo_id', pg_temp.v('eq2'), 'horometro_inicial', 50, 'horometro_final', 58)));
        raise exception 'debía frenar lecturas repetidas';
    exception when sqlstate 'P0001' then null; end;
    r := public.fn_maq_agl_horometro_crear(jsonb_build_object('op', gen_random_uuid(), 'ticket_id', tk, 'reportar_malo', true,
            'valores', jsonb_build_object('equipo_id', pg_temp.v('eq2'), 'horometro_inicial', 50, 'horometro_final', 58)));
    assert (select comentario from public.horometros where id = (r ->> 'id')::uuid) like '[Horómetro malo]%', 'no marcó horómetro malo';
    -- labor nueva con renglones: reparto automático y a mano
    r := public.fn_maq_agl_labor_crear(jsonb_build_object('op', gen_random_uuid(), 'agl_usuario', 'prueba', 'horometro_id', h,
            'registro', jsonb_build_object('labor_id', (select id from public.labores order by id limit 1), 'tarea_id', (select id from public.tareas_sap order by id limit 1)),
            'detalle', jsonb_build_array(jsonb_build_object('lote_temporada_id', pg_temp.v('lote'), 'avance_mz', 3, 'ciclo', 1, 'con_moto', true),
                                         jsonb_build_object('lote_temporada_id', pg_temp.v('lote2'), 'avance_mz', 1, 'ciclo', 2, 'etapa', 2, 'horas_maquina', 2, 'horas_manual', true))));
    rg := (r ->> 'id')::uuid;
    assert (select count(*) from public.registro_detalle where registro_id = rg) = 2, 'renglones de la labor nueva';
    assert round((select sum(horas_maquina) from public.registro_detalle where registro_id = rg), 2) = 8, 'el reparto no suma las horas del horómetro';
    assert (select horas_maquina from public.registro_detalle where registro_id = rg and horas_manual) = 2, 'la hora a mano se respeta';
    begin
        perform public.fn_maq_agl_labor_crear(jsonb_build_object('op', gen_random_uuid(), 'horometro_id', h, 'registro', jsonb_build_object('labor_id', (select id from public.labores limit 1)), 'detalle', '[]'::jsonb));
        raise exception 'debía pedir tarea y renglón';
    exception when sqlstate '22023' then null; end;
    -- fecha del ticket: se propaga
    r := public.fn_maq_agl_ticket_editar(jsonb_build_object('op', gen_random_uuid(), 'id', tk, 'cambios', jsonb_build_object('fecha', f - 1)));
    assert (select fecha from public.horometros where id = h) = f - 1 and (select min(fecha) from public.registro_detalle where registro_id = rg) = f - 1, 'la fecha no se propagó';
    assert jsonb_array_length(r -> 'filas' -> 'horometros') = 2, 'no devolvió los horómetros con la fecha nueva';
    begin
        perform public.fn_maq_agl_ticket_editar(jsonb_build_object('op', gen_random_uuid(), 'id', tk, 'cambios', jsonb_build_object('usuario_id', gen_random_uuid())));
        raise exception 'debía rechazar campo no editable';
    exception when sqlstate '22023' then null; end;
    raise notice '209 crear/fecha OK';
end $$;

-- ===== ticket con contenido y confirmación (se crea de nuevo)
reset role;
do $$
declare v_tk uuid := gen_random_uuid(); v_h uuid := gen_random_uuid(); r jsonb;
begin
    insert into public.tickets (id, codigo, fecha, usuario_id, departamento, estado, proceso)
    values (v_tk, 'T209-2', current_date - 4, pg_temp.v('sin')::uuid, 'PRUEBA', 'ABIERTO', 'REGISTRADO');
    insert into public.horometros (id, ticket_id, fecha, turno, equipo_id, horometro_inicial, horometro_final, horas_hombre, usuario_id)
    values (v_h, v_tk, current_date - 4, 'DIURNO', (select id from public.equipos limit 1), 10, 12, 8, pg_temp.v('sin')::uuid);
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.v('tec'), 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', pg_temp.v('tec'), true);
    r := public.fn_maq_agl_eliminar(jsonb_build_object('op', gen_random_uuid(), 'agl_usuario', 'prueba', 'tipo', 'ticket', 'id', v_tk, 'con_contenido', true));
    assert not exists (select 1 from public.tickets where id = v_tk) and not exists (select 1 from public.horometros where id = v_h), 'ticket con contenido no se eliminó';
    assert (select count(*) from public.maq_agl_operaciones where funcion = 'eliminar' and antes ? 'horometros') >= 1, 'la copia del eliminado no quedó en la bitácora';
    raise notice '209 ticket con contenido OK';
end $$;

-- ===== anon y authenticated sin permiso
reset role;
do $$
begin
    set local role anon;
    begin
        perform public.fn_maq_agl_tickets_mover('{}'::jsonb);
        raise exception 'anon pudo llamar';
    exception when insufficient_privilege then null; end;
    reset role;
    set local role authenticated;
    begin
        perform * from public.maq_agl_operaciones limit 1;
        raise exception 'authenticated leyó la bitácora directa';
    exception when insufficient_privilege then null; end;
    reset role;
    assert (select count(*) from public.maq_agl_operaciones) >= 8, 'la bitácora no guardó las operaciones';
    raise notice '209 anon/bitácora OK';
end $$;
rollback;
