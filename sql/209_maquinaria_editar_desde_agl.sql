-- =====================================================================
-- 209 · Maquinaria: editar desde AGL lo que se registra en campo (tickets, horómetros, labores)
-- =====================================================================
-- Pedido del usuario: «desde AGL todo se pueda modificar y que se refleje en AgroNotificaciones: cerrar un ticket,
-- cambiarle el proceso, todo». AGL llama estas funciones con el usuario técnico «Integración AGL» (como las bajadas).
-- Los permisos finos (quién puede qué) son PLANOS y viven en AGL; aquí solo se exige que quien llama sea el usuario
-- técnico: administrador o «Conexión AGL · publicar» (fertirriego_agl · publicar). Sin roles escritos.
--
-- Funciones (todas security definer, idempotentes por UUID de operación `op`, devuelven las filas ya cambiadas
-- como TEXTO JSON exacto de la exportación 206 para que AGL actualice su copia sin esperar la bajada):
--   fn_maq_agl_tickets_mover(p)   proceso y/o estado (cerrar / reabrir) de uno o varios tickets (resultado por ticket)
--   fn_maq_agl_horometro_editar(p) equipo, turno, HI, HF, operador, comentario, horas hombre (+ reparto de horas)
--   fn_maq_agl_labor_editar(p)    labor y su detalle ACTUALIZANDO EN SITIO (conserva ids; agrega y quita renglones)
--   fn_maq_agl_eliminar(p)        ticket / horómetro / labor / renglón; guarda copia de lo borrado en la bitácora
-- Concurrencia optimista: AGL manda el `updated_at` que vio; si cambió en campo → error MQ409 «cambió en campo».
-- Auditoría: tabla maq_agl_operaciones (quién de AGL, cuándo, antes → después, resultado) + log_auditoria (accion «AGL <usuario>»).
-- Un ticket NOTIFICADO es de solo lectura: tocarlo (o dejarlo en ese proceso) exige `puede_notificado = true`, que AGL manda
-- solo a quien tiene su permiso propio «Maquinaria · Notificado».
--
-- Patch por texto a fn_puede_escribir_en_ticket (marca «209:agl»): los disparadores de reparto de horas la consultan y el
-- usuario técnico no es de ningún ticket. Solo se abre DENTRO de estas funciones (ajuste local de transacción) y solo si quien
-- llama pasa la guardia. RE-CORRIDAS: si se vuelve a correr 42/43/50/53 → correr la 209 otra vez. Idempotente.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- ---------------------------------------------------------------- guardia y ayudas

create or replace function public._maq_exigir_agl_editar()
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.' using errcode = '42501';
    end if;
    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego_agl', 'publicar')) then
        raise exception 'El usuario técnico no tiene permiso para modificar Maquinaria: se necesita Conexión AGL · publicar.'
            using errcode = '42501';
    end if;
end $$;
revoke execute on function public._maq_exigir_agl_editar() from public, anon, authenticated;

