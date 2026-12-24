-- 258 · Inyección de campo: se PUEDE anotar más área que la del lote (mientras se arregla el área por sublote).
-- Ya no se rechaza; queda anotado con la observación AREA_MAYOR_AL_LOTE (como cuando llegaba sin señal).
-- Para volver a frenar: quitar la marca 258 y reponer el «raise» de la 166. Idempotente.
-- Si se re-corren 129/132/139/140/141/143/166/176/177 (_iny_op_aplicacion_lote) → re-correr 258.

do $$
declare
    v_oid   regprocedure := (select oid::regprocedure from pg_proc where proname = '_iny_op_aplicacion_lote' and pronamespace = 'public'::regnamespace);
    v_def   text := replace(pg_get_functiondef(v_oid), E'\r\n', E'\n');
    v_viejo constant text := $p$        if p_inmediato then
            raise exception 'El área cubierta (% mz) es mayor que el área del lote (% mz).', round(v_area, 4), round(v_area_lote, 4);
        end if;
$p$;
begin
    if position('258:area' in v_def) > 0 then return; end if;
    if (length(v_def) - length(replace(v_def, v_viejo, ''))) <> length(v_viejo) then
        raise exception '258: _iny_op_aplicacion_lote no tiene la forma esperada';
    end if;
    execute replace(v_def, v_viejo, E'        -- 258:area · se acepta y queda anotado\n');
end $$;
