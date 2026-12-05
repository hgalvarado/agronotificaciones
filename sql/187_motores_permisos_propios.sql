-- =====================================================================
-- 187 · MOTORES · DEPENDE DE SUS PROPIOS PERMISOS (no de los de Fertirriego)
-- =====================================================================
-- Decisión del usuario 2026-12-04 (QA): «necesito que Motores dependa de sus propios permisos». Hasta hoy, en modo «estacionero»:
--   · `_mot_autorizar` llamaba a `_fert_autorizar(..., 'aplicar')`: exigía «Aplicar» de FERTIRRIEGO en la estación.
--   · `fn_fert_estado_campo_liviano('motores')` exigía «Ver» de Fertirriego (403 al abrir /motores).
--   · `fn_mot_estado_campo` listaba solo las estaciones con «Ver» de Fertirriego.
-- Ahora: Motores exige su propio permiso (`_mot_exigir_permiso`) y la estación sale del alcance de Motores
-- (`_campo_estacion_en_alcance('motores','ver',…)`) o del de Fertirriego (se mantiene lo anterior). La custodia del estacionero se conserva.
-- Correr DESPUÉS de la 138, 169, 178, 181. Idempotente (marca «187:»). Si se re-corre 130/138/165/169/178 → re-correr la 187.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_def text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13) || chr(10), chr(10));
    v_n   integer;
begin
    if position(p_marca in v_def) > 0 then return; end if;
    v_n := (length(v_def) - length(replace(v_def, p_viejo, ''))) / length(p_viejo);
    if v_n <> 1 then
        raise exception '187: en % se esperaba 1 aparición de «%» y hay %', p_fn, p_viejo, v_n;
    end if;
    execute replace(v_def, p_viejo, p_nuevo);
end $$;

-- 1 · autorizar: la custodia del estacionero, sin pedir «Aplicar» de Fertirriego
select pg_temp.parchar('public._mot_autorizar(uuid, text, timestamptz, boolean, uuid)',
$v$    return public._fert_autorizar(p_estacion, 'aplicar', p_momento, p_inmediato, p_en_nombre);$v$,
$v$    -- 187:propios · el permiso de Motores ya se exigió arriba; aquí solo la estación, «por otro» y la custodia
    if p_estacion is null or not exists (select 1 from public.estaciones_riego where id = p_estacion) then
        raise exception 'La estación no existe. Actualiza la aplicación.';
    end if;
    if p_en_nombre is not null then
        if not public.fn_fert_puede(p_estacion, 'en_nombre_de') then
            raise exception 'Tu rol no tiene «Registrar por otro» en esta estación.' using errcode = '42501';
        end if;
        if not exists (select 1 from public.perfiles where id = p_en_nombre) then
            raise exception 'La persona por la que registras no existe.';
        end if;
        return '{}';
    end if;
    if p_estacion::text = any(string_to_array(coalesce(current_setting('fert.corregir', true), ''), ',')) then
        return '{}';
    end if;
    if public._fert_custodio_en(p_estacion, p_momento) is distinct from (select auth.uid()) then
        if p_inmediato then
            raise exception 'La estación no está a tu cargo. Recíbela primero (relevo) o pide al jefe que te la asigne.'
                using errcode = '42501';
        end if;
        return array['FUERA_DE_CUSTODIA'];
    end if;
    return '{}';$v$,
$v$187:propios$v$);

-- 2 · estado liviano de Motores: el portero y las estaciones, con el alcance de Motores
select pg_temp.parchar('public.fn_fert_estado_campo_liviano(text)',
$v$    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego', 'ver')) then$v$,
$v$    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego', 'ver')
            or (coalesce(p_modulo, 'motores') = 'motores' and public.fn_tiene_permiso('motores', 'ver'))) then   -- 187:liviano$v$,
$v$187:liviano$v$);
select pg_temp.parchar('public.fn_fert_estado_campo_liviano(text)',
$v$where e.activo and public.fn_fert_puede(e.id, 'ver') order by e.nombre);$v$,
$v$where e.activo and (public.fn_fert_puede(e.id, 'ver')
                                                or (coalesce(p_modulo, 'motores') = 'motores' and public._campo_estacion_en_alcance('motores', 'ver', e.id)))
                                      order by e.nombre);   -- 187:liviano-est$v$,
$v$187:liviano-est$v$);

-- 3 · estado de Motores: estaciones por el alcance de Motores
select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$v$from public.estaciones_riego e where public.fn_fert_puede(e.id, 'ver');$v$,
$v$from public.estaciones_riego e where public.fn_fert_puede(e.id, 'ver') or public._campo_estacion_en_alcance('motores', 'ver', e.id);   -- 187:estado$v$,
$v$187:estado$v$);

-- 4 · «registrar por otro» con uno mismo (corregir un registro propio) es registrar normal: sin permiso de Fertirriego
select pg_temp.parchar('public._mot_autorizar(uuid, text, timestamptz, boolean, uuid)',
$v$    if p_en_nombre is not null then
        if not public.fn_fert_puede(p_estacion, 'en_nombre_de') then$v$,
$v$    if p_en_nombre is not null and p_en_nombre is distinct from (select auth.uid()) then   -- 187:mismo
        if not public.fn_fert_puede(p_estacion, 'en_nombre_de') then$v$,
$v$187:mismo$v$);

-- 5 · corregir el registro de OTRA persona: quien puede «Anular» en Motores puede registrar a nombre de quien hizo ese registro
--     (la corrección es anular + guardar; no pide «Registrar por otro» de Fertirriego). Solo a nombre de autores de registros de esa estación.
select pg_temp.parchar('public._mot_autorizar(uuid, text, timestamptz, boolean, uuid)',
$v$        if not public.fn_fert_puede(p_estacion, 'en_nombre_de') then$v$,
$v$        if not (public.fn_fert_puede(p_estacion, 'en_nombre_de')
                or (public.fn_tiene_permiso('motores', 'anular')
                    and exists (select 1 from public.mot_registros z where z.estacion_id = p_estacion and z.registrado_por = p_en_nombre))) then   -- 187:autor$v$,
$v$187:autor$v$);

-- 6 · anular en Motores: quien tiene «Anular» de Motores en el alcance de la estación (no el «Anular» de Fertirriego)
select pg_temp.parchar('public._mot_op_anulacion(uuid, jsonb, timestamptz, boolean)',
$v$(public.fn_tiene_permiso('motores', 'anular') and (v_estacion is null or public.fn_fert_puede(v_estacion, 'anular')))$v$,
$v$(public.fn_tiene_permiso('motores', 'anular') and (v_estacion is null or public.fn_fert_puede(v_estacion, 'anular') or public._campo_estacion_en_alcance('motores', 'anular', v_estacion))) /* 187:anular */$v$,
$v$187:anular$v$);

-- 7 · el registro diario guardado «a nombre de» otra persona (corregir) queda a nombre de ella, no de quien corrige
select pg_temp.parchar('public._mot_op_registro_diario(uuid, jsonb, timestamptz, boolean, uuid)',
$v$v_rend, v_rpm, v_hc, v_vc, v_coment, (select auth.uid()), v_fh,$v$,
$v$v_rend, v_rpm, v_hc, v_vc, v_coment, coalesce(p_en_nombre, (select auth.uid())), v_fh,   -- 187:autor-registro$v$,
$v$187:autor-registro$v$);
