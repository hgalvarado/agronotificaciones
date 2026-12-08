-- =====================================================================
-- 219 · UNA LABOR, DISTINTA TAREA SAP SEGÚN EL LOTE
--
-- Ejecutar DESPUÉS de la 218. Primero en DESARROLLO, luego en PRODUCCIÓN. Idempotente.
--
-- La tarea es de la labor (registros.tarea_id), pero el mismo recorrido puede caer en lotes de distinta edad que se cargan
-- a tareas distintas (T100 y T300). Este cambio pasa UN lote a la labor gemela (mismo horómetro, labor e implemento) que
-- tenga la otra tarea; si no existe, la crea, y si la de origen queda sin lotes, la quita. El lote conserva su id y sus
-- horas. Nada de lo notificado en SAP se mueve.
--
-- p = { op, detalle_id, tarea_id, agl_usuario, puede_notificado, esperado }
-- =====================================================================
create or replace function public.fn_maq_agl_linea_tarea(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_op uuid; v_prev jsonb;
    v_agl text := nullif(p ->> 'agl_usuario', '');
    v_notif boolean := coalesce((p ->> 'puede_notificado')::boolean, false);
    v_det public.registro_detalle%rowtype; v_reg public.registros%rowtype; v_t public.tickets%rowtype;
    v_tarea uuid; v_destino uuid; v_lineas integer; v_borrado uuid; v_regs uuid[]; v_dets uuid[]; v_out jsonb; v_sap record;
begin
    select i.v_op, i.v_previo into v_op, v_prev from public._maq_agl_inicio(p, 'linea_tarea') i;
    if v_prev is not null then
        return v_prev || jsonb_build_object('repetida', true);
    end if;
    begin
        v_tarea := (p ->> 'tarea_id')::uuid;
        select * into v_det from public.registro_detalle where id = (p ->> 'detalle_id')::uuid for update;
    exception when invalid_text_representation then v_tarea := null; end;
    if v_det.id is null then
        raise exception 'Ese lote ya no está en la labor. Vuelve a bajar y repite el cambio.' using errcode = 'P0001';
    end if;
    if v_tarea is null or not exists (select 1 from public.tareas_sap x where x.id = v_tarea) then
        raise exception 'Selecciona la tarea SAP a liquidar.' using errcode = '22023';
    end if;
    select * into v_reg from public.registros where id = v_det.registro_id for update;
    select * into v_t from public.tickets where id = v_reg.ticket_id;
    if nullif(p ->> 'esperado', '') is not null and (p ->> 'esperado')::timestamptz is distinct from v_reg.updated_at then
        raise exception 'La labor cambió en campo desde que la bajaste. Vuelve a bajar y repite el cambio.' using errcode = 'MQ409';
    end if;
    if v_t.proceso = 'NOTIFICADO' and not v_notif then
        raise exception 'El ticket % está «Notificado» (solo lectura). Se necesita el permiso «Maquinaria · Notificado».', v_t.codigo using errcode = '42501';
    end if;
    select * into v_sap from public._maq_notificadas(v_det.id);
    if v_sap.horas > 0 then
        raise exception 'Esta línea ya está notificada en SAP (documento %). No se puede cambiar su tarea: primero se anula en SAP.', v_sap.documentos using errcode = 'P0001';
    end if;
    if exists (select 1 from public.labores_tareas lt where lt.labor_id = v_reg.labor_id)
       and not exists (select 1 from public.labores_tareas lt where lt.labor_id = v_reg.labor_id and lt.tarea_id = v_tarea) then
        raise exception 'Esa tarea SAP no corresponde a la labor elegida.' using errcode = '22023';
    end if;

    v_destino := v_reg.id;
    if v_tarea is distinct from v_reg.tarea_id then
        select count(*) into v_lineas from public.registro_detalle where registro_id = v_reg.id;
        select r.id into v_destino from public.registros r
         where r.horometro_id = v_reg.horometro_id and r.id <> v_reg.id and r.labor_id = v_reg.labor_id and r.tarea_id = v_tarea
           and r.implemento_id is not distinct from v_reg.implemento_id and r.implemento_fisico_id is not distinct from v_reg.implemento_fisico_id
         order by r.created_at limit 1;
        if v_destino is null and v_lineas = 1 then
            v_destino := v_reg.id;                    -- es su único lote: basta cambiarle la tarea
            update public.registros set tarea_id = v_tarea where id = v_reg.id;
        else
            if v_destino is null then
                insert into public.registros (ticket_id, horometro_id, temporada_id, fecha, labor_id, tarea_id, implemento_id, implemento_fisico_id, comentarios, usuario_id)
                values (v_reg.ticket_id, v_reg.horometro_id, v_reg.temporada_id, v_reg.fecha, v_reg.labor_id, v_tarea, v_reg.implemento_id, v_reg.implemento_fisico_id,
                        v_reg.comentarios, v_reg.usuario_id)
                returning id into v_destino;
            end if;
            update public.registro_detalle set registro_id = v_destino where id = v_det.id;
            if v_lineas = 1 then
                delete from public.registros where id = v_reg.id;
                v_borrado := v_reg.id;
            end if;
        end if;
        perform public.fn_prorratear_horas_horometro(v_reg.horometro_id);
        update public.registros set comentarios = comentarios where id in (v_reg.id, v_destino);
        perform public._maq_agl_auditar('registro_detalle', v_det.id, v_reg.ticket_id, to_jsonb(v_det),
                                        (select to_jsonb(d) from public.registro_detalle d where d.id = v_det.id), v_agl);
    end if;

    select coalesce(array_agg(r.id), '{}') into v_regs from public.registros r where r.horometro_id = v_reg.horometro_id;
    select coalesce(array_agg(d.id), '{}') into v_dets from public.registro_detalle d where d.registro_id = any (v_regs);
    v_out := jsonb_build_object('ok', true, 'op', v_op, 'registro_id', v_destino,
                 'eliminados', jsonb_build_object('registros', case when v_borrado is null then '[]'::jsonb else jsonb_build_array(v_borrado) end),
                 'filas', jsonb_build_object('registros', public._maq_agl_filas('registros', v_regs),
                                             'registro_detalle', public._maq_agl_filas('registro_detalle', v_dets)));
    perform public._maq_agl_cerrar_op(v_op, 'linea_tarea', v_agl, jsonb_build_object('detalle_id', v_det.id, 'tarea_id', v_tarea),
        jsonb_build_object('registro', to_jsonb(v_reg), 'detalle', to_jsonb(v_det)),
        jsonb_build_object('registro_id', v_destino), v_out);
    return v_out;
end $$;
revoke execute on function public.fn_maq_agl_linea_tarea(jsonb) from public, anon;
grant  execute on function public.fn_maq_agl_linea_tarea(jsonb) to authenticated;
