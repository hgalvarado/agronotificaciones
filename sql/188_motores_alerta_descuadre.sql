-- =====================================================================
-- 188 · MOTORES · ALERTA «REVISAR URGENTE» DE DESCUADRE DEL TANQUE + «ALINEAR CON EL VISOR»
-- =====================================================================
-- Entrega 3 del diseño 2026-12-04 (docs/superpowers/specs/2026-12-04-motores-cuadre-alertas-design.md; el plan la llama 181, aquí 188).
--   1) `_mot_esperado_tanque` / `_mot_cuadre_tanque`: saldo, esperado (visor final del último registro vigente no histórico + recepciones,
--      suministros y devoluciones posteriores, misma regla que `_mot_realinear_tanque`) y diferencia (tolerancia 0,005).
--   2) `_mot_verificar_cuadre(tanque, op)`: crea/reabre la alerta `descuadre_combustible` (una por tanque, clave `cuadre|<tanque>`, gravedad alta)
--      con la diferencia ANTES de alinear (= lo que quedó sin cuadrar + lo que el sistema alineó en esa operación, AJUSTE_VISOR).
--      No alerta si quien registra es administrador (fn_es_admin) o tiene la acción `motor_sin_alerta_cuadre` (sql/181), ni en estaciones de
--      práctica; si el tanque cuadra y la operación no alineó nada, resuelve la alerta abierta. Nunca hace fallar la operación.
--   3) Se llama al final de toda operación de Motores (gancho en `_fert_procesar`: recibir, registro diario, devolver, anular, corregir,
--      asignar/cambiar tanque, mantenimiento, retiro) y tras «asignar tanque a estación».
--      Eliminar por completo (solo administrador, exento) llama igual para resolver la alerta si el tanque quedó cuadrado.
--   4) `fn_mot_cuadre_tanque(tanque)` (lectura) y `fn_mot_alinear_tanque(tanque)` (administrador o «Configurar» de Motores): asienta el
--      AJUSTE_VISOR auditado y deja la alerta atendida.
--   5) `descuadre_combustible` entra en los tipos conocidos de alertas; `alertas` entra en la publicación Realtime (flotante «Revisar urgente»).
-- Correr DESPUÉS de la 154, 181, 186 y 187. Idempotente (marca «188:»). Si se re-corre 154 → re-correr 188 (tipos); si se re-corre
-- la 130/136/140/147/150/153/155/179 y redefine `_fert_procesar` o `fn_campo_eliminar_documento` → re-correr 188.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- ---------------------------------------------------------------- 0 · parchador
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
        raise exception '188: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '188: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- ---------------------------------------------------------------- 1 · tipo de alerta
create or replace function public._alerta_tipos()
returns text[] language sql immutable as $$
    select array['cuadre_combustible', 'descuadre_combustible', 'mantenimiento_vencido', 'saldo_negativo', 'capacidad_llena', 'otro']   -- 188:tipo
$$;

-- ---------------------------------------------------------------- 2 · cuadre del tanque
/** Esperado = visor final del último registro vigente (no histórico) + movimientos posteriores. NULL si no hay registro vigente. */
create or replace function public._mot_esperado_tanque(p_tanque uuid)
returns numeric language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    r     record;
    v_esp numeric;
begin
    select x.id, x.fecha, x.visor_fin into r
      from public.mot_registros x
      left join public.fert_operaciones o on o.id = x.id
     where x.tanque_id = p_tanque and x.anulado_at is null
       and not coalesce('REGISTRO_HISTORICO' = any(o.observaciones), false)
     order by x.fecha desc, x.fecha_hora desc, x.id desc
     limit 1;
    if not found then
        return null;
    end if;
    -- misma regla que _mot_realinear_tanque (153/155/186): si cambia allá, cambiar aquí
    select r.visor_fin + coalesce(sum(m.cantidad + coalesce((select sum(a.cantidad) from public.mot_movimientos a where a.anula_id = m.id), 0)), 0)
      into v_esp
      from public.mot_movimientos m
     where m.tanque_id = p_tanque and m.anula_id is null
       and m.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO', 'DEVOLUCION_TANQUE')
       and (public._mot_dia(m.fecha_hora) > r.fecha
            or (m.tipo = 'DEVOLUCION_TANQUE' and public._mot_dia(m.fecha_hora) = r.fecha)
            or (m.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO') and public._mot_dia(m.fecha_hora) = r.fecha
                and m.creado_en > coalesce((select min(z.creado_en) from public.mot_movimientos z where z.documento_id = r.id), '-infinity'::timestamptz)));
    return v_esp;