-- ¿Estamos dentro de una edición hecha desde AGL por quien tiene permiso?
create or replace function public._maq_agl_en_curso()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select coalesce(current_setting('app.maq_agl', true), '') = 'on'
       and (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego_agl', 'publicar'))
$$;
revoke execute on function public._maq_agl_en_curso() from public, anon;
grant  execute on function public._maq_agl_en_curso() to authenticated;

create table if not exists public.maq_agl_operaciones (
    op          uuid primary key,
    funcion     text not null,
    agl_usuario text,
    usuario_id  uuid default auth.uid(),
    objetivo    jsonb,
    antes       jsonb,
    despues     jsonb,
    resultado   jsonb,
    creado_en   timestamptz not null default now()
);
comment on table public.maq_agl_operaciones is '209: bitácora de lo que AGL cambió en Maquinaria (quién de AGL, antes y después). Solo la leen/escriben las funciones fn_maq_agl_*.';
alter table public.maq_agl_operaciones enable row level security;
revoke all on public.maq_agl_operaciones from anon, authenticated;
create index if not exists maq_agl_operaciones_creado_idx on public.maq_agl_operaciones (creado_en desc);

-- op obligatorio; devuelve el resultado ya guardado si esa operación ya se hizo (reintento seguro)
create or replace function public._maq_agl_inicio(p jsonb, p_funcion text, out v_op uuid, out v_previo jsonb)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
    perform public._maq_exigir_agl_editar();
    begin
        v_op := nullif(p ->> 'op', '')::uuid;
    exception when others then
        v_op := null;
    end;
    if v_op is null then
        raise exception 'Falta el identificador de la operación (op).' using errcode = '22023';
    end if;
    select o.resultado into v_previo from public.maq_agl_operaciones o where o.op = v_op;
    perform set_config('app.maq_agl', 'on', true);
end $$;
revoke execute on function public._maq_agl_inicio(jsonb, text) from public, anon, authenticated;

create or replace function public._maq_agl_cerrar_op(p_op uuid, p_funcion text, p_agl text, p_objetivo jsonb, p_antes jsonb, p_despues jsonb, p_res jsonb)
returns void language sql security definer set search_path = public, pg_temp as $$
    insert into public.maq_agl_operaciones (op, funcion, agl_usuario, objetivo, antes, despues, resultado)
    values (p_op, p_funcion, p_agl, p_objetivo, p_antes, p_despues, p_res)
    on conflict (op) do nothing
$$;
revoke execute on function public._maq_agl_cerrar_op(uuid, text, text, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;

-- Filas como TEXTO JSON exacto de la exportación (misma expresión que fn_maq_exportar: AGL calcula igual su huella)
create or replace function public._maq_agl_filas(p_tabla text, p_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
    if p_tabla not in ('tickets','horometros','registros','registro_detalle') then
        raise exception 'Tabla no permitida: %', p_tabla using errcode = '22023';
    end if;
    execute format($f$select coalesce(jsonb_agg(to_jsonb(j::text) order by x.id::text collate "C"), '[]'::jsonb)
                        from public.%I x, lateral (select to_jsonb(x) - '{}'::text[] as j) q(j)
                       where x.id = any($1)$f$, p_tabla) into v using p_ids;
    return v;
end $$;
revoke execute on function public._maq_agl_filas(text, uuid[]) from public, anon, authenticated;

-- Auditoría de campo por campo (accion «AGL <usuario>»). Se saltan los campos que ya registra fn_audit_horometros.
create or replace function public._maq_agl_auditar(p_tabla text, p_id uuid, p_ticket uuid, p_antes jsonb, p_despues jsonb, p_agl text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare k text;
begin
    for k in select jsonb_object_keys(p_despues) loop
        if k in ('updated_at', 'created_at') then continue; end if;
        if p_tabla = 'horometros' and k in ('horometro_inicial', 'horometro_final', 'equipo_id') then continue; end if;
        if (p_antes -> k) is distinct from (p_despues -> k) then
            insert into public.log_auditoria (tabla, registro_id, campo, valor_anterior, valor_nuevo, accion, usuario_id, ticket_id)
            values (p_tabla, p_id, k, p_antes ->> k, p_despues ->> k, left('AGL ' || coalesce(p_agl, ''), 60), auth.uid(), p_ticket);
        end if;
    end loop;
end $$;
revoke execute on function public._maq_agl_auditar(text, uuid, uuid, jsonb, jsonb, text) from public, anon, authenticated;

-- Los mensajes de los disparadores traen la marca «ticket:<uuid>»: no es para leerla
create or replace function public._maq_agl_mensaje(p_msg text)
returns text language sql immutable as $$
    select btrim(regexp_replace(coalesce(p_msg, ''), '\s*ticket:[0-9a-f-]{36}\s*$', ''))
$$;
revoke execute on function public._maq_agl_mensaje(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- parche a fn_puede_escribir_en_ticket
do $$
declare
    v_def text;
begin
    v_def := replace(pg_get_functiondef('public.fn_puede_escribir_en_ticket(uuid,text,text)'::regprocedure), E'\r', '');
    if position('209:agl' in v_def) > 0 then
        return;
    end if;
    if (length(v_def) - length(replace(v_def, E'select public.fn_es_admin()\n', ''))) / length(E'select public.fn_es_admin()\n') <> 1 then
        raise exception '209: fn_puede_escribir_en_ticket no tiene la forma esperada (1 aparición de «select public.fn_es_admin()»)';
    end if;
    execute replace(v_def, E'select public.fn_es_admin()\n', E'select public.fn_es_admin() or public._maq_agl_en_curso()   -- 209:agl\n');
end $$;

-- ---------------------------------------------------------------- 1 · mover proceso / cerrar / reabrir tickets
create or replace function public.fn_maq_agl_tickets_mover(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_op uuid; v_prev jsonb;
    v_agl text := nullif(p ->> 'agl_usuario', '');
    v_ids uuid[];
    v_proceso public.proceso_ticket;
    v_estado  public.estado_ticket;
    v_notif   boolean := coalesce((p ->> 'puede_notificado')::boolean, false);
    v_esp     jsonb := coalesce(p -> 'esperado', '{}'::jsonb);
    v_id uuid; v_t public.tickets%rowtype; v_n public.tickets%rowtype;
    v_res jsonb := '[]'::jsonb; v_antes jsonb := '[]'::jsonb; v_despues jsonb := '[]'::jsonb;
    v_cambiados uuid[] := '{}'; v_ok integer := 0; v_msg text;
begin
    select i.v_op, i.v_previo into v_op, v_prev from public._maq_agl_inicio(p, 'tickets_mover') i;
    if v_prev is not null then
        return v_prev || jsonb_build_object('repetida', true);
    end if;
    begin
        select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(coalesce(p -> 'ids', '[]'::jsonb)) x;
        v_proceso := nullif(p ->> 'proceso', '')::public.proceso_ticket;
        v_estado  := nullif(p ->> 'estado', '')::public.estado_ticket;
    exception when others then
        raise exception 'Datos no válidos: revisa los tickets, el proceso (REGISTRADO, REVISANDO, PENDIENTE_APROBACION, NOTIFICADO) o el estado (ABIERTO, CERRADO).' using errcode = '22023';
    end;
    if v_ids is null or array_length(v_ids, 1) is null then
        raise exception 'No se recibió ningún ticket.' using errcode = '22023';
    end if;
    if v_proceso is null and v_estado is null then
        raise exception 'Indica al menos un cambio: proceso o estado.' using errcode = '22023';
    end if;

    foreach v_id in array v_ids loop
        begin
            select * into v_t from public.tickets where id = v_id for update;
            if not found then
                raise exception 'El ticket ya no existe en campo.' using errcode = 'P0001';
            end if;
            if v_esp ? v_id::text and (v_esp ->> v_id::text)::timestamptz is distinct from v_t.updated_at then
                raise exception 'El ticket % cambió en campo desde que lo bajaste. Vuelve a bajar y repite el cambio.', v_t.codigo using errcode = 'MQ409';
            end if;
            if not v_notif and (v_t.proceso = 'NOTIFICADO' or v_proceso = 'NOTIFICADO') then
                raise exception 'El ticket % está o quedaría «Notificado» (solo lectura). Se necesita el permiso «Maquinaria · Notificado».', v_t.codigo using errcode = '42501';
            end if;
            if (v_proceso is null or v_t.proceso = v_proceso) and (v_estado is null or v_t.estado = v_estado) then
                v_res := v_res || jsonb_build_object('id', v_id, 'codigo', v_t.codigo, 'ok', true, 'sin_cambio', true);
                v_ok := v_ok + 1;
                continue;
            end if;
            update public.tickets t
               set proceso    = coalesce(v_proceso, t.proceso),
                   estado     = coalesce(v_estado, t.estado),
                   cerrado_at = case when v_estado = 'CERRADO' and t.estado <> 'CERRADO' then now()
                                     when v_estado = 'ABIERTO' then null else t.cerrado_at end,
                   cerrado_by = case when v_estado = 'CERRADO' and t.estado <> 'CERRADO' then auth.uid()
                                     when v_estado = 'ABIERTO' then null else t.cerrado_by end
             where t.id = v_id
            returning * into v_n;
            perform public._maq_agl_auditar('tickets', v_id, v_id, to_jsonb(v_t), to_jsonb(v_n), v_agl);
            v_antes   := v_antes   || jsonb_build_object('id', v_id, 'proceso', v_t.proceso, 'estado', v_t.estado);
            v_despues := v_despues || jsonb_build_object('id', v_id, 'proceso', v_n.proceso, 'estado', v_n.estado);
            v_cambiados := v_cambiados || v_id;
            v_res := v_res || jsonb_build_object('id', v_id, 'codigo', v_t.codigo, 'ok', true);
            v_ok := v_ok + 1;
        exception when others then
            get stacked diagnostics v_msg = message_text;
            v_res := v_res || jsonb_build_object('id', v_id, 'codigo', v_t.codigo, 'ok', false,
                'error', public._maq_agl_mensaje(v_msg), 'conflicto', sqlstate = 'MQ409');
        end;
    end loop;

    v_msg := null;
    declare v_out jsonb;
    begin
        v_out := jsonb_build_object('ok', true, 'op', v_op, 'pedidos', array_length(v_ids, 1), 'hechos', v_ok,
                                    'cambiados', coalesce(array_length(v_cambiados, 1), 0), 'resultados', v_res,
                                    'filas', jsonb_build_object('tickets', public._maq_agl_filas('tickets', v_ids)));
        perform public._maq_agl_cerrar_op(v_op, 'tickets_mover', v_agl,
                    jsonb_build_object('ids', v_ids, 'proceso', v_proceso, 'estado', v_estado), v_antes, v_despues, v_out);
        return v_out;
    end;
end $$;
revoke execute on function public.fn_maq_agl_tickets_mover(jsonb) from public, anon;
grant  execute on function public.fn_maq_agl_tickets_mover(jsonb) to authenticated;

-- ---------------------------------------------------------------- 2 · editar horómetro
create or replace function public.fn_maq_agl_horometro_editar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_op uuid; v_prev jsonb;
    v_agl text := nullif(p ->> 'agl_usuario', '');
    v_notif boolean := coalesce((p ->> 'puede_notificado')::boolean, false);
    v_c jsonb := coalesce(p -> 'cambios', '{}'::jsonb);
    v_id uuid; v_h public.horometros%rowtype; v_n public.horometros%rowtype; v_t public.tickets%rowtype;
    v_k text; v_hi numeric; v_hf numeric; v_hh numeric;
    v_avisos jsonb := '[]'::jsonb; v_prev_hf numeric; v_labores numeric;
    v_regs uuid[]; v_dets uuid[]; v_out jsonb; v_cod text;
begin
    select i.v_op, i.v_previo into v_op, v_prev from public._maq_agl_inicio(p, 'horometro_editar') i;
    if v_prev is not null then
        return v_prev || jsonb_build_object('repetida', true);
    end if;
    begin v_id := (p ->> 'id')::uuid; exception when others then v_id := null; end;
    select * into v_h from public.horometros where id = v_id for update;
    if not found then
        raise exception 'Esa lectura de horómetro ya no existe en campo.' using errcode = 'P0001';
    end if;
    select * into v_t from public.tickets where id = v_h.ticket_id;
    if nullif(p ->> 'esperado', '') is not null and (p ->> 'esperado')::timestamptz is distinct from v_h.updated_at then
        raise exception 'La lectura cambió en campo desde que la bajaste. Vuelve a bajar y repite el cambio.' using errcode = 'MQ409';
    end if;
    if v_t.proceso = 'NOTIFICADO' and not v_notif then
        raise exception 'El ticket % está «Notificado» (solo lectura). Se necesita el permiso «Maquinaria · Notificado».', v_t.codigo using errcode = '42501';
    end if;
    for v_k in select jsonb_object_keys(v_c) loop
        if v_k not in ('equipo_id','turno','horometro_inicial','horometro_final','operador_id','comentario','horas_hombre') then
            raise exception 'El campo «%» no se puede editar en un horómetro.', v_k using errcode = '22023';
        end if;
    end loop;

    -- mismas reglas que la pantalla de AgroNoti (src/lib/horometro/validacion.ts)
    begin
        v_hi := case when v_c ? 'horometro_inicial' then (v_c ->> 'horometro_inicial')::numeric else v_h.horometro_inicial end;
        v_hf := case when v_c ? 'horometro_final'   then (v_c ->> 'horometro_final')::numeric   else v_h.horometro_final end;
        v_hh := case when v_c ? 'horas_hombre'      then (v_c ->> 'horas_hombre')::numeric      else v_h.horas_hombre end;
    exception when others then
        raise exception 'Una lectura u hora no es un número válido.' using errcode = '22023';
    end;
    if v_c ? 'equipo_id' and not exists (select 1 from public.equipos e where e.id = nullif(v_c ->> 'equipo_id', '')::uuid) then
        raise exception 'Selecciona un equipo que exista en el catálogo.' using errcode = '22023';
    end if;
    if v_c ? 'operador_id' and nullif(v_c ->> 'operador_id', '') is not null
       and not exists (select 1 from public.operadores o where o.id = (v_c ->> 'operador_id')::uuid) then
        raise exception 'Selecciona un operador que exista en el catálogo.' using errcode = '22023';
    end if;
    if v_hi is null then raise exception 'Escribe la lectura inicial del horómetro.' using errcode = '22023'; end if;
    if v_hf is null then raise exception 'Escribe la lectura final del horómetro.' using errcode = '22023'; end if;
    if v_hi < 0 then raise exception 'La lectura inicial no puede ser negativa.' using errcode = '22023'; end if;
    if v_hf < v_hi then raise exception 'El horómetro final no puede ser menor al inicial.' using errcode = '22023'; end if;
    if v_c ? 'horas_hombre' then
        if v_hh is null then raise exception 'Las horas hombre son obligatorias.' using errcode = '22023'; end if;
        if v_hh <= 0 then raise exception 'Las horas hombre tienen que ser mayores que cero.' using errcode = '22023'; end if;
        if v_hh > 24 then raise exception 'Una jornada no pasa de 24 horas. Revisa si sobra un dígito.' using errcode = '22023'; end if;
    end if;

    begin
        update public.horometros h
           set equipo_id         = case when v_c ? 'equipo_id'   then (v_c ->> 'equipo_id')::uuid else h.equipo_id end,
               turno             = case when v_c ? 'turno'       then (v_c ->> 'turno')::public.turno_tipo else h.turno end,
               horometro_inicial = v_hi,
               horometro_final   = v_hf,
               horas_hombre      = v_hh,
               operador_id       = case when v_c ? 'operador_id' then nullif(v_c ->> 'operador_id', '')::uuid else h.operador_id end,
               comentario        = case when v_c ? 'comentario'  then nullif(btrim(v_c ->> 'comentario'), '') else h.comentario end
         where h.id = v_id
        returning * into v_n;
    exception when invalid_text_representation then
        raise exception 'El turno no es válido.' using errcode = '22023';
    end;

    perform public._maq_agl_auditar('horometros', v_id, v_h.ticket_id, to_jsonb(v_h), to_jsonb(v_n), v_agl);

    -- avisos (no bloquean, como en la pantalla de campo)
    select e.codigo into v_cod from public.equipos e where e.id = v_n.equipo_id;
    select h2.horometro_final into v_prev_hf from public.horometros h2
     where h2.equipo_id = v_n.equipo_id and h2.id <> v_id
       and (h2.fecha < v_n.fecha or (h2.fecha = v_n.fecha and h2.horometro_final <= v_n.horometro_inicial))
     order by h2.fecha desc, h2.horometro_final desc limit 1;
    if v_prev_hf is not null and abs(v_n.horometro_inicial - v_prev_hf) > 0.05 then
        v_avisos := v_avisos || to_jsonb(format('No sigue la secuencia: la lectura anterior de %s terminó en %s y esta empieza en %s.', v_cod, v_prev_hf, v_n.horometro_inicial));
    end if;
    select coalesce(sum(r.horas_notificadas), 0) into v_labores from public.registros r where r.horometro_id = v_id;
    if v_labores > coalesce(v_n.horas_maquina, 0) + 0.005 then
        v_avisos := v_avisos || to_jsonb(format('Las labores de esta lectura suman %s h y el horómetro ahora da %s h.', v_labores, v_n.horas_maquina));
    end if;

    select coalesce(array_agg(r.id), '{}') into v_regs from public.registros r where r.horometro_id = v_id;
    select coalesce(array_agg(d.id), '{}') into v_dets from public.registro_detalle d where d.registro_id = any(v_regs);
    v_out := jsonb_build_object('ok', true, 'op', v_op, 'avisos', v_avisos,
                 'filas', jsonb_build_object('horometros', public._maq_agl_filas('horometros', array[v_id]),
                                             'registros', public._maq_agl_filas('registros', v_regs),
                                             'registro_detalle', public._maq_agl_filas('registro_detalle', v_dets),
                                             'tickets', public._maq_agl_filas('tickets', array[v_h.ticket_id])));
    perform public._maq_agl_cerrar_op(v_op, 'horometro_editar', v_agl, jsonb_build_object('id', v_id, 'cambios', v_c), to_jsonb(v_h), to_jsonb(v_n), v_out);
    return v_out;
end $$;
revoke execute on function public.fn_maq_agl_horometro_editar(jsonb) from public, anon;
grant  execute on function public.fn_maq_agl_horometro_editar(jsonb) to authenticated;

-- ---------------------------------------------------------------- 3 · editar labor y su detalle (en sitio)
create or replace function public.fn_maq_agl_labor_editar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_op uuid; v_prev jsonb;
    v_agl text := nullif(p ->> 'agl_usuario', '');
    v_notif boolean := coalesce((p ->> 'puede_notificado')::boolean, false);
    v_r jsonb := coalesce(p -> 'registro', '{}'::jsonb);
    v_d jsonb := p -> 'detalle';
    v_id uuid; v_reg public.registros%rowtype; v_new public.registros%rowtype; v_t public.tickets%rowtype;
    v_k text; v_item jsonb; v_did uuid; v_det public.registro_detalle%rowtype;
    v_antes_det jsonb; v_quedan uuid[] := '{}'; v_borrar uuid[]; v_nuevos uuid[] := '{}';
    v_labor uuid; v_tarea uuid; v_fis uuid; v_imp uuid; v_hn numeric;
    v_regs uuid[]; v_dets uuid[]; v_out jsonb; v_nuevo uuid;
begin
    select i.v_op, i.v_previo into v_op, v_prev from public._maq_agl_inicio(p, 'labor_editar') i;
    if v_prev is not null then
        return v_prev || jsonb_build_object('repetida', true);
    end if;
    begin v_id := (p ->> 'registro_id')::uuid; exception when others then v_id := null; end;
    select * into v_reg from public.registros where id = v_id for update;
    if not found then
        raise exception 'Esa labor ya no existe en campo.' using errcode = 'P0001';
    end if;
    select * into v_t from public.tickets where id = v_reg.ticket_id;
    if nullif(p ->> 'esperado', '') is not null and (p ->> 'esperado')::timestamptz is distinct from v_reg.updated_at then
        raise exception 'La labor cambió en campo desde que la bajaste. Vuelve a bajar y repite el cambio.' using errcode = 'MQ409';
    end if;
    if v_t.proceso = 'NOTIFICADO' and not v_notif then
        raise exception 'El ticket % está «Notificado» (solo lectura). Se necesita el permiso «Maquinaria · Notificado».', v_t.codigo using errcode = '42501';
    end if;
    for v_k in select jsonb_object_keys(v_r) loop
        if v_k not in ('labor_id','tarea_id','implemento_id','implemento_fisico_id','horas_notificadas','comentarios') then
            raise exception 'El campo «%» no se puede editar en una labor.', v_k using errcode = '22023';
        end if;
    end loop;

    v_labor := case when v_r ? 'labor_id' then nullif(v_r ->> 'labor_id', '')::uuid else v_reg.labor_id end;
    v_tarea := case when v_r ? 'tarea_id' then nullif(v_r ->> 'tarea_id', '')::uuid else v_reg.tarea_id end;
    v_fis   := case when v_r ? 'implemento_fisico_id' then nullif(v_r ->> 'implemento_fisico_id', '')::uuid else v_reg.implemento_fisico_id end;
    -- Igual que AgroNoti: con código físico el implemento se deja vacío y lo rellena el disparador de la base
    v_imp   := case when v_r ? 'implemento_id' then nullif(v_r ->> 'implemento_id', '')::uuid
                    when v_r ? 'implemento_fisico_id' and v_fis is not null then null
                    else v_reg.implemento_id end;
    v_hn    := case when v_r ? 'horas_notificadas' then nullif(v_r ->> 'horas_notificadas', '')::numeric else v_reg.horas_notificadas end;
    if not exists (select 1 from public.labores l where l.id = v_labor) then
        raise exception 'Selecciona una labor que exista en el catálogo.' using errcode = '22023';
    end if;
    if (v_labor is distinct from v_reg.labor_id or v_tarea is distinct from v_reg.tarea_id) and v_tarea is not null
       and exists (select 1 from public.labores_tareas lt where lt.labor_id = v_labor)
       and not exists (select 1 from public.labores_tareas lt where lt.labor_id = v_labor and lt.tarea_id = v_tarea) then
        raise exception 'Esa tarea SAP no corresponde a la labor elegida.' using errcode = '22023';
    end if;
    if v_fis is not null and not exists (select 1 from public.implementos_fisicos f where f.id = v_fis) then
        raise exception 'Ese implemento físico no existe en el catálogo.' using errcode = '22023';
    end if;

    update public.registros r
       set labor_id = v_labor, tarea_id = v_tarea, implemento_id = v_imp, implemento_fisico_id = v_fis,
           horas_notificadas = v_hn,
           comentarios = case when v_r ? 'comentarios' then nullif(btrim(v_r ->> 'comentarios'), '') else r.comentarios end
     where r.id = v_id
    returning * into v_new;
    perform public._maq_agl_auditar('registros', v_id, v_reg.ticket_id, to_jsonb(v_reg), to_jsonb(v_new), v_agl);

    select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at, d.id), '[]'::jsonb) into v_antes_det from public.registro_detalle d where d.registro_id = v_id;

    if v_d is not null then
        if jsonb_typeof(v_d) <> 'array' or jsonb_array_length(v_d) = 0 then
            raise exception 'Una labor necesita al menos un renglón de lote.' using errcode = '22023';
        end if;
        for v_item in select * from jsonb_array_elements(v_d) loop
            if nullif(v_item ->> 'id', '') is not null then
                v_did := (v_item ->> 'id')::uuid;
                select * into v_det from public.registro_detalle where id = v_did and registro_id = v_id for update;
                if not found then
                    raise exception 'Un renglón ya no pertenece a esta labor (cambió en campo). Vuelve a bajar.' using errcode = 'MQ409';
                end if;
                update public.registro_detalle d
                   set lote_temporada_id = case when v_item ? 'lote_temporada_id' then (v_item ->> 'lote_temporada_id')::uuid else d.lote_temporada_id end,
                       avance_mz   = case when v_item ? 'avance_mz'   then nullif(v_item ->> 'avance_mz', '')::numeric else d.avance_mz end,
                       ciclo       = case when v_item ? 'ciclo'       then nullif(v_item ->> 'ciclo', '')::integer else d.ciclo end,
                       etapa       = case when v_item ? 'etapa'       then nullif(v_item ->> 'etapa', '')::smallint else d.etapa end,
                       con_moto    = case when v_item ? 'con_moto'    then (v_item ->> 'con_moto')::boolean else d.con_moto end,
                       proveedor_plastico_id = case when v_item ? 'proveedor_plastico_id' then nullif(v_item ->> 'proveedor_plastico_id', '')::uuid else d.proveedor_plastico_id end,
                       proveedor_manguera_id = case when v_item ? 'proveedor_manguera_id' then nullif(v_item ->> 'proveedor_manguera_id', '')::uuid else d.proveedor_manguera_id end,
                       comentarios = case when v_item ? 'comentarios' then nullif(btrim(v_item ->> 'comentarios'), '') else d.comentarios end,
                       horas_maquina = case when v_item ? 'horas_maquina' then nullif(v_item ->> 'horas_maquina', '')::numeric else d.horas_maquina end,
                       horas_manual  = case when v_item ? 'horas_manual'  then (v_item ->> 'horas_manual')::boolean else d.horas_manual end
                 where d.id = v_did;
                v_quedan := v_quedan || v_did;
            else
                if nullif(v_item ->> 'lote_temporada_id', '') is null then
                    raise exception 'Cada renglón necesita su lote.' using errcode = '22023';
                end if;
                insert into public.registro_detalle (registro_id, lote_temporada_id, avance_mz, ciclo, etapa, con_moto,
                                                     proveedor_plastico_id, proveedor_manguera_id, comentarios, horas_maquina, horas_manual, usuario_id, fecha)
                values (v_id, (v_item ->> 'lote_temporada_id')::uuid, nullif(v_item ->> 'avance_mz', '')::numeric,
                        coalesce(nullif(v_item ->> 'ciclo', '')::integer, 1), nullif(v_item ->> 'etapa', '')::smallint,
                        coalesce((v_item ->> 'con_moto')::boolean, false),
                        nullif(v_item ->> 'proveedor_plastico_id', '')::uuid, nullif(v_item ->> 'proveedor_manguera_id', '')::uuid,
                        nullif(btrim(v_item ->> 'comentarios'), ''), coalesce(nullif(v_item ->> 'horas_maquina', '')::numeric, 0),
                        coalesce((v_item ->> 'horas_manual')::boolean, false), v_reg.usuario_id, v_reg.fecha)
                returning id into v_nuevo;
                v_nuevos := v_nuevos || v_nuevo;
                v_quedan := v_quedan || v_nuevo;
            end if;
        end loop;
        -- detalle_parcial = true: solo se tocan los renglones enviados (editar UN renglón sin mandar los demás); si no, la lista es completa
        if coalesce((p ->> 'detalle_parcial')::boolean, false) then
            v_borrar := '{}';
        else
            select coalesce(array_agg(d.id), '{}') into v_borrar from public.registro_detalle d where d.registro_id = v_id and d.id <> all(v_quedan);
        end if;
        if array_length(v_borrar, 1) is not null then
            delete from public.registro_detalle where id = any(v_borrar);
        end if;
    end if;

    -- El reparto de horas se recalcula con el horómetro ya completo (igual que la pantalla de campo)
    perform public.fn_prorratear_horas_horometro(v_reg.horometro_id);
    update public.registros set comentarios = comentarios where id = v_id;   -- toca updated_at aunque solo cambiara el detalle

    select coalesce(array_agg(r.id), '{}') into v_regs from public.registros r where r.horometro_id = v_reg.horometro_id;
    select coalesce(array_agg(d.id), '{}') into v_dets from public.registro_detalle d where d.registro_id = any(v_regs);
    v_out := jsonb_build_object('ok', true, 'op', v_op,
                 'detalle_ids', (select coalesce(jsonb_agg(d.id order by d.created_at, d.id), '[]'::jsonb) from public.registro_detalle d where d.registro_id = v_id),
                 'detalle_nuevos', to_jsonb(v_nuevos), 'detalle_eliminados', to_jsonb(coalesce(v_borrar, '{}')),
                 'filas', jsonb_build_object('registros', public._maq_agl_filas('registros', v_regs),
                                             'registro_detalle', public._maq_agl_filas('registro_detalle', v_dets),
                                             'horometros', public._maq_agl_filas('horometros', array[v_reg.horometro_id])));
    perform public._maq_agl_cerrar_op(v_op, 'labor_editar', v_agl, jsonb_build_object('registro_id', v_id, 'registro', v_r, 'detalle', v_d),
        jsonb_build_object('registro', to_jsonb(v_reg), 'detalle', v_antes_det),
        jsonb_build_object('registro', to_jsonb(v_new),
                           'detalle', (select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at, d.id), '[]'::jsonb) from public.registro_detalle d where d.registro_id = v_id)),
        v_out);
    return v_out;
end $$;
revoke execute on function public.fn_maq_agl_labor_editar(jsonb) from public, anon;
grant  execute on function public.fn_maq_agl_labor_editar(jsonb) to authenticated;

-- ---------------------------------------------------------------- 4 · eliminar
create or replace function public.fn_maq_agl_eliminar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_op uuid; v_prev jsonb;
    v_agl text := nullif(p ->> 'agl_usuario', '');
    v_notif boolean := coalesce((p ->> 'puede_notificado')::boolean, false);
    v_con boolean := coalesce((p ->> 'con_contenido')::boolean, false);
    v_tipo text := p ->> 'tipo';
    v_id uuid; v_esp timestamptz := nullif(p ->> 'esperado', '')::timestamptz;
    v_ticket uuid; v_horo uuid; v_cod text; v_proc public.proceso_ticket; v_upd timestamptz;
    v_horos uuid[]; v_regs uuid[]; v_dets uuid[]; v_copia jsonb; v_out jsonb; v_n integer;
    v_filas jsonb := '{}'::jsonb; v_regid uuid;
begin
    select i.v_op, i.v_previo into v_op, v_prev from public._maq_agl_inicio(p, 'eliminar') i;
    if v_prev is not null then
        return v_prev || jsonb_build_object('repetida', true);
    end if;
    if v_tipo is null or v_tipo not in ('ticket', 'horometro', 'registro', 'detalle') then
        raise exception 'Qué eliminar: ticket, horometro, registro o detalle.' using errcode = '22023';
    end if;
    begin v_id := (p ->> 'id')::uuid; exception when others then v_id := null; end;

    if v_tipo = 'ticket' then
        select t.id, t.codigo, t.proceso, t.updated_at into v_ticket, v_cod, v_proc, v_upd from public.tickets t where t.id = v_id for update;
    elsif v_tipo = 'horometro' then
        select h.ticket_id, h.updated_at into v_ticket, v_upd from public.horometros h where h.id = v_id for update;
    elsif v_tipo = 'registro' then
        select r.ticket_id, r.horometro_id, r.updated_at into v_ticket, v_horo, v_upd from public.registros r where r.id = v_id for update;
    else
        select r.ticket_id, r.horometro_id, r.updated_at into v_ticket, v_horo, v_upd
          from public.registro_detalle d join public.registros r on r.id = d.registro_id where d.id = v_id for update of d;
    end if;
    if v_ticket is null then
        raise exception 'Eso ya no existe en campo.' using errcode = 'P0001';
    end if;
    if v_esp is not null and v_upd is distinct from v_esp then
        raise exception 'Cambió en campo desde que lo bajaste. Vuelve a bajar y repite el cambio.' using errcode = 'MQ409';
    end if;
    select t.codigo, t.proceso into v_cod, v_proc from public.tickets t where t.id = v_ticket;
    if v_proc = 'NOTIFICADO' and not v_notif then
        raise exception 'El ticket % está «Notificado» (solo lectura). Se necesita el permiso «Maquinaria · Notificado».', v_cod using errcode = '42501';
    end if;

    if v_tipo = 'ticket' then
        select coalesce(array_agg(h.id), '{}') into v_horos from public.horometros h where h.ticket_id = v_ticket;
        select coalesce(array_agg(r.id), '{}') into v_regs  from public.registros r   where r.ticket_id = v_ticket;
        select coalesce(array_agg(d.id), '{}') into v_dets  from public.registro_detalle d where d.registro_id = any(v_regs);
        if array_length(v_horos, 1) is not null and not v_con then
            raise exception 'El ticket % tiene % equipo(s) registrado(s). Para eliminarlo con todo su contenido confirma «Eliminar también sus equipos».',
                v_cod, array_length(v_horos, 1) using errcode = 'P0001';
        end if;
        v_copia := jsonb_build_object('ticket', (select to_jsonb(t) from public.tickets t where t.id = v_ticket),
                    'horometros', (select coalesce(jsonb_agg(to_jsonb(h)), '[]') from public.horometros h where h.id = any(v_horos)),
                    'registros', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.registros r where r.id = any(v_regs)),
                    'registro_detalle', (select coalesce(jsonb_agg(to_jsonb(d)), '[]') from public.registro_detalle d where d.id = any(v_dets)));
        -- primero el contenido: el disparador «solo vacíos» del ticket no debe verlo (la decisión ya la tomó AGL)
        delete from public.horometros where ticket_id = v_ticket;
        update public.log_auditoria set ticket_id = null where ticket_id = v_ticket;
        delete from public.tickets where id = v_ticket;
        v_out := jsonb_build_object('ok', true, 'op', v_op, 'eliminados', jsonb_build_object('tickets', jsonb_build_array(v_ticket),
                    'horometros', to_jsonb(v_horos), 'registros', to_jsonb(v_regs), 'registro_detalle', to_jsonb(v_dets)), 'filas', v_filas);
    elsif v_tipo = 'horometro' then
        select coalesce(array_agg(r.id), '{}') into v_regs from public.registros r where r.horometro_id = v_id;
        select coalesce(array_agg(d.id), '{}') into v_dets from public.registro_detalle d where d.registro_id = any(v_regs);
        v_copia := jsonb_build_object('horometro', (select to_jsonb(h) from public.horometros h where h.id = v_id),
                    'registros', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.registros r where r.id = any(v_regs)),
                    'registro_detalle', (select coalesce(jsonb_agg(to_jsonb(d)), '[]') from public.registro_detalle d where d.id = any(v_dets)));
        delete from public.horometros where id = v_id;
        update public.tickets set updated_at = now() where id = v_ticket;
        v_out := jsonb_build_object('ok', true, 'op', v_op, 'eliminados', jsonb_build_object('horometros', jsonb_build_array(v_id),
                    'registros', to_jsonb(v_regs), 'registro_detalle', to_jsonb(v_dets)),
                    'filas', jsonb_build_object('tickets', public._maq_agl_filas('tickets', array[v_ticket])));
    elsif v_tipo = 'registro' then
        select coalesce(array_agg(d.id), '{}') into v_dets from public.registro_detalle d where d.registro_id = v_id;
        v_copia := jsonb_build_object('registro', (select to_jsonb(r) from public.registros r where r.id = v_id),
                    'registro_detalle', (select coalesce(jsonb_agg(to_jsonb(d)), '[]') from public.registro_detalle d where d.id = any(v_dets)));
        delete from public.registros where id = v_id;
        perform public.fn_prorratear_horas_horometro(v_horo);
        select coalesce(array_agg(r.id), '{}') into v_regs from public.registros r where r.horometro_id = v_horo;
        select coalesce(array_agg(d.id), '{}') into v_horos from public.registro_detalle d where d.registro_id = any(v_regs);
        v_out := jsonb_build_object('ok', true, 'op', v_op, 'eliminados', jsonb_build_object('registros', jsonb_build_array(v_id), 'registro_detalle', to_jsonb(v_dets)),
                    'filas', jsonb_build_object('registros', public._maq_agl_filas('registros', v_regs),
                                                'registro_detalle', public._maq_agl_filas('registro_detalle', v_horos)));
    else
        select count(*) into v_n from public.registro_detalle d where d.registro_id = (select registro_id from public.registro_detalle where id = v_id);
        if v_n <= 1 then
            raise exception 'Es el único renglón de la labor: elimina la labor completa.' using errcode = 'P0001';
        end if;
        select d.registro_id into v_regid from public.registro_detalle d where d.id = v_id;
        v_copia := jsonb_build_object('registro_detalle', (select to_jsonb(d) from public.registro_detalle d where d.id = v_id));
        delete from public.registro_detalle where id = v_id;
        perform public.fn_prorratear_horas_horometro(v_horo);
        update public.registros set comentarios = comentarios where id = v_regid;
        select coalesce(array_agg(r.id), '{}') into v_regs from public.registros r where r.horometro_id = v_horo;
        select coalesce(array_agg(d.id), '{}') into v_dets from public.registro_detalle d where d.registro_id = any(v_regs);
        v_out := jsonb_build_object('ok', true, 'op', v_op, 'eliminados', jsonb_build_object('registro_detalle', jsonb_build_array(v_id)),
                    'filas', jsonb_build_object('registros', public._maq_agl_filas('registros', v_regs),
                                                'registro_detalle', public._maq_agl_filas('registro_detalle', v_dets)));
    end if;

    insert into public.log_auditoria (tabla, registro_id, campo, valor_anterior, valor_nuevo, accion, usuario_id, ticket_id)
    values (case v_tipo when 'ticket' then 'tickets' when 'horometro' then 'horometros' when 'registro' then 'registros' else 'registro_detalle' end,
            v_id, 'eliminado', v_cod, null, left('AGL ' || coalesce(v_agl, '') || ' elimina', 60), auth.uid(),
            case when v_tipo = 'ticket' then null else v_ticket end);
    perform public._maq_agl_cerrar_op(v_op, 'eliminar', v_agl, jsonb_build_object('tipo', v_tipo, 'id', v_id, 'ticket', v_cod), v_copia, null, v_out);
    return v_out;
