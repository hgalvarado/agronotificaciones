-- 222 · Alertas: las ya cerradas (atendidas o resueltas) se borran solas a los 10 días.
--
-- Pedido del usuario (2026-12-11): no llenar el sistema de alertas que ya no se necesitan. Una alerta ABIERTA nunca se borra.
-- Una cerrada (estado atendida o resuelta) se borra cuando lleva más de `p_dias` (10, mínimo 10) desde que se cerró
-- (resuelta_at / atendida_at; si no tiene ninguna, desde que se creó) y no tiene un silencio vigente (valida_hasta).
-- Sus lecturas y envíos se van con ella (ON DELETE CASCADE). Si la condición vuelve a ocurrir, la alerta se crea de nuevo.
--
-- Cómo corre: un disparador AFTER INSERT (por sentencia) en `alertas` llama a la función cada vez que nace una alerta nueva;
-- no hace falta un cron. También se puede llamar a mano: select public._alertas_purgar_cerradas();
-- No se respalda cada borrado (la purga es de rutina); la limpieza única de hoy se respaldó aparte en respaldo.alertas_cerradas_20261211.
-- Idempotente.

create or replace function public._alertas_purgar_cerradas(p_dias int default 10)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_n int;
begin
    delete from public.alertas a
    where a.estado in ('atendida', 'resuelta')
      and coalesce(a.resuelta_at, a.atendida_at, a.creada_at) < now() - make_interval(days => greatest(coalesce(p_dias, 10), 10))
      and (a.valida_hasta is null or a.valida_hasta < now());
    get diagnostics v_n = row_count;
    return v_n;
end $$;

create or replace function public._alertas_trg_purgar()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    perform public._alertas_purgar_cerradas(10);
    return null;
end $$;

drop trigger if exists trg_alertas_purgar on public.alertas;
create trigger trg_alertas_purgar after insert on public.alertas
    for each statement execute function public._alertas_trg_purgar();

-- Solo el sistema: nadie de la app la llama
revoke all on function public._alertas_purgar_cerradas(int) from public, anon, authenticated;
revoke all on function public._alertas_trg_purgar() from public, anon, authenticated;