end $$;
revoke execute on function public._mot_esperado_tanque(uuid) from public, anon, authenticated;

create or replace function public._mot_cuadre_tanque(p_tanque uuid)
returns table (saldo numeric, esperado numeric, diferencia numeric)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_saldo numeric := public._mot_saldo_actual(p_tanque);
    v_esp   numeric := public._mot_esperado_tanque(p_tanque);
    v_dif   numeric;
begin
    v_dif := case when v_esp is null then 0 else v_saldo - v_esp end;
    if abs(v_dif) <= 0.005 then v_dif := 0; end if;
    return query select v_saldo, v_esp, v_dif;
end $$;
revoke execute on function public._mot_cuadre_tanque(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 3 · alerta de descuadre
create or replace function public._mot_verificar_cuadre(p_tanque uuid, p_op uuid default null)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
declare
    t        public.mot_tanques%rowtype;
    c        record;
    v_clave  text := 'cuadre|' || coalesce(p_tanque::text, '');
    v_ajuste numeric := 0;
    v_dif    numeric;
    v_prev   record;
    v_quien  text;
    v_est    text;
    v_exento boolean;
    v_cuerpo text;
begin
    if p_tanque is null then
        return 0;
    end if;
    select * into t from public.mot_tanques where id = p_tanque;
    if not found then
        return 0;
    end if;
    select * into c from public._mot_cuadre_tanque(p_tanque);
    if c.esperado is null then
        return 0;   -- sin registro diario vigente no hay visor contra el cual comparar
    end if;
    -- lo que el sistema alineó con el visor en ESTA operación (AJUSTE_VISOR, sin anular)
    if p_op is not null then
        select coalesce(sum(m.cantidad), 0) into v_ajuste
          from public.mot_movimientos m
         where m.operacion_id = p_op and m.tanque_id = p_tanque and m.tipo = 'AJUSTE_VISOR' and m.anula_id is null;
    end if;
    -- diferencia ANTES de alinear: lo que quedó sin cuadrar menos lo que se asentó para cuadrarlo
    v_dif := c.diferencia - v_ajuste;
    if abs(v_dif) <= 0.005 then
        v_dif := 0;
    end if;

    if v_dif = 0 then
        -- cuadra y nadie tuvo que alinear: la alerta abierta de este tanque se resuelve sola
        update public.alertas set estado = 'resuelta', resuelta_at = now()
         where clave = v_clave and estado = 'abierta';
        return 0;
    end if;

    -- quién NO dispara alertas: administrador y quien tenga «Registrar sin alertas de cuadre»; tampoco las estaciones de práctica
    v_exento := public.fn_es_admin() or public.fn_tiene_permiso('motores', 'motor_sin_alerta_cuadre');
    if v_exento or t.estacion_id is null or public._fert_es_prueba(t.estacion_id) then
        return v_dif;
    end if;

    v_quien := coalesce((select pf.nombre from public.perfiles pf where pf.id = (select auth.uid())), 'alguien');
    v_est := coalesce((select e.nombre from public.estaciones_riego e where e.id = t.estacion_id), '');
    v_cuerpo := format('%s%s gal · saldo %s, visor %s · %s. %s',
                       case when v_dif > 0 then '+' else '' end, trim(to_char(v_dif, 'FM999990.00')),
                       trim(to_char(c.saldo - v_ajuste, 'FM999990.00')), trim(to_char(c.esperado, 'FM999990.00')), v_quien,
                       case when v_ajuste <> 0 then 'Se alineó con el visor.' else 'Sin alinear.' end);

    select a.id, a.estado, a.destino->>'diferencia' as dif into v_prev from public.alertas a where a.clave = v_clave;
    perform public._alerta_emitir(jsonb_build_object(
        'clave', v_clave, 'tipo', 'descuadre_combustible', 'gravedad', 'alta',
        'titulo', 'Revisar urgente: descuadre en ' || t.nombre,
        'cuerpo', v_cuerpo,
        'destino', jsonb_build_object('pantalla', 'motores', 'pestana', 'tanques', 'estacion_id', t.estacion_id::text, 'tanque_id', t.id::text,
                                      'diferencia', trim(to_char(v_dif, 'FM999990.00')))));
    -- ya estaba abierta con otra diferencia: se vuelve a avisar (la regla de «una vez cada 24 h» no aplica si cambió el valor)
    if v_prev.id is not null and v_prev.estado = 'abierta' and v_prev.dif is distinct from trim(to_char(v_dif, 'FM999990.00')) then
        update public.alertas
           set notificada_at = null, despacho_inicio = null, reenviar = true, creada_at = now(), reaperturas = reaperturas + 1
         where id = v_prev.id;
        perform public._alerta_disparar();
    end if;
    return v_dif;
exception when others then
    raise warning '188: no se pudo verificar el cuadre de %: % (%)', p_tanque, sqlerrm, sqlstate;
    return 0;   -- una falla de la alerta NUNCA debe rechazar el registro del campo
end $$;
revoke execute on function public._mot_verificar_cuadre(uuid, uuid) from public, anon, authenticated;

/** Revisa los tanques que tocó una operación (por sus movimientos, su registro/recepción/asignación y el tanque de sus datos). */
create or replace function public._mot_verificar_cuadre_op(p_op uuid, p_datos jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    x uuid;
begin
    for x in
        select z.tanque_id from public.mot_movimientos z where z.operacion_id = p_op
        union select z.tanque_id from public.mot_registros z where z.id = p_op
        union select z.tanque_id from public.mot_recepciones z where z.id = p_op
        union select z.tanque_id from public.mot_asignaciones z where z.id = p_op and z.tanque_id is not null
        union select public._fert_uuid(coalesce(p_datos->>'tanque_id', '')) where public._fert_uuid(coalesce(p_datos->>'tanque_id', '')) is not null
    loop
        perform public._mot_verificar_cuadre(x, p_op);
    end loop;
exception when others then
    raise warning '188: verificar cuadre de la operación %: % (%)', p_op, sqlerrm, sqlstate;
end $$;
revoke execute on function public._mot_verificar_cuadre_op(uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- 4 · ganchos
select pg_temp.parchar('public._fert_procesar(jsonb)',
$p$    update public.fert_operaciones
       set observaciones = v_obs,$p$,
$p$    if v_tipo in ('motor_asignar', 'motor_retiro', 'motor_registro_diario', 'motor_mantenimiento', 'diesel_recibir', 'diesel_devolver')
       or (v_tipo = 'anulacion' and v_datos->>'documento_tipo' in ('motor_registro', 'diesel_recepcion', 'motor_mantenimiento', 'motor_asignacion', 'diesel_devolucion')) then
        perform public._mot_verificar_cuadre_op(v_id, v_datos);   -- 188:verificar
    end if;
    update public.fert_operaciones
       set observaciones = v_obs,$p$,
$p$188:verificar$p$);

select pg_temp.parchar('public.fn_campo_eliminar_documento(text, uuid, text)',
$p$    update public.fert_eliminaciones set conteos = v_cont, operaciones_ids = v_borradas, zona_id = v_zona /* 167:audit-zona */ where id = v_aud;$p$,
$p$    if v_tanque is not null then
        perform public._mot_verificar_cuadre(v_tanque, null);   -- 188:eliminar
    end if;
    update public.fert_eliminaciones set conteos = v_cont, operaciones_ids = v_borradas, zona_id = v_zona /* 167:audit-zona */ where id = v_aud;$p$,
$p$188:eliminar$p$);

select pg_temp.parchar('public.fn_mot_tanque_asignar(uuid, uuid, text)',
$p$    return jsonb_build_object('id', t.id, 'cambio', true);$p$,
$p$    perform public._mot_verificar_cuadre(p_tanque, null);   -- 188:asignar
    return jsonb_build_object('id', t.id, 'cambio', true);$p$,
$p$188:asignar$p$);

-- ---------------------------------------------------------------- 5 · lectura y «Alinear con el visor»
create or replace function public.fn_mot_cuadre_tanque(p_tanque uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    t public.mot_tanques%rowtype;
    c record;
begin
    perform public._mot_exigir_permiso('ver');
    select * into t from public.mot_tanques where id = p_tanque;
    if not found then
        raise exception 'El tanque no existe.';
    end if;
    -- Motores depende de SUS permisos (sql/187): vale el acceso de Fertirriego o el alcance propio de Motores
    if t.estacion_id is not null and not (public.fn_fert_puede(t.estacion_id, 'ver') or public._campo_estacion_en_alcance('motores', 'ver', t.estacion_id)) then
        raise exception 'No tienes acceso a esa estación.' using errcode = '42501';
    end if;
    select * into c from public._mot_cuadre_tanque(p_tanque);
    return jsonb_build_object('tanque_id', t.id, 'nombre', t.nombre, 'saldo', c.saldo, 'esperado', c.esperado, 'diferencia', c.diferencia,
                              'hay_visor', c.esperado is not null);
end $$;
revoke execute on function public.fn_mot_cuadre_tanque(uuid) from public, anon;
grant  execute on function public.fn_mot_cuadre_tanque(uuid) to authenticated;

create or replace function public.fn_mot_alinear_tanque(p_tanque uuid)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
declare
    t       public.mot_tanques%rowtype;
    v_esp   numeric;
    v_op    uuid;
    v_ajuste numeric;
    v_clave text := 'cuadre|' || coalesce(p_tanque::text, '');
begin
    perform public._mot_exigir_permiso('configurar');   -- administrador o «Configurar» de Motores
    select * into t from public.mot_tanques where id = p_tanque and activo for update;
    if not found then
        raise exception 'El tanque no existe o no está activo.';
    end if;
    if t.estacion_id is not null and not (public.fn_fert_puede(t.estacion_id, 'ver') or public._campo_estacion_en_alcance('motores', 'configurar', t.estacion_id)) then
        raise exception 'No tienes acceso a esa estación.' using errcode = '42501';
    end if;
    v_esp := public._mot_esperado_tanque(p_tanque);
    if v_esp is null then
        raise exception 'Sin registro diario vigente: no hay visor contra el cual alinear.';
    end if;
    v_op := public._mot_op_realineo('Alinear con el visor');
    v_ajuste := public._mot_realinear_tanque(p_tanque, v_op);
    update public.alertas
       set estado = 'atendida', atendida_at = now(), atendida_por = (select auth.uid()),
           atendida_nota = left('Alineado con el visor (' || case when v_ajuste > 0 then '+' else '' end || trim(to_char(v_ajuste, 'FM999990.00')) || ' gal)', 200)
     where clave = v_clave and estado = 'abierta';
    return v_ajuste;
end $$;
revoke execute on function public.fn_mot_alinear_tanque(uuid) from public, anon;
grant  execute on function public.fn_mot_alinear_tanque(uuid) to authenticated;

-- ---------------------------------------------------------------- 6 · Realtime sobre alertas (flotante «Revisar urgente»)
do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'alertas') then
        alter publication supabase_realtime add table public.alertas;
    end if;
end $$;
