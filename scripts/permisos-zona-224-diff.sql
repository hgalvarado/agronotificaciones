-- GENERADO por scripts/generar-permisos-zona-224-diff.mjs desde sql/224 (no editar a mano: cambiar la vista y regenerar).
-- Revisión (SOLO LECTURA) de lo que hará sql/224: antes/después de las zonas de cada persona. No crea nada; sirve también en producción:
--   PGOPTIONS='-c default_transaction_read_only=on' PGCLIENTENCODING=UTF8 psql "$URL" -A -F' | ' -v sim=0 -f scripts/permisos-zona-224-diff.sql
-- sim=0: estaciones como están hoy.  sim=1: SIMULA Rubio, Zamora (2B), Espino Laguna, Espino Mendez (2C), Sierra y Estacion-C (3C) en su zona vieja.
select left(v.perfil_id::text, 8) as perfil,
       (select r.nombre from public.perfiles pf join public.roles r on r.id = pf.rol_id where pf.id = v.perfil_id) as rol,
       array_to_string(v.zonas_antes, ', ') as zonas_antes,
       array_to_string(v.zonas_despues, ', ') as zonas_despues,
       v.motivo,
       case when v.revisar then 'REVISAR' else '' end as revisar,
       case when v.antes_ids <> v.despues_ids then 'CAMBIA' else '' end as cambia
  from (
with zg as (                     -- cada zona con su familia (3A~2B, 2A~2C, 3B~3C), la llave de la zona que se funde en ella y su canon (una por llave)
    select z.id, z.nombre, k.llave,
           case k.llave when 'zona3a' then 'f3a' when 'zona2b' then 'f3a'
                        when 'zona2a' then 'f2a' when 'zona2c' then 'f2a'
                        when 'zona3b' then 'f3b' when 'zona3c' then 'f3b'
                        else coalesce(k.llave, z.id::text) end as familia,
           case k.llave when 'zona3a' then 'zona2b' when 'zona2a' then 'zona2c' when 'zona3b' then 'zona3c' end as fundida,
           first_value(z.id) over (partition by coalesce(k.llave, z.id::text) order by z.activo desc, z.nombre, z.id) as canon
      from public.zonas z
      cross join lateral (select public._fert_llave(z.nombre) as llave) k
),
estz as (                        -- zona de cada estación
    select e.id, case when :sim = 1 and sv.llave is not null
                      then (select g.canon from zg g where g.llave = sv.llave limit 1) else e.zona_id end as zona_id
      from public.estaciones_riego e
      left join (values ('rubio','zona2b'),('zamora','zona2b'),('espinolaguna','zona2c'),('espinomendez','zona2c'),('sierra','zona3c'),('estacionc','zona3c'))
                sv(est, llave) on sv.est = public._fert_llave(e.nombre)
),
ant as (
    select perfil_id, array_agg(zona_id order by zona_id) as antes
      from public.perfiles_zonas group by perfil_id
),
est as (
    select pe.perfil_id, array_agg(distinct g.canon order by g.canon) as est
      from public.perfiles_estaciones pe
      join estz e on e.id = pe.estacion_id
      join zg g on g.id = e.zona_id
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
                   join zg gx on gx.id = x.z
                  where not (gx.canon = any (b.est))
                    and not exists (select 1 from zg g2 where g2.familia = gx.familia and g2.id = any (b.est))
                  order by x.z) as mantenidas,
           -- zonas viejas que se funden en las que ya tiene (3A -> 2B ...), una por llave
           array(select zf.id from zg zf
                  where zf.id = zf.canon
                    and zf.llave in (select g.fundida from zg g where g.id = any (b.antes) and g.fundida is not null)
                  order by zf.id) as fundidas,
           array(select distinct g.canon from zg g where g.id = any (b.antes) order by 1) as antes_canon
      from base b
),
fin as (
    select c.*,
           case when c.todas then c.antes
                when cardinality(c.est) > 0
                     then array(select distinct g.canon from zg g where g.id = any (c.est || c.mantenidas) order by 1)
                else array(select distinct g.canon from zg g where g.id = any (c.antes || c.fundidas) order by 1)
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
            when cardinality(f.est) > 0 and exists (select 1 from unnest(f.despues) d where not (d = any (f.antes_canon)))
                 then 'Zonas recalculadas desde sus estaciones; agrega zonas que no tenía'
            when cardinality(f.est) > 0 then 'Zonas recalculadas desde sus estaciones'
            when f.despues = f.antes then 'Sin estaciones: sin zonas fundidas que sumar'
            else 'Sin estaciones: se suman las zonas viejas que se funden en la suya' end as motivo,
       (not f.todas and (cardinality(f.est) = 0 or cardinality(f.mantenidas) > 0
                         or exists (select 1 from unnest(f.despues) d where not (d = any (f.antes_canon))))) as revisar,
       f.antes   as antes_ids,
       f.despues as despues_ids
  from fin f

  ) v
 order by cambia desc, revisar desc, rol, perfil;
