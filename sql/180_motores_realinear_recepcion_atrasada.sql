-- =====================================================================
-- 180 · MOTORES · UNA RECEPCIÓN CON FECHA ANTERIOR AL ÚLTIMO REGISTRO REALINEA EL TANQUE
-- =====================================================================
-- Caso Espino Mendez Laguna (2026-12-04): se eliminó una recepción equivocada (fecha 04-dic) y se registró la correcta (17-ago).
-- El tanque quedó 100 gal de más: la recepción del 17-ago ya estaba incluida en el visor de los registros posteriores y, al guardarla
-- como recepción normal, el libro sumó +100 sin volver a alinear con el visor (solo corregir/anular/eliminar realineaban).
-- Ahora, al guardar una recepción cuyo día es <= al del último registro vigente (no histórico) del tanque, se llama
-- `_mot_realinear_tanque` (idempotente: si ya cuadra no asienta nada; si no, asienta UN `AJUSTE_VISOR` visible).
-- Correr DESPUÉS de la 130, 147, 150, 153, 178. Idempotente (marca «180:»). Si se re-corre 130/147/150/153/178/179 → re-correr la 180.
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
        raise exception '180: en % se esperaba 1 aparición de «%» y hay % (¿faltan la 150, 153 o 178?)', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '180: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

select pg_temp.parchar('public._mot_op_diesel_recibir(uuid, jsonb, timestamptz, boolean, uuid)',
$p$    perform public._mot_recalcular_recibido(t.id, public._mot_dia(v_fecha), p_id);
    if nullif(btrim(coalesce(d->>'corrige_id', '')), '') is not null then$p$,
$p$    perform public._mot_recalcular_recibido(t.id, public._mot_dia(v_fecha), p_id);
    -- 180:atrasada · una recepción de un día ya cubierto por el visor no puede sumar de más: se realinea el tanque
    if exists (select 1 from public.mot_registros z
                 left join public.fert_operaciones zo on zo.id = z.id
                where z.tanque_id = t.id and z.anulado_at is null and z.fecha >= public._mot_dia(v_fecha)
                  and not coalesce('REGISTRO_HISTORICO' = any(zo.observaciones), false)) then
        perform public._mot_realinear_tanque(t.id, p_id);
    end if;
    if nullif(btrim(coalesce(d->>'corrige_id', '')), '') is not null then$p$,
$p$180:atrasada$p$);
