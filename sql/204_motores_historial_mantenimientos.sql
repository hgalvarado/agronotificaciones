-- =====================================================================
-- 204 · MOTORES · HISTORIAL DE MANTENIMIENTOS DE CADA MOTOR
--
--   Pedido del usuario (2026-12-07): el mantenimiento hecho en campo (p. ej. M6068-A84, hoy) no aparecía en el Historial ni
--   había forma de ver los mantenimientos de un motor. Causa: `fn_mot_estado_campo` solo mandaba el ÚLTIMO mantenimiento de cada
--   motor (para la barra) y la pantalla nunca lo dibujaba.
--   Ahora además manda `mantenimientos_hist`: TODOS los mantenimientos (también los anulados, para verlos tachados) de las
--   estaciones de la persona y de los motores que pasaron por ellas. `mantenimientos` (el último) queda igual.
--
-- Parche por texto sobre fn_mot_estado_campo(date) con marca «204:mant-hist». Idempotente.
-- RE-CORRIDAS: si se vuelve a correr cualquier migración que redefina fn_mot_estado_campo (130, 138, 145, 147–149, 155, 191, 198)
-- → CORRER LA 204 OTRA VEZ.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'
', E'
');
    v_nuevo text := replace(p_nuevo, E'
', E'
');
    v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'
', E'
');
    v_n   integer;
begin
    if position(p_marca in v_def) > 0 then
        return;
    end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '204: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    execute replace(v_def, v_viejo, v_nuevo);
end $$;

select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$        'devoluciones', public._mot_devoluciones_json(v_ests, v_desde),   -- 155:devoluciones
$p$,
$p$        'devoluciones', public._mot_devoluciones_json(v_ests, v_desde),   -- 155:devoluciones
        'mantenimientos_hist', coalesce((   -- 204:mant-hist · todos los mantenimientos (el historial de cada motor)
            select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                       'id', m.id, 'equipo_id', m.equipo_id, 'estacion_id', m.estacion_id, 'fecha_hora', m.fecha_hora, 'horometro', m.horometro,
                       'tipo', m.tipo, 'nota', m.nota, 'horas_antes', m.horas_antes, 'registrado_por', m.registrado_por,
                       'anulado_at', m.anulado_at, 'motivo_anulacion', m.motivo_anulacion)) order by m.fecha_hora desc)
              from public.mot_mantenimientos m
             where ((m.estacion_id is null and not public._mot_es_prueba(m.equipo_id))
                    or (m.estacion_id is not null and m.estacion_id = any(v_ests))
                    or (m.estacion_id is null and public._mot_es_prueba(m.equipo_id) and v_pru)
                    or m.equipo_id in (select c.equipo_id from public.mot_custodias c where c.estacion_id = any(v_ests)))), '[]'::jsonb),
$p$,
$p$204:mant-hist$p$);

do $$
begin
    if position('204:mant-hist' in pg_get_functiondef('public.fn_mot_estado_campo(date)'::regprocedure)) = 0 then
        raise exception '204: el parche no quedó en fn_mot_estado_campo.';
    end if;
end $$;

notify pgrst, 'reload schema';
