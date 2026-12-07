-- =====================================================================
-- 205 · ALERTAS · «aplicación pendiente» solo cuando ya lleva DÍAS de atraso
--
--   Pedido del usuario (2026-12-07): las notificaciones son excesivas. La alerta de aplicación pendiente (197) se abría el MISMO
--   día del plan (atraso 0). Ahora solo se abre cuando el atraso llega al mínimo configurable
--   `alertas_config.aplicacion_atraso_min_dias` (por defecto 2: lo que no se aplicó hace 2 días o más). Para cambiarlo:
--       update public.alertas_config set aplicacion_atraso_min_dias = N where id;
--   Las alertas abiertas que no llegan al mínimo se resuelven solas en la siguiente revisión (ya no están «pendientes»).
--
-- Parche por texto sobre _fert_pendientes() con marca «205:min». Idempotente.
-- RE-CORRIDAS: si se vuelve a correr la 197 → CORRER LA 205 OTRA VEZ.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

alter table public.alertas_config add column if not exists aplicacion_atraso_min_dias integer not null default 2
    check (aplicacion_atraso_min_dias between 0 and 30);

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
        raise exception '205: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    execute replace(v_def, v_viejo, v_nuevo);
end $$;

select pg_temp.parchar('public._fert_pendientes()',
$p$select c.aplicacion_ventana_dias as ventana, c.aplicacion_atraso_alta_dias as alta,$p$,
$p$select c.aplicacion_ventana_dias as ventana, c.aplicacion_atraso_alta_dias as alta, c.aplicacion_atraso_min_dias as minimo,   -- 205:min$p$,
$p$205:min$p$);
select pg_temp.parchar('public._fert_pendientes()',
$p$where fp.fecha <= cfg.hoy and fp.fecha >= cfg.hoy - cfg.ventana$p$,
$p$where fp.fecha <= cfg.hoy - cfg.minimo and fp.fecha >= cfg.hoy - cfg.ventana$p$,
$p$cfg.hoy - cfg.minimo$p$);

notify pgrst, 'reload schema';
