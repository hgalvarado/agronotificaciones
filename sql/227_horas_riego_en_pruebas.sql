-- =====================================================================
-- MIGRACIÓN 227 · Horas de riego en estaciones de PRUEBA (se rechazaban y se perdían)
-- =====================================================================
-- Hallazgo 2026-12-13: en modo pruebas, la aplicación se aceptaba y las horas de riego (op «bitacora») se rechazaban con
-- «Tu rol no tiene «Aplicar» en la estación de este turno»: la op miraba la estación REAL del turno (donde en pruebas no se
-- puede nada), no la gemela de prueba donde se registró. Ahora usa la estación de la op cuando es la gemela de prueba del
-- turno (como ya hace _fert_op_aplicacion). La clave de la tabla es (turno, día): si ya hay horas de OTRA estación (real vs
-- prueba) ese día, no se pisan.
-- Idempotente (create or replace). No toca datos. Parcha 99 (_fert_op_bitacora).

CREATE OR REPLACE FUNCTION public._fert_op_bitacora(p_id uuid, d jsonb, p_creado timestamp with time zone, p_en_nombre uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_turno  uuid := public._fert_uuid(d->>'turno_ciclo_id');
    v_fecha  date := (d->>'fecha')::date;
    v_hf     numeric := nullif(btrim(d->>'horas_fertilizacion'), '')::numeric;
    v_hr     numeric := nullif(btrim(d->>'horas_riego'), '')::numeric;
    v_ini    timestamptz := nullif(btrim(d->>'hora_inicio'), '')::timestamptz;
    v_fin    timestamptz := nullif(btrim(d->>'hora_fin'), '')::timestamptz;
    v_ejec   uuid := public._fert_uuid(d->>'ejecutor_id');
    v_ejec2  uuid := public._fert_uuid(d->>'ejecutor2_id');
    v_cl_cab numeric;
    v_cl_cam numeric;
    v_pct    numeric;   -- 112
    v_tc     public.turnos_ciclo%rowtype;
    v_est    uuid;   -- 227: la estación donde se registra (en pruebas, la gemela «PRUEBA · …»)
begin
    begin
        v_cl_cab := nullif(btrim(coalesce(d->>'ppm_cloro_cabezal', '')), '')::numeric;
        v_cl_cam := nullif(btrim(coalesce(d->>'ppm_cloro_campo', '')), '')::numeric;
    exception when others then
        raise exception 'Las ppm de cloro deben ser números.';
    end;
    begin
        v_pct := nullif(btrim(replace(coalesce(d->>'pct_fertilizacion', ''), ',', '.')), '')::numeric;
    exception when others then
        raise exception 'El %% de fertilización debe ser un número.';
    end;
    select * into v_tc from public.turnos_ciclo where id = v_turno;
    if not found then
        raise exception 'El turno no existe. Actualiza la aplicación.';
    end if;
    if v_fecha is null then
        raise exception 'Indica la fecha del riego.';
    end if;
    -- 227: igual que la aplicación: si se registra en la estación de PRUEBA gemela de la del turno, las horas van a esa
    -- estación de prueba (antes se rechazaban con «Tu rol no tiene Aplicar» y se perdían las horas de las pruebas)
    v_est := public._fert_uuid(d->>'estacion_id');
    if v_est is null or (v_est is distinct from v_tc.estacion_id
                         and not exists (select 1 from public.estaciones_riego e9 where e9.id = v_est and e9.prueba_de = v_tc.estacion_id)) then
        v_est := v_tc.estacion_id;
    end if;
    if v_est is null or not public.fn_fert_puede(v_est, 'aplicar') then
        raise exception 'Tu rol no tiene «Aplicar» en la estación de este turno.' using errcode = '42501';
    end if;
    if v_hf is not null and (v_hf < 0 or v_hf > 24) or v_hr is not null and (v_hr < 0 or v_hr > 24) then
        raise exception 'Las horas deben estar entre 0 y 24.';
    end if;
    if v_cl_cab is not null and (v_cl_cab < 0 or v_cl_cab > 1000) or v_cl_cam is not null and (v_cl_cam < 0 or v_cl_cam > 1000) then
        raise exception 'Las ppm de cloro deben estar entre 0 y 1,000.';
    end if;
    if v_pct is not null and v_pct < 0 then
        raise exception 'El %% de fertilización no puede ser negativo.';
    end if;
    if v_ini is not null and v_fin is not null and v_fin < v_ini then
        raise exception 'La hora final no puede ser anterior a la inicial.';
    end if;
    if v_ejec is not null and not exists (select 1 from public.perfiles where id = v_ejec)
       or v_ejec2 is not null and not exists (select 1 from public.perfiles where id = v_ejec2) then
        raise exception 'El estacionero que ejecutó no existe.';
    end if;

    insert into public.fert_bitacora_riego as b
        (turno_ciclo_id, fecha, estacion_id, horas_fertilizacion, horas_riego, hora_inicio, hora_fin,
         ejecutor_id, ejecutor2_id, comentario, operacion_id, updated_at, updated_by, ppm_cloro_cabezal, ppm_cloro_campo,
         pct_fertilizacion)
    values
        (v_turno, v_fecha, v_est, v_hf, v_hr, v_ini, v_fin, v_ejec, v_ejec2,
         nullif(btrim(d->>'comentario'), ''), p_id, now(), (select auth.uid()), round(v_cl_cab, 2), round(v_cl_cam, 2),
         round(v_pct, 2))
    on conflict (turno_ciclo_id, fecha) do update set
        horas_fertilizacion = coalesce(excluded.horas_fertilizacion, b.horas_fertilizacion),
        horas_riego         = coalesce(excluded.horas_riego, b.horas_riego),
        hora_inicio         = coalesce(excluded.hora_inicio, b.hora_inicio),
        hora_fin            = coalesce(excluded.hora_fin, b.hora_fin),
        ejecutor_id         = coalesce(excluded.ejecutor_id, b.ejecutor_id),
        ejecutor2_id        = coalesce(excluded.ejecutor2_id, b.ejecutor2_id),
        comentario          = coalesce(excluded.comentario, b.comentario),
        ppm_cloro_cabezal   = coalesce(excluded.ppm_cloro_cabezal, b.ppm_cloro_cabezal),
        ppm_cloro_campo     = coalesce(excluded.ppm_cloro_campo, b.ppm_cloro_campo),
        pct_fertilizacion   = coalesce(excluded.pct_fertilizacion, b.pct_fertilizacion),
        operacion_id        = excluded.operacion_id,
        updated_at          = now(),
        updated_by          = excluded.updated_by
    -- 227: la clave es (turno, día): un registro de pruebas NUNCA pisa las horas reales (ni al revés)
    where b.estacion_id = excluded.estacion_id;
    return '{}';
end;
$function$;

revoke execute on function public._fert_op_bitacora(uuid, jsonb, timestamptz, uuid) from public, anon, authenticated;
