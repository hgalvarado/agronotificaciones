-- 224 · Permisos por zona recalculados desde las estaciones de cada usuario (zonas viejas)
--
-- Decisión del usuario (2026-12-12): los permisos por zona NO pasan a la zona oficial; se recalculan con las estaciones de cada
-- persona (perfiles_estaciones -> estaciones_riego.zona_id, que tras AGL ya es la zona VIEJA: Rubio/Zamora=2B, Espino Laguna/Mendez=2C,
-- Sierra/Estacion-C=3C).
--
-- Reglas (por persona CON filas en perfiles_zonas; sin filas = ve todo y NO se toca; «Todas las zonas» = no se toca):
--   A) Con estaciones: zonas nuevas = zonas de sus estaciones. Una zona anterior se QUITA solo si no es de sus estaciones y alguna
--      estación suya es de la misma familia (3A~2B, 2A~2C, 3B~3C); si nada la explica se CONSERVA y queda «revisar».
--   B) Sin estaciones: se conservan sus zonas y se SUMAN las viejas que se funden en las suyas (3A+2B, 2A+2C, 3B+3C).
--   «revisar» = sin estaciones, o conserva una zona sin explicación, o la regla AGREGA una zona que nunca tuvo (amplía lo que ve).
--   Nadie con filas queda con 0 filas. Zonas con la misma llave de nombre («Zona 2B» y «Zona-2B», si la 223 no pudo renombrar porque el
--   nombre ya existía) cuentan como UNA: se usa la activa y, si empatan, la de nombre más corto en orden (columna canon); nunca se agregan dos.
--   Las zonas se emparejan por llave de nombre (_fert_llave) y las filas por id.
--   Labores: lab_catalogo.zonas (texto): si una labor aplica a 3A/2A/3B se le SUMA 2B/2C/3C (solo suma). Se hace al aplicar y, de ahí en
--   adelante, fn_lab_publicar_catalogo (parche 224x) lo suma en cada publicación de AGL (si no, AGL lo pisaría).
--
-- Qué hace esta migración (idempotente):
--   1) respaldo.perfiles_zonas_20261212: copia previa, una sola vez.
--   2) respaldo.v_permisos_zona_diff: antes/después/motivo/revisar (solo lectura, en vivo).
--   3) respaldo.fn_aplicar_permisos_zona_20261212(): cada corrida toma SU snapshot (run_id) de las filas que va a cambiar y de las
--      labores, antes de tocar nada, y deja una fila en respaldo.permisos_zona_corridas.
--   4) respaldo.fn_restaurar_permisos_zona(run_id): vuelve a ese snapshot.
--   5) Ejecuta (3) SOLO si las 6 estaciones (Rubio, Zamora, Espino Laguna, Espino Mendez, Sierra, Estacion-C; por nombre normalizado)
--      ya están en su zona vieja (2B, 2B, 2C, 2C, 3C, 3C) y no hay una corrida restaurada. A medias o sin mover = no cambia nada y avisa.
-- ORDEN en producción: 223 -> aplicar zonas viejas en AGL -> publicar catálogos de AGL -> 225 -> 224 (x2; revisar la vista).
-- REVISIÓN previa (sin aplicar, sirve en producción): scripts/permisos-zona-224-diff.sql (se genera con scripts/generar-permisos-zona-224-diff.mjs).
-- REVERSA:
--   select run_id, hecho_en, origen, usuarios_cambiados, labores_cambiadas, restaurada_en from respaldo.permisos_zona_corridas
--     where (usuarios_cambiados > 0 or labores_cambiadas > 0) and restaurada_en is null order by hecho_en desc;
--   select * from respaldo.fn_restaurar_permisos_zona('<run_id>');   -- devuelve las filas de ESA corrida a su estado anterior (y sus labores)
--   (Las corridas sin cambios no se registran. Una corrida ya restaurada no se puede restaurar otra vez. Si la zona de una persona del snapshot ya no existe
--   y no quedaría ninguna fila, esa persona se deja como está y se avisa: nadie queda con 0 zonas.)
--   Tras restaurar, esta migración ya no auto-aplica (hay una corrida restaurada); aplicar de nuevo es decisión manual con la función.
--   Lo escrito a mano en esas personas después de la corrida se pisa. Las labores se vuelven a ampliar en la próxima publicación de AGL (parche 224x).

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

