-- Revisión (SOLO LECTURA) de lo que hará sql/224: antes/después de las zonas de cada persona. No crea nada; sirve también en producción:
--   PGOPTIONS='-c default_transaction_read_only=on' PGCLIENTENCODING=UTF8 psql "$URL" -A -F' | ' -v sim=0 -f scripts/permisos-zona-224-diff.sql
-- sim=0: con las estaciones como están hoy.  sim=1: SIMULA que Rubio, Zamora (2B), Espino Laguna, Espino Mendez (2C), Sierra y Estacion-C (3C)
-- ya están en su zona vieja (lo que dejará AGL), para ver qué cambiaría. Misma lógica que respaldo.v_permisos_zona_diff (sql/224).
with zg as (
    select z.id, z.nombre, k.llave,
           case k.llave when 'zona3a' then 'f3a' when 'zona2b' then 'f3a' when 'zona2a' then 'f2a' when 'zona2c' then 'f2a'
                        when 'zona3b' then 'f3b' when 'zona3c' then 'f3b' else coalesce(k.llave, z.id::text) end as familia,
           case k.llave when 'zona3a' then 'zona2b' when 'zona2a' then 'zona2c' when 'zona3b' then 'zona3c' end as fundida
      from public.zonas z cross join lateral (select public._fert_llave(z.nombre) as llave) k
),
estz as (                                     -- zona de cada estación (real o simulada)
    select e.id, case when :sim = 1 and sv.llave is not null then (select g.id from zg g where g.llave = sv.llave order by g.nombre limit 1)
                      else e.zona_id end as zona_id
      from public.estaciones_riego e
      left join (values ('rubio','zona2b'),('zamora','zona2b'),('espinolaguna','zona2c'),('espinomendez','zona2c'),('sierra','zona3c'),('estacionc','zona3c'))
                sv(est, llave) on sv.est = public._fert_llave(e.nombre)
),
ant as (select perfil_id, array_agg(zona_id order by zona_id) as antes from public.perfiles_zonas group by perfil_id),
est as (
    select pe.perfil_id, array_agg(distinct e.zona_id order by e.zona_id) as est
      from public.perfiles_estaciones pe join estz e on e.id = pe.estacion_id where e.zona_id is not null group by pe.perfil_id
),
base as (
    select a.perfil_id, a.antes, coalesce(s.est, '{}'::uuid[]) as est, coalesce(pf.todas_las_zonas, false) as todas, pf.nombre, pf.rol_id
      from ant a left join est s on s.perfil_id = a.perfil_id left join public.perfiles pf on pf.id = a.perfil_id
),
calc as (
    select b.*,
           array(select x.z from unnest(b.antes) x(z)
                  where not (x.z = any (b.est))
                    and not exists (select 1 from zg g1 join zg g2 on g2.familia = g1.familia where g1.id = x.z and g2.id = any (b.est))
                  order by x.z) as mantenidas,
           array(select zf.id from zg zf where zf.llave in (select g.fundida from zg g where g.id = any (b.antes) and g.fundida is not null) order by zf.id) as fundidas
      from base b
),
fin as (
    select c.*,
           case when c.todas then c.antes
                when cardinality(c.est) > 0 then array(select distinct u from unnest(c.est || c.mantenidas) u order by u)
                else array(select distinct u from unnest(c.antes || c.fundidas) u order by u) end as despues
      from calc c
)
select left(f.perfil_id::text, 8) as perfil,
       (select r.nombre from public.roles r where r.id = f.rol_id) as rol,
       cardinality(f.est) as zonas_de_estaciones,
       array_to_string(array(select g.nombre from zg g where g.id = any (f.antes) order by g.nombre), ', ') as zonas_antes,
       array_to_string(array(select g.nombre from zg g where g.id = any (f.despues) order by g.nombre), ', ') as zonas_despues,
       case when f.todas then 'Todas las zonas: sin cambio'
            when cardinality(f.est) > 0 and cardinality(f.mantenidas) > 0 then 'Zonas de sus estaciones; conserva una zona sin estación propia'
            when cardinality(f.est) > 0 and f.despues = f.antes then 'Sin cambio: ya coincide con sus estaciones'
            when cardinality(f.est) > 0 then 'Zonas recalculadas desde sus estaciones'
            when f.despues = f.antes then 'Sin estaciones: sin zonas fundidas que sumar'
            else 'Sin estaciones: se suman las zonas viejas que se funden en la suya' end as motivo,
       case when f.todas then '' when cardinality(f.est) = 0 or cardinality(f.mantenidas) > 0 then 'REVISAR' else '' end as revisar,
       case when f.antes <> f.despues then 'CAMBIA' else '' end as cambia
  from fin f
 order by cambia desc, revisar desc, rol, perfil;
