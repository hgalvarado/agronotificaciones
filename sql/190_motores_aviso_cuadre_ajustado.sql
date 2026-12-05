-- =====================================================================
-- 190 · MOTORES · AVISO AL AUTOR: «el sistema ajustó tu tanque» (observación CUADRE_AJUSTADO)
-- =====================================================================
-- Punto 5 del diseño 2026-12-04 (docs/superpowers/specs/2026-12-04-motores-cuadre-alertas-design.md).
-- Cuando una operación de Motores de una persona NO exenta deja que el sistema alinee el tanque con el visor (AJUSTE_VISOR),
-- el resultado de la operación trae la observación `CUADRE_AJUSTADO|<tanque>|<gal con signo>` (el teléfono la lee al sincronizar).
-- NO sale para el administrador ni para quien tenga «Registrar sin alertas de cuadre» (misma regla de la 188), ni en estaciones de práctica
-- (allí tampoco hay alerta al supervisor). No cambia ninguna regla de cuadre: solo informa. Nunca hace fallar la operación.
-- Correr DESPUÉS de la 188. Idempotente (marca «190:»). Si se re-corre la 188 o cualquier migración que redefina `_fert_procesar` → re-correr 190.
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
        raise exception '190: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '190: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

/** Observaciones `CUADRE_AJUSTADO|<tanque>|<gal>` por cada tanque que el sistema alineó en esta operación (vacío si exento o práctica). */
create or replace function public._mot_obs_cuadre_ajustado(p_op uuid, p_datos jsonb default '{}'::jsonb)
returns text[] language plpgsql security definer set search_path = public, pg_temp as $$
declare
    x       record;
    v_obs   text[] := '{}';
begin
    if public.fn_es_admin() or public.fn_tiene_permiso('motores', 'motor_sin_alerta_cuadre') then
        return v_obs;
    end if;
    for x in
        select t.id, t.nombre, t.estacion_id, sum(m.cantidad) as aj
          from public.mot_movimientos m
          join public.mot_tanques t on t.id = m.tanque_id
         where m.operacion_id = p_op and m.tipo = 'AJUSTE_VISOR' and m.anula_id is null
         group by t.id, t.nombre, t.estacion_id
    loop
        if abs(x.aj) > 0.005 and x.estacion_id is not null and not public._fert_es_prueba(x.estacion_id) then
            v_obs := v_obs || ('CUADRE_AJUSTADO|' || replace(x.nombre, '|', '/') || '|' || trim(to_char(x.aj, 'FM999990.00')));
        end if;
    end loop;
    return v_obs;
exception when others then
    raise warning '190: aviso de cuadre de la operación %: % (%)', p_op, sqlerrm, sqlstate;
    return '{}';   -- informativo: nunca rechaza el registro
end $$;
revoke execute on function public._mot_obs_cuadre_ajustado(uuid, jsonb) from public, anon, authenticated;

select pg_temp.parchar('public._fert_procesar(jsonb)',
$p$        perform public._mot_verificar_cuadre_op(v_id, v_datos);   -- 188:verificar$p$,
$p$        perform public._mot_verificar_cuadre_op(v_id, v_datos);   -- 188:verificar
        v_obs := public._fert_obs(v_obs, public._mot_obs_cuadre_ajustado(v_id, v_datos));   -- 190:aviso$p$,
$p$190:aviso$p$);
