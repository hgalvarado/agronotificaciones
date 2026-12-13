-- 225 · Registros ya guardados de la temporada 2026-2027 pasan a la ZONA VIEJA (las 7) de su estación / lote / turno.
-- Spec: docs/superpowers/specs/2026-12-12-zonas-viejas-y-oficiales-design.md. Acompaña a AGL backend/datos_zonas_viejas.py (que cambia lotes,
-- estaciones y turnos en AGL y las transacciones de Turnos de Riego).
--
-- ORDEN (importante): correr esta migración DESPUÉS de que AGL aplicó datos_zonas_viejas.py sobre los datos reales Y publicó catálogos, es decir
-- cuando estaciones_riego.zona_id y lotes_temporada.zona_id de Supabase ya llevan la zona vieja. Corrida antes: no encuentra diferencias (no
-- cambia nada) y se puede re-correr después. Idempotente: solo toca filas cuya zona difiere de la derivada; la segunda corrida no encuentra nada.
--
-- Qué copia de zona se corrige (solo temporada «Temporada 2026-2027»; nunca temporadas pasadas):
--   mot_tanques.zona_id      <- estaciones_riego.zona_id de su estación (solo tanques con estación; sin temporada propia: son recursos vigentes)
--   iny_aplicaciones.zona_id <- lotes_temporada.zona_id de su lote (lote_temporada_id); si no trae lote, la de su estación. Si zona_id está NULL se deja NULL.
--                               Temporada: la del lote (lotes_temporada.temporada_id -> temporadas.nombre); a.temporada solo si no hay lote (puede venir NULL).
--                               OJO: zona_id entra en la huella de la bajada a AGL; las ya bajadas vuelven a «por bajar» con la zona corregida (AGL las
--                               reescribe por id).
--   lab_registros.zona_id    <- coalesce(estación del turno_ciclo, turnos_ciclo.zona_id)   (misma regla que leen las pantallas)
--   agm_ic_registros.zona_id <- coalesce(estación del turno_ciclo, turnos_ciclo.zona_id)
-- NO se tocan (con motivo): turnos_ciclo / turnos / lotes_temporada / estaciones_riego / lab_lotes (espejos de AGL: los republica AGL);
--   agm_clima, desinfeccion_logistica (zona elegida a mano, sin turno/estación de origen); alertas, fert_eliminaciones, iny_correcciones
--   (bitácoras/alertas efímeras); perfiles_zonas (permisos, otro tema); lab_catalogo.zonas (reglas del catálogo, texto).
--
-- Respaldo previo: cada fila cambiada queda (tabla, pk, columna, valor_antes, valor_despues) en respaldo.zona_registros_20261212 en la MISMA
-- sentencia que la modifica (misma transacción). Para deshacer: update <tabla> set zona_id = valor_antes::uuid where id = pk::uuid.

create schema if not exists respaldo;

create table if not exists respaldo.zona_registros_20261212 (
    tabla         text        not null,
    pk            text        not null,
    columna       text        not null,
    valor_antes   text,
    valor_despues text,
    hecho_en      timestamptz not null default now()
);
revoke all on respaldo.zona_registros_20261212 from public, anon, authenticated;

-- ---------------------------------------------------------------- mot_tanques (estación -> zona)
with d as (
    select t.id, t.zona_id as antes, e.zona_id as nuevo
      from public.mot_tanques t
      join public.estaciones_riego e on e.id = t.estacion_id
     where e.zona_id is not null and t.zona_id is distinct from e.zona_id
), l as (
    insert into respaldo.zona_registros_20261212 (tabla, pk, columna, valor_antes, valor_despues)
    select 'mot_tanques', d.id::text, 'zona_id', d.antes::text, d.nuevo::text from d
)
update public.mot_tanques t set zona_id = d.nuevo from d where t.id = d.id;

-- ---------------------------------------------------------------- iny_aplicaciones (lote -> zona; sin lote, estación)
with d as (
    select a.id, a.zona_id as antes, coalesce(lt.zona_id, e.zona_id) as nuevo
      from public.iny_aplicaciones a
      left join public.lotes_temporada lt on lt.id = a.lote_temporada_id
      left join public.temporadas tp on tp.id = lt.temporada_id
      left join public.estaciones_riego e on e.id = a.estacion_id and a.lote_temporada_id is null
     where coalesce(tp.nombre, a.temporada) = 'Temporada 2026-2027'
       and a.zona_id is not null
       and coalesce(lt.zona_id, e.zona_id) is not null
       and a.zona_id is distinct from coalesce(lt.zona_id, e.zona_id)
), l as (
    insert into respaldo.zona_registros_20261212 (tabla, pk, columna, valor_antes, valor_despues)
    select 'iny_aplicaciones', d.id::text, 'zona_id', d.antes::text, d.nuevo::text from d
)
update public.iny_aplicaciones a set zona_id = d.nuevo from d where a.id = d.id;

-- ---------------------------------------------------------------- lab_registros (turno_ciclo -> estación/zona)
with d as (
    select r.id, r.zona_id as antes, coalesce(e.zona_id, tc.zona_id) as nuevo
      from public.lab_registros r
      join public.turnos_ciclo tc on tc.id = r.turno_ciclo_id
      left join public.estaciones_riego e on e.id = tc.estacion_id
     where coalesce(r.temporada, tc.temporada) = 'Temporada 2026-2027'
       and r.zona_id is not null
       and coalesce(e.zona_id, tc.zona_id) is not null
       and r.zona_id is distinct from coalesce(e.zona_id, tc.zona_id)
), l as (
    insert into respaldo.zona_registros_20261212 (tabla, pk, columna, valor_antes, valor_despues)
    select 'lab_registros', d.id::text, 'zona_id', d.antes::text, d.nuevo::text from d
)
update public.lab_registros r set zona_id = d.nuevo from d where r.id = d.id;

-- ---------------------------------------------------------------- agm_ic_registros (turno_ciclo -> estación/zona)
with d as (
    select r.id, r.zona_id as antes, coalesce(e.zona_id, tc.zona_id) as nuevo
      from public.agm_ic_registros r
      join public.turnos_ciclo tc on tc.id = r.turno_ciclo_id
      left join public.estaciones_riego e on e.id = tc.estacion_id
     where tc.temporada = 'Temporada 2026-2027'
       and r.zona_id is not null
       and coalesce(e.zona_id, tc.zona_id) is not null
       and r.zona_id is distinct from coalesce(e.zona_id, tc.zona_id)
), l as (
    insert into respaldo.zona_registros_20261212 (tabla, pk, columna, valor_antes, valor_despues)
    select 'agm_ic_registros', d.id::text, 'zona_id', d.antes::text, d.nuevo::text from d
)
update public.agm_ic_registros r set zona_id = d.nuevo from d where r.id = d.id;
