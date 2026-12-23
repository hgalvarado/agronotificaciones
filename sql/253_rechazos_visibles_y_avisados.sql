-- =====================================================================
-- 253 · Lo rechazado no se pierde y el administrador se entera
-- =====================================================================
-- Pedido del usuario (2026-12-23): «hay registros que cuando se envían y el servidor los rechaza no quedan guardados en
-- ningún lado […] yo como administrador ni enterado estoy». «Pedir ayuda no sirve: no me cae nada».
--
--   1. Lo que la persona quita de su teléfono («Descartar») SIGUE en la lista del administrador hasta que él lo revise.
--   2. Cada rechazo crea una alerta (con aviso al teléfono) que solo ven los de alcance global. Una por persona, tipo,
--      estación y día: cinco intentos iguales no son cinco avisos. «Pedir ayuda» crea otra.
--   3. Si el mismo registro entra después (reenvío o corrección), el rechazado se cierra solo, y su alerta también.
--   4. «Corregir» rechazado queda guardado (antes no dejaba rastro): fn_fert_corregir_rechazada.
--   5. Revoluciones escritas en miles (1.2 = 1200) se entienden, en vez de rechazar el día del motor.
--   6. La lista del administrador dice en una línea qué se registró y si ya está guardado.
--
-- Idempotente. Si se re-corren 130/147 → volver a correr la 253. Si se re-corre 136 → volver a correr la 253 (redefine
-- fn_fert_problemas). Si se re-corren 188/197 (_alerta_tipos) → volver a correr la 253. Todo UPDATE/DELETE con WHERE.
-- =====================================================================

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
        raise exception '253: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    execute replace(v_def, v_viejo, v_nuevo);
end $$;

-- ---------------------------------------------------------------- 1 · revoluciones en miles
select pg_temp.parchar('public._mot_op_registro_diario(uuid,jsonb,timestamptz,boolean,uuid)',
$p$    if v_rpm_t is not null then
$p$,
$p$    if v_rpm_t ~ '^[0-9]\.[0-9]{1,3}$' then   -- 253:rpm-miles (el tacómetro marca en miles: 1.2 = 1200)
        v_rpm_t := round(v_rpm_t::numeric * 1000)::integer::text;
    end if;
    if v_rpm_t is not null then
$p$,
$p$253:rpm-miles$p$);

create or replace function public._alerta_tipos()
returns text[] language sql immutable as $$
    select array['cuadre_combustible', 'descuadre_combustible', 'aplicacion_pendiente', 'mantenimiento_vencido', 'saldo_negativo', 'capacidad_llena', 'envio_rechazado', 'otro']   -- 197:tipo
$$;

-- ---------------------------------------------------------------- 2 · en una línea, qué se registró
create or replace function public._fert_problema_detalle(p_tipo text, p_datos jsonb)
returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    d jsonb := case when p_tipo = 'correccion' then coalesce(p_datos->'p_datos', '{}'::jsonb) else coalesce(p_datos, '{}'::jsonb) end;
    v text[] := '{}';
    x text;
begin
    begin
        if nullif(d->>'equipo_id', '') is not null then
            x := (select coalesce(e.nombre, e.codigo) from public.equipos e where e.id::text = d->>'equipo_id');
            v := v || coalesce(x, 'motor');
        end if;
        if nullif(d->>'lote', '') is not null then v := v || ('lote ' || (d->>'lote')); end if;
        if jsonb_typeof(d->'lineas') = 'array' then
            x := (select string_agg(coalesce(l->>'cantidad', '?') || ' ' || coalesce(m.descripcion, 'producto'), ', ')
                    from jsonb_array_elements(d->'lineas') l
                    left join public.materiales m on m.id::text = l->>'material_id');
            if x is not null then v := v || x; end if;
        end if;
        if nullif(d->>'horo_fin', '') is not null then v := v || ('horómetro ' || coalesce(d->>'horo_ini', '?') || ' a ' || (d->>'horo_fin')); end if;
        if nullif(d->>'rpm', '') is not null then v := v || ('RPM ' || (d->>'rpm')); end if;
        if nullif(d->>'area_mz', '') is not null then v := v || ((d->>'area_mz') || ' mz'); end if;
        x := left(coalesce(d->>'fecha', d->>'fecha_hora', ''), 10);
        if x ~ '^\d{4}-\d{2}-\d{2}$' then v := v || ('del ' || to_char(x::date, 'DD/MM')); end if;
    exception when others then
        null;
    end;
    return array_to_string(v, ' · ');
