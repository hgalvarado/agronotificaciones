-- =====================================================================
-- 178 · MOTORES · EL ADMINISTRADOR CORRIGE SIN MOTIVO Y SIN HUELLA
-- =====================================================================
-- Pedido (2026-12-04): «como administrador debo poder corregir sin dejar huella, sin que me pida motivo; eso solo a los demás».
--   · Anular (registro, recepción, mantenimiento, asignación, devolución): el motivo ya no es obligatorio para el administrador
--     (fn_es_admin); si no lo escribe queda «Anulado por el administrador». A los demás se les sigue exigiendo.
--   · Corregir un registro del día o una recepción: si el administrador no escribe motivo la corrección es SILENCIOSA: el original
--     queda anulado con la marca interna '~SILENCIO~' y el teléfono (fn_mot_estado_campo) NO lo muestra, como si siempre hubiera
--     sido el corregido. Si el administrador sí escribe un motivo, queda visible como antes.
--   · El estado trae permisos.es_admin para que la pantalla no pida el motivo.
-- Correr DESPUÉS de la 130, 147, 150, 153, 155. Idempotente (marcas «178:»). Si se re-corre 130/147/148/149/150/153/155/160 → re-correr la 178.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
    v_nuevo text := replace(p_nuevo, E'\r\n', E'\n');
    v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n   integer;
begin
    if position(p_marca in v_def) > 0 then
        return;
    end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '178: en % se esperaba 1 aparición de «%» y hay % (¿faltan la 130, 147, 150, 153, 155 o 160?)', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '178: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- anular: motivo opcional para el administrador (silencioso si la operación lo pide)
select pg_temp.parchar('public._mot_op_anulacion(uuid, jsonb, timestamptz, boolean)',
$p$    if v_motivo is null then
        raise exception 'Indica el motivo de la anulación.';
    end if;$p$,
$p$    if v_motivo is null and public.fn_es_admin() then   -- 178:motivo
        v_motivo := case when d->>'silencioso' = 'true' then '~SILENCIO~' else 'Anulado por el administrador' end;
    end if;
    if v_motivo is null then
        raise exception 'Indica el motivo de la anulación.';
    end if;$p$,
$p$178:motivo$p$);

select pg_temp.parchar('public._mot_op_anulacion_devolucion(uuid, jsonb, timestamptz, boolean)',
$p$    if v_motivo is null then
        raise exception 'Indica el motivo de la anulación.';
    end if;$p$,
$p$    if v_motivo is null and public.fn_es_admin() then   -- 178:motivo
        v_motivo := 'Anulado por el administrador';
    end if;
    if v_motivo is null then
        raise exception 'Indica el motivo de la anulación.';
    end if;$p$,
$p$178:motivo$p$);

-- corregir recepción: el administrador no necesita motivo (corrección silenciosa)
select pg_temp.parchar('public._mot_op_diesel_recibir(uuid, jsonb, timestamptz, boolean, uuid)',
$p$            if v_mot is null or length(v_mot) < 10 then
                raise exception 'Escribe por qué se corrige (mínimo 10 letras).';
            end if;$p$,
$p$            if (v_mot is null or length(v_mot) < 10) and not public.fn_es_admin() then   -- 178:corregir
                raise exception 'Escribe por qué se corrige (mínimo 10 letras).';
            end if;$p$,
$p$178:corregir$p$);

select pg_temp.parchar('public._mot_op_diesel_recibir(uuid, jsonb, timestamptz, boolean, uuid)',
$p$'motivo', 'Corrección: ' || v_mot), p_creado, p_inmediato);$p$,
$p$'motivo', case when v_mot is null then null else 'Corrección: ' || v_mot end,
                                                                       'silencioso', v_mot is null), p_creado, p_inmediato);   -- 178:silencio$p$,
$p$178:silencio$p$);

-- estado del teléfono: permisos.es_admin y los originales corregidos en silencio no se muestran
select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$            'configurar', v_conf,
            'motor_recibir', v_rec,$p$,
$p$            'es_admin', public.fn_es_admin(),   /* 178:admin */
            'configurar', v_conf,
            'motor_recibir', v_rec,$p$,
$p$178:admin$p$);

select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$              left join public.fert_operaciones o on o.id = r.id
             where r.fecha >= v_desde and r.estacion_id = any(v_ests)$p$,
$p$              left join public.fert_operaciones o on o.id = r.id
             where r.fecha >= v_desde and r.estacion_id = any(v_ests)
               and coalesce(r.motivo_anulacion, '') <> '~SILENCIO~'   /* 178:oculta-registros */$p$,
$p$178:oculta-registros$p$);

select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$              from public.mot_recepciones r
             where r.estacion_id = any(v_ests)
               and (public._mot_dia(r.fecha_hora) >= v_desde$p$,
$p$              from public.mot_recepciones r
             where r.estacion_id = any(v_ests)
               and coalesce(r.motivo_anulacion, '') <> '~SILENCIO~'   /* 178:oculta-recepciones */
               and (public._mot_dia(r.fecha_hora) >= v_desde$p$,
$p$178:oculta-recepciones$p$);

-- ficha del motor (Registros): tampoco muestra lo corregido en silencio
select pg_temp.parchar('public.fn_mot_ficha_completa(uuid,date,date)',
$p$              from (select * from public.mot_registros z where z.equipo_id = p_equipo$p$,
$p$              from (select * from public.mot_registros z where z.equipo_id = p_equipo
                       and coalesce(z.motivo_anulacion, '') <> '~SILENCIO~'   /* 178:oculta-ficha-reg */$p$,
$p$178:oculta-ficha-reg$p$);

select pg_temp.parchar('public.fn_mot_ficha_completa(uuid,date,date)',
$p$              from public.mot_recepciones r
             where r.tanque_id in (select c.tanque_id from public.mot_custodias c where c.equipo_id = p_equipo and c.tanque_id is not null)$p$,
$p$              from public.mot_recepciones r
             where r.tanque_id in (select c.tanque_id from public.mot_custodias c where c.equipo_id = p_equipo and c.tanque_id is not null)
               and coalesce(r.motivo_anulacion, '') <> '~SILENCIO~'   /* 178:oculta-ficha-rec */$p$,
$p$178:oculta-ficha-rec$p$);
