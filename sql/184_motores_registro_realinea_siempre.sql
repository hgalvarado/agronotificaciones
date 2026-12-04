-- =====================================================================
-- 184 · MOTORES · EL REGISTRO DIARIO SIEMPRE REALINEA EL TANQUE CON EL VISOR + LO POSTERIOR
-- =====================================================================
-- QA 2026-12-04 de la entrega 2 (cuadre): cuando un registro diario pasa a ser el ÚLTIMO del motor (`v_reciente`), la base ajustaba el
-- tanque contra su visor sin contar lo recibido DESPUÉS de ese día ni la devolución del mismo día: un registro del 03-dic guardado
-- después de una recepción de 100 gal del 04-dic dejaba el tanque 100 gal abajo, y el saldo dependía del orden en que se guardaba.
-- Ahora, tras asentar el consumo, se llama `_mot_realinear_tanque` siempre (idempotente: si ya cuadra no asienta nada; si no, deja UN
-- AJUSTE_VISOR visible). Antes solo se llamaba en el camino de «día intermedio» (153).
-- Correr DESPUÉS de la 153 y la 155. Idempotente (marca «184:»). Si se re-corre 130/140/144/147/153/155 → re-correr la 184.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$
declare
    v_def text := replace(pg_get_functiondef('public._mot_op_registro_diario(uuid,jsonb,timestamptz,boolean,uuid)'::regprocedure), E'\r\n', E'\n');
    v_viejo text := E'        if not v_reciente then\n            perform public._mot_realinear_tanque(v_tanque, p_id);   -- 153:realinear';
    v_n integer;
begin
    if position('184:siempre' in v_def) > 0 then return; end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '184: se esperaba 1 aparición del anclaje de realineo en _mot_op_registro_diario y hay % (¿falta la 153?)', v_n;
    end if;
    -- el «if not v_reciente then … end if;» pasa a ser incondicional
    v_def := replace(v_def, v_viejo || E' · un día intermedio no desplaza el saldo del tanque\n        end if;',
        E'        -- 184:siempre · el último registro tampoco puede borrar lo recibido después de su día\n        perform public._mot_realinear_tanque(v_tanque, p_id);   -- 153:realinear · un día intermedio no desplaza el saldo del tanque');
    if position('184:siempre' in v_def) = 0 then
        raise exception '184: no se pudo reescribir el bloque de realineo';
    end if;
    execute v_def;
end $$;
