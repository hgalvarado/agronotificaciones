-- Solo lectura: filas que sql/225 CAMBIARÍA (por tabla y zona destino). Correr con PGOPTIONS='-c default_transaction_read_only=on'.
-- Será 0 mientras estaciones_riego/lotes_temporada de Supabase no lleven aún las zonas viejas (AGL publica catálogos tras aplicar datos_zonas_viejas.py).
with c as (
    select 'mot_tanques' as tabla, e.zona_id as nuevo
      from public.mot_tanques t join public.estaciones_riego e on e.id = t.estacion_id
     where e.zona_id is not null and t.zona_id is distinct from e.zona_id
    union all
    select 'iny_aplicaciones', coalesce(lt.zona_id, e.zona_id)
      from public.iny_aplicaciones a
      left join public.lotes_temporada lt on lt.id = a.lote_temporada_id
      left join public.temporadas tp on tp.id = lt.temporada_id
      left join public.estaciones_riego e on e.id = a.estacion_id and a.lote_temporada_id is null
     where coalesce(tp.nombre, a.temporada) = 'Temporada 2026-2027' and a.zona_id is not null
       and coalesce(lt.zona_id, e.zona_id) is not null and a.zona_id is distinct from coalesce(lt.zona_id, e.zona_id)
    union all
    select 'lab_registros', coalesce(e.zona_id, tc.zona_id)
      from public.lab_registros r join public.turnos_ciclo tc on tc.id = r.turno_ciclo_id
      left join public.estaciones_riego e on e.id = tc.estacion_id
     where coalesce(r.temporada, tc.temporada) = 'Temporada 2026-2027' and r.zona_id is not null
       and coalesce(e.zona_id, tc.zona_id) is not null and r.zona_id is distinct from coalesce(e.zona_id, tc.zona_id)
    union all
    select 'agm_ic_registros', coalesce(e.zona_id, tc.zona_id)
      from public.agm_ic_registros r join public.turnos_ciclo tc on tc.id = r.turno_ciclo_id
      left join public.estaciones_riego e on e.id = tc.estacion_id
     where tc.temporada = 'Temporada 2026-2027' and r.zona_id is not null
       and coalesce(e.zona_id, tc.zona_id) is not null and r.zona_id is distinct from coalesce(e.zona_id, tc.zona_id)
)
select tabla, coalesce(z.nombre, '(sin zona)') as zona_destino, count(*) as filas
  from c left join public.zonas z on z.id = c.nuevo group by 1, 2
union all select 'TOTAL', '', count(*) from c order by 1, 2;