insert into respaldo.perfiles_zonas_20261212 (perfil_id, zona_id, created_at)
select pz.perfil_id, pz.zona_id, pz.created_at
  from public.perfiles_zonas pz
 where not exists (select 1 from respaldo.perfiles_zonas_20261212 b where b.perfil_id is not null)
on conflict do nothing;

create table if not exists respaldo.permisos_zona_corridas (
    run_id             uuid primary key,
    hecho_en           timestamptz not null default now(),
    origen             text,
    usuarios_cambiados integer not null default 0,
    zonas_quitadas     integer not null default 0,
    zonas_agregadas    integer not null default 0,
    labores_cambiadas  integer not null default 0,
    restaurada_en      timestamptz
);
create table if not exists respaldo.permisos_zona_snapshot (
    run_id    uuid not null,
    perfil_id uuid not null,
    zona_id   uuid not null,
    primary key (run_id, perfil_id, zona_id)
);
create table if not exists respaldo.lab_zonas_snapshot (
    run_id      uuid not null,
    id          text not null,
    zonas_antes text[] not null,
    primary key (run_id, id)
);
alter table respaldo.permisos_zona_corridas enable row level security;
alter table respaldo.permisos_zona_snapshot enable row level security;
alter table respaldo.lab_zonas_snapshot enable row level security;

-- ---------------------------------------------------------------- 2 · diff (solo lectura, en vivo)
create or replace view respaldo.v_permisos_zona_diff as
-- DIFF-BEGIN (scripts/generar-permisos-zona-224-diff.mjs copia desde aquí hasta DIFF-END)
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
    select e.id, e.zona_id from public.estaciones_riego e   -- ESTZ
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
-- DIFF-END
;

comment on view respaldo.v_permisos_zona_diff is '224: antes/después de perfiles_zonas si se recalcula desde las estaciones (solo lectura, en vivo). revisar = sin estaciones, conserva zona sin explicación o agrega zonas que no tenía.';
revoke all on respaldo.v_permisos_zona_diff from public, anon, authenticated;

-- ---------------------------------------------------------------- 3 · labores: la oficial también cubre las viejas que se funden en ella
create or replace function public._lab_zonas_fundidas(p text[])
returns text[] language sql immutable set search_path = public, pg_temp as $$
    select coalesce(p, '{}'::text[])
        || array(select m.nombre
                   from (values ('zona3a', 'Zona-2B', 'zona2b'), ('zona2a', 'Zona-2C', 'zona2c'), ('zona3b', 'Zona-3C', 'zona3c')) m(oficial, nombre, fundida)
                  where exists (select 1 from unnest(p) z where public._lab_k(z) = m.oficial)
                    and not exists (select 1 from unnest(p) z where public._lab_k(z) = m.fundida)
                  order by m.nombre)
$$;
revoke execute on function public._lab_zonas_fundidas(text[]) from public, anon, authenticated;

-- 224x: AGL republica el catálogo de labores y su upsert pisa `zonas`; que SIEMPRE conserve (sume) las zonas viejas fundidas.
create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n   integer := (length(v_def) - length(replace(v_def, p_viejo, ''))) / length(p_viejo);
begin
    if position(p_marca in v_def) > 0 then
        return;   -- ya parchada
    end if;
    if v_n <> 1 then
        raise exception '224: en % se esperaba 1 aparición de «%» y hay %', p_fn, p_viejo, v_n;
    end if;
    execute replace(v_def, p_viejo, p_nuevo);
end $$;

