-- 224 · Permisos por zona recalculados desde las estaciones de cada usuario (zonas viejas)
--
-- Decisión del usuario (2026-12-12): los permisos por zona NO pasan a la zona oficial; se recalculan con las estaciones de cada
-- persona (perfiles_estaciones -> estaciones_riego.zona_id, que tras AGL ya es la zona VIEJA: Rubio/Zamora=2B, Espino Laguna/Mendez=2C,
-- Sierra/Estacion-C=3C).
--
-- Reglas (por persona CON filas en perfiles_zonas; sin filas = ve todo y NO se toca; «Todas las zonas» = no se toca):
--   A) Con estaciones: zonas nuevas = zonas de sus estaciones. Una zona anterior que no es de sus estaciones se QUITA solo si alguna
--      estación suya es de la misma familia (3A~2B, 2A~2C, 3B~3C: la zona oficial y las viejas que se funden en ella);
--      si no hay nada que la explique se CONSERVA (lo tenía a propósito) y queda en «revisar».
--   B) Sin estaciones: se conservan sus zonas y se SUMAN las viejas que se funden en las suyas (3A -> +2B, 2A -> +2C, 3B -> +3C);
--      siempre queda en «revisar».
--   Las zonas se emparejan por llave de nombre (_fert_llave: «Zona 2B» = «Zona-2B») y las filas por id: no importa si la 223 ya renombró.
--   lab_catalogo.zonas (Labores Culturales, texto): si una labor aplica a 3A/2A/3B se le suma 2B/2C/3C (solo suma, con respaldo).
--
-- Qué hace esta migración (idempotente):
--   1) respaldo.perfiles_zonas_20261212 (copia previa, una sola vez) y respaldo.lab_catalogo_zonas_20261212 (por labor, una sola vez).
--   2) respaldo.v_permisos_zona_diff: antes/después/motivo/revisar de cada persona (solo lectura; se calcula en vivo).
--   3) respaldo.fn_aplicar_permisos_zona_20261212(): aplica el diff (quita y agrega con WHERE). Idempotente: tras aplicar, el diff es vacío.
--   4) Suma las zonas fundidas a lab_catalogo.zonas.
--   5) Ejecuta (3) SOLO si ya hay estaciones en zonas viejas 2B/2C/3C; si no (producción antes de AGL) no cambia nada.
-- ORDEN en producción: 223 -> aplicar zonas viejas en AGL -> publicar catálogos de AGL -> 225 -> 224 (×2; revisar v_permisos_zona_diff).
-- Revisión previa sin aplicar: scripts/permisos-zona-224-diff.sql (solo lectura, también sirve en producción antes de correr 224).

create schema if not exists respaldo;

-- ---------------------------------------------------------------- 1 · respaldos
create table if not exists respaldo.perfiles_zonas_20261212 (
    perfil_id     uuid not null,
    zona_id       uuid not null,
    created_at    timestamptz,
    respaldado_en timestamptz not null default now(),
    primary key (perfil_id, zona_id)
);
alter table respaldo.perfiles_zonas_20261212 enable row level security;

-- una sola vez: si ya hay copia no se vuelve a copiar (la segunda corrida no pisa el «antes»)
insert into respaldo.perfiles_zonas_20261212 (perfil_id, zona_id, created_at)
select pz.perfil_id, pz.zona_id, pz.created_at
  from public.perfiles_zonas pz
 where not exists (select 1 from respaldo.perfiles_zonas_20261212 b where b.perfil_id is not null)
on conflict do nothing;

create table if not exists respaldo.lab_catalogo_zonas_20261212 (
    id            text primary key,
    zonas_antes   text[] not null,
    respaldado_en timestamptz not null default now()
);
alter table respaldo.lab_catalogo_zonas_20261212 enable row level security;

insert into respaldo.lab_catalogo_zonas_20261212 (id, zonas_antes)
select c.id, c.zonas
  from public.lab_catalogo c
 where coalesce(cardinality(c.zonas), 0) > 0
on conflict do nothing;

