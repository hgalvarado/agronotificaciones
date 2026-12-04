-- =====================================================================
-- 182 · FERTIRRIEGO · CORREGIR CONSERVA LA FECHA Y HORA DEL REGISTRO ORIGINAL
-- =====================================================================
-- Pedido 2026-12-04: «si hago una corrección en cualquier módulo de campo, no actualice la fecha que tenía registrada, solo modifique».
-- fn_fert_corregir (170) registraba el corregido con creado_en = now(); como el formulario de Aplicación no manda `fecha_hora`,
-- la aplicación corregida quedaba con la hora (y, si se corregía otro día, el DÍA) del momento de la corrección en la bitácora,
-- el libro y los saldos. Ahora el corregido hereda la fecha-hora del original; si la persona cambió el día (campo `fecha`),
-- queda a las 12:00 de Honduras de ese día. Si el formulario ya manda `fecha_hora` (recepción, conteo) manda esa.
-- Motores e Inyección ya precargan la fecha-hora del original y no cambian.
-- Correr DESPUÉS de la 170. Idempotente (marca «182:»). Si se re-corre la 170 → re-correr la 182.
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
        raise exception '182: en % se esperaba 1 aparición de «%» y hay % (¿falta la 170?)', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '182: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

select pg_temp.parchar('public.fn_fert_corregir(text, uuid, jsonb, text, uuid)',
$p$'id', p_id, 'tipo', v_tipo, 'creado_en', now(), 'inmediato', false,$p$,
$p$'id', p_id, 'tipo', v_tipo,
        -- 182:fecha · el corregido conserva la fecha-hora del original (si cambió el día, 12:00 de Honduras de ese día)
        'creado_en', case
            when v_fecha_doc is null or nullif(btrim(coalesce(v_datos->>'fecha_hora', '')), '') is not null then now()
            when coalesce(nullif(btrim(coalesce(v_datos->>'fecha', '')), '')::date, 'infinity'::date)
                 in ('infinity'::date, coalesce((select a.fecha from public.fert_aplicaciones a where a.id = v_doc),
                                                (v_fecha_doc at time zone 'America/Tegucigalpa')::date)) then v_fecha_doc
            else ((v_datos->>'fecha')::date::timestamp + interval '12 hours') at time zone 'America/Tegucigalpa' end,
        'inmediato', false,$p$,
$p$182:fecha$p$);
