-- 217 · Notificación a SAP desde AGL: el documento por línea llega a campo, el ticket pasa a «Notificado en SAP» y lo ya
--       notificado no se puede cambiar.
--
-- · maq_notificaciones_sap   una fila por línea (renglón + equipo/implemento) y documento SAP (notificación-contador).
-- · fn_maq_agl_notificaciones(p)  AGL registra documentos y anulaciones (solo admin o «Conexión AGL · publicar»).
-- · fn_maq_agl_autorizar(p)       permiso de 5 minutos, con MOTIVO obligatorio, para SUBIR horas de una línea notificada
--                                 (la diferencia queda pendiente de notificar en AGL). Queda como bitácora.
-- · Candado: con horas vigentes en SAP no se puede borrar la línea, bajar sus horas, cambiar lote/ciclo/fecha/labor/tarea/
--   implemento/equipo. Primero se anula en SAP (CO13) y AGL registra la anulación.
-- Idempotente. Va después de 209 (usa _maq_exigir_agl_editar).

create table if not exists public.maq_notificaciones_sap (
    llave            text not null,          -- «<registro_detalle.id>:E|I»
    documento        text not null,          -- notificación-contador de SAP
    detalle_id       uuid not null,
    ticket_id        uuid,
    orden_sap        text,
    operacion        text,
    fecha            date,
    horas            numeric not null check (horas > 0),
    agl_usuario      text,
    registrado_en    timestamptz not null default now(),
    anulada_en       timestamptz,
    motivo_anulacion text,
    primary key (llave, documento)
);
create index if not exists idx_maq_notif_detalle on public.maq_notificaciones_sap (detalle_id) where anulada_en is null;
create index if not exists idx_maq_notif_ticket on public.maq_notificaciones_sap (ticket_id) where anulada_en is null;

create table if not exists public.maq_notif_autorizaciones (
    id          bigint generated always as identity primary key,
    detalle_id  uuid not null,
    motivo      text not null,
    agl_usuario text,
    usuario_id  uuid default auth.uid(),
    creado_en   timestamptz not null default now(),
    vence_en    timestamptz not null
);
create index if not exists idx_maq_notif_aut on public.maq_notif_autorizaciones (detalle_id, vence_en);

alter table public.maq_notificaciones_sap enable row level security;
alter table public.maq_notif_autorizaciones enable row level security;   -- sin políticas: solo las funciones
drop policy if exists maq_notificaciones_ver on public.maq_notificaciones_sap;
create policy maq_notificaciones_ver on public.maq_notificaciones_sap for select to authenticated
    using ((select public.fn_permitido_de('labores', 'ver')));
revoke insert, update, delete on public.maq_notificaciones_sap from anon, authenticated;
revoke all on public.maq_notif_autorizaciones from anon, authenticated;

-- Horas vigentes en SAP de un renglón (las de equipo o implemento, la mayor) y sus documentos
create or replace function public._maq_notificadas(p_detalle uuid, out horas numeric, out documentos text)
language sql stable security definer set search_path = public, pg_temp as $$
    select coalesce(max(h), 0), string_agg(d, ', ')
      from (select sum(n.horas) h, string_agg(n.documento, ', ' order by n.documento) d
              from public.maq_notificaciones_sap n
             where n.detalle_id = p_detalle and n.anulada_en is null
             group by n.llave) x
$$;
revoke execute on function public._maq_notificadas(uuid) from public, anon, authenticated;

create or replace function public._maq_candado_detalle()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v record;
    v_base text;
begin
    select * into v from public._maq_notificadas(old.id);
    if v.horas = 0 then
        return case when tg_op = 'DELETE' then old else new end;
    end if;
    v_base := format('Esta línea ya está notificada en SAP (documento %s). ', v.documentos);
    if tg_op = 'DELETE' then
        raise exception '%', v_base || 'No se puede eliminar: primero se anula en SAP.' using errcode = 'P0001';
    end if;
    if (new.lote_temporada_id, new.registro_id, new.ciclo, new.fecha) is distinct from (old.lote_temporada_id, old.registro_id, old.ciclo, old.fecha) then
        raise exception '%', v_base || 'No se puede cambiar el lote, el ciclo ni la fecha: primero se anula en SAP.' using errcode = 'P0001';
    end if;
    if new.horas_maquina is distinct from old.horas_maquina then
        if coalesce(new.horas_maquina, 0) < v.horas - 0.005 then
            raise exception '%', v_base || format('No pueden quedar menos de %s h: primero se anula en SAP.', round(v.horas, 3)) using errcode = 'P0001';
        end if;
        if not exists (select 1 from public.maq_notif_autorizaciones a where a.detalle_id = old.id and a.vence_en > now()) then
            raise exception '%', v_base || 'Para cambiar sus horas hace falta autorización con motivo (desde AGL).' using errcode = 'P0001';
        end if;
    end if;
    return new;
end $$;
drop trigger if exists trg_zz_maq_candado_detalle on public.registro_detalle;
create trigger trg_zz_maq_candado_detalle before update or delete on public.registro_detalle
    for each row execute function public._maq_candado_detalle();

