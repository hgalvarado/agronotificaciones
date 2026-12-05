-- 197 · Fertirriego: alerta «aplicación pendiente» (llegó la fecha del plan y no se aplicó).
-- Idempotente. Solo agrega: tipo de alerta, 3 umbrales, 1 tolerancia, 3 funciones y 2 disparadores. NO toca fn_fert_publicar,
-- fn_fert_sincronizar ni fn_fert_estado_campo (el plan, los turnos y las aplicaciones ya bajan al teléfono: 94/99/165).
--
-- Dónde está cada dato (verificado en desarrollo):
--   fecha de siembra del turno ........ turnos_ciclo.fecha_siembra (publica AGL, /TR02); DDT real = fecha − fecha_siembra
--   plan (DDT plan por producto/dosis)  fert_plan (turno_ciclo_id, fecha, ddt, material_id, cantidad, dosis_mz) ← fn_fert_publicar
--   tolerancia ........................ fert_configuracion.tolerancia_plan_pct = 5 (cantidad, ya existía) y, nueva,
--                                        fert_configuracion.tolerancia_ddt_dias = 1 (igual que Inyección/AGL)
--   «ya aplicado» ..................... fert_aplicaciones (sin anular) + fert_aplicaciones_detalle con ese material y
--                                        fecha_plan = fecha del plan (o, sin fecha_plan y sin ser «extra», el mismo día)
--
-- Umbrales de alertas (alertas_config, el lugar de las alertas):
--   aplicacion_ventana_dias (7)       cuántos días atrás del plan se revisan (lo más viejo ya no se reclama)
--   aplicacion_atraso_alta_dias (3)   desde cuántos días de atraso la alerta pasa de «media» a «alta»
--   aplicacion_revisado_at            última revisión (freno de la llamada al abrir Fertirriego)
--
-- Reglas: una alerta por turno × DDT del plan × producto (clave aplpend|turno|ddt|producto); se resuelve sola cuando
-- se aplica (o el plan ya no la pide); una persona puede darla por «atendida» y no se reabre; las estaciones de práctica
-- («PRUEBA · …») no alertan; solo reclama una estación EN USO (alguna aplicación vigente en los últimos 30 días).
-- Se invoca: (a) al publicar el plan y al sincronizar aplicaciones (disparadores), (b) /api/fertirriego/pendientes con
-- secreto, (c) al abrir Fertirriego (fn_fert_revisar_pendientes, con freno de 5 min).
-- Re-correr esta 197 si se re-corre la 154 o la 188 (redefinen _alerta_tipos).

-- ---------------------------------------------------------------- 1 · configuración
insert into public.fert_configuracion (clave, valor, descripcion) values
    ('tolerancia_ddt_dias', '1',
     'Días de diferencia aceptados alrededor del DDT del plan (a tiempo / dentro de rango). Igual que Inyección y AGL.')
on conflict (clave) do nothing;

alter table public.alertas_config add column if not exists aplicacion_ventana_dias     integer     not null default 7 check (aplicacion_ventana_dias between 1 and 60);
alter table public.alertas_config add column if not exists aplicacion_atraso_alta_dias integer     not null default 3 check (aplicacion_atraso_alta_dias between 1 and 60);
alter table public.alertas_config add column if not exists aplicacion_revisado_at      timestamptz;

-- ---------------------------------------------------------------- 2 · tipo de alerta
create or replace function public._alerta_tipos()
returns text[] language sql immutable as $$
    select array['cuadre_combustible', 'descuadre_combustible', 'aplicacion_pendiente', 'mantenimiento_vencido', 'saldo_negativo', 'capacidad_llena', 'otro']   -- 197:tipo
$$;

-- ---------------------------------------------------------------- 3 · lo pendiente (una sola consulta)
/** Filas del plan que ya tocaban y no tienen aplicación. Misma cuenta que pendientesDelPlan (lib/fertirriego/cumplimiento.ts). */
create or replace function public._fert_pendientes()
returns table (turno_ciclo_id uuid, turno text, estacion_id uuid, estacion text, fecha_plan date, ddt integer,
               material_id uuid, producto text, atraso integer, alta boolean)
language sql stable security definer set search_path = public, pg_temp as $$
    with cfg as (
        select c.aplicacion_ventana_dias as ventana, c.aplicacion_atraso_alta_dias as alta,
               (now() at time zone 'America/Tegucigalpa')::date as hoy
          from public.alertas_config c where c.id
    ),
    plan as (
        select fp.turno_ciclo_id, fp.fecha, fp.ddt, fp.material_id, sum(fp.cantidad) as cantidad
          from public.fert_plan fp, cfg
         where fp.fecha <= cfg.hoy and fp.fecha >= cfg.hoy - cfg.ventana
         group by fp.turno_ciclo_id, fp.fecha, fp.ddt, fp.material_id
        having sum(fp.cantidad) > 0
    )
    select tc.id, t.codigo, tc.estacion_id, e.nombre, p.fecha, p.ddt, p.material_id,
           coalesce(m.descripcion, m.codigo), (cfg.hoy - p.fecha)::integer, (cfg.hoy - p.fecha) >= cfg.alta
      from plan p
      join public.turnos_ciclo tc on tc.id = p.turno_ciclo_id and tc.activo and tc.archivado_at is null and tc.estacion_id is not null
      join public.turnos t on t.id = tc.turno_id
      join public.estaciones_riego e on e.id = tc.estacion_id and e.activo and e.prueba_de is null
      join public.materiales m on m.id = p.material_id
      cross join cfg
     where exists (select 1 from public.fert_aplicaciones x
                    where x.estacion_id = tc.estacion_id and x.anulado_at is null and x.fecha >= cfg.hoy - 30)
       and not exists (
            select 1
              from public.fert_aplicaciones a
              join public.fert_aplicaciones_detalle d on d.aplicacion_id = a.id
             where a.turno_ciclo_id = p.turno_ciclo_id and a.anulado_at is null
               and d.material_id = p.material_id and d.cantidad > 0
               and not coalesce(a.extra, false)
               and (a.fecha_plan = p.fecha or (a.fecha_plan is null and a.fecha = p.fecha)))
