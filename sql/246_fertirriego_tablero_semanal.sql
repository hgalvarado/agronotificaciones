-- =====================================================================
-- 246 · FERTIRRIEGO · TABLERO SEMANAL POR ESTACIÓN Y POR PERSONA (2026-12-21)
-- =====================================================================
-- Pedido del usuario: ver por semana (lunes a domingo, hora de Honduras) en qué falla cada estación y cada persona, y que el propio
-- estacionero lo vea para saber en qué falla. Indicadores (los que el usuario eligió; NO «registros tardíos» ni «fuera de plan»: el
-- estacionero solo ejecuta lo que ordena el jefe):
--   · rechazos por saldo insuficiente (operaciones RECHAZADAS con «No alcanza el saldo…»),
--   · anulaciones y correcciones,
--   · diferencias de conteo (conteos normales con diferencia + conteos sorpresa con diferencia),
--   · días sin registro (solo estaciones activas: con algún registro en los últimos 30 días; cuenta los días de la semana ya transcurridos).
-- Quién ve qué (sin roles escritos en el código): administrador o quien tenga «Revisar saldos» en la estación ve TODA la estación y todas
-- sus personas; quien solo ve la estación (estacionero) recibe la fila de su estación y SU propia fila. Solo lectura, sin tablas nuevas.
-- Idempotente.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create or replace function public.fn_fert_tablero(p_semana date default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_yo     uuid := (select auth.uid());
    v_hoy    date := (now() at time zone 'America/Tegucigalpa')::date;
    v_ref    date := coalesce(p_semana, v_hoy);
    v_lunes  date := v_ref - ((extract(isodow from v_ref)::int) - 1);
    v_dom    date := v_lunes + 6;
    v_hasta  date := least(v_dom, v_hoy);
    v_dias   integer := greatest(0, (v_hasta - v_lunes) + 1);
    v_admin  boolean := public.fn_es_admin();
    r        jsonb;
begin
    if v_yo is null then raise exception 'Tu sesión ya no es válida. Vuelve a entrar.' using errcode = '42501'; end if;
    with est as (   -- estaciones reales que la persona puede ver y si ve TODO o solo lo suyo
        select e.id, e.nombre, z.nombre as zona,
               (v_admin or public.fn_fert_puede(e.id, 'revisar_saldos')) as ve_todo
          from public.estaciones_riego e left join public.zonas z on z.id = e.zona_id
         where coalesce(e.activo, true) and e.prueba_de is null
           and (v_admin or public.fn_fert_puede(e.id, 'revisar_saldos') or public.fn_fert_puede(e.id, 'ver'))
    ),
    ops as (        -- operaciones de la semana (hora de Honduras)
        select o.id, o.tipo, o.estacion_id, o.perfil_id, o.resultado, o.mensaje,
               (o.creado_en at time zone 'America/Tegucigalpa')::date as dia
          from public.fert_operaciones o
         where o.estacion_id in (select id from est)
           and (o.creado_en at time zone 'America/Tegucigalpa')::date between v_lunes and v_dom
    ),
    reg as (        -- «registro» = operación aceptada que no es administrativa
        select * from ops where resultado <> 'RECHAZADO' and tipo not in ('anulacion', 'chofer', 'vehiculo', 'relevo_cancelar')
    ),
    activa as (
        select distinct o.estacion_id from public.fert_operaciones o
         where o.estacion_id in (select id from est) and o.resultado <> 'RECHAZADO' and o.creado_en > now() - interval '30 days'
           and o.tipo not in ('anulacion', 'chofer', 'vehiculo', 'relevo_cancelar')
    ),
    cor as (
        select c.estacion_id, c.corregido_por as perfil_id from public.fert_correcciones c
         where c.estacion_id in (select id from est) and not coalesce(c.es_prueba, false)
           and (c.corregido_en at time zone 'America/Tegucigalpa')::date between v_lunes and v_dom
    ),
    dif as (        -- diferencias de conteo (normal y sorpresa)
        select k.estacion_id, k.registrado_por as perfil_id, count(*) as n
          from public.fert_conteos k join public.fert_conteos_detalle d on d.conteo_id = k.id
         where k.estacion_id in (select id from est) and k.anulado_at is null and abs(d.diferencia) > 0.001
           and (k.fecha_hora at time zone 'America/Tegucigalpa')::date between v_lunes and v_dom
         group by 1, 2
        union all
        select p.estacion_id, p.respondido_por, count(*)
          from public.fert_conteo_pedidos p join public.fert_conteo_pedido_lineas l on l.pedido_id = p.id
         where p.estacion_id in (select id from est) and p.respondido_en is not null and abs(l.diferencia) > 0.001
           and (p.respondido_en at time zone 'America/Tegucigalpa')::date between v_lunes and v_dom
         group by 1, 2
    ),
    dias_con as (
        select estacion_id, count(distinct dia) as n from reg where dia <= v_hasta group by 1
    ),
    fila_est as (
        select e.id, e.nombre, e.zona, (a.estacion_id is not null) as activa,
               (select count(*) from reg x where x.estacion_id = e.id) as registros,
               (select count(*) from ops x where x.estacion_id = e.id and x.resultado = 'RECHAZADO' and x.mensaje ilike 'No alcanza el saldo%') as rechazos,
               (select count(*) from ops x where x.estacion_id = e.id and x.tipo = 'anulacion' and x.resultado <> 'RECHAZADO') as anulaciones,
               (select count(*) from cor x where x.estacion_id = e.id) as correcciones,
               coalesce((select sum(n) from dif x where x.estacion_id = e.id), 0) as dif_conteo,
               case when a.estacion_id is not null then greatest(0, v_dias - coalesce((select n from dias_con x where x.estacion_id = e.id), 0)) else 0 end as dias_sin_registro
          from est e left join activa a on a.estacion_id = e.id
    ),
    gente as (      -- personas: quien ve todo de una estación ve a todas sus personas; los demás, solo a sí mismos
        select distinct x.perfil_id, x.estacion_id from (
            select perfil_id, estacion_id from ops
            union select perfil_id, estacion_id from cor
            union select perfil_id, estacion_id from dif where perfil_id is not null
        ) x
        where x.perfil_id is not null
          and (x.perfil_id = v_yo or exists (select 1 from est e where e.id = x.estacion_id and e.ve_todo))
    ),
    fila_per as (
        select g.perfil_id, p.nombre,
               string_agg(distinct e.nombre, ', ' order by e.nombre) as estaciones,
               (select count(*) from reg x where x.perfil_id = g.perfil_id and x.estacion_id in (select estacion_id from gente y where y.perfil_id = g.perfil_id)) as registros,
               (select count(*) from ops x where x.perfil_id = g.perfil_id and x.resultado = 'RECHAZADO' and x.mensaje ilike 'No alcanza el saldo%') as rechazos,
               (select count(*) from ops x where x.perfil_id = g.perfil_id and x.tipo = 'anulacion' and x.resultado <> 'RECHAZADO') as anulaciones,
               (select count(*) from cor x where x.perfil_id = g.perfil_id) as correcciones,
               coalesce((select sum(n) from dif x where x.perfil_id = g.perfil_id), 0) as dif_conteo
          from gente g join public.perfiles p on p.id = g.perfil_id join est e on e.id = g.estacion_id
         where not coalesce(p.oculto, false)
         group by g.perfil_id, p.nombre
    )
    select jsonb_build_object(
        'desde', v_lunes, 'hasta', v_dom, 'dias_transcurridos', v_dias, 'es_semana_actual', v_hoy between v_lunes and v_dom,
        've_todo', v_admin or exists (select 1 from est where ve_todo),
        'estaciones', coalesce((select jsonb_agg(to_jsonb(f) order by (f.rechazos + f.anulaciones + f.correcciones + f.dif_conteo + f.dias_sin_registro) desc, f.nombre) from fila_est f), '[]'::jsonb),
        'personas', coalesce((select jsonb_agg(to_jsonb(f) order by (f.rechazos + f.anulaciones + f.correcciones + f.dif_conteo) desc, f.nombre) from fila_per f), '[]'::jsonb),
        'yo', v_yo)
      into r;
    return r;
end $$;

revoke all on function public.fn_fert_tablero(date) from public, anon;
grant execute on function public.fn_fert_tablero(date) to authenticated;
notify pgrst, 'reload schema';
