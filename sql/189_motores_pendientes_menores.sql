-- =====================================================================
-- 189 · MOTORES · PENDIENTES MENORES (2026-12-04)
-- =====================================================================
--   1) Corregir un REGISTRO DIARIO es UNA sola operación (`corrige_id`): anula el viejo y guarda el nuevo en la misma transacción
--      (todo o nada, igual que la recepción de la 150). Antes eran dos envíos y, si el segundo se rechazaba, el día quedaba vacío.
--   2) El estado de Motores trae `recibido_en` (cuándo llegó a la base) de registros y recepciones: el teléfono ya no da la falsa alarma
--      «Visor inicial: faltan X gal» por una recepción del mismo día guardada DESPUÉS del registro (misma regla de la 186).
--   3) Un usuario que solo tiene Motores (sin Fertirriego) ve las estaciones PRUEBA cuando está en modo pruebas
--      (`_campo_estacion_en_alcance` ya no exige «Ver» de Fertirriego para Motores).
--   4) El motivo de una corrección cuenta LETRAS (no espacios ni signos): `_letras(texto)`; mínimo 10 (3 si lo escribe el administrador).
--   5) Recepción corregida: el motivo ya no sale «Corrección: Corrección: …».
-- Correr DESPUÉS de la 150, 153, 170, 178, 184–188. Idempotente (marca «189:»). Si se re-corre 130/140/144/147/150/153/178/184 →
-- re-correr la 189; si se re-corre la 170/185 → re-correr la 189 (letras); si se re-corre la 169/187 → re-correr la 189 (alcance).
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
        raise exception '189: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '189: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- ---------------------------------------------------------------- 4 · letras del motivo
create or replace function public._letras(p_texto text)
returns integer language sql immutable as $$
    select length(regexp_replace(coalesce(p_texto, ''), '[^[:alpha:]]', '', 'g'))
$$;
grant execute on function public._letras(text) to authenticated, service_role;

select pg_temp.parchar('public.fn_fert_corregir(text, uuid, jsonb, text, uuid)',
$p$char_length(v_motivo) < (case when public.fn_es_admin() then 3 else 10 end)$p$,
$p$public._letras(v_motivo) /* 189:letras */ < (case when public.fn_es_admin() then 3 else 10 end)$p$,
$p$189:letras$p$);

select pg_temp.parchar('public._mot_op_diesel_recibir(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$if (v_mot is null or length(v_mot) < 10) and not public.fn_es_admin() then   -- 178:corregir$p$,
$p$if (v_mot is null or public._letras(v_mot) < 10) and not public.fn_es_admin() then   -- 178:corregir · 189:letras$p$,
$p$189:letras$p$);

-- ---------------------------------------------------------------- 5 · motivo sin «Corrección:» repetido
select pg_temp.parchar('public._mot_op_diesel_recibir(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$'motivo', case when v_mot is null then null else 'Corrección: ' || v_mot end,$p$,
$p$'motivo', case when v_mot is null then null when v_mot like 'Corrección:%' then v_mot else 'Corrección: ' || v_mot end,   -- 189:motivo$p$,
$p$189:motivo$p$);

-- ---------------------------------------------------------------- 1 · corregir registro diario en UNA operación
select pg_temp.parchar('public._mot_op_registro_diario(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$    v_ref    numeric;          -- rendimiento de referencia del motor
begin$p$,
$p$    v_ref    numeric;          -- rendimiento de referencia del motor
    v_obs_corr text[] := '{}';   -- 189:corregir · observaciones de la anulación del registro viejo
begin$p$,
$p$v_obs_corr text[]$p$);

select pg_temp.parchar('public._mot_op_registro_diario(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$    select * into mo from public.mot_motores where equipo_id = v_eq for update;$p$,
$p$    -- 189:corregir · con `corrige_id`: anula el registro viejo y guarda el nuevo en ESTA misma operación (todo o nada)
    if nullif(btrim(coalesce(d->>'corrige_id', '')), '') is not null then
        declare
            v_corr uuid := public._fert_uuid(d->>'corrige_id');
            v_mot  text := nullif(btrim(coalesce(d->>'motivo', '')), '');
        begin
            if v_corr is null or not exists (select 1 from public.mot_registros z where z.id = v_corr and z.equipo_id = v_eq) then
                raise exception 'El registro a corregir no existe. Actualiza la aplicación.';
            end if;
            if (v_mot is null or public._letras(v_mot) < 10) and not public.fn_es_admin() then
                raise exception 'Escribe por qué se corrige (mínimo 10 letras).';
            end if;
            perform set_config('mot.sin_recalculo', 'on', true);
            v_obs_corr := public._mot_op_anulacion(p_id, jsonb_build_object('documento_tipo', 'motor_registro', 'documento_id', v_corr,
                              'motivo', case when v_mot is null then null when v_mot like 'Corrección:%' then v_mot else 'Corrección: ' || v_mot end,
                              'silencioso', v_mot is null), p_creado, p_inmediato);
            perform set_config('mot.sin_recalculo', 'off', true);
        end;
    end if;
    select * into mo from public.mot_motores where equipo_id = v_eq for update;$p$,
$p$189:corregir · con `corrige_id`$p$);

select pg_temp.parchar('public._mot_op_registro_diario(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$    update public.fert_operaciones set estacion_id = v_est where id = p_id;
    return v_obs;$p$,
$p$    update public.fert_operaciones set estacion_id = v_est where id = p_id;
    return public._fert_obs(v_obs, v_obs_corr);   -- 189:corregir-obs$p$,
$p$189:corregir-obs$p$);

