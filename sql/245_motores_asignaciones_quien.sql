-- =====================================================================
-- 245 · MOTORES: QUIÉN HIZO CADA MOVIMIENTO (mover, retirar, instalar…) (2026-12-21)
-- =====================================================================
-- Hallazgo del usuario: en el historial, mover o retirar un motor no mostraba quién lo hizo. El dato SÍ está guardado
-- (`mot_asignaciones.registrado_por`, 33 de 33 en producción) pero el estado de campo no lo bajaba. Se agrega `registrado_por` y
-- `registrado_por_nombre` a cada movimiento de `asignaciones` de `fn_mot_estado_campo` (máx. 10 por motor: costo mínimo).
-- Idempotente (marca «245:»). Si se re-corre la que redefine fn_mot_estado_campo (231 …) → re-correr la 245.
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
    if position(p_marca in v_def) > 0 then return; end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '245: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '245: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$                       'saldo_gal', q.saldo_gal, 'anulado_at', q.anulado_at)) order by q.fecha_hora desc)$p$,
$p$                       'saldo_gal', q.saldo_gal, 'anulado_at', q.anulado_at,
                       'registrado_por', q.registrado_por /* 245:quien */,
                       'registrado_por_nombre', (select pf.nombre from public.perfiles pf where pf.id = q.registrado_por))) order by q.fecha_hora desc)$p$,
$p$245:quien$p$);
notify pgrst, 'reload schema';
