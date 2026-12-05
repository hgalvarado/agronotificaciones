-- =====================================================================
-- 186 · MOTORES · UNA RECEPCIÓN DEL MISMO DÍA DE UN REGISTRO, GUARDADA DESPUÉS, SÍ SUMA AL TANQUE
-- =====================================================================
-- Decisión del usuario 2026-12-04 (QA): «si se recibió, debe sumarse porque entró al tanque». La 180 realineaba también cuando el último
-- registro era del MISMO día de la recepción y metía un AJUSTE_VISOR igual a lo recibido (el diésel de la tarde «desaparecía»).
--   1) `_mot_op_diesel_recibir`: solo realinea si hay un registro de un día POSTERIOR (> y no >=).
--   2) `_mot_realinear_tanque`: lo esperado ahora cuenta también las recepciones/suministros del MISMO día que se GUARDARON DESPUÉS
--      del registro (movimiento con creado_en posterior al primero del registro); las guardadas antes siguen asumiéndose incluidas en el visor.
-- Correr DESPUÉS de la 153, 155, 180 y 184. Idempotente (marca «186:»). Si se re-corre 153/155/180 → re-correr la 186.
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
        raise exception '186: en % se esperaba 1 aparición de «%» y hay % (¿faltan la 153, 155 o 180?)', p_fn, p_viejo, v_n;
    end if;
    execute replace(v_def, p_viejo, p_nuevo);
end $$;

select pg_temp.parchar('public._mot_op_diesel_recibir(uuid, jsonb, timestamptz, boolean, uuid)',
$v$z.fecha >= public._mot_dia(v_fecha)$v$,
$v$z.fecha > public._mot_dia(v_fecha)   -- 186:solo-posteriores$v$,
$v$186:solo-posteriores$v$);

select pg_temp.parchar('public._mot_realinear_tanque(uuid, uuid)',
$v$select x.fecha, x.visor_fin into r$v$,
$v$select x.id, x.fecha, x.visor_fin into r$v$,
$v$x.id, x.fecha, x.visor_fin$v$);

select pg_temp.parchar('public._mot_realinear_tanque(uuid, uuid)',
$v$or (m.tipo = 'DEVOLUCION_TANQUE' and public._mot_dia(m.fecha_hora) = r.fecha));   -- 155:realinear$v$,
$v$or (m.tipo = 'DEVOLUCION_TANQUE' and public._mot_dia(m.fecha_hora) = r.fecha)   -- 155:realinear
            or (m.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO') and public._mot_dia(m.fecha_hora) = r.fecha   -- 186:mismo-dia · guardada DESPUÉS del registro
                and m.creado_en > coalesce((select min(z.creado_en) from public.mot_movimientos z where z.documento_id = r.id), '-infinity'::timestamptz)));$v$,
$v$186:mismo-dia$v$);
