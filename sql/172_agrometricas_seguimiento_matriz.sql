-- =====================================================================
-- 172 · AgroMétricas · Análisis de extractor y savia · Seguimiento en MATRIZ (sin semanas).
-- Pedido del usuario (2026-11-30): la vista por semana «es una lista interminable que confunde».
-- Ahora: todos los turnos activos de la temporada activa (los que la persona ve por zona), una fila por turno y una
-- columna por DDT plan, para UN tipo de muestra (Savia o Extractor). Una sola consulta, sin función por fila.
--
-- fn_agm_analisis_seguimiento(p jsonb) reemplaza a fn_agm_analisis_seguimiento(p_lunes date) (sql/171), que se borra.
--   p = {tipo? (código; por defecto el primer tipo activo), zonas? [uuid] (vacío o ausente = todas las visibles)}
--   -> {hoy, temporada, tipo, tipo_nombre, tipos:[{codigo, nombre}], filas:[{
--        turno_ciclo_id, agl_id, turno, ciclo, zona_id, zona, fecha_siembra, lotes:[nombre o código], variedad (primera),
--        ddt_actual (hoy UTC-6 − siembra), puede_registrar,
--        celdas:[{ddt, fecha_plan, estado, muestra_id, fecha_muestra, ddt_muestra, valores?}]}]}
--   Estado de celda (misma regla en analisisPuro.ts y agrometricas_analisis_puro.py):
--     hecho     = hay muestra de ese tipo con |DDT muestra − DDT plan| ≤ 3 (valores = resultados de esa muestra)
--     pendiente = sin muestra y fecha plan + 3 < hoy (ya pasó su ventana)
--     toca      = sin muestra y hoy dentro de fecha plan ± 3 (toca esta semana)
--     futuro    = sin muestra y aún no llega (o el turno no tiene fecha de siembra)
--   Las celdas son los DDT plan de la PRIMERA variedad del turno (si no tiene plan propio, los de '*').
--
-- Idempotente. Re-correr si se re-corre la 171 (la 171 vuelve a crear la firma vieja con p_lunes).
-- =====================================================================

drop function if exists public.fn_agm_analisis_seguimiento(date);