-- ---------------------------------------------------------------- 2 · recibido_en en el estado de Motores
select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$'horas_estimadas', r.horas_estimadas, 'rend_ref_gal_h', r.rend_ref_gal_h,$p$,
$p$'horas_estimadas', r.horas_estimadas, 'rend_ref_gal_h', r.rend_ref_gal_h, 'recibido_en', o.recibido_en,   -- 189:recibido_en$p$,
$p$189:recibido_en$p$);

select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$                       'registrado_por', r.registrado_por, 'anulado_at', r.anulado_at, 'motivo_anulacion', r.motivo_anulacion))
                   order by r.fecha_hora desc)
              from public.mot_recepciones r
             where r.estacion_id = any(v_ests)$p$,
$p$                       'registrado_por', r.registrado_por, 'anulado_at', r.anulado_at, 'motivo_anulacion', r.motivo_anulacion,
                       'recibido_en', ro.recibido_en))   -- 189:recepcion-recibido_en
                   order by r.fecha_hora desc)
              from public.mot_recepciones r
              left join public.fert_operaciones ro on ro.id = r.id
             where r.estacion_id = any(v_ests)$p$,
$p$189:recepcion-recibido_en$p$);

-- ---------------------------------------------------------------- 3 · estaciones PRUEBA para quien solo tiene Motores
create or replace function public._campo_alcance_estacion(p_pantalla text, p_accion text, p_estacion uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select public.fn_tiene_permiso(p_pantalla, p_accion)
       and case public.fn_mi_alcance(p_pantalla, p_accion)
        when 'global' then true
        when 'zonal' then
            exists (select 1 from public.estaciones_riego e
                     where e.id = p_estacion and e.zona_id is not null
                       and (public.fn_ve_zona_estricta(e.zona_id)
                            or coalesce((select p.todas_las_zonas from public.perfiles p where p.id = (select auth.uid())), false)))
            or exists (select 1 from public.perfiles_estaciones pe where pe.estacion_id = p_estacion and pe.perfil_id = (select auth.uid()))
        else
            exists (select 1 from public.perfiles_estaciones pe where pe.estacion_id = p_estacion and pe.perfil_id = (select auth.uid()))
       end
$$;
revoke execute on function public._campo_alcance_estacion(text, text, uuid) from public, anon, authenticated;

select pg_temp.parchar('public._campo_estacion_en_alcance(text, text, uuid)',
$p$then public.fn_fert_en_pruebas() and public.fn_fert_puede(p_estacion, 'ver')$p$,
$p$then public.fn_fert_en_pruebas() and (public.fn_fert_puede(p_estacion, 'ver')
                                             or (p_pantalla = 'motores' and public._campo_alcance_estacion(p_pantalla, p_accion, p_estacion)))   -- 189:prueba$p$,
$p$189:prueba$p$);

-- ---------------------------------------------------------------- 6 · insignia «Corregido» en Motores (como en Fertirriego)
-- Una corrección con motivo marca la operación nueva con la observación CORREGIDO (la del administrador sin motivo es silenciosa: no).
select pg_temp.parchar('public._mot_op_registro_diario(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$                              'silencioso', v_mot is null), p_creado, p_inmediato);
            perform set_config('mot.sin_recalculo', 'off', true);$p$,
$p$                              'silencioso', v_mot is null), p_creado, p_inmediato);
            perform set_config('mot.sin_recalculo', 'off', true);
            if v_mot is not null then v_obs_corr := public._fert_obs(v_obs_corr, array['CORREGIDO']); end if;   -- 189:corregido$p$,
$p$189:corregido$p$);

select pg_temp.parchar('public._mot_op_diesel_recibir(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$'silencioso', v_mot is null), p_creado, p_inmediato);   -- 178:silencio
            perform set_config('mot.sin_recalculo', 'off', true);$p$,
$p$'silencioso', v_mot is null), p_creado, p_inmediato);   -- 178:silencio
            perform set_config('mot.sin_recalculo', 'off', true);
            if v_mot is not null then v_obs := public._fert_obs(v_obs, array['CORREGIDO']); end if;   -- 189:corregido$p$,
$p$189:corregido$p$);

select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$                       'recibido_en', ro.recibido_en))   -- 189:recepcion-recibido_en$p$,
$p$                       'recibido_en', ro.recibido_en,   -- 189:recepcion-recibido_en
                       'corregida', case when 'CORREGIDO' = any(ro.observaciones) then true end))   -- 189:recepcion-corregida$p$,
$p$189:recepcion-corregida$p$);

-- Igual que Fertirriego: una corrección del administrador no deja huella visible (ni con motivo escrito).
select pg_temp.parchar('public._mot_op_registro_diario(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$if v_mot is not null then v_obs_corr := public._fert_obs(v_obs_corr, array['CORREGIDO']); end if;   -- 189:corregido$p$,
$p$if v_mot is not null and not public.fn_es_admin() then v_obs_corr := public._fert_obs(v_obs_corr, array['CORREGIDO']); end if;   -- 189:corregido · 189:no-admin$p$,
$p$189:no-admin$p$);

select pg_temp.parchar('public._mot_op_diesel_recibir(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$if v_mot is not null then v_obs := public._fert_obs(v_obs, array['CORREGIDO']); end if;   -- 189:corregido$p$,
$p$if v_mot is not null and not public.fn_es_admin() then v_obs := public._fert_obs(v_obs, array['CORREGIDO']); end if;   -- 189:corregido · 189:no-admin$p$,
$p$189:no-admin$p$);