end $$;
revoke execute on function public._fert_problema_detalle(text, jsonb) from public, anon, authenticated;

/** El mismo registro: productos, día, lote, turno y documento (dos cargas iguales en turnos distintos NO son la misma). */
create or replace function public._fert_mismo(p_tipo text, a jsonb, b jsonb)
returns boolean language sql immutable as $$
    select case
        when p_tipo = 'motor_registro_diario' then a->>'equipo_id' = b->>'equipo_id' and a->>'fecha' = b->>'fecha'
        else jsonb_typeof(a->'lineas') = 'array' and a->'lineas' = b->'lineas'
             and left(coalesce(a->>'fecha', a->>'fecha_hora', ''), 10) = left(coalesce(b->>'fecha', b->>'fecha_hora', ''), 10)
             and coalesce(a->>'lote', '') = coalesce(b->>'lote', '')
             and coalesce(a->>'turno_ciclo_id', '') = coalesce(b->>'turno_ciclo_id', '')
             and coalesce(a->>'turnos', '') = coalesce(b->>'turnos', '')
             and coalesce(a->>'documento', '') = coalesce(b->>'documento', '')
    end
$$;

/** Un aceptado que después se anuló no cuenta. */
create or replace function public._fert_anulado(p_operacion uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select exists (select 1 from public.fert_movimientos m join public.fert_movimientos x on x.anula_id = m.id where m.operacion_id = p_operacion)
$$;
revoke execute on function public._fert_anulado(uuid) from public, anon, authenticated;

create or replace function public._fert_ya_guardado(p_tipo text, p_estacion uuid, p_datos jsonb)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select case
        when p_tipo = 'motor_registro_diario' then exists (
            select 1 from public.mot_registros r
             where r.equipo_id::text = p_datos->>'equipo_id' and r.fecha::text = p_datos->>'fecha' and r.anulado_at is null)
        else exists (
            select 1 from public.fert_operaciones a
             where a.tipo = p_tipo and a.resultado like 'ACEPTADO%' and a.estacion_id is not distinct from p_estacion
               and public._fert_mismo(p_tipo, a.datos, p_datos) and not public._fert_anulado(a.id))
    end
$$;
revoke execute on function public._fert_ya_guardado(text, uuid, jsonb) from public, anon, authenticated;

/** Se parece (mismo lugar o lote, ±2 días y algún producto en común, de cualquier persona): revisar antes de aceptar. */
create or replace function public._fert_posible_duplicado(p_tipo text, p_estacion uuid, p_datos jsonb)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    f text := left(coalesce(p_datos->>'fecha', p_datos->>'fecha_hora', ''), 10);
begin
    if jsonb_typeof(p_datos->'lineas') is distinct from 'array' or f !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
    return exists (
        select 1 from public.fert_operaciones a
         where a.tipo = p_tipo and a.resultado like 'ACEPTADO%' and a.estacion_id is not distinct from p_estacion
           and coalesce(a.datos->>'lote', '') = coalesce(p_datos->>'lote', '')
           and a.recibido_en > f::date - 2
           and left(coalesce(a.datos->>'fecha', a.datos->>'fecha_hora', ''), 10) between (f::date - 2)::text and (f::date + 2)::text
           and jsonb_typeof(a.datos->'lineas') = 'array'
           and exists (select 1 from jsonb_array_elements(a.datos->'lineas') x, jsonb_array_elements(p_datos->'lineas') y
                        where x->>'material_id' = y->>'material_id')
           and not public._fert_anulado(a.id));
exception when others then
    return false;
end $$;
revoke execute on function public._fert_posible_duplicado(text, uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- 3 · «Descartar» del teléfono no lo quita al administrador
create or replace function public._fert_trg_no_esconder()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if new.resultado = 'RECHAZADO' and new.revision_accion = 'DESCARTADO_POR_USUARIO' and new.revision_estado = 'RESUELTO'
       and coalesce(new.revision_nota, '') <> 'Reenviado de nuevo por la persona'     -- el reenvío lleva los mismos datos
       and not public._alerta_perfil_es_admin(new.perfil_id) then
        new.revision_estado := null;
    end if;
    return new;
end $$;
drop trigger if exists trg_fert_no_esconder on public.fert_operaciones;
create trigger trg_fert_no_esconder before update of revision_estado on public.fert_operaciones
    for each row execute function public._fert_trg_no_esconder();

-- ---------------------------------------------------------------- 4 · avisar y cerrar
create or replace function public._alerta_clave_rechazo(o public.fert_operaciones)
returns text language sql stable set search_path = public, pg_temp as $$
    select 'rechazo|' || o.perfil_id || '|' || o.tipo || '|' || coalesce(o.estacion_id::text, '-') || '|'
           || to_char(o.recibido_en at time zone 'America/Tegucigalpa', 'YYYY-MM-DD')
$$;

create or replace function public._alerta_rechazo(o public.fert_operaciones, p_ayuda boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_quien text;
    v_est   record;
    v_que   text := case o.tipo
        when 'recepcion' then 'Recepción' when 'aplicacion' then 'Aplicación' when 'aplicacion_lote' then 'Inyección'
        when 'aplicacion_historica' then 'Aplicación histórica' when 'conteo' then 'Conteo'
        when 'devolucion_bodega' then 'Devolución' when 'traslado_crear' then 'Traslado'
        when 'motor_registro_diario' then 'Día de motor' when 'motor_mantenimiento' then 'Mantenimiento'
        when 'diesel_recibir' then 'Recepción de diésel' when 'correccion' then 'Corrección'
        else replace(o.tipo, '_', ' ') end;
begin
    select e.nombre, e.prueba_de into v_est from public.estaciones_riego e where e.id = o.estacion_id;
    if v_est.prueba_de is not null or coalesce(v_est.nombre, '') like 'PRUEBA%' then return; end if;   -- práctica no avisa
    v_quien := (select p.nombre from public.perfiles p where p.id = o.perfil_id);
    -- Sin estación en la alerta a propósito: así solo la ven los de alcance global (quien puede resolverlo)
    perform public._alerta_emitir(jsonb_build_object(
        'clave', case when p_ayuda then 'ayuda|' || o.id else public._alerta_clave_rechazo(o) end,
        'tipo', 'envio_rechazado', 'gravedad', 'alta',
        'titulo', left(case when p_ayuda then 'Pide ayuda: ' else 'No se guardó: ' end || v_que || coalesce(' · ' || coalesce(v_est.nombre, (select z.nombre from public.zonas z where z.id::text = o.datos->>'zona_id')), ''), 60),
        'cuerpo', left(coalesce(v_quien, '—') || ' · ' || coalesce(o.mensaje || ' · ', '') || public._fert_problema_detalle(o.tipo, o.datos), 140),
        'url', '/admin/fertirriego-problemas'));
end $$;
revoke execute on function public._alerta_rechazo(public.fert_operaciones, boolean) from public, anon, authenticated;

/** Cierra las alertas de un rechazado que ya se atendió (la agrupada, solo si no queda otro pendiente igual). */
create or replace function public._alerta_rechazo_cerrar(o public.fert_operaciones)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
    update public.alertas set estado = 'resuelta', resuelta_at = now()
     where estado = 'abierta' and clave = 'ayuda|' || o.id;
    update public.alertas set estado = 'resuelta', resuelta_at = now()
     where estado = 'abierta' and clave = public._alerta_clave_rechazo(o)
       and not exists (select 1 from public.fert_operaciones x
                        where x.resultado = 'RECHAZADO' and x.revision_estado is distinct from 'RESUELTO' and x.id <> o.id
                          and x.perfil_id = o.perfil_id and public._alerta_clave_rechazo(x) = public._alerta_clave_rechazo(o));
end $$;
revoke execute on function public._alerta_rechazo_cerrar(public.fert_operaciones) from public, anon, authenticated;

create or replace function public._fert_trg_rechazos()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
    r public.fert_operaciones;
begin
    begin
        if tg_op = 'DELETE' then
            -- «Aceptar de todos modos» borra el rechazado y lo vuelve a procesar: su alerta se cierra aquí
            if old.resultado = 'RECHAZADO' then perform public._alerta_rechazo_cerrar(old); end if;
        elsif tg_op = 'INSERT' then
            -- primero avisar (si ya había alerta abierta solo se refresca, sin otro aviso) y después cerrar lo anterior
            if new.resultado = 'RECHAZADO' then perform public._alerta_rechazo(new, false); end if;
            for r in
                update public.fert_operaciones o
                   set revision_estado = 'RESUELTO', revision_accion = 'REENVIADO', revision_en = now()
                 where o.resultado = 'RECHAZADO' and o.revision_estado is distinct from 'RESUELTO' and o.id <> new.id
                   and o.perfil_id = new.perfil_id and o.tipo = new.tipo
                   and (o.id::text = new.datos->>'reemplaza'                                   -- «Enviar otra vez»
                        or (new.resultado <> 'RECHAZADO' and o.estacion_id is not distinct from new.estacion_id
                            and public._fert_mismo(new.tipo, o.datos, new.datos)))
                returning o.*
            loop
                perform public._alerta_rechazo_cerrar(r);
            end loop;
        elsif new.revision_estado = 'AYUDA' and old.revision_estado is distinct from 'AYUDA' then
            perform public._alerta_rechazo(new, true);
        elsif new.revision_estado = 'RESUELTO' and old.revision_estado is distinct from 'RESUELTO' then
            perform public._alerta_rechazo_cerrar(new);
        end if;
    exception when others then
        null;   -- un aviso que falla NUNCA debe romper el registro del campo
    end;
    return coalesce(new, old);
end $$;
drop trigger if exists trg_fert_rechazos_del on public.fert_operaciones;
create trigger trg_fert_rechazos_del after delete on public.fert_operaciones
    for each row execute function public._fert_trg_rechazos();
drop trigger if exists trg_fert_rechazos_ins on public.fert_operaciones;
create trigger trg_fert_rechazos_ins after insert on public.fert_operaciones
    for each row execute function public._fert_trg_rechazos();
drop trigger if exists trg_fert_rechazos_upd on public.fert_operaciones;
create trigger trg_fert_rechazos_upd after update of revision_estado on public.fert_operaciones
    for each row when (new.tipo is not null) execute function public._fert_trg_rechazos();

-- ---------------------------------------------------------------- 5 · «Corregir» rechazado queda guardado
create or replace function public.fn_fert_corregir_rechazada(p_llamada jsonb, p_estacion uuid, p_mensaje text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_yo  uuid := (select auth.uid());
    v_est uuid := (select e.id from public.estaciones_riego e where e.id = p_estacion);
    v_ya  uuid;
begin
    if v_yo is null then raise exception 'Tu sesión ya no es válida. Vuelve a entrar.'; end if;
    if p_llamada is null or nullif(p_llamada->>'p_id', '') is null or length(p_llamada::text) > 20000 then
        return jsonb_build_object('ok', false);
    end if;
    if v_est is not null and not (public.fn_es_admin() or public.fn_fert_puede(v_est, 'ver')) then v_est := null; end if;
    -- el mismo formulario reintentado no crea otra fila: se actualiza
    select o.id into v_ya from public.fert_operaciones o
     where o.tipo = 'correccion' and o.perfil_id = v_yo and o.resultado = 'RECHAZADO' and o.datos->>'p_id' = p_llamada->>'p_id' limit 1;
    if v_ya is not null then
        update public.fert_operaciones set datos = p_llamada, mensaje = left(p_mensaje, 500) where id = v_ya;
    else
        insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, creado_en, enviado_en, recibido_en, inmediato, datos, resultado, mensaje)
        values (gen_random_uuid(), 'correccion', v_est, v_yo, now(), now(), now(), true, p_llamada, 'RECHAZADO', left(p_mensaje, 500));
    end if;
    return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.fn_fert_corregir_rechazada(jsonb, uuid, text) from public, anon;
grant execute on function public.fn_fert_corregir_rechazada(jsonb, uuid, text) to authenticated;

create or replace function public._fert_trg_correccion_hecha()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    begin
        update public.fert_operaciones
           set revision_estado = 'RESUELTO', revision_accion = 'REENVIADO', revision_en = now()
         where tipo = 'correccion' and resultado = 'RECHAZADO' and revision_estado is distinct from 'RESUELTO'
           and datos->>'p_documento' = new.documento_original::text;
    exception when others then
        null;
    end;
    return new;
end $$;
drop trigger if exists trg_fert_correccion_hecha on public.fert_correcciones;
create trigger trg_fert_correccion_hecha after insert on public.fert_correcciones
    for each row execute function public._fert_trg_correccion_hecha();

-- ---------------------------------------------------------------- 6 · lo que ve el administrador
create or replace function public.fn_fert_problemas(
    p_estado text default 'ABIERTOS', p_estacion uuid default null, p_desde date default null, p_hasta date default null,
    p_quien uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v jsonb;
begin
    perform public._fert_problemas_exigir();
    select coalesce(jsonb_agg(q.x order by q.recibido_en desc), '[]'::jsonb) into v
      from (
        select jsonb_build_object(
                   'id', o.id, 'tipo', o.tipo, 'estacion_id', o.estacion_id, 'estacion', e.nombre,
                   'quien_id', o.perfil_id, 'quien', p.nombre, 'recibido_en', o.recibido_en, 'mensaje', o.mensaje,
                   'datos', o.datos, 'revision_estado', o.revision_estado, 'revision_accion', o.revision_accion,
                   'revision_nota', o.revision_nota, 'revision_en', o.revision_en,
                   'revision_por', (select p2.nombre from public.perfiles p2 where p2.id = o.revision_por),
                   'detalle', public._fert_problema_detalle(o.tipo, o.datos),
                   'ya_guardado', public._fert_ya_guardado(o.tipo, o.estacion_id, o.datos),
                   'posible_duplicado', public._fert_posible_duplicado(o.tipo, o.estacion_id, o.datos)) as x,
               o.recibido_en
          from public.fert_operaciones o
          left join public.estaciones_riego e on e.id = o.estacion_id
          left join public.perfiles p on p.id = o.perfil_id
         where o.resultado = 'RECHAZADO'
           and (p_estacion is null or o.estacion_id = p_estacion)
           and (p_quien is null or o.perfil_id = p_quien)
           and (p_desde is null or (o.recibido_en at time zone 'America/Tegucigalpa')::date >= p_desde)
           and (p_hasta is null or (o.recibido_en at time zone 'America/Tegucigalpa')::date <= p_hasta)
           and case coalesce(p_estado, 'ABIERTOS')
                 when 'ABIERTOS'  then o.revision_estado is distinct from 'RESUELTO'
                 when 'AYUDA'     then o.revision_estado = 'AYUDA'
                 when 'RESUELTOS' then o.revision_estado = 'RESUELTO'
                 else true end
         order by o.recibido_en desc
         limit 500
      ) q;
    return v;
end $$;
grant execute on function public.fn_fert_problemas(text, uuid, date, date, uuid) to authenticated;

-- ---------------------------------------------------------------- 7 · recuperar lo que se escondió en las últimas semanas
-- Lo que la persona «descartó» y no está guardado vuelve a la lista del administrador (sin mandar avisos de golpe).
update public.fert_operaciones o
   set revision_estado = null
 where o.resultado = 'RECHAZADO' and o.revision_estado = 'RESUELTO' and o.revision_accion = 'DESCARTADO_POR_USUARIO'
   and o.recibido_en > timestamptz '2026-12-08 00:00-06'
   and o.tipo in ('recepcion', 'aplicacion', 'aplicacion_lote', 'aplicacion_historica', 'conteo', 'devolucion_bodega', 'traslado_crear',
                  'motor_registro_diario', 'motor_mantenimiento', 'diesel_recibir', 'diesel_devolver')
   and coalesce(o.revision_nota, '') <> 'Reenviado de nuevo por la persona'
   and not public._alerta_perfil_es_admin(o.perfil_id)
   and not public._fert_ya_guardado(o.tipo, o.estacion_id, o.datos)
   and not exists (select 1 from public.estaciones_riego e where e.id = o.estacion_id and (e.prueba_de is not null or e.nombre like 'PRUEBA%'));

notify pgrst, 'reload schema';
