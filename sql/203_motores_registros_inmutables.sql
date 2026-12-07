-- =====================================================================
-- 203 · MOTORES · LOS REGISTROS SON INMUTABLES
--
--   Regla del usuario (2026-12-07): «un registro es inmutable, no se debe cambiar por sí solo; lo puede corregir otra persona
--   (anulando y registrando uno nuevo), pero el registro no se puede cambiar solo: si no, pierde credibilidad».
--
--   Causa: `_mot_recalcular_recibido` (150) REESCRIBÍA recibido_gal, gastado_gal y rendimiento_gal_h de los registros diarios ya
--   guardados cada vez que se agregaba, corregía, anulaba o eliminaba una recepción de combustible de ese día.
--
--   1. `_mot_recalcular_recibido` queda como NO-HACER (mantiene la firma: la 150, 153, 180 y 189 la siguen llamando). Lo que
--      cambie después se refleja con asientos NUEVOS en el libro (AJUSTE_VISOR visible), nunca reescribiendo lo ya guardado.
--   2. Disparador BEFORE UPDATE en mot_registros, mot_recepciones y mot_mantenimientos: solo deja cambiar lo que NO es el dato
--      registrado: anulado_at / anulado_por / motivo_anulacion (una vez; una anulación no se deshace), bajado_a_agl_en, huella,
--      custodia_id y dif_visor_gal (los asienta el propio registro al crearse). Cualquier otro cambio se rechaza.
--      Corregir = anular el original y guardar uno nuevo (como siempre). Eliminar por completo (borrado con copia de auditoría)
--      sigue siendo del administrador.
--
-- Idempotente. RE-CORRIDAS: si se vuelve a correr la 150 (redefine `_mot_recalcular_recibido`) → CORRER LA 203 OTRA VEZ.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

do $$
begin
    if to_regprocedure('public._mot_recalcular_recibido(uuid,date,uuid)') is null then
        raise exception '203: falta correr antes la 150.';
    end if;
end $$;

-- ---------------------------------------------------------------- 1 · ya no se reescriben registros guardados
create or replace function public._mot_recalcular_recibido(p_tanque uuid, p_dia date, p_op uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- 203:inmutable · antes recalculaba recibido/gastado/rendimiento de los registros del día; un registro guardado NO se cambia
begin
    return;
end $$;
revoke execute on function public._mot_recalcular_recibido(uuid, date, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 2 · el dato registrado no se puede cambiar
create or replace function public._mot_inmutable()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
    v_libres text[] := array['anulado_at', 'anulado_por', 'motivo_anulacion', 'bajado_a_agl_en', 'huella', 'custodia_id', 'dif_visor_gal'];
    v_o jsonb := to_jsonb(old) - v_libres;
    v_n jsonb := to_jsonb(new) - v_libres;
begin
    if v_o is distinct from v_n then
        raise exception 'Un registro de motores no se modifica: se anula y se guarda uno nuevo.' using errcode = 'P0001';
    end if;
    if old.anulado_at is not null and new.anulado_at is distinct from old.anulado_at then
        raise exception 'Un registro anulado no se reactiva.' using errcode = 'P0001';
    end if;
    return new;
end $$;
revoke execute on function public._mot_inmutable() from public, anon, authenticated;

drop trigger if exists trg_mot_registros_inmutable on public.mot_registros;
create trigger trg_mot_registros_inmutable before update on public.mot_registros
    for each row execute function public._mot_inmutable();
drop trigger if exists trg_mot_recepciones_inmutable on public.mot_recepciones;
create trigger trg_mot_recepciones_inmutable before update on public.mot_recepciones
    for each row execute function public._mot_inmutable();
drop trigger if exists trg_mot_mantenimientos_inmutable on public.mot_mantenimientos;
create trigger trg_mot_mantenimientos_inmutable before update on public.mot_mantenimientos
    for each row execute function public._mot_inmutable();

notify pgrst, 'reload schema';
