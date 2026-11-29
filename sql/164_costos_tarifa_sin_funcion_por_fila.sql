-- =====================================================================
-- 164 · Costos rápidos: la tarifa se busca dentro de la vista, no con una función por fila (informe de velocidad 2026-11-29)
--
--   interno.v_costos_labores_crudo llamaba fn_tarifa_vigente() dos veces por línea. Esa función corre con los permisos de
--   quien consulta, así que en CADA llamada se revisaba la RLS de tarifas_puesto (fn_tiene_permiso ×2): ~6.000 revisiones
--   para 30 días. Medido en producción con un Administrador: 3,5 s (0,1 s sin la RLS); el tablero por lote, hasta 11 s.
--   Ahora la tarifa es una subconsulta dentro de la vista (dueño de la vista = sin RLS por fila; el permiso de ver costos
--   lo sigue exigiendo public.v_costos_labores igual que antes). Mismo resultado, mismas columnas.
--   Se parcha el texto de la vista vigente (pg_get_viewdef): no pisa otros cambios. Idempotente.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

do $$
declare
    v_def text := pg_get_viewdef('interno.v_costos_labores_crudo'::regclass, true);
    v_eq  text := 'fn_tarifa_vigente(l.puesto_equipo_id, l.fecha)';
    v_im  text := 'fn_tarifa_vigente(l.puesto_implemento_id, l.fecha)';
    v_sub text := '( SELECT tp.costo_hora FROM tarifas_puesto tp WHERE tp.puesto_trabajo_id = %s AND l.fecha >= tp.vigente_desde '
                  'AND (tp.vigente_hasta IS NULL OR l.fecha <= tp.vigente_hasta) ORDER BY tp.vigente_desde DESC LIMIT 1)::numeric';
begin
    if position('fn_tarifa_vigente(' in v_def) = 0 then
        raise notice '164: la vista ya no usa fn_tarifa_vigente (ya corrida).';
        return;
    end if;
    if position(v_eq in v_def) = 0 or position(v_im in v_def) = 0 then
        raise exception '164: la vista cambió; revisar a mano.';
    end if;
    v_def := replace(v_def, v_eq, format(v_sub, 'l.puesto_equipo_id') || ' AS costo_hora_eq');
    v_def := replace(v_def, v_im, format(v_sub, 'l.puesto_implemento_id'));
    -- el alias que agregamos en la primera rama debe ser el original (costo_hora)
    v_def := replace(v_def, ' AS costo_hora_eq AS costo_hora', ' AS costo_hora');
    if position('fn_tarifa_vigente(' in v_def) > 0 or position('costo_hora_eq' in v_def) > 0 then
        raise exception '164: no se pudo reemplazar limpio.';
    end if;
    execute 'create or replace view interno.v_costos_labores_crudo as ' || v_def;
end $$;