create or replace function public.fn_agm_analisis_seguimiento(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_hoy    date := (now() at time zone 'America/Tegucigalpa')::date;
    v_z_reg  uuid[];
    v_z_vis  uuid[];
    v_zonas  uuid[];
    v_temp   text;
    v_pedido text;
    v_tipo   text;
    v_nombre text;
    v_tipos  jsonb;
    v_filas  jsonb;
begin
    perform public._agm_an_exigir_sesion();
    p := coalesce(p, '{}'::jsonb);
    v_z_reg := public._agm_an_zonas('registrar');
    v_z_vis := public._agm_an_union(public._agm_an_zonas('ver'), v_z_reg);

    select coalesce(jsonb_agg(jsonb_build_object('codigo', ty.codigo, 'nombre', ty.nombre) order by ty.orden, ty.codigo), '[]'::jsonb)
      into v_tipos from public.agm_analisis_tipos ty where ty.activo;
    v_pedido := upper(nullif(btrim(p->>'tipo'), ''));
    select ty.codigo, ty.nombre into v_tipo, v_nombre
      from public.agm_analisis_tipos ty
     where ty.activo
     order by (upper(ty.codigo) = v_pedido) desc nulls last, ty.orden, ty.codigo
     limit 1;
    select nombre into v_temp from public.temporadas where activa order by fecha_inicio desc nulls last limit 1;

    if v_tipo is null or (v_z_vis is not null and cardinality(v_z_vis) = 0) then
        return jsonb_build_object('hoy', v_hoy, 'temporada', v_temp, 'tipo', v_tipo, 'tipo_nombre', v_nombre,
                                  'tipos', v_tipos, 'filas', '[]'::jsonb);
    end if;

    if jsonb_typeof(p->'zonas') = 'array' and jsonb_array_length(p->'zonas') > 0 then
        select array_agg(x::uuid) into v_zonas from jsonb_array_elements_text(p->'zonas') x where nullif(btrim(x), '') is not null;
    end if;

    with t as (
        select tc.id, tc.agl_id, tu.codigo as turno, tc.ciclo, z.id as zona_id, z.nombre as zona, tc.fecha_siembra,
               coalesce(l.lotes, '[]'::jsonb) as lotes, l.variedad
          from public.turnos_ciclo tc
          join public.turnos tu on tu.id = tc.turno_id
          left join public.estaciones_riego e on e.id = tc.estacion_id
          left join public.zonas z on z.id = coalesce(e.zona_id, tc.zona_id)
          left join lateral (
              select jsonb_agg(coalesce(nullif(btrim(tl.nombre), ''), tl.lote) order by tl.orden nulls last, tl.lote) as lotes,
                     (array_agg(tl.variedad order by tl.orden nulls last, tl.lote) filter (where tl.variedad is not null))[1] as variedad
                from public.turno_lotes tl where tl.turno_ciclo_id = tc.id) l on true
         where tc.activo
           and (v_temp is null or tc.temporada = v_temp)
           and (v_z_vis is null or z.id = any (v_z_vis))
           and (v_zonas is null or z.id = any (v_zonas))
    ), pv as (   -- variedades con plan propio (sin distinguir mayúsculas)
        select lower(btrim(d.variedad)) as llave, min(d.variedad) as variedad
          from public.agm_analisis_ddt_plan d where d.variedad <> '*'
         group by lower(btrim(d.variedad))
    ), tp as (
        select t.*, coalesce(pv.variedad, '*') as plan_variedad
          from t left join pv on pv.llave = lower(btrim(t.variedad))
    ), c as (
        select tp.id, d.ddt, tp.fecha_siembra + d.ddt as fecha_plan, m.id as muestra_id, m.fecha as fecha_muestra, m.ddt as ddt_muestra,
               case when m.id is not null then jsonb_strip_nulls(jsonb_build_object(
                        'ca', m.ca, 'k', m.k, 'na', m.na, 'no3', m.no3, 'ph', m.ph, 'ce', m.ce, 'p', m.p)) end as valores,
               case when m.id is not null then 'hecho'
                    when tp.fecha_siembra is null then 'futuro'
                    when tp.fecha_siembra + d.ddt + 3 < v_hoy then 'pendiente'
                    when tp.fecha_siembra + d.ddt - 3 <= v_hoy then 'toca'
                    else 'futuro' end as estado
          from tp
          join public.agm_analisis_ddt_plan d on d.variedad = tp.plan_variedad
          left join lateral (
              select a.id, a.fecha, a.ddt, a.ca, a.k, a.na, a.no3, a.ph, a.ce, a.p
                from public.agm_analisis a
               where a.turno_ciclo_id = tp.id and a.tipo = v_tipo and a.eliminado_en is null
                 and a.ddt is not null and abs(a.ddt - d.ddt) <= 3
               order by abs(a.ddt - d.ddt), a.fecha
               limit 1) m on true
    ), cg as (
        select c.id, jsonb_agg(jsonb_build_object(
                   'ddt', c.ddt, 'fecha_plan', c.fecha_plan, 'estado', c.estado, 'muestra_id', c.muestra_id,
                   'fecha_muestra', c.fecha_muestra, 'ddt_muestra', c.ddt_muestra, 'valores', c.valores) order by c.ddt) as celdas
          from c group by c.id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
               'turno_ciclo_id', tp.id, 'agl_id', tp.agl_id, 'turno', tp.turno, 'ciclo', tp.ciclo,
               'zona_id', tp.zona_id, 'zona', tp.zona, 'fecha_siembra', tp.fecha_siembra, 'lotes', tp.lotes,
               'variedad', tp.variedad, 'ddt_actual', v_hoy - tp.fecha_siembra,
               'puede_registrar', v_z_reg is null or tp.zona_id = any (v_z_reg),
               'celdas', coalesce(cg.celdas, '[]'::jsonb))
               order by tp.ciclo nulls last, tp.zona nulls last, tp.fecha_siembra nulls last, tp.turno), '[]'::jsonb)
      into v_filas
      from tp left join cg on cg.id = tp.id;

    return jsonb_build_object('hoy', v_hoy, 'temporada', v_temp, 'tipo', v_tipo, 'tipo_nombre', v_nombre,
                              'tipos', v_tipos, 'filas', v_filas);
end $$;
revoke execute on function public.fn_agm_analisis_seguimiento(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_seguimiento(jsonb) to authenticated;

comment on function public.fn_agm_analisis_seguimiento(jsonb) is
    '172 · Seguimiento en matriz: turnos activos de la temporada activa × DDT plan de su primera variedad, para un tipo.';

notify pgrst, 'reload schema';
