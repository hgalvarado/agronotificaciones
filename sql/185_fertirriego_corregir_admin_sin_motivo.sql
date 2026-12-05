-- =====================================================================
-- 185 · FERTIRRIEGO · CORREGIR: EL ADMINISTRADOR NO NECESITA MOTIVO; LOS DEMÁS, 10 LETRAS
-- =====================================================================
-- QA 2026-12-04: fn_fert_corregir (170) exigía motivo (≥3 letras) también al administrador, contra la decisión del usuario
-- («en cualquier módulo de Campo el administrador corrige sin motivo y sin huella»). Ahora: administrador sin motivo → se guarda
-- «~SILENCIO~» (marca interna; la corrección es silenciosa y no se muestra); cualquier otra persona, mínimo 10 letras.
-- Correr DESPUÉS de la 170 y la 182. Idempotente (marca «185:»). Si se re-corre la 170 → re-correr la 182 y la 185.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$
declare
    v_def text := replace(pg_get_functiondef('public.fn_fert_corregir(text,uuid,jsonb,text,uuid)'::regprocedure), chr(13) || chr(10), chr(10));
    v_viejo text := $v$    if v_motivo is null or char_length(v_motivo) < 3 then
        raise exception 'Escribe el motivo de la corrección.';
    end if;$v$;
    v_nuevo text := $n$    -- 185:motivo · el administrador corrige sin motivo (queda la marca interna); los demás, mínimo 10 letras
    if v_motivo is null and public.fn_es_admin() then
        v_motivo := '~SILENCIO~';
    end if;
    if v_motivo is null or char_length(v_motivo) < (case when public.fn_es_admin() then 3 else 10 end) then
        raise exception 'Escribe el motivo de la corrección (mínimo 10 letras).';
    end if;$n$;
    v_n integer;
begin
    if position('185:motivo' in v_def) > 0 then return; end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then raise exception '185: se esperaba 1 aparición de la validación del motivo y hay % (¿falta la 170?)', v_n; end if;
    execute replace(v_def, v_viejo, v_nuevo);
end $$;
