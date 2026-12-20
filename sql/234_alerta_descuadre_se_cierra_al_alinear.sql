-- =====================================================================
-- 234 · MOTORES · LA ALERTA «DESCUADRE» SE CIERRA SOLA CUANDO EL TANQUE YA QUEDÓ ALINEADO (2026-12-20)
-- =====================================================================
-- Pedido del usuario: una alerta urgente que ya fue corregida (o quedó alineada con el visor) no debe seguir como urgente.
-- Causa: `_mot_verificar_cuadre` (194) no tocaba la alerta cuando la operación no cambiaba el cuadre (diferencia 0 y ajuste neto 0), y cuando
-- aunque el tanque ya coincidiera con el visor. Ahora, si la operación no cambió el cuadre, el tanque HOY coincide con el visor y alguien ya REVISÓ
-- la alerta (la leyó), se resuelve (queda en el historial de alertas, no se pierde la auditoría). Si nadie la ha visto sigue abierta. Una operación que
-- alinea con un AJUSTE_VISOR (registro diario) sigue avisando con la diferencia «antes de alinear»: es un descuadre nuevo y no se debe tragar.
-- Correr DESPUÉS de 229. Idempotente (marca «234:»). Si se re-corre 194 (o 193/188) → re-correr 234.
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
        raise exception '234: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '234: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

select pg_temp.parchar('public._mot_verificar_cuadre(uuid, uuid)',
$p$        if abs(v_ajuste) <= 0.005 and abs(c.diferencia) <= 0.005 then
            return 0;   -- la operación no cambió el cuadre (p. ej. corregir solo el RPM): la alerta no se toca
        end if;$p$,
$p$        if abs(v_ajuste) <= 0.005 and abs(c.diferencia) <= 0.005 then
            -- 234:alineado · la operación no cambió el cuadre y el tanque YA coincide con el visor: si alguien ya revisó la alerta
            -- (la leyó), se resuelve; si nadie la ha visto sigue abierta para que la vea
            update public.alertas a set estado = 'resuelta', resuelta_at = now()
             where a.clave = v_clave and a.estado = 'abierta'
               and exists (select 1 from public.alertas_lecturas l where l.alerta_id = a.id);
            return 0;
        end if;$p$,
$p$234:alineado$p$);
