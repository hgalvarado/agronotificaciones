-- 223 · Zonas oficiales (solo para REPORTES de gerencia). Spec: docs/superpowers/specs/2026-12-12-zonas-viejas-y-oficiales-design.md
--
-- Las zonas viejas (las 7 de lotes, estaciones, turnos y registros) NO se tocan: la captura, los filtros operativos y los
-- permisos siguen con ellas. Cada zona vieja apunta a su zona OFICIAL (4) en `zonas.zona_oficial_id`; solo los reportes
-- agrupan por esa. Nulo = la zona es su propia oficial.
--
--   1 · Columna `zonas.zona_oficial_id` (FK a zonas) y función `fn_zona_oficial(zona_id)`.
--   2 · «Zona 2B/2C/3C» (con espacio, la forma vieja) pasan a «Zona-2B/2C/3C» (la forma de AGL) y quedan activas.
--   3 · Se llena `zona_oficial_id` donde está vacío, por el mapa: 1→1; 2A→2A; 2B→3A; 2C→2A; 3A→3A; 3B→3B; 3C→3B; (I+D)→(I+D).
--       Lo ya puesto no se pisa (AGL manda: al publicar catálogos, `zona_oficial` de AGL sobreescribe).
--   4 · `fn_agl_publicar_catalogos` lee `zona_oficial` / `zona_oficial_agl_id` de cada zona del paquete. Un AGL viejo que no
--       los manda deja el campo como está. Las zonas «Zona 2B/2C/3C» existentes se ADOPTAN por nombre (la 105 ya cruza por
--       `_fert_llave`: minúsculas sin espacios, guiones ni guion bajo), se renombran al nombre de AGL y se activan: sin duplicados.
--
-- Idempotente (la segunda corrida no cambia filas). Todo UPDATE con WHERE. Si se re-corre la 105 o la 151, re-correr la 223.
-- Reversa: alter table public.zonas drop column if exists zona_oficial_id;  (y re-correr 105+151 para quitar el parche de la función)

-- ---------------------------------------------------------------- 1 · columna y función
alter table public.zonas add column if not exists zona_oficial_id uuid references public.zonas(id);
comment on column public.zonas.zona_oficial_id is '223: zona oficial (solo reportes). Nulo = la zona es su propia oficial. AGL manda (campo «Zona oficial» de /ZN01).';
create index if not exists zonas_zona_oficial_idx on public.zonas (zona_oficial_id) where zona_oficial_id is not null;

create or replace function public.fn_zona_oficial(p_zona_id uuid)
returns uuid
language sql stable
set search_path = public, pg_temp
as $$
    select coalesce((select z.zona_oficial_id from public.zonas z where z.id = p_zona_id), p_zona_id)
$$;
comment on function public.fn_zona_oficial(uuid) is '223: id de la zona oficial de una zona (la propia si no tiene otra). Solo para agrupar reportes.';
revoke all on function public.fn_zona_oficial(uuid) from public, anon;
grant execute on function public.fn_zona_oficial(uuid) to authenticated;

/** Mapa zona -> zona oficial para AGRUPAR reportes (por id o por nombre de la zona vieja). Sin filtro de zonas (RLS): quien solo ve la 2B igual ve el grupo «Zona-3A».
    Solo ids y nombres de zonas (no sensibles); no da acceso a ningún dato de campo. */
drop function if exists public.fn_mapa_zona_oficial();   -- (cambió el resultado: se agregó zona_nombre; los permisos se dan abajo)
create function public.fn_mapa_zona_oficial()
returns table (zona_id uuid, oficial_id uuid, oficial_nombre text, zona_nombre text)
language sql stable security definer
set search_path = public, pg_temp
as $$
    select z.id, o.id, o.nombre, z.nombre
      from public.zonas z
      join public.zonas o on o.id = coalesce(z.zona_oficial_id, z.id)
$$;
comment on function public.fn_mapa_zona_oficial() is '223: zona -> oficial (id y nombre) de TODAS las zonas, sin filtro RLS. Solo para agrupar reportes.';
revoke all on function public.fn_mapa_zona_oficial() from public, anon;
grant execute on function public.fn_mapa_zona_oficial() to authenticated;

-- ---------------------------------------------------------------- 2 · «Zona 2B/2C/3C» -> «Zona-2B/2C/3C» (activas)
update public.zonas z
   set nombre = case public._fert_llave(z.nombre) when 'zona2b' then 'Zona-2B' when 'zona2c' then 'Zona-2C' else 'Zona-3C' end,
       activo = true
 where public._fert_llave(z.nombre) in ('zona2b', 'zona2c', 'zona3c')
   and (z.nombre <> case public._fert_llave(z.nombre) when 'zona2b' then 'Zona-2B' when 'zona2c' then 'Zona-2C' else 'Zona-3C' end
        or z.activo is not true)
   -- (si ya existe otra con el nombre nuevo, no se toca: el nombre es único)
   and not exists (select 1 from public.zonas o
                    where o.id <> z.id
                      and o.nombre = case public._fert_llave(z.nombre) when 'zona2b' then 'Zona-2B' when 'zona2c' then 'Zona-2C' else 'Zona-3C' end);

