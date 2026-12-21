-- =====================================================================
-- 241 · FERTIRRIEGO · «SIN NEGATIVOS» NO SE AUTORIZA (2026-12-20)
-- =====================================================================
-- Decisión del usuario: «no aceptar negativos es no aceptar». En una estación marcada la base rechaza TODO movimiento que deje un producto
-- en negativo, sin vía de autorización con causa (se quita la excepción de «Autorizar saldo» que traía la 238). Lo que falte se regulariza
-- primero (registrar la recepción, corregir el conteo). El administrador queda exento como antes.
--   · se parcha `_fert_mover` (marca «241:»);
--   · la acción «Autorizar saldo» deja de aparecer en Permisos (se quita de las acciones de Fertirriego; las filas de permisos no se tocan).
-- Idempotente. Si se re-corre la 238 → re-correr la 241.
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
        raise exception '241: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '241: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

select pg_temp.parchar('public._fert_mover(uuid,uuid,uuid,text,numeric,timestamp with time zone,uuid,text,uuid,boolean,uuid)',
$p$            if public.fn_fert_puede(p_estacion, 'autorizar_saldo')
               and coalesce(btrim((select o.datos->>'causa_negativo' from public.fert_operaciones o where o.id = p_operacion)), '') <> '' then
                return array['SALDO_NEGATIVO_AUTORIZADO'];
            end if;
            raise exception 'No alcanza el saldo de % en la bodega: hay % y se pidió %. Esta estación no acepta saldos negativos: registra primero lo que falta o pide autorización.',$p$,
$p$            -- 241: sin autorización posible (no aceptar es no aceptar)
            raise exception 'No alcanza el saldo de % en la bodega: hay % y se pidió %. Esta estación no acepta saldos negativos: registra primero lo que falta.',$p$,
$p$241:$p$);

update public.pantallas set acciones = array_remove(acciones, 'autorizar_saldo') where codigo = 'fertirriego' and 'autorizar_saldo' = any(acciones);
notify pgrst, 'reload schema';