select pg_temp.parchar('public.fn_lab_publicar_catalogo(jsonb)',
    E'coalesce(array(select btrim(t) from jsonb_array_elements_text(case when jsonb_typeof(x -> \'zonas\') = \'array\' then x -> \'zonas\' else \'[]\' end) t where btrim(t) <> \'\'), \'{}\'),',
    E'public._lab_zonas_fundidas(coalesce(array(select btrim(t) from jsonb_array_elements_text(case when jsonb_typeof(x -> \'zonas\') = \'array\' then x -> \'zonas\' else \'[]\' end) t where btrim(t) <> \'\'), \'{}\')), /* 224x-a: suma las zonas viejas fundidas */',
    '224x-a:');

select pg_temp.parchar('public.fn_lab_publicar_catalogo(jsonb)',
    E'zonas = excluded.zonas,',
    E'zonas = public._lab_zonas_fundidas(excluded.zonas), /* 224x-b: suma las zonas viejas fundidas */',
    '224x-b:');

-- ---------------------------------------------------------------- 4 · aplicar (con su propio snapshot) y restaurar
create or replace function respaldo.fn_aplicar_permisos_zona_20261212(p_origen text default 'manual')
returns table (o_run_id uuid, o_usuarios integer, o_quitadas integer, o_agregadas integer, o_labores integer)
language plpgsql set search_path = public, pg_temp as $$
declare
    v_run uuid := gen_random_uuid();
    v_u integer; v_q integer; v_a integer; v_l integer;
begin
    -- snapshot ANTES de tocar nada: las filas de las personas que cambian y las labores que cambian
    insert into respaldo.permisos_zona_snapshot (run_id, perfil_id, zona_id)
    select v_run, pz.perfil_id, pz.zona_id
      from public.perfiles_zonas pz
     where pz.perfil_id in (select d.perfil_id from respaldo.v_permisos_zona_diff d where d.antes_ids <> d.despues_ids);
    insert into respaldo.lab_zonas_snapshot (run_id, id, zonas_antes)
    select v_run, c.id, c.zonas from public.lab_catalogo c
     where coalesce(cardinality(c.zonas), 0) > 0 and public._lab_zonas_fundidas(c.zonas) <> c.zonas;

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
    select (select count(*) from d), (select count(*) from del), (select count(*) from ins) into v_u, v_q, v_a;

    update public.lab_catalogo c
       set zonas = public._lab_zonas_fundidas(c.zonas), actualizado_at = now()
     where coalesce(cardinality(c.zonas), 0) > 0 and public._lab_zonas_fundidas(c.zonas) <> c.zonas;
    get diagnostics v_l = row_count;

    if v_u = 0 and v_l = 0 then
        return query select null::uuid, 0, 0, 0, 0;   -- nada cambió: no se registra corrida (el snapshot quedó vacío)
        return;
    end if;
    insert into respaldo.permisos_zona_corridas (run_id, origen, usuarios_cambiados, zonas_quitadas, zonas_agregadas, labores_cambiadas)
    values (v_run, p_origen, v_u, v_q, v_a, v_l);
    return query select v_run, v_u, v_q, v_a, v_l;
end $$;
revoke all on function respaldo.fn_aplicar_permisos_zona_20261212(text) from public, anon, authenticated;

