-- 229 · Alertas: menos ruido.
--   1. «Aplicación pendiente» se QUITA (sin disparadores; la lista «Atrasados» de Fertirriego sigue igual, no es alerta).
--   2. «Capacidad excedida» se DESACTIVA (el aviso dentro del formulario de recepción no se toca).
--   3. «Saldo negativo»: UNA alerta por estación y producto (clave saldoneg|estacion|material); se abre cuando el saldo
--      queda por debajo de cero y se CIERRA sola cuando vuelve a cero o más (y se reabre si vuelve a quedar negativo).
--      Si una persona la dio por «atendida» y el saldo sigue negativo, no se reabre; si se arregla y vuelve a fallar, sí.
--   4. Las alertas viejas de esos tres tipos se cierran (no se borran) con respaldo en respaldo.alertas_limpieza_20261217.
-- Idempotente. Todo UPDATE/DELETE con WHERE. Re-correr esta 229 si se re-corre la 154 (recrea trg_alerta_operacion) o la 197
-- (recrea los disparadores de «aplicación pendiente»).

create schema if not exists respaldo;
create table if not exists respaldo.alertas_limpieza_20261217 as select * from public.alertas where false;

insert into respaldo.alertas_limpieza_20261217
select a.* from public.alertas a
 where a.estado in ('abierta', 'atendida')
   and (a.tipo in ('aplicacion_pendiente', 'capacidad_llena')
        or (a.tipo = 'saldo_negativo' and a.clave not like 'saldoneg|%'))
   and not exists (select 1 from respaldo.alertas_limpieza_20261217 r where r.id = a.id);

-- ---------------------------------------------------------------- 1 · aplicación pendiente: fuera
drop trigger if exists trg_fert_plan_pendientes on public.fert_plan;
drop trigger if exists trg_fert_aplicaciones_pendientes on public.fert_aplicaciones;
drop trigger if exists trg_fert_aplicaciones_detalle_pendientes on public.fert_aplicaciones_detalle;

/** Ya no crea alertas: solo cierra las que queden abiertas (los teléfonos con la versión vieja todavía la llaman al abrir Fertirriego). */
create or replace function public._fert_revisar_pendientes()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_res integer;
begin
    update public.alertas set estado = 'resuelta', resuelta_at = now()
     where tipo = 'aplicacion_pendiente' and estado in ('abierta', 'atendida');
    get diagnostics v_res = row_count;
    return jsonb_build_object('abiertas', 0, 'resueltas', v_res);
end $$;
revoke execute on function public._fert_revisar_pendientes() from public, anon, authenticated;

-- ---------------------------------------------------------------- 2 · capacidad excedida: fuera
drop trigger if exists trg_alerta_operacion on public.fert_operaciones;

-- ---------------------------------------------------------------- 3 · saldo negativo por estación y producto
/** Abre/actualiza la alerta de cada saldo negativo y cierra las que ya no lo son. Sin parámetros = revisa todo. */
create or replace function public._alerta_saldo_sync(p_estacion uuid default null, p_material uuid default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    r       record;
    v_clave text;
    v_prev  text;
begin
    for r in
        select s.estacion_id, s.material_id, s.disponible, e.nombre as estacion,
               coalesce(nullif(btrim(m.descripcion), ''), m.codigo) as producto, nullif(btrim(m.unidad), '') as unidad
          from public.fert_saldos s
          join public.estaciones_riego e on e.id = s.estacion_id
          join public.materiales m on m.id = s.material_id
         where s.disponible < 0 and e.prueba_de is null and e.activo
           and (p_estacion is null or s.estacion_id = p_estacion)
           and (p_material is null or s.material_id = p_material)
    loop
        v_clave := 'saldoneg|' || r.estacion_id || '|' || r.material_id;
        select a.estado into v_prev from public.alertas a where a.clave = v_clave;
        if v_prev = 'atendida' then continue; end if;   -- alguien la atendió y sigue negativo: no se reabre sola
        perform public._alerta_emitir(jsonb_build_object(
            'clave', v_clave, 'tipo', 'saldo_negativo', 'gravedad', 'media',
            'titulo', left('Saldo negativo · ' || r.estacion, 60),
            'cuerpo', left(r.producto || ' quedó en ' || trim(to_char(r.disponible, 'FM999G999G990D00')) || coalesce(' ' || r.unidad, '')
                           || '. Revisa lo recibido o aplicado.', 140),
            'destino', jsonb_build_object('pantalla', 'fertirriego', 'pestana', 'bitacora', 'estacion_id', r.estacion_id::text)));
    end loop;

    -- lo que ya no está negativo (o la estación dejó de contar) se cierra solo
    update public.alertas a
       set estado = 'resuelta', resuelta_at = now()
     where a.tipo = 'saldo_negativo' and a.clave like 'saldoneg|%' and a.estado in ('abierta', 'atendida')
       and (p_estacion is null or a.clave like 'saldoneg|' || p_estacion || '|%')
       and (p_material is null or a.clave like 'saldoneg|%|' || p_material)
       and not exists (
           select 1 from public.fert_saldos s
             join public.estaciones_riego e on e.id = s.estacion_id
            where s.disponible < 0 and e.prueba_de is null and e.activo
              and a.clave = 'saldoneg|' || s.estacion_id || '|' || s.material_id);
end $$;
revoke execute on function public._alerta_saldo_sync(uuid, uuid) from public, anon, authenticated;

create or replace function public._alerta_trg_saldo()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    begin
        perform public._alerta_saldo_sync(new.estacion_id, new.material_id);
    exception when others then
        null;   -- un aviso que falla NUNCA debe romper el registro del campo
    end;
    return new;
end $$;
revoke execute on function public._alerta_trg_saldo() from public, anon, authenticated;

drop trigger if exists trg_alerta_saldo_ins on public.fert_saldos;
create trigger trg_alerta_saldo_ins after insert on public.fert_saldos
    for each row when (new.disponible < 0) execute function public._alerta_trg_saldo();

drop trigger if exists trg_alerta_saldo_upd on public.fert_saldos;
create trigger trg_alerta_saldo_upd after update of disponible on public.fert_saldos
    for each row when (new.disponible is distinct from old.disponible and (new.disponible < 0 or old.disponible < 0))
    execute function public._alerta_trg_saldo();

-- ---------------------------------------------------------------- 4 · limpieza de lo viejo
update public.alertas set estado = 'resuelta', resuelta_at = now()
 where estado in ('abierta', 'atendida')
   and (tipo in ('aplicacion_pendiente', 'capacidad_llena')
        or (tipo = 'saldo_negativo' and clave not like 'saldoneg|%'));

-- una alerta nueva por cada saldo que HOY sigue negativo
select public._alerta_saldo_sync();