-- ---------------------------------------------------------------- 2 · diff (solo lectura, en vivo)
create or replace view respaldo.v_permisos_zona_diff as
with zg as (                     -- cada zona con su familia (3A~2B, 2A~2C, 3B~3C) y la llave de la zona que se funde en ella
    select z.id, z.nombre, k.llave,
           case k.llave when 'zona3a' then 'f3a' when 'zona2b' then 'f3a'
                        when 'zona2a' then 'f2a' when 'zona2c' then 'f2a'
                        when 'zona3b' then 'f3b' when 'zona3c' then 'f3b'
                        else coalesce(k.llave, z.id::text) end as familia,
           case k.llave when 'zona3a' then 'zona2b' when 'zona2a' then 'zona2c' when 'zona3b' then 'zona3c' end as fundida
      from public.zonas z
      cross join lateral (select public._fert_llave(z.nombre) as llave) k
),
ant as (
    select perfil_id, array_agg(zona_id order by zona_id) as antes
      from public.perfiles_zonas group by perfil_id
),
est as (
    select pe.perfil_id, array_agg(distinct e.zona_id order by e.zona_id) as est
      from public.perfiles_estaciones pe
      join public.estaciones_riego e on e.id = pe.estacion_id
     where e.zona_id is not null
     group by pe.perfil_id
),
base as (
    select a.perfil_id, a.antes, coalesce(s.est, '{}'::uuid[]) as est,
           coalesce(pf.todas_las_zonas, false) as todas, pf.nombre
      from ant a
      left join est s on s.perfil_id = a.perfil_id
      left join public.perfiles pf on pf.id = a.perfil_id
),
calc as (
    select b.*,
           -- zona anterior sin estación suya y sin estación de su familia: no se explica, se conserva
           array(select x.z from unnest(b.antes) x(z)
                  where not (x.z = any (b.est))
                    and not exists (select 1 from zg g1 join zg g2 on g2.familia = g1.familia
                                     where g1.id = x.z and g2.id = any (b.est))
                  order by x.z) as mantenidas,
           -- zonas viejas que se funden en las que ya tiene (3A -> 2B ...)
           array(select zf.id from zg zf
                  where zf.llave in (select g.fundida from zg g where g.id = any (b.antes) and g.fundida is not null)
                  order by zf.id) as fundidas
      from base b
),
fin as (
    select c.*,
           case when c.todas then c.antes
                when cardinality(c.est) > 0
                     then array(select distinct u from unnest(c.est || c.mantenidas) u order by u)
                else array(select distinct u from unnest(c.antes || c.fundidas) u order by u)
           end as despues
      from calc c
)
select f.perfil_id,
       f.nombre,
       array(select g.nombre from zg g where g.id = any (f.antes) order by g.nombre)   as zonas_antes,
       array(select g.nombre from zg g where g.id = any (f.despues) order by g.nombre) as zonas_despues,
       case when f.todas then 'Todas las zonas: sin cambio'
            when cardinality(f.est) > 0 and cardinality(f.mantenidas) > 0 then 'Zonas de sus estaciones; conserva una zona sin estación propia'
            when cardinality(f.est) > 0 and f.despues = f.antes then 'Sin cambio: ya coincide con sus estaciones'
            when cardinality(f.est) > 0 then 'Zonas recalculadas desde sus estaciones'
            when f.despues = f.antes then 'Sin estaciones: sin zonas fundidas que sumar'
            else 'Sin estaciones: se suman las zonas viejas que se funden en la suya' end as motivo,
       (not f.todas and (cardinality(f.est) = 0 or cardinality(f.mantenidas) > 0)) as revisar,
       f.antes   as antes_ids,
       f.despues as despues_ids
  from fin f;

comment on view respaldo.v_permisos_zona_diff is '224: antes/después de perfiles_zonas si se recalcula desde las estaciones (solo lectura, en vivo).';
revoke all on respaldo.v_permisos_zona_diff from public, anon, authenticated;

-- ---------------------------------------------------------------- 3 · aplicar
create or replace function respaldo.fn_aplicar_permisos_zona_20261212()
returns table (quitadas integer, agregadas integer)
language sql security invoker set search_path = public, pg_temp as $$
    with d as (select perfil_id, antes_ids, despues_ids from respaldo.v_permisos_zona_diff where antes_ids <> despues_ids),
    del as (
        delete from public.perfiles_zonas pz
         using d
         where pz.perfil_id = d.perfil_id
           and pz.zona_id = any (d.antes_ids)
           and not (pz.zona_id = any (d.despues_ids))
        returning 1
    ),
    ins as (
        insert into public.perfiles_zonas (perfil_id, zona_id)
        select d.perfil_id, z
          from d cross join lateral unnest(d.despues_ids) z
         where not (z = any (d.antes_ids))
        on conflict do nothing
        returning 1
    )
    select (select count(*)::integer from del), (select count(*)::integer from ins)
$$;
revoke all on function respaldo.fn_aplicar_permisos_zona_20261212() from public, anon, authenticated;

-- ---------------------------------------------------------------- 4 · labores: la zona oficial también cubre las viejas que se funden en ella
update public.lab_catalogo c
   set zonas = c.zonas || x.extra,
       actualizado_at = now()
  from (select c2.id,
               array(select m.nombre
                       from (values ('zona3a', 'Zona-2B', 'zona2b'), ('zona2a', 'Zona-2C', 'zona2c'), ('zona3b', 'Zona-3C', 'zona3c')) m(oficial, nombre, fundida)
                      where exists (select 1 from unnest(c2.zonas) z where public._lab_k(z) = m.oficial)
                        and not exists (select 1 from unnest(c2.zonas) z where public._lab_k(z) = m.fundida)
                      order by m.nombre) as extra
          from public.lab_catalogo c2
         where coalesce(cardinality(c2.zonas), 0) > 0) x
 where c.id = x.id
   and cardinality(x.extra) > 0;

-- ---------------------------------------------------------------- 5 · ejecutar solo si las estaciones ya están en zonas viejas
do $$
declare
    v_q integer;
    v_a integer;
begin
    if exists (select 1 from public.estaciones_riego e
                 join public.zonas z on z.id = e.zona_id
                where public._fert_llave(z.nombre) in ('zona2b', 'zona2c', 'zona3c')) then
        select quitadas, agregadas into v_q, v_a from respaldo.fn_aplicar_permisos_zona_20261212();
        raise notice '224: permisos de zona aplicados (quitadas %, agregadas %)', v_q, v_a;
    else
        raise notice '224: ninguna estación está aún en zonas viejas 2B/2C/3C: permisos sin cambio (correr de nuevo después de AGL)';
    end if;
end $$;