create or replace function respaldo.fn_restaurar_permisos_zona(p_run_id uuid)
returns table (o_usuarios integer, o_labores integer)
language plpgsql set search_path = public, pg_temp as $$
declare v_u integer; v_l integer; v_omit integer;
begin
    if not exists (select 1 from respaldo.permisos_zona_corridas c where c.run_id = p_run_id) then
        raise exception '224: no existe la corrida %', p_run_id;
    end if;
    if exists (select 1 from respaldo.permisos_zona_corridas c where c.run_id = p_run_id and c.restaurada_en is not null) then
        raise exception '224: la corrida % ya fue restaurada', p_run_id;
    end if;
    -- solo zonas y personas que aún existen; quien quedaría con 0 filas NO se toca
    select count(distinct sn.perfil_id) - (select count(distinct sn2.perfil_id) from respaldo.permisos_zona_snapshot sn2
             join public.zonas z2 on z2.id = sn2.zona_id join public.perfiles p2 on p2.id = sn2.perfil_id where sn2.run_id = p_run_id)
      into v_omit from respaldo.permisos_zona_snapshot sn where sn.run_id = p_run_id;
    if v_omit > 0 then
        raise notice '224: % persona(s) del snapshot no se restauran (sus zonas o su perfil ya no existen); se dejan como están', v_omit;
    end if;
    with s as (select sn.perfil_id, array_agg(sn.zona_id) as zs from respaldo.permisos_zona_snapshot sn
                 join public.zonas z on z.id = sn.zona_id join public.perfiles pf on pf.id = sn.perfil_id
                where sn.run_id = p_run_id group by sn.perfil_id),
    del as (
        delete from public.perfiles_zonas pz
         using s
         where pz.perfil_id = s.perfil_id and not (pz.zona_id = any (s.zs))
        returning 1
    ),
    ins as (
        insert into public.perfiles_zonas (perfil_id, zona_id)
        select s.perfil_id, z from s cross join lateral unnest(s.zs) z
         where exists (select 1 from public.perfiles pf where pf.id = s.perfil_id)
           and exists (select 1 from public.zonas zz where zz.id = z)
        on conflict do nothing
        returning 1
    )
    select (select count(*) from s) into v_u;

    update public.lab_catalogo c
       set zonas = s.zonas_antes, actualizado_at = now()
      from respaldo.lab_zonas_snapshot s
     where s.run_id = p_run_id and s.id = c.id and c.zonas <> s.zonas_antes;
    get diagnostics v_l = row_count;

    update respaldo.permisos_zona_corridas set restaurada_en = now() where run_id = p_run_id;
    return query select v_u, v_l;
end $$;
revoke all on function respaldo.fn_restaurar_permisos_zona(uuid) from public, anon, authenticated;

-- ¿Cuántas de las 6 estaciones ya están en su zona vieja? (por nombre normalizado)
create or replace function respaldo.fn_estaciones_en_zona_vieja_20261212()
returns integer language sql stable set search_path = public, pg_temp as $$
    select count(distinct m.est)::integer
      from (values ('rubio', 'zona2b'), ('zamora', 'zona2b'), ('espinolaguna', 'zona2c'),
                   ('espinomendez', 'zona2c'), ('sierra', 'zona3c'), ('estacionc', 'zona3c')) m(est, zona)
      join public.estaciones_riego e on public._fert_llave(e.nombre) = m.est
      join public.zonas z on z.id = e.zona_id and public._fert_llave(z.nombre) = m.zona
$$;
revoke all on function respaldo.fn_estaciones_en_zona_vieja_20261212() from public, anon, authenticated;

-- ---------------------------------------------------------------- 5 · ejecutar solo con el estado COMPLETO
do $$
declare
    v_n integer := respaldo.fn_estaciones_en_zona_vieja_20261212();
    r record;
begin
    if exists (select 1 from respaldo.permisos_zona_corridas where restaurada_en is not null) then
        raise notice '224: hay una corrida restaurada; no se aplica solo (usa respaldo.fn_aplicar_permisos_zona_20261212 a mano si se quiere)';
    elsif v_n = 6 then
        select * into r from respaldo.fn_aplicar_permisos_zona_20261212('migracion 224');
        raise notice '224: aplicado (corrida %, personas %, zonas quitadas %, agregadas %, labores %)', r.o_run_id, r.o_usuarios, r.o_quitadas, r.o_agregadas, r.o_labores;
    else
        raise notice '224: solo % de las 6 estaciones están en su zona vieja (2B/2B/2C/2C/3C/3C): permisos sin cambio; correr de nuevo después de AGL', v_n;
    end if;
end $$;
