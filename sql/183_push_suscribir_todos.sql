-- =====================================================================
-- 183 · AVISOS AL TELÉFONO: TODA PERSONA PUEDE SUSCRIBIR SU TELÉFONO
-- =====================================================================
-- Diseño 2026-12-04 (mensaje flotante «Permitir avisos» para todos): fn_push_suscribir (154) exigía «Alertas · Ver», así que quien no lo
-- tenía quedaba suscrito en el navegador pero NO en la base (QA de la entrega 2). Suscribir solo guarda el teléfono de la propia persona;
-- QUÉ alertas recibe lo sigue decidiendo el permiso «Alertas · Ver» y su alcance al despachar. Idempotente (marca «183:»).
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$
declare v_def text := replace(pg_get_functiondef('public.fn_push_suscribir(text,text,text,text)'::regprocedure), E'\r\n', E'\n');
begin
    if position('183:todos' in v_def) > 0 then return; end if;
    if (length(v_def) - length(replace(v_def, 'perform public._alerta_exigir(false);', ''))) / length('perform public._alerta_exigir(false);') <> 1 then
        raise exception '183: no se halló el ancla en fn_push_suscribir';
    end if;
    execute replace(v_def, 'perform public._alerta_exigir(false);',
        'if (select auth.uid()) is null then raise exception ''Tu sesión ya no es válida.'' using errcode = ''42501''; end if;   -- 183:todos');
end $$;