-- ---------------------------------------------------------------- 3 · llenar zona_oficial_id (solo donde está vacío)
with mapa(vieja, oficial) as (
    values ('zona2b', 'zona3a'), ('zona2c', 'zona2a'), ('zona3c', 'zona3b')
),
destino as (
    select z.id as zona_id, o.id as oficial_id
      from public.zonas z
      join mapa m on m.vieja = public._fert_llave(z.nombre)
      join lateral (select x.id from public.zonas x
                     where public._fert_llave(x.nombre) = m.oficial
                     order by x.activo desc, x.nombre limit 1) o on true
)
update public.zonas z
   set zona_oficial_id = d.oficial_id
  from destino d
 where z.id = d.zona_id
   and z.zona_oficial_id is null
   and d.oficial_id <> z.id;
-- (1, 2A, 3A, 3B e I+D son su propia oficial: se quedan en nulo)

-- ---------------------------------------------------------------- 4 · AGL publica zona_oficial (parche de fn_agl_publicar_catalogos)
-- Tres parches: «antes» y «después» del plan de zonas llevan `zona_oficial_agl_id` (un cambio SOLO de oficial aparece como
-- «actualizar», entra en la huella y habilita Publicar) y la escritura. Una oficial que no viene o no se encuentra NO borra la actual.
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
        raise exception '223: en % se esperaba 1 aparición de «%» y hay %', p_fn, p_viejo, v_n;
    end if;
    execute replace(v_def, p_viejo, p_nuevo);
end $$;

select pg_temp.parchar('public.fn_agl_publicar_catalogos(jsonb)',
    E'\'activo\', z.activo, \'agl_id\', z.agl_id)\n                    from public.zonas z where z.id = pl.local_id),',
    E'\'activo\', z.activo, \'agl_id\', z.agl_id,\n'
    || E'                                              \'zona_oficial_agl_id\', (select o.agl_id from public.zonas o where o.id = z.zona_oficial_id))   -- 223a: zona oficial\n'
    || E'                    from public.zonas z where z.id = pl.local_id),',
    '223a: zona oficial');

select pg_temp.parchar('public.fn_agl_publicar_catalogos(jsonb)',
    E'                       \'activo\', true, \'agl_id\', i.agl_id)\n      from _agl_in i\n     where pl.catalogo = \'zonas\'',
    E'                       \'activo\', true, \'agl_id\', i.agl_id,\n'
    || E'                       -- 223b: la oficial que viene de AGL; si no viene (AGL viejo o vacía) queda la actual; la propia = nulo\n'
    || E'                       \'zona_oficial_agl_id\', case\n'
    || E'                           when nullif(btrim(i.datos->>\'zona_oficial_agl_id\'), \'\') is null\n'
    || E'                               then (select o.agl_id from public.zonas z2 join public.zonas o on o.id = z2.zona_oficial_id where z2.id = pl.local_id)\n'
    || E'                           when btrim(i.datos->>\'zona_oficial_agl_id\') = i.agl_id then null\n'
    || E'                           else btrim(i.datos->>\'zona_oficial_agl_id\') end)\n'
    || E'      from _agl_in i\n     where pl.catalogo = \'zonas\'',
    '223b: la oficial que viene');

select pg_temp.parchar('public.fn_agl_publicar_catalogos(jsonb)',
    E'             where pl.catalogo = \'zonas\' and pl.accion = \'actualizar\' and z.id = pl.local_id;\n',
    E'             where pl.catalogo = \'zonas\' and pl.accion = \'actualizar\' and z.id = pl.local_id;\n'
    || E'            -- 223c: zona oficial (solo reportes). Solo si AGL manda el id de la oficial Y esa zona existe: si no viene o no se\n'
    || E'            -- encuentra, la actual NO se borra. La que es su propia oficial queda en nulo.\n'
    || E'            update public.zonas z\n'
    || E'               set zona_oficial_id = case when o.id = z.id then null else o.id end\n'
    || E'              from _agl_in i\n'
    || E'              join public.zonas o on o.agl_id = btrim(i.datos->>\'zona_oficial_agl_id\')\n'
    || E'             where i.catalogo = \'zonas\' and nullif(btrim(i.datos->>\'zona_oficial_agl_id\'), \'\') is not null\n'
    || E'               and z.agl_id = i.agl_id\n'
    || E'               and z.zona_oficial_id is distinct from (case when o.id = z.id then null else o.id end);\n',
    '223c: zona oficial (solo reportes)');
