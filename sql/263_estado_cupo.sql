-- 263 · Cupo para armar resúmenes (saturación del 2026-12-28).
-- Como máximo 3 armados a la vez en toda la base y 1 por persona y resumen. Sin cupo se responde PT429 (HTTP 429) al instante
-- y el teléfono reintenta. La bodega (liviana) y guardar (fn_fert_sincronizar) no pasan por aquí. Si se re-corre la 249 → re-correr la 263.
do $mig$
declare
    v_def text := pg_get_functiondef('public.fn_estado_si_cambio(text,text,text,jsonb)'::regprocedure);
    v_ancla text := '    v_res := case p_cual';
    v_cupo text := $cupo$    -- 263:cupo
    if p_cual <> 'bodega' and (not pg_try_advisory_xact_lock(hashtext('estado:' || auth.uid()::text || ':' || coalesce(p_cual, '') || ':' || coalesce(p_arg, '')))
       or not (pg_try_advisory_xact_lock(263, 1) or pg_try_advisory_xact_lock(263, 2) or pg_try_advisory_xact_lock(263, 3))) then
        raise exception 'Hay mucha gente conectada: se actualiza en un momento.' using errcode = 'PT429';
    end if;

$cupo$;
begin
    if position('263:cupo' in v_def) > 0 then
        v_def := regexp_replace(v_def, '    -- 263:cupo.*?end if;\r?\n\r?\n', '');
    end if;
    if position(v_ancla in v_def) = 0 then
        raise exception '263: no se encontró dónde poner el cupo';
    end if;
    execute replace(v_def, v_ancla, v_cupo || v_ancla);
end $mig$;