$$;
revoke execute on function public._fert_pendientes() from public, anon, authenticated;

-- ---------------------------------------------------------------- 4 · revisión (núcleo)
/** Publica/actualiza las alertas de lo pendiente y resuelve las que ya no lo están. Devuelve {abiertas, resueltas}. */
create or replace function public._fert_revisar_pendientes()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    r        record;
    v_clave  text;
    v_n      integer := 0;
    v_claves text[] := '{}';
    v_res    integer;
    v_prev   text;
begin
    for r in select * from public._fert_pendientes() loop
        v_clave := 'aplpend|' || r.turno_ciclo_id::text || '|' || r.ddt::text || '|' || r.material_id::text;
        v_claves := v_claves || v_clave;
        select a.estado into v_prev from public.alertas a where a.clave = v_clave;
        if v_prev = 'atendida' then
            continue;   -- alguien ya la atendió: no se reabre sola
        end if;
        perform public._alerta_emitir(jsonb_build_object(
            'clave', v_clave, 'tipo', 'aplicacion_pendiente',
            'gravedad', case when r.alta then 'alta' else 'media' end,
            'titulo', left('Aplicación pendiente · ' || r.turno || ' · DDT ' || r.ddt, 60),
            'cuerpo', left(format('Turno %s · DDT %s · %s · %s', r.turno, r.ddt, r.producto,
                                  case when r.atraso <= 0 then 'toca aplicar hoy'
                                       else 'faltó aplicar hace ' || r.atraso || case when r.atraso = 1 then ' día' else ' días' end end), 140),
            'destino', jsonb_build_object('pantalla', 'fertirriego', 'pestana', 'bitacora',
                                          'estacion_id', r.estacion_id::text, 'registro_id', r.turno_ciclo_id::text)));
        v_n := v_n + 1;
    end loop;
    -- lo que ya no está pendiente (se aplicó, se anuló el plan, salió de la ventana, turno archivado…) se resuelve solo
    update public.alertas
       set estado = 'resuelta', resuelta_at = now()
     where tipo = 'aplicacion_pendiente' and estado = 'abierta' and not (clave = any (v_claves));
    get diagnostics v_res = row_count;
    update public.alertas_config set aplicacion_revisado_at = now() where id;
    return jsonb_build_object('abiertas', v_n, 'resueltas', v_res);
end $$;
revoke execute on function public._fert_revisar_pendientes() from public, anon, authenticated;

/** Versión de los disparadores: una falla de la alerta NUNCA debe rechazar un registro del campo. */
create or replace function public._fert_revisar_pendientes_seguro()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
    perform public._fert_revisar_pendientes();
exception when others then
    raise warning '197: no se pudo revisar lo pendiente: % (%)', sqlerrm, sqlstate;
end $$;
revoke execute on function public._fert_revisar_pendientes_seguro() from public, anon, authenticated;

-- ---------------------------------------------------------------- 5 · llamada pública (app y ruta con secreto)
/** Con freno: sin p_forzar no revisa si ya se revisó hace menos de 5 minutos. La ruta del servidor usa p_forzar. */
create or replace function public.fn_fert_revisar_pendientes(p_forzar boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ult timestamptz;
begin
    if (select auth.uid()) is null and coalesce(auth.role(), '') <> 'service_role' then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.' using errcode = '42501';
    end if;
    select c.aplicacion_revisado_at into v_ult from public.alertas_config c where c.id;
    if not p_forzar and v_ult is not null and v_ult > now() - interval '5 minutes' then
        return jsonb_build_object('omitida', true);
    end if;
    return public._fert_revisar_pendientes();
end $$;
revoke execute on function public.fn_fert_revisar_pendientes(boolean) from public, anon;
grant  execute on function public.fn_fert_revisar_pendientes(boolean) to authenticated, service_role;

-- ---------------------------------------------------------------- 6 · disparadores (publicar plan / aplicar)
create or replace function public._fert_trg_revisar_pendientes()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    perform public._fert_revisar_pendientes_seguro();
    return null;
end $$;
revoke execute on function public._fert_trg_revisar_pendientes() from public, anon, authenticated;

drop trigger if exists trg_fert_plan_pendientes on public.fert_plan;
create trigger trg_fert_plan_pendientes after insert on public.fert_plan
    for each statement execute function public._fert_trg_revisar_pendientes();

drop trigger if exists trg_fert_aplicaciones_pendientes on public.fert_aplicaciones;
create trigger trg_fert_aplicaciones_pendientes after update of anulado_at on public.fert_aplicaciones
    for each statement execute function public._fert_trg_revisar_pendientes();

-- aplicar = el DETALLE (se inserta después de la cabecera): revisar al insertar la cabecera abriría y cerraría alertas de mentira
drop trigger if exists trg_fert_aplicaciones_detalle_pendientes on public.fert_aplicaciones_detalle;
create trigger trg_fert_aplicaciones_detalle_pendientes after insert on public.fert_aplicaciones_detalle
    for each statement execute function public._fert_trg_revisar_pendientes();