create or replace function public._maq_candado_registro()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if tg_op = 'UPDATE' and (new.labor_id, new.tarea_id, new.implemento_id, new.horometro_id, new.ticket_id)
                            is not distinct from (old.labor_id, old.tarea_id, old.implemento_id, old.horometro_id, old.ticket_id) then
        return new;
    end if;
    if exists (select 1 from public.registro_detalle d join public.maq_notificaciones_sap n on n.detalle_id = d.id and n.anulada_en is null
                where d.registro_id = old.id) then
        raise exception 'Esta labor ya está notificada en SAP: no se puede cambiar la labor, la tarea ni el implemento, ni eliminarla. Primero se anula en SAP.'
            using errcode = 'P0001';
    end if;
    return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists trg_zz_maq_candado_registro on public.registros;
create trigger trg_zz_maq_candado_registro before update or delete on public.registros
    for each row execute function public._maq_candado_registro();

create or replace function public._maq_candado_horometro()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if tg_op = 'UPDATE' and new.equipo_id is not distinct from old.equipo_id then
        return new;
    end if;
    if exists (select 1 from public.registros r join public.registro_detalle d on d.registro_id = r.id
                 join public.maq_notificaciones_sap n on n.detalle_id = d.id and n.anulada_en is null
                where r.horometro_id = old.id) then
        raise exception 'Este horómetro tiene labores notificadas en SAP: no se puede cambiar de equipo ni eliminar. Primero se anula en SAP.'
            using errcode = 'P0001';
    end if;
    return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists trg_zz_maq_candado_horometro on public.horometros;
create trigger trg_zz_maq_candado_horometro before update or delete on public.horometros
    for each row execute function public._maq_candado_horometro();

-- p = { asientos: [{llave, documento, detalle_id, ticket_id, orden_sap, operacion, fecha, horas}], anulados: [documento], motivo, agl_usuario }
create or replace function public.fn_maq_agl_notificaciones(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_guardadas int := 0;
    v_anuladas  int := 0;
    v_tickets   uuid[];
    v_listos    int := 0;
begin
    perform public._maq_exigir_agl_editar();

    insert into public.maq_notificaciones_sap (llave, documento, detalle_id, ticket_id, orden_sap, operacion, fecha, horas, agl_usuario)
    select a ->> 'llave', a ->> 'documento', (a ->> 'detalle_id')::uuid, nullif(a ->> 'ticket_id', '')::uuid, a ->> 'orden_sap',
           a ->> 'operacion', nullif(a ->> 'fecha', '')::date, (a ->> 'horas')::numeric, p ->> 'agl_usuario'
      from jsonb_array_elements(coalesce(p -> 'asientos', '[]'::jsonb)) a
    on conflict (llave, documento) do nothing;
    get diagnostics v_guardadas = row_count;

    update public.maq_notificaciones_sap
       set anulada_en = now(), motivo_anulacion = coalesce(p ->> 'motivo', 'Anulada en SAP')
     where anulada_en is null and documento in (select jsonb_array_elements_text(coalesce(p -> 'anulados', '[]'::jsonb)));
    get diagnostics v_anuladas = row_count;

    -- Un ticket pasa a «Notificado en SAP» cuando TODAS sus líneas con horas (equipo e implemento) tienen sus horas en SAP
    select array_agg(distinct (a ->> 'ticket_id')::uuid) into v_tickets
      from jsonb_array_elements(coalesce(p -> 'asientos', '[]'::jsonb)) a where nullif(a ->> 'ticket_id', '') is not null;
    if v_tickets is not null then
        perform set_config('app.maq_agl', 'on', true);
        update public.tickets t set proceso = 'NOTIFICADO'
         where t.id = any (v_tickets) and t.proceso is distinct from 'NOTIFICADO'
           and not exists (
               select 1
                 from public.registros r
                 join public.registro_detalle d on d.registro_id = r.id and coalesce(d.horas_maquina, 0) > 0
                 cross join lateral (values ('E'), ('I')) rol(letra)
                where r.ticket_id = t.id and (rol.letra = 'E' or r.implemento_id is not null)
                  and coalesce((select sum(n.horas) from public.maq_notificaciones_sap n
                                 where n.llave = d.id::text || ':' || rol.letra and n.anulada_en is null), 0) < d.horas_maquina - 0.005);
        get diagnostics v_listos = row_count;
    end if;
    return jsonb_build_object('guardadas', v_guardadas, 'anuladas', v_anuladas, 'tickets_notificados', v_listos);
end $$;
revoke execute on function public.fn_maq_agl_notificaciones(jsonb) from public, anon;
grant  execute on function public.fn_maq_agl_notificaciones(jsonb) to authenticated;

-- p = { detalle_ids: [uuid], motivo, agl_usuario }
create or replace function public.fn_maq_agl_autorizar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_n int;
begin
    perform public._maq_exigir_agl_editar();
    if length(trim(coalesce(p ->> 'motivo', ''))) < 10 then
        raise exception 'Escribe el motivo del cambio (al menos 10 letras): la línea ya está en SAP.' using errcode = '22023';
    end if;
    insert into public.maq_notif_autorizaciones (detalle_id, motivo, agl_usuario, vence_en)
    select x::uuid, trim(p ->> 'motivo'), p ->> 'agl_usuario', now() + interval '5 minutes'
      from jsonb_array_elements_text(coalesce(p -> 'detalle_ids', '[]'::jsonb)) x;
    get diagnostics v_n = row_count;
    return jsonb_build_object('autorizadas', v_n);
end $$;
revoke execute on function public.fn_maq_agl_autorizar(jsonb) from public, anon;
grant  execute on function public.fn_maq_agl_autorizar(jsonb) to authenticated;
