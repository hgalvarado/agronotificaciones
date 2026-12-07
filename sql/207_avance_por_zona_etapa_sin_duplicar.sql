-- 207 · fn_avance_por_zona_etapa: un lote con DOS filas de plan (varias etapas) duplicaba su avance, porque el avance
-- sin etapa se unía a todas las filas del plan del lote. Ahora el avance sin etapa se toma de UNA sola fila de plan
-- (la de menor etapa). Mismo resultado de hoy cuando cada lote tiene una fila de plan. Idempotente.
-- Re-correr si se re-corre sql/15.
create or replace function public.fn_avance_por_zona_etapa(
    p_temporada_id uuid,
    p_proceso_id   uuid,
    p_labor_id     uuid default null,
    p_hasta        date default null
) returns table (
    zona       text,
    encargado  text,
    etapa      smallint,
    area_plan  numeric,
    mz_avance  numeric,
    pct_avance numeric
)
language sql stable security invoker as $$
    with plan as (
        select lt.zona_id, pl.etapa, sum(pl.area_plan) as area_plan
        from public.planes pl
        join public.lotes_temporada lt on lt.id = pl.lote_temporada_id
        where pl.temporada_id = p_temporada_id
          and pl.proceso_id = p_proceso_id
        group by lt.zona_id, pl.etapa
    ),
    etapa_lote as (   -- una sola etapa de plan por lote (la menor) para el avance que llega sin etapa
        select pl.lote_temporada_id, min(pl.etapa) as etapa
        from public.planes pl
        where pl.proceso_id = p_proceso_id
        group by pl.lote_temporada_id
    ),
    hecho as (
        select lt.zona_id,
               coalesce(rd.etapa, el.etapa) as etapa,
               sum(rd.avance_mz) as mz_avance
        from public.registro_detalle rd
        join public.registros r  on r.id = rd.registro_id
        join public.lotes_temporada lt on lt.id = rd.lote_temporada_id
        left join etapa_lote el on el.lote_temporada_id = rd.lote_temporada_id
        where lt.temporada_id = p_temporada_id
          and p_labor_id is not null
          and r.labor_id = p_labor_id
          and rd.avance_mz is not null
          and (p_hasta is null or rd.fecha <= p_hasta)
        group by lt.zona_id, coalesce(rd.etapa, el.etapa)
    )
    select
        z.nombre,
        z.responsable,
        coalesce(p.etapa, h.etapa),
        coalesce(p.area_plan, 0),
        coalesce(h.mz_avance, 0),
        case when coalesce(p.area_plan, 0) > 0 and p_labor_id is not null
             then round(coalesce(h.mz_avance, 0) * 100.0 / p.area_plan, 2)
             else null end
    from plan p
    full outer join hecho h on h.zona_id = p.zona_id and h.etapa = p.etapa
    left join public.zonas z on z.id = coalesce(p.zona_id, h.zona_id)
    order by z.nombre, coalesce(p.etapa, h.etapa)
$$;