end $$;
revoke execute on function public.fn_maq_agl_eliminar(jsonb) from public, anon;
grant  execute on function public.fn_maq_agl_eliminar(jsonb) to authenticated;

-- ---------------------------------------------------------------- 5 · crear ticket / editar su fecha (jornadas olvidadas o históricas)
create or replace function public.fn_maq_agl_ticket_crear(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_op uuid; v_prev jsonb; v_agl text := nullif(p ->> 'agl_usuario', '');
    v_fecha date; v_dueno uuid; v_nombre text; v_dep text; v_temp uuid; v_id uuid := gen_random_uuid(); v_out jsonb;
    v_proceso public.proceso_ticket := coalesce(nullif(p ->> 'proceso', '')::public.proceso_ticket, 'REGISTRADO');
begin
    select i.v_op, i.v_previo into v_op, v_prev from public._maq_agl_inicio(p, 'ticket_crear') i;
    if v_prev is not null then return v_prev || jsonb_build_object('repetida', true); end if;
    begin v_fecha := (p ->> 'fecha')::date; exception when others then v_fecha := null; end;
    begin v_dueno := (p ->> 'usuario_id')::uuid; exception when others then v_dueno := null; end;
    if v_fecha is null then raise exception 'Escribe la fecha de la jornada.' using errcode = '22023'; end if;
    if v_fecha > (now() at time zone 'America/Tegucigalpa')::date then raise exception 'La jornada no puede ser de una fecha futura.' using errcode = '22023'; end if;
    select nombre, departamento into v_nombre, v_dep from public.perfiles where id = v_dueno;
    if v_nombre is null then raise exception 'Elige la persona dueña del ticket.' using errcode = '22023'; end if;
    v_dep := coalesce(nullif(p ->> 'departamento', ''), v_dep);
    begin v_temp := nullif(p ->> 'temporada_id', '')::uuid; exception when others then v_temp := null; end;
    if v_temp is not null and not exists (select 1 from public.temporadas t where t.id = v_temp) then
        raise exception 'Esa temporada no existe.' using errcode = '22023';
    end if;
    -- mismo formato de código que AgroNotificaciones: AAAAMMDD-nombre-[8 hex]
    insert into public.tickets (id, codigo, fecha, usuario_id, departamento, estado, proceso, temporada_id)
    values (v_id, to_char(v_fecha, 'YYYYMMDD') || '-' ||
            btrim(regexp_replace(translate(lower(v_nombre), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]+', '-', 'g'), '-') || '-[' || substr(md5(random()::text || clock_timestamp()::text), 1, 8) || ']',
            v_fecha, v_dueno, v_dep, 'ABIERTO', v_proceso, v_temp);
    perform public._maq_agl_auditar('tickets', v_id, v_id, '{}'::jsonb, (select to_jsonb(t) from public.tickets t where t.id = v_id), v_agl);
    v_out := jsonb_build_object('ok', true, 'op', v_op, 'id', v_id, 'filas', jsonb_build_object('tickets', public._maq_agl_filas('tickets', array[v_id])));
    perform public._maq_agl_cerrar_op(v_op, 'ticket_crear', v_agl, p - 'op', null, (select to_jsonb(t) from public.tickets t where t.id = v_id), v_out);
    return v_out;
exception when sqlstate 'P0001' then
    raise exception '%', public._maq_agl_mensaje(sqlerrm) using errcode = 'P0001', hint = 'Agrega los equipos en el ticket que ya existe de esa fecha.';
end $$;
revoke execute on function public.fn_maq_agl_ticket_crear(jsonb) from public, anon;
grant  execute on function public.fn_maq_agl_ticket_crear(jsonb) to authenticated;

create or replace function public.fn_maq_agl_ticket_editar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_op uuid; v_prev jsonb; v_agl text := nullif(p ->> 'agl_usuario', ''); v_notif boolean := coalesce((p ->> 'puede_notificado')::boolean, false);
    v_id uuid; v_t public.tickets%rowtype; v_n public.tickets%rowtype; v_fecha date; v_k text; v_c jsonb := coalesce(p -> 'cambios', '{}'::jsonb);
    v_regs uuid[]; v_dets uuid[]; v_hs uuid[]; v_out jsonb;
begin
    select i.v_op, i.v_previo into v_op, v_prev from public._maq_agl_inicio(p, 'ticket_editar') i;
    if v_prev is not null then return v_prev || jsonb_build_object('repetida', true); end if;
    begin v_id := (p ->> 'id')::uuid; exception when others then v_id := null; end;
    select * into v_t from public.tickets where id = v_id for update;
    if not found then raise exception 'Ese ticket ya no existe en campo.' using errcode = 'P0001'; end if;
    if nullif(p ->> 'esperado', '') is not null and (p ->> 'esperado')::timestamptz is distinct from v_t.updated_at then
        raise exception 'El ticket % cambió en campo desde que lo bajaste. Vuelve a bajar y repite el cambio.', v_t.codigo using errcode = 'MQ409';
    end if;
    if v_t.proceso = 'NOTIFICADO' and not v_notif then
        raise exception 'El ticket % está «Notificado» (solo lectura). Se necesita el permiso «Maquinaria · Notificado».', v_t.codigo using errcode = '42501';
    end if;
    for v_k in select jsonb_object_keys(v_c) loop
        if v_k not in ('fecha', 'departamento', 'temporada_id') then
            raise exception 'El campo «%» no se puede editar en un ticket.', v_k using errcode = '22023';
        end if;
    end loop;
    if v_c ? 'fecha' then
        begin v_fecha := (v_c ->> 'fecha')::date; exception when others then v_fecha := null; end;
        if v_fecha is null then raise exception 'Escribe una fecha válida.' using errcode = '22023'; end if;
        if v_fecha > (now() at time zone 'America/Tegucigalpa')::date then raise exception 'La jornada no puede ser de una fecha futura.' using errcode = '22023'; end if;
    end if;
    begin
        update public.tickets t
           set fecha = coalesce(v_fecha, t.fecha),
               departamento = case when v_c ? 'departamento' then nullif(btrim(v_c ->> 'departamento'), '') else t.departamento end,
               temporada_id = case when v_c ? 'temporada_id' then nullif(v_c ->> 'temporada_id', '')::uuid else t.temporada_id end
         where t.id = v_id returning * into v_n;
    exception when sqlstate 'P0001' then
        raise exception '%', public._maq_agl_mensaje(sqlerrm) using errcode = 'P0001';
    end;
    perform public._maq_agl_auditar('tickets', v_id, v_id, to_jsonb(v_t), to_jsonb(v_n), v_agl);
    -- la fecha se propaga a sus horómetros, labores y renglones (disparador): se devuelven para refrescar la copia de AGL
    select coalesce(array_agg(h.id), '{}') into v_hs from public.horometros h where h.ticket_id = v_id;
    select coalesce(array_agg(r.id), '{}') into v_regs from public.registros r where r.ticket_id = v_id;
    select coalesce(array_agg(d.id), '{}') into v_dets from public.registro_detalle d where d.registro_id = any(v_regs);
    v_out := jsonb_build_object('ok', true, 'op', v_op, 'filas', jsonb_build_object('tickets', public._maq_agl_filas('tickets', array[v_id]),
                'horometros', public._maq_agl_filas('horometros', v_hs), 'registros', public._maq_agl_filas('registros', v_regs),
                'registro_detalle', public._maq_agl_filas('registro_detalle', v_dets)));
    perform public._maq_agl_cerrar_op(v_op, 'ticket_editar', v_agl, jsonb_build_object('id', v_id, 'cambios', v_c), to_jsonb(v_t), to_jsonb(v_n), v_out);
    return v_out;
end $$;
revoke execute on function public.fn_maq_agl_ticket_editar(jsonb) from public, anon;
grant  execute on function public.fn_maq_agl_ticket_editar(jsonb) to authenticated;

-- ---------------------------------------------------------------- 6 · agregar un horómetro a un ticket existente
create or replace function public.fn_maq_agl_horometro_crear(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_op uuid; v_prev jsonb; v_agl text := nullif(p ->> 'agl_usuario', ''); v_notif boolean := coalesce((p ->> 'puede_notificado')::boolean, false);
    v_c jsonb := coalesce(p -> 'valores', '{}'::jsonb); v_tk uuid; v_t public.tickets%rowtype; v_id uuid := gen_random_uuid(); v_k text;
    v_hi numeric; v_hf numeric; v_hh numeric; v_out jsonb; v_avisos jsonb := '[]'::jsonb; v_prev_hf numeric; v_cod text;
begin
    select i.v_op, i.v_previo into v_op, v_prev from public._maq_agl_inicio(p, 'horometro_crear') i;
    if v_prev is not null then return v_prev || jsonb_build_object('repetida', true); end if;
    begin v_tk := (p ->> 'ticket_id')::uuid; exception when others then v_tk := null; end;
    select * into v_t from public.tickets where id = v_tk for update;
    if not found then raise exception 'Ese ticket ya no existe en campo.' using errcode = 'P0001'; end if;
    if v_t.proceso = 'NOTIFICADO' and not v_notif then
        raise exception 'El ticket % está «Notificado» (solo lectura). Se necesita el permiso «Maquinaria · Notificado».', v_t.codigo using errcode = '42501';
    end if;
    for v_k in select jsonb_object_keys(v_c) loop
        if v_k not in ('equipo_id','turno','horometro_inicial','horometro_final','operador_id','comentario','horas_hombre') then
            raise exception 'El campo «%» no se puede escribir en un horómetro.', v_k using errcode = '22023';
        end if;
    end loop;
    begin
        v_hi := (v_c ->> 'horometro_inicial')::numeric; v_hf := (v_c ->> 'horometro_final')::numeric; v_hh := coalesce((v_c ->> 'horas_hombre')::numeric, 8);
    exception when others then raise exception 'Una lectura u hora no es un número válido.' using errcode = '22023'; end;
    if nullif(v_c ->> 'equipo_id', '') is null or not exists (select 1 from public.equipos e where e.id = (v_c ->> 'equipo_id')::uuid) then
        raise exception 'Selecciona un equipo que exista en el catálogo.' using errcode = '22023'; end if;
    if nullif(v_c ->> 'operador_id', '') is not null and not exists (select 1 from public.operadores o where o.id = (v_c ->> 'operador_id')::uuid) then
        raise exception 'Selecciona un operador que exista en el catálogo.' using errcode = '22023'; end if;
    if v_hi is null then raise exception 'Escribe la lectura inicial del horómetro.' using errcode = '22023'; end if;
    if v_hf is null then raise exception 'Escribe la lectura final del horómetro.' using errcode = '22023'; end if;
    if v_hi < 0 then raise exception 'La lectura inicial no puede ser negativa.' using errcode = '22023'; end if;
    if v_hf < v_hi then raise exception 'El horómetro final no puede ser menor al inicial.' using errcode = '22023'; end if;
    if v_hh <= 0 then raise exception 'Las horas hombre tienen que ser mayores que cero.' using errcode = '22023'; end if;
    if v_hh > 24 then raise exception 'Una jornada no pasa de 24 horas. Revisa si sobra un dígito.' using errcode = '22023'; end if;
    -- mismo equipo y mismas lecturas ese día: lo frena igual que la pantalla (salida: agregar labores a ese registro o marcar «horómetro malo»)
    if exists (select 1 from public.horometros h where h.equipo_id = (v_c ->> 'equipo_id')::uuid and h.fecha = v_t.fecha
                and h.horometro_inicial = v_hi and h.horometro_final = v_hf) and coalesce((p ->> 'reportar_malo')::boolean, false) is false then
        raise exception 'Ese equipo ya tiene este día las mismas lecturas (% → %). Agrega las labores a ese registro o confirma «Reportar horómetro malo».', v_hi, v_hf using errcode = 'P0001';
    end if;
    insert into public.horometros (id, ticket_id, fecha, turno, equipo_id, horometro_inicial, horometro_final, horas_hombre, operador_id, comentario, usuario_id)
    values (v_id, v_tk, v_t.fecha, coalesce(nullif(v_c ->> 'turno', ''), 'DIURNO')::public.turno_tipo, (v_c ->> 'equipo_id')::uuid, v_hi, v_hf, v_hh,
            nullif(v_c ->> 'operador_id', '')::uuid,
            case when coalesce((p ->> 'reportar_malo')::boolean, false) and position('[Horómetro malo]' in coalesce(v_c ->> 'comentario', '')) = 0
                 then btrim('[Horómetro malo] Lecturas repetidas con otro registro del día. ' || coalesce(v_c ->> 'comentario', ''))
                 else nullif(btrim(v_c ->> 'comentario'), '') end, v_t.usuario_id);
    select e.codigo into v_cod from public.equipos e where e.id = (v_c ->> 'equipo_id')::uuid;
    select h2.horometro_final into v_prev_hf from public.horometros h2
     where h2.equipo_id = (v_c ->> 'equipo_id')::uuid and h2.id <> v_id and (h2.fecha < v_t.fecha or (h2.fecha = v_t.fecha and h2.horometro_final <= v_hi))
     order by h2.fecha desc, h2.horometro_final desc limit 1;
    if v_prev_hf is not null and abs(v_hi - v_prev_hf) > 0.05 then
        v_avisos := v_avisos || to_jsonb(format('No sigue la secuencia: la lectura anterior de %s terminó en %s y esta empieza en %s.', v_cod, v_prev_hf, v_hi));
    end if;
    perform public._maq_agl_auditar('horometros', v_id, v_tk, '{}'::jsonb, (select to_jsonb(h) from public.horometros h where h.id = v_id), v_agl);
    update public.tickets set updated_at = now() where id = v_tk;
    v_out := jsonb_build_object('ok', true, 'op', v_op, 'id', v_id, 'avisos', v_avisos, 'filas', jsonb_build_object('horometros', public._maq_agl_filas('horometros', array[v_id]),
                'tickets', public._maq_agl_filas('tickets', array[v_tk])));
    perform public._maq_agl_cerrar_op(v_op, 'horometro_crear', v_agl, p - 'op', null, (select to_jsonb(h) from public.horometros h where h.id = v_id), v_out);
    return v_out;
end $$;
revoke execute on function public.fn_maq_agl_horometro_crear(jsonb) from public, anon;
grant  execute on function public.fn_maq_agl_horometro_crear(jsonb) to authenticated;

-- ---------------------------------------------------------------- 7 · agregar una labor (con sus renglones) a un horómetro existente
create or replace function public.fn_maq_agl_labor_crear(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_op uuid; v_prev jsonb; v_agl text := nullif(p ->> 'agl_usuario', ''); v_notif boolean := coalesce((p ->> 'puede_notificado')::boolean, false);
    v_r jsonb := coalesce(p -> 'registro', '{}'::jsonb); v_d jsonb := p -> 'detalle'; v_h public.horometros%rowtype; v_t public.tickets%rowtype;
    v_id uuid := gen_random_uuid(); v_item jsonb; v_k text; v_fis uuid; v_imp uuid; v_hn numeric; v_regs uuid[]; v_dets uuid[]; v_out jsonb;
begin
    select i.v_op, i.v_previo into v_op, v_prev from public._maq_agl_inicio(p, 'labor_crear') i;
    if v_prev is not null then return v_prev || jsonb_build_object('repetida', true); end if;
    select * into v_h from public.horometros where id = nullif(p ->> 'horometro_id', '')::uuid for update;
    if not found then raise exception 'Esa lectura de horómetro ya no existe en campo.' using errcode = 'P0001'; end if;
    select * into v_t from public.tickets where id = v_h.ticket_id;
    if v_t.proceso = 'NOTIFICADO' and not v_notif then
        raise exception 'El ticket % está «Notificado» (solo lectura). Se necesita el permiso «Maquinaria · Notificado».', v_t.codigo using errcode = '42501';
    end if;
    for v_k in select jsonb_object_keys(v_r) loop
        if v_k not in ('labor_id','tarea_id','implemento_id','implemento_fisico_id','horas_notificadas','comentarios') then
            raise exception 'El campo «%» no se puede escribir en una labor.', v_k using errcode = '22023';
        end if;
    end loop;
    if nullif(v_r ->> 'labor_id', '') is null or not exists (select 1 from public.labores l where l.id = (v_r ->> 'labor_id')::uuid) then
        raise exception 'Selecciona una labor que exista en el catálogo.' using errcode = '22023'; end if;
    if nullif(v_r ->> 'tarea_id', '') is null then raise exception 'Selecciona la tarea SAP a liquidar.' using errcode = '22023'; end if;
    if exists (select 1 from public.labores_tareas lt where lt.labor_id = (v_r ->> 'labor_id')::uuid)
       and not exists (select 1 from public.labores_tareas lt where lt.labor_id = (v_r ->> 'labor_id')::uuid and lt.tarea_id = (v_r ->> 'tarea_id')::uuid) then
        raise exception 'Esa tarea SAP no corresponde a la labor elegida.' using errcode = '22023'; end if;
    v_fis := nullif(v_r ->> 'implemento_fisico_id', '')::uuid;
    v_imp := case when v_fis is not null then null else nullif(v_r ->> 'implemento_id', '')::uuid end;
    v_hn := nullif(v_r ->> 'horas_notificadas', '')::numeric;
    if v_d is null or jsonb_typeof(v_d) <> 'array' or jsonb_array_length(v_d) = 0 then
        raise exception 'Una labor necesita al menos un renglón de lote.' using errcode = '22023'; end if;
    insert into public.registros (id, ticket_id, horometro_id, temporada_id, fecha, labor_id, tarea_id, implemento_id, implemento_fisico_id, horas_notificadas, comentarios, usuario_id)
    values (v_id, v_h.ticket_id, v_h.id, v_t.temporada_id, v_t.fecha, (v_r ->> 'labor_id')::uuid, (v_r ->> 'tarea_id')::uuid, v_imp, v_fis, v_hn,
            nullif(btrim(v_r ->> 'comentarios'), ''), v_t.usuario_id);
    for v_item in select * from jsonb_array_elements(v_d) loop
        if nullif(v_item ->> 'lote_temporada_id', '') is null then raise exception 'Cada renglón necesita su lote.' using errcode = '22023'; end if;
        insert into public.registro_detalle (registro_id, lote_temporada_id, avance_mz, ciclo, etapa, con_moto, proveedor_plastico_id, proveedor_manguera_id,
                                             comentarios, horas_maquina, horas_manual, usuario_id, fecha)
        values (v_id, (v_item ->> 'lote_temporada_id')::uuid, nullif(v_item ->> 'avance_mz', '')::numeric, coalesce(nullif(v_item ->> 'ciclo', '')::integer, 1),
                nullif(v_item ->> 'etapa', '')::smallint, coalesce((v_item ->> 'con_moto')::boolean, false), nullif(v_item ->> 'proveedor_plastico_id', '')::uuid,
                nullif(v_item ->> 'proveedor_manguera_id', '')::uuid, nullif(btrim(v_item ->> 'comentarios'), ''), coalesce(nullif(v_item ->> 'horas_maquina', '')::numeric, 0),
                coalesce((v_item ->> 'horas_manual')::boolean, false), v_t.usuario_id, v_t.fecha);
    end loop;
    perform public.fn_prorratear_horas_horometro(v_h.id);
    perform public._maq_agl_auditar('registros', v_id, v_h.ticket_id, '{}'::jsonb, (select to_jsonb(r) from public.registros r where r.id = v_id), v_agl);
    select coalesce(array_agg(r.id), '{}') into v_regs from public.registros r where r.horometro_id = v_h.id;
    select coalesce(array_agg(d.id), '{}') into v_dets from public.registro_detalle d where d.registro_id = any(v_regs);
    v_out := jsonb_build_object('ok', true, 'op', v_op, 'id', v_id, 'filas', jsonb_build_object('registros', public._maq_agl_filas('registros', v_regs),
                'registro_detalle', public._maq_agl_filas('registro_detalle', v_dets), 'horometros', public._maq_agl_filas('horometros', array[v_h.id])));
    perform public._maq_agl_cerrar_op(v_op, 'labor_crear', v_agl, p - 'op', null, (select to_jsonb(r) from public.registros r where r.id = v_id), v_out);
    return v_out;
end $$;
revoke execute on function public.fn_maq_agl_labor_crear(jsonb) from public, anon;
grant  execute on function public.fn_maq_agl_labor_crear(jsonb) to authenticated;

do $$
begin
    if position('209:agl' in pg_get_functiondef('public.fn_puede_escribir_en_ticket(uuid,text,text)'::regprocedure)) = 0 then
        raise exception '209: el parche de fn_puede_escribir_en_ticket no quedó';
    end if;
end $$;
