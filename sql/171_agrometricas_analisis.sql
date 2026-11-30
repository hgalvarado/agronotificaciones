-- =====================================================================
-- 171 · AGROMÉTRICAS · ANÁLISIS DE EXTRACTOR Y SAVIA (pedido 2026-11-30)
--
-- Reemplaza «RegistroAnalisis» de AppSheet. Diseño: docs/superpowers/specs/2026-11-30-agrometricas-analisis-extractor-savia-design.md
--
--   1. Pantalla `agrometricas_analisis` (fuera del menú: entra por la ficha de Campo) con acciones ver (Seguimiento),
--      registrar (Muestras), ver_resultados (Resultados e informe; acción nueva que «abre sola») y configurar.
--      Ningún rol la recibe: la reparte el usuario en Permisos. Administrador por fn_es_admin().
--   2. Configuración (la manda AGL; también se edita en campo con bitácora, patrón de la 162):
--      agm_analisis_tipos, agm_analisis_elementos, agm_analisis_ddt_plan (variedad '*' = todas),
--      agm_analisis_rangos (tipo × elemento × tramo de DDT; si dos tramos se tocan, manda el de ddt_desde mayor),
--      agm_analisis_config_cambios (quién, cuándo, antes, después).
--   3. Muestras: agm_analisis (id uuid del cliente). Rangos NO se guardan en la muestra.
--   4. turno_lotes gana `variedad` y `orden` (AGL los publica con fn_agm_publicar_turno_lotes; se parcha
--      _agm_poner_lotes por texto). La «primera variedad» del turno = orden asc (nulos al final), lote.
--   5. Lectura por zona: _agm_an_zonas(accion) = zonas de la persona para esa acción (null = todas), con las reglas de
--      la 156/158 (global → todo; zonal → sus zonas o «Todas las zonas»; propietario → zonas de sus estaciones reales).
--      Se calcula UNA vez por llamada (sin función por fila en los listados). Tablas sin acceso directo (solo funciones).
--   6. AGL: exportar con huella sha256, confirmar, purgar (turno terminado + confirmado, o tumba confirmada),
--      cargar histórico de AppSheet. fn_agm_purgar_bajadas (125) queda envuelta y purga también los análisis.
--
-- Requiere 109, 122, 125 (turno_lotes, _agm_exigir_agl, agm_bajada_config, _agm_uuid_appsheet), 156/158 y 159 (abre_sola).
-- Idempotente. Todo UPDATE/DELETE con WHERE.
-- RE-CORRIDAS: si se vuelve a correr la 125 (redefine _agm_poner_lotes y fn_agm_purgar_bajadas) → CORRER LA 171 OTRA VEZ.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

do $$
begin
    if to_regclass('public.turno_lotes') is null
       or to_regprocedure('public._agm_poner_lotes(uuid,jsonb,boolean)') is null
       or to_regprocedure('public._agm_exigir_agl(text)') is null
       or to_regprocedure('public._agm_uuid_appsheet(text)') is null
       or to_regprocedure('public.fn_agm_purgar_bajadas(jsonb)') is null
       or to_regclass('public.agm_bajada_config') is null then
        raise exception '171: faltan migraciones anteriores (109, 122, 125).';
    end if;
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'acciones' and column_name = 'abre_sola') then
        raise exception '171: falta correr antes la 159.';
    end if;
end $$;

-- ---------------------------------------------------------------- 1 · acción y pantalla
insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel) values
    ('ver_resultados', 'Ver resultados',
     'AgroMétricas · Análisis: ver los resultados de extractor y savia, las gráficas y el informe gerencial (solo sus zonas o todas).',
     134, false, 1)
on conflict (codigo) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, escribe = false;
update public.acciones set abre_sola = true where codigo = 'ver_resultados' and not abre_sola;

insert into public.pantallas (codigo, nombre, descripcion, ruta, orden, acciones, modulo, en_menu, etiquetas_alcance) values
    ('agrometricas_analisis', 'AgroMétricas · Análisis de extractor y savia',
     'Análisis de laboratorio (Ca, K, Na, NO3, pH, CE, P) por turno: seguimiento semanal, muestras, resultados con informe y configuración de referencias. Alcance «zonal» = los turnos de sus zonas.',
     '/agrometricas/analisis', 132, array['ver','registrar','ver_resultados','configurar'], 'AgroMétricas', false,
     '{"global": "Todas las zonas", "zonal": "Sus zonas", "propietario": "Zonas de sus estaciones"}'::jsonb)
on conflict (codigo) do update
set nombre = excluded.nombre, descripcion = excluded.descripcion, ruta = excluded.ruta,
    modulo = coalesce(public.pantallas.modulo, excluded.modulo),
    etiquetas_alcance = coalesce(public.pantallas.etiquetas_alcance, excluded.etiquetas_alcance);
update public.pantallas
   set acciones = acciones || (select array_agg(a) from unnest(array['ver','registrar','ver_resultados','configurar']) a
                                where not (a = any(public.pantallas.acciones)))
 where codigo = 'agrometricas_analisis'
   and not (array['ver','registrar','ver_resultados','configurar'] <@ acciones);
-- Sin concesiones: el usuario la reparte en Permisos.

-- ---------------------------------------------------------------- 2 · tablas
create table if not exists public.agm_analisis_tipos (
    codigo         text primary key,
    nombre         text not null,
    activo         boolean not null default true,
    orden          integer not null default 0,
    actualizado_en timestamptz not null default now()
);

create table if not exists public.agm_analisis_elementos (
    codigo  text primary key,
    nombre  text not null,
    unidad  text,
    orden   integer not null default 0,
    columna text not null check (columna in ('ca','k','na','no3','ph','ce','p'))
);

create table if not exists public.agm_analisis_ddt_plan (
    variedad text not null,           -- '*' = todas las variedades sin plan propio
    ddt      integer not null check (ddt between 0 and 200),
    primary key (variedad, ddt)
);

create table if not exists public.agm_analisis_rangos (
    id        bigint generated always as identity primary key,
    tipo      text not null references public.agm_analisis_tipos(codigo) on update cascade on delete cascade,
    elemento  text not null references public.agm_analisis_elementos(codigo) on update cascade on delete cascade,
    ddt_desde integer not null,
    ddt_hasta integer not null,
    minimo    numeric(12,3),
    maximo    numeric(12,3),
    check (ddt_hasta >= ddt_desde),
    check (minimo is not null or maximo is not null),
    check (minimo is null or maximo is null or maximo >= minimo)
);
create index if not exists idx_agm_an_rangos on public.agm_analisis_rangos (tipo, elemento, ddt_desde);

create table if not exists public.agm_analisis_config_cambios (
    id           uuid primary key default gen_random_uuid(),
    objeto       text not null check (objeto in ('tipo','ddt_plan','rangos')),
    clave        text not null,      -- tipo: código; ddt_plan: variedad; rangos: 'TIPO|ELEMENTO'
    antes        jsonb,
    despues      jsonb,
    cambiado_por uuid,
    cambiado_en  timestamptz not null default now()
);
create index if not exists idx_agm_an_cambios_en on public.agm_analisis_config_cambios (cambiado_en);

create table if not exists public.agm_analisis (
    id               uuid primary key,                  -- lo genera la pantalla (reenvío idempotente)
    tipo             text not null references public.agm_analisis_tipos(codigo) on update cascade,
    turno_ciclo_id   uuid not null references public.turnos_ciclo(id),
    fecha            date not null,                     -- fecha de la muestra (UTC-6)
    ddt              integer,                           -- fecha − siembra (lo calcula la base)
    ca               numeric(12,3),
    k                numeric(12,3),
    na               numeric(12,3),
    no3              numeric(12,3),
    ph               numeric(12,3),
    ce               numeric(12,3),
    p                numeric(12,3),
    observacion      text,                              -- markdown sencillo (negrita, cursiva, títulos, listas)
    origen           text not null default 'CAMPO' check (origen in ('CAMPO','APPSHEET')),
    id_appsheet      text,
    usuario_appsheet text,
    creado_por       uuid,
    creado_en        timestamptz not null default now(),
    editado_por      uuid,
    editado_en       timestamptz,
    eliminado_por    uuid,
    eliminado_en     timestamptz,
    eliminado_motivo text,
    bajado_a_agl_en  timestamptz,
    huella           text
);
create index if not exists idx_agm_analisis_turno_fecha on public.agm_analisis (turno_ciclo_id, fecha);
create index if not exists idx_agm_analisis_fecha on public.agm_analisis (fecha);
create unique index if not exists agm_analisis_id_appsheet_uq on public.agm_analisis (id_appsheet) where id_appsheet is not null;

-- Solo por funciones (security definer): RLS encendida y sin acceso directo.
alter table public.agm_analisis_tipos          enable row level security;
alter table public.agm_analisis_elementos      enable row level security;
alter table public.agm_analisis_ddt_plan       enable row level security;
alter table public.agm_analisis_rangos         enable row level security;
alter table public.agm_analisis_config_cambios enable row level security;
alter table public.agm_analisis                enable row level security;
revoke all on public.agm_analisis_tipos, public.agm_analisis_elementos, public.agm_analisis_ddt_plan,
              public.agm_analisis_rangos, public.agm_analisis_config_cambios, public.agm_analisis
    from anon, authenticated;

-- ---------------------------------------------------------------- 3 · semillas
insert into public.agm_analisis_tipos (codigo, nombre, orden) values ('EXTRACTOR', 'Extractor', 1), ('SAVIA', 'Savia', 2)
on conflict (codigo) do nothing;

insert into public.agm_analisis_elementos (codigo, nombre, unidad, orden, columna) values
    ('CA', 'Ca', 'ppm', 1, 'ca'), ('K', 'K', 'ppm', 2, 'k'), ('NA', 'Na', 'ppm', 3, 'na'), ('NO3', 'NO3', 'ppm', 4, 'no3'),
    ('PH', 'pH', null, 5, 'ph'), ('CE', 'CE', 'mS/cm', 6, 'ce'), ('P', 'P', 'ppm', 7, 'p')
on conflict (codigo) do nothing;

insert into public.agm_analisis_ddt_plan (variedad, ddt)
select '*', d from unnest(array[24, 29, 35, 41, 45, 49, 55]) d
 where not exists (select 1 from public.agm_analisis_ddt_plan)
on conflict do nothing;

insert into public.agm_analisis_rangos (tipo, elemento, ddt_desde, ddt_hasta, minimo, maximo)
select 'SAVIA', v.el, 0, 61, v.mi, v.ma
  from (values ('CA', 300.0, 1000.0), ('K', 1500.0, 5000.0), ('NO3', 3000.0, 5000.0), ('NA', 100.0, 800.0),
               ('PH', 6.5, 7.0), ('CE', 4.0, 6.0), ('P', 30.0, 80.0)) v(el, mi, ma)
 where not exists (select 1 from public.agm_analisis_rangos);

-- ---------------------------------------------------------------- 4 · turno_lotes con variedad y orden
alter table public.turno_lotes add column if not exists variedad text;
alter table public.turno_lotes add column if not exists orden integer;

create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
    v_nuevo text := replace(p_nuevo, E'\r\n', E'\n');
    v_def   text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n     integer;
begin
    if position(p_marca in v_def) > 0 then
        return;
    end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '171: en % se esperaba 1 aparición de «%» y hay %', p_fn, left(v_viejo, 80), v_n;
    end if;
    execute replace(v_def, v_viejo, v_nuevo);
end $$;

-- _agm_poner_lotes (125): guarda también variedad y orden (orden = el dado o la posición en la lista).
select pg_temp.parchar('public._agm_poner_lotes(uuid,jsonb,boolean)',
$p$    insert into public.turno_lotes (turno_ciclo_id, lote, nombre, area_mz)
    select p_tc, q.l, max(q.nm), max(q.ar)
      from (select btrim(x ->> 'lote') as l, nullif(btrim(x ->> 'nombre'), '') as nm, public._agm_num(x, 'area_mz') as ar
              from jsonb_array_elements(p_lotes) x where jsonb_typeof(x) = 'object') q
     where q.l is not null and q.l <> ''
     group by q.l
    on conflict (turno_ciclo_id, lote) do update set nombre = excluded.nombre, area_mz = excluded.area_mz;$p$,
$p$    insert into public.turno_lotes (turno_ciclo_id, lote, nombre, area_mz, variedad, orden)   -- 171:variedad
    select p_tc, q.l, max(q.nm), max(q.ar), max(q.va), min(q.ord)
      from (select btrim(x ->> 'lote') as l, nullif(btrim(x ->> 'nombre'), '') as nm, public._agm_num(x, 'area_mz') as ar,
                   nullif(btrim(x ->> 'variedad'), '') as va,
                   coalesce(case when (x ->> 'orden') ~ '^-?[0-9]+$' then (x ->> 'orden')::integer end, n::integer) as ord
              from jsonb_array_elements(p_lotes) with ordinality as e(x, n) where jsonb_typeof(x) = 'object') q
     where q.l is not null and q.l <> ''
     group by q.l
    on conflict (turno_ciclo_id, lote) do update set nombre = excluded.nombre, area_mz = excluded.area_mz,
        variedad = excluded.variedad, orden = excluded.orden;$p$,
'171:variedad');
revoke execute on function public._agm_poner_lotes(uuid, jsonb, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------- 5 · permisos por zona
/**
 * Zonas donde la persona puede hacer ESTA acción del módulo de análisis. null = todas (administrador, alcance global o
 * «Todas las zonas»); '{}' = ninguna. Mismas reglas que la 156/158 (zonal estricto; propietario = zonas de sus
 * estaciones reales, sin las de prueba). Se llama UNA vez por consulta.
 */
create or replace function public._agm_an_zonas(p_accion text)
returns uuid[] language sql stable security definer set search_path = public, pg_temp as $$
    select case
        when public.fn_es_admin() then null::uuid[]
        when not public.fn_tiene_permiso('agrometricas_analisis', p_accion) then '{}'::uuid[]
        else case public.fn_mi_alcance('agrometricas_analisis', p_accion)
            when 'global' then null::uuid[]
            when 'zonal' then case
                when exists (select 1 from public.perfiles p where p.id = (select auth.uid()) and p.todas_las_zonas) then null::uuid[]
                else array(select pz.zona_id from public.perfiles_zonas pz where pz.perfil_id = (select auth.uid())) end
            else array(select distinct e.zona_id from public.perfiles_estaciones pe
                         join public.estaciones_riego e on e.id = pe.estacion_id
                        where pe.perfil_id = (select auth.uid()) and e.prueba_de is null and e.zona_id is not null)
        end
    end
$$;
revoke execute on function public._agm_an_zonas(text) from public, anon, authenticated;

/** Unión de dos conjuntos de zonas (null = todas). */
create or replace function public._agm_an_union(a uuid[], b uuid[])
returns uuid[] language sql immutable set search_path = public, pg_temp as $$
    select case when a is null or b is null then null::uuid[] else a || b end
$$;
revoke execute on function public._agm_an_union(uuid[], uuid[]) from public, anon, authenticated;

/** ¿Puede ESTA acción en ESTA zona? (para una sola fila: guardar, editar, eliminar). */
create or replace function public.fn_agm_an_puede_zona(p_zona uuid, p_accion text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select zs is null or (p_zona is not null and p_zona = any (zs)) from (select public._agm_an_zonas(p_accion) as zs) x
$$;
revoke execute on function public.fn_agm_an_puede_zona(uuid, text) from public, anon, authenticated;

create or replace function public._agm_an_exigir_sesion()
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.' using errcode = '42501';
    end if;
end $$;
revoke execute on function public._agm_an_exigir_sesion() from public, anon, authenticated;

/** Valor numérico de un elemento: número, texto con coma o punto, o vacío (= no se midió). Otra cosa se rechaza. */
create or replace function public._agm_an_valor(p jsonb, k text)
returns numeric language plpgsql immutable set search_path = public, pg_temp as $$
declare
    v_crudo text := nullif(btrim(coalesce(p ->> k, '')), '');
    v       numeric := public._agm_num(p, k);
begin
    if v_crudo is not null and v is null then
        raise exception 'El valor de % no es un número.', upper(k) using errcode = '22023';
    end if;
    if v is not null and (v < 0 or v >= 1000000000) then
        raise exception 'El valor de % está fuera de lo posible.', upper(k) using errcode = '22003';
    end if;
    return v;
end $$;
revoke execute on function public._agm_an_valor(jsonb, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- 6 · configuración
/** Forma normalizada de una parte de la configuración (para comparar antes/después y para la bitácora). */
create or replace function public._agm_an_actual(p_objeto text, p_clave text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
    select case p_objeto
        when 'tipo' then (select jsonb_build_object('codigo', t.codigo, 'nombre', t.nombre, 'activo', t.activo, 'orden', t.orden)
                            from public.agm_analisis_tipos t where t.codigo = p_clave)
        when 'ddt_plan' then coalesce((select jsonb_agg(d.ddt order by d.ddt) from public.agm_analisis_ddt_plan d
                                        where d.variedad = p_clave), '[]'::jsonb)
        when 'rangos' then coalesce((select jsonb_agg(jsonb_build_object('ddt_desde', r.ddt_desde, 'ddt_hasta', r.ddt_hasta,
                                                                         'minimo', r.minimo, 'maximo', r.maximo)
                                                      order by r.ddt_desde, r.ddt_hasta)
                                       from public.agm_analisis_rangos r
                                      where r.tipo = split_part(p_clave, '|', 1) and r.elemento = split_part(p_clave, '|', 2)), '[]'::jsonb)
    end
$$;
revoke execute on function public._agm_an_actual(text, text) from public, anon, authenticated;

/** Normaliza lo pedido (valida) a la misma forma de _agm_an_actual. */
create or replace function public._agm_an_normalizar(p_objeto text, p_clave text, p_valor jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_res jsonb;
    x     jsonb;
    v_d   integer;
    v_h   integer;
    v_mi  numeric;
    v_ma  numeric;
begin
    if p_objeto = 'tipo' then
        if nullif(btrim(coalesce(p_valor ->> 'nombre', '')), '') is null then
            raise exception 'El tipo de muestra necesita un nombre.' using errcode = '22023';
        end if;
        return jsonb_build_object('codigo', p_clave, 'nombre', btrim(p_valor ->> 'nombre'),
                                  'activo', coalesce((p_valor ->> 'activo')::boolean, true),
                                  'orden', coalesce(nullif(p_valor ->> 'orden', '')::integer, 0));
    elsif p_objeto = 'ddt_plan' then
        if jsonb_typeof(p_valor) is distinct from 'array' then
            raise exception 'Los DDT del plan van en una lista.' using errcode = '22023';
        end if;
        for x in select e from jsonb_array_elements(p_valor) e loop
            if not ((x #>> '{}') ~ '^[0-9]+$') or (x #>> '{}')::integer > 200 then
                raise exception 'DDT inválido: % (0 a 200).', x #>> '{}' using errcode = '22023';
            end if;
        end loop;
        select coalesce(jsonb_agg(d order by d), '[]'::jsonb) into v_res
          from (select distinct (e #>> '{}')::integer as d from jsonb_array_elements(p_valor) e) q;
        return v_res;
    elsif p_objeto = 'rangos' then
        if jsonb_typeof(p_valor) is distinct from 'array' then
            raise exception 'Los tramos van en una lista.' using errcode = '22023';
        end if;
        if not exists (select 1 from public.agm_analisis_tipos where codigo = split_part(p_clave, '|', 1))
           or not exists (select 1 from public.agm_analisis_elementos where codigo = split_part(p_clave, '|', 2)) then
            raise exception 'Tipo o elemento desconocido: %.', p_clave using errcode = '22023';
        end if;
        for x in select e from jsonb_array_elements(p_valor) e loop
            v_d := nullif(x ->> 'ddt_desde', '')::integer;
            v_h := nullif(x ->> 'ddt_hasta', '')::integer;
            v_mi := public._agm_num(x, 'minimo');
            v_ma := public._agm_num(x, 'maximo');
            if v_d is null or v_h is null or v_h < v_d then
                raise exception 'Cada tramo necesita DDT desde y hasta (hasta ≥ desde).' using errcode = '22023';
            end if;
            if v_mi is null and v_ma is null then
                raise exception 'Cada tramo necesita un mínimo o un máximo.' using errcode = '22023';
            end if;
            if v_mi is not null and v_ma is not null and v_ma < v_mi then
                raise exception 'El máximo no puede ser menor que el mínimo (DDT %–%).', v_d, v_h using errcode = '22023';
            end if;
        end loop;
        select coalesce(jsonb_agg(jsonb_build_object('ddt_desde', d, 'ddt_hasta', h, 'minimo', mi, 'maximo', ma)
                                  order by d, h), '[]'::jsonb) into v_res
          from (select distinct (e ->> 'ddt_desde')::integer as d, (e ->> 'ddt_hasta')::integer as h,
                       public._agm_num(e, 'minimo')::numeric(12,3) as mi, public._agm_num(e, 'maximo')::numeric(12,3) as ma
                  from jsonb_array_elements(p_valor) e) q;
        return v_res;
    end if;
    raise exception 'Objeto de configuración desconocido: %.', p_objeto using errcode = '22023';
end $$;
revoke execute on function public._agm_an_normalizar(text, text, jsonb) from public, anon, authenticated;

/** Aplica una parte ya normalizada. */
create or replace function public._agm_an_aplicar(p_objeto text, p_clave text, p_valor jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if p_objeto = 'tipo' then
        insert into public.agm_analisis_tipos (codigo, nombre, activo, orden, actualizado_en)
        values (p_clave, p_valor ->> 'nombre', (p_valor ->> 'activo')::boolean, (p_valor ->> 'orden')::integer, now())
        on conflict (codigo) do update set nombre = excluded.nombre, activo = excluded.activo, orden = excluded.orden,
                                          actualizado_en = now();
    elsif p_objeto = 'ddt_plan' then
        delete from public.agm_analisis_ddt_plan where variedad = p_clave;
        insert into public.agm_analisis_ddt_plan (variedad, ddt)
        select p_clave, (e #>> '{}')::integer from jsonb_array_elements(p_valor) e
        on conflict do nothing;
    elsif p_objeto = 'rangos' then
        delete from public.agm_analisis_rangos where tipo = split_part(p_clave, '|', 1) and elemento = split_part(p_clave, '|', 2);
        insert into public.agm_analisis_rangos (tipo, elemento, ddt_desde, ddt_hasta, minimo, maximo)
        select split_part(p_clave, '|', 1), split_part(p_clave, '|', 2), (e ->> 'ddt_desde')::integer, (e ->> 'ddt_hasta')::integer,
               public._agm_num(e, 'minimo'), public._agm_num(e, 'maximo')
          from jsonb_array_elements(p_valor) e;
    end if;
end $$;
revoke execute on function public._agm_an_aplicar(text, text, jsonb) from public, anon, authenticated;

/** Código de un tipo nuevo a partir del nombre («Savia foliar» → SAVIA_FOLIAR). */
create or replace function public._agm_an_codigo(p_nombre text)
returns text language sql immutable set search_path = public, pg_temp as $$
    select nullif(btrim(regexp_replace(translate(upper(btrim(coalesce(p_nombre, ''))), 'ÁÉÍÓÚÜÑ', 'AEIOUUN'), '[^A-Z0-9]+', '_', 'g'), '_'), '')
$$;
revoke execute on function public._agm_an_codigo(text) from public, anon, authenticated;

/**
 * Configuración vigente. p = {cambios_desde?: timestamptz}.
 * -> {tipos:[{codigo,nombre,activo,orden}], elementos:[{codigo,nombre,unidad,orden,columna}], ddt_plan:[{variedad,ddt}],
 *     rangos:[{id,tipo,elemento,ddt_desde,ddt_hasta,minimo,maximo}], leido_at, puede_configurar,
 *     cambios? (solo administrador, «Configurar» o Conexión AGL):
 *       [{id, objeto ('tipo'|'ddt_plan'|'rango'), clave, antes, despues, cambiado_por (nombre), cambiado_por_id, cambiado_en}]}
 * Se llama sin parámetros (AGL) o con {cambios_desde} (por omisión, últimos 90 días).
 */
create or replace function public.fn_agm_analisis_config(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_admin boolean;
    v_conf  boolean;
    v_agl   boolean;
    v_desde timestamptz := coalesce(nullif(coalesce(p, '{}'::jsonb) ->> 'cambios_desde', '')::timestamptz, now() - interval '90 days');
    v_res   jsonb;
begin
    perform public._agm_an_exigir_sesion();
    v_admin := public.fn_es_admin();
    v_conf  := v_admin or public.fn_tiene_permiso('agrometricas_analisis', 'configurar');
    v_agl   := public.fn_tiene_permiso('fertirriego_agl', 'ver');
    if not (v_conf or v_agl
            or public.fn_tiene_permiso('agrometricas_analisis', 'ver')
            or public.fn_tiene_permiso('agrometricas_analisis', 'registrar')
            or public.fn_tiene_permiso('agrometricas_analisis', 'ver_resultados')) then
        raise exception 'No tienes acceso a Análisis de extractor y savia.' using errcode = '42501';
    end if;
    v_res := jsonb_build_object(
        'tipos', coalesce((select jsonb_agg(jsonb_build_object('codigo', codigo, 'nombre', nombre, 'activo', activo, 'orden', orden)
                                            order by orden, codigo) from public.agm_analisis_tipos), '[]'::jsonb),
        'elementos', coalesce((select jsonb_agg(jsonb_build_object('codigo', codigo, 'nombre', nombre, 'unidad', unidad,
                                                                   'orden', orden, 'columna', columna) order by orden, codigo)
                                 from public.agm_analisis_elementos), '[]'::jsonb),
        'ddt_plan', coalesce((select jsonb_agg(jsonb_build_object('variedad', variedad, 'ddt', ddt) order by variedad, ddt)
                                from public.agm_analisis_ddt_plan), '[]'::jsonb),
        'rangos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'tipo', tipo, 'elemento', elemento,
                                                                'ddt_desde', ddt_desde, 'ddt_hasta', ddt_hasta,
                                                                'minimo', minimo, 'maximo', maximo)
                                             order by tipo, elemento, ddt_desde, ddt_hasta)
                              from public.agm_analisis_rangos), '[]'::jsonb),
        'leido_at', now(),
        'puede_configurar', v_conf);
    if v_conf or v_agl then
        v_res := v_res || jsonb_build_object('cambios', coalesce((
            -- Contrato con AGL: objeto 'tipo' | 'ddt_plan' | 'rango'. antes/despues se describen solos (cada uno es la
            -- parte COMPLETA que reemplaza): tipo {codigo,nombre,activo,orden} (null = no existía);
            -- ddt_plan {variedad, ddts:[…]} (lista vacía = sin plan propio); rango {tipo, elemento, tramos:[{ddt_desde,
            -- ddt_hasta,minimo,maximo}]} (lista vacía = sin referencia).
            select jsonb_agg(jsonb_build_object(
                       'id', c.id,
                       'objeto', case c.objeto when 'rangos' then 'rango' else c.objeto end,
                       'clave', c.clave,
                       'antes', case c.objeto
                                    when 'tipo' then c.antes
                                    when 'ddt_plan' then jsonb_build_object('variedad', c.clave, 'ddts', coalesce(c.antes, '[]'::jsonb))
                                    else jsonb_build_object('tipo', split_part(c.clave, '|', 1), 'elemento', split_part(c.clave, '|', 2),
                                                            'tramos', coalesce(c.antes, '[]'::jsonb)) end,
                       'despues', case c.objeto
                                    when 'tipo' then c.despues
                                    when 'ddt_plan' then jsonb_build_object('variedad', c.clave, 'ddts', coalesce(c.despues, '[]'::jsonb))
                                    else jsonb_build_object('tipo', split_part(c.clave, '|', 1), 'elemento', split_part(c.clave, '|', 2),
                                                            'tramos', coalesce(c.despues, '[]'::jsonb)) end,
                       'cambiado_por', coalesce(pf.nombre, 'Sin nombre'), 'cambiado_por_id', c.cambiado_por,
                       'cambiado_en', c.cambiado_en) order by c.cambiado_en)
              from public.agm_analisis_config_cambios c
              left join public.perfiles pf on pf.id = c.cambiado_por
             where c.cambiado_en > v_desde), '[]'::jsonb));
    end if;
    return v_res;
end $$;
revoke execute on function public.fn_agm_analisis_config(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_config(jsonb) to authenticated;

/**
 * Cambia la configuración desde campo («Configurar» o administrador). Solo cambia lo que viene:
 *   p = {tipos?: [{codigo? (vacío = nuevo, se arma del nombre), nombre, activo?, orden?}],
 *        ddt_plan?: [{variedad ('*' = todas), ddts: [int]}]   (lista vacía = quitar el plan propio de la variedad),
 *        rangos?: [{tipo, elemento, tramos: [{ddt_desde, ddt_hasta, minimo, maximo}]}]}
 * Cada parte que cambia de verdad queda en agm_analisis_config_cambios (antes/después). AGL la baja y la adopta.
 * -> {cambios: n, config: fn_agm_analisis_config()}
 */
create or replace function public.fn_agm_analisis_config_guardar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    x       jsonb;
    v_obj   text;
    v_clave text;
    v_antes jsonb;
    v_desp  jsonb;
    v_n     integer := 0;
begin
    perform public._agm_an_exigir_sesion();
    if not (public.fn_es_admin() or public.fn_tiene_permiso('agrometricas_analisis', 'configurar')) then
        raise exception 'Tu rol no tiene «Configurar» en Análisis de extractor y savia.' using errcode = '42501';
    end if;
    p := coalesce(p, '{}'::jsonb);

    for x in select e from jsonb_array_elements(case when jsonb_typeof(p -> 'tipos') = 'array' then p -> 'tipos' else '[]' end) e loop
        v_obj := 'tipo';
        v_clave := coalesce(nullif(btrim(upper(x ->> 'codigo')), ''), public._agm_an_codigo(x ->> 'nombre'));
        if v_clave is null then
            raise exception 'El tipo de muestra necesita un nombre.' using errcode = '22023';
        end if;
        v_antes := public._agm_an_actual(v_obj, v_clave);
        if v_antes is not null and not (x ? 'orden') then
            x := x || jsonb_build_object('orden', v_antes -> 'orden');
        elsif v_antes is null and not (x ? 'orden') then
            x := x || jsonb_build_object('orden', coalesce((select max(orden) + 1 from public.agm_analisis_tipos), 1));
        end if;
        v_desp := public._agm_an_normalizar(v_obj, v_clave, x);
        if v_antes is distinct from v_desp then
            perform public._agm_an_aplicar(v_obj, v_clave, v_desp);
            insert into public.agm_analisis_config_cambios (objeto, clave, antes, despues, cambiado_por)
            values (v_obj, v_clave, v_antes, v_desp, (select auth.uid()));
            v_n := v_n + 1;
        end if;
    end loop;

    for x in select e from jsonb_array_elements(case when jsonb_typeof(p -> 'ddt_plan') = 'array' then p -> 'ddt_plan' else '[]' end) e loop
        v_obj := 'ddt_plan';
        v_clave := coalesce(nullif(btrim(x ->> 'variedad'), ''), '*');
        v_antes := public._agm_an_actual(v_obj, v_clave);
        v_desp := public._agm_an_normalizar(v_obj, v_clave, coalesce(x -> 'ddts', '[]'::jsonb));
        if v_antes is distinct from v_desp then
            perform public._agm_an_aplicar(v_obj, v_clave, v_desp);
            insert into public.agm_analisis_config_cambios (objeto, clave, antes, despues, cambiado_por)
            values (v_obj, v_clave, v_antes, v_desp, (select auth.uid()));
            v_n := v_n + 1;
        end if;
    end loop;

    for x in select e from jsonb_array_elements(case when jsonb_typeof(p -> 'rangos') = 'array' then p -> 'rangos' else '[]' end) e loop
        v_obj := 'rangos';
        v_clave := upper(btrim(coalesce(x ->> 'tipo', ''))) || '|' || upper(btrim(coalesce(x ->> 'elemento', '')));
        v_antes := public._agm_an_actual(v_obj, v_clave);
        v_desp := public._agm_an_normalizar(v_obj, v_clave, coalesce(x -> 'tramos', '[]'::jsonb));
        if v_antes is distinct from v_desp then
            perform public._agm_an_aplicar(v_obj, v_clave, v_desp);
            insert into public.agm_analisis_config_cambios (objeto, clave, antes, despues, cambiado_por)
            values (v_obj, v_clave, v_antes, v_desp, (select auth.uid()));
            v_n := v_n + 1;
        end if;
    end loop;

    return jsonb_build_object('cambios', v_n, 'config', public.fn_agm_analisis_config('{}'::jsonb));
end $$;
revoke execute on function public.fn_agm_analisis_config_guardar(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_config_guardar(jsonb) to authenticated;

/**
 * AGL publica su configuración (Conexión AGL · publicar). Cada clave que viene REEMPLAZA esa parte completa:
 *   p = {tipos?: [{codigo,nombre,activo?,orden?}] (los que no vienen quedan inactivos),
 *        elementos?: [{codigo,nombre,unidad?,orden?}] (solo CA,K,NA,NO3,PH,CE,P),
 *        ddt_plan?: [{variedad, ddt}], rangos?: [{tipo, elemento, ddt_desde, ddt_hasta, minimo, maximo}]}
 *        leido_at?: el `leido_at` de la última lectura de AGL (fn_agm_analisis_config)}
 * Los cambios de campo POSTERIORES a leido_at se vuelven a aplicar al final (el último de cada parte), así no se
 * pierden. Sin leido_at no se repone nada.
 * -> {tipos, elementos, ddt_plan, rangos (cuántos), cambios_campo_respetados, omitidos:[{parte, dato, error}]}
 */
drop function if exists public.fn_agm_analisis_publicar_config(jsonb, timestamptz);
create or replace function public.fn_agm_analisis_publicar_config(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    x      jsonb;
    c      record;
    v_inv  jsonb := '[]'::jsonb;
    v_nt   integer := 0;
    v_ne   integer := 0;
    v_nd   integer := 0;
    v_nr   integer := 0;
    v_nc   integer := 0;
    v_cod  text;
    v_col  text;
    v_mi   numeric;
    v_ma   numeric;
    v_lei  timestamptz := nullif(coalesce(p, '{}'::jsonb) ->> 'leido_at', '')::timestamptz;
begin
    perform public._agm_exigir_agl('publicar');
    p := coalesce(p, '{}'::jsonb);

    if jsonb_typeof(p -> 'tipos') = 'array' then
        for x in select e from jsonb_array_elements(p -> 'tipos') e loop
            v_cod := coalesce(nullif(btrim(upper(x ->> 'codigo')), ''), public._agm_an_codigo(x ->> 'nombre'));
            if v_cod is null or nullif(btrim(coalesce(x ->> 'nombre', '')), '') is null then
                v_inv := v_inv || jsonb_build_object('parte', 'tipos', 'dato', x, 'error', 'Falta código o nombre.');
                continue;
            end if;
            insert into public.agm_analisis_tipos (codigo, nombre, activo, orden, actualizado_en)
            values (v_cod, btrim(x ->> 'nombre'), coalesce((x ->> 'activo')::boolean, true),
                    coalesce(nullif(x ->> 'orden', '')::integer, 0), now())
            on conflict (codigo) do update set nombre = excluded.nombre, activo = excluded.activo, orden = excluded.orden,
                                              actualizado_en = now();
            v_nt := v_nt + 1;
        end loop;
        update public.agm_analisis_tipos set activo = false, actualizado_en = now()
         where activo and codigo not in (select coalesce(nullif(btrim(upper(e ->> 'codigo')), ''), public._agm_an_codigo(e ->> 'nombre'))
                                           from jsonb_array_elements(p -> 'tipos') e
                                          where coalesce(nullif(btrim(upper(e ->> 'codigo')), ''), public._agm_an_codigo(e ->> 'nombre')) is not null);
    end if;

    if jsonb_typeof(p -> 'elementos') = 'array' then
        for x in select e from jsonb_array_elements(p -> 'elementos') e loop
            v_cod := nullif(btrim(upper(x ->> 'codigo')), '');
            v_col := case v_cod when 'CA' then 'ca' when 'K' then 'k' when 'NA' then 'na' when 'NO3' then 'no3'
                                when 'PH' then 'ph' when 'CE' then 'ce' when 'P' then 'p' end;
            if v_col is null then
                v_inv := v_inv || jsonb_build_object('parte', 'elementos', 'dato', x, 'error', 'Elemento desconocido (solo Ca, K, Na, NO3, pH, CE, P).');
                continue;
            end if;
            insert into public.agm_analisis_elementos (codigo, nombre, unidad, orden, columna)
            values (v_cod, coalesce(nullif(btrim(x ->> 'nombre'), ''), v_cod), nullif(btrim(x ->> 'unidad'), ''),
                    coalesce(nullif(x ->> 'orden', '')::integer, 0), v_col)
            on conflict (codigo) do update set nombre = excluded.nombre, unidad = excluded.unidad, orden = excluded.orden;
            v_ne := v_ne + 1;
        end loop;
    end if;

    if jsonb_typeof(p -> 'ddt_plan') = 'array' then
        delete from public.agm_analisis_ddt_plan where variedad is not null;
        for x in select e from jsonb_array_elements(p -> 'ddt_plan') e loop
            if not (coalesce(x ->> 'ddt', '') ~ '^[0-9]+$') or (x ->> 'ddt')::integer > 200 then
                v_inv := v_inv || jsonb_build_object('parte', 'ddt_plan', 'dato', x, 'error', 'DDT inválido (0 a 200).');
                continue;
            end if;
            insert into public.agm_analisis_ddt_plan (variedad, ddt)
            values (coalesce(nullif(btrim(x ->> 'variedad'), ''), '*'), (x ->> 'ddt')::integer)
            on conflict do nothing;
            v_nd := v_nd + 1;
        end loop;
    end if;

    if jsonb_typeof(p -> 'rangos') = 'array' then
        delete from public.agm_analisis_rangos where id is not null;
        for x in select e from jsonb_array_elements(p -> 'rangos') e loop
            v_mi := public._agm_num(x, 'minimo');
            v_ma := public._agm_num(x, 'maximo');
            if not exists (select 1 from public.agm_analisis_tipos where codigo = upper(btrim(coalesce(x ->> 'tipo', ''))))
               or not exists (select 1 from public.agm_analisis_elementos where codigo = upper(btrim(coalesce(x ->> 'elemento', ''))))
               or nullif(x ->> 'ddt_desde', '') is null or nullif(x ->> 'ddt_hasta', '') is null
               or (x ->> 'ddt_hasta')::integer < (x ->> 'ddt_desde')::integer
               or (v_mi is null and v_ma is null) or (v_mi is not null and v_ma is not null and v_ma < v_mi) then
                v_inv := v_inv || jsonb_build_object('parte', 'rangos', 'dato', x, 'error', 'Tramo inválido.');
                continue;
            end if;
            insert into public.agm_analisis_rangos (tipo, elemento, ddt_desde, ddt_hasta, minimo, maximo)
            values (upper(btrim(x ->> 'tipo')), upper(btrim(x ->> 'elemento')), (x ->> 'ddt_desde')::integer,
                    (x ->> 'ddt_hasta')::integer, v_mi, v_ma);
            v_nr := v_nr + 1;
        end loop;
    end if;

    -- lo cambiado en campo DESPUÉS de la última lectura de AGL se vuelve a aplicar (el último de cada parte)
    if v_lei is not null then
        for c in select distinct on (x.objeto, x.clave) x.objeto, x.clave, x.despues
                   from public.agm_analisis_config_cambios x
                  where x.cambiado_en > v_lei
                  order by x.objeto, x.clave, x.cambiado_en desc loop
            begin
                if c.objeto = 'rangos' and not exists (select 1 from public.agm_analisis_tipos where codigo = split_part(c.clave, '|', 1)) then
                    continue;
                end if;
                perform public._agm_an_aplicar(c.objeto, c.clave, c.despues);
                v_nc := v_nc + 1;
            exception when others then
                v_inv := v_inv || jsonb_build_object('parte', 'cambio_campo', 'dato', c.clave, 'error', sqlerrm);
            end;
        end loop;
    end if;

    return jsonb_build_object('tipos', v_nt, 'elementos', v_ne, 'ddt_plan', v_nd, 'rangos', v_nr,
                              'cambios_campo_respetados', v_nc, 'omitidos', v_inv);
end $$;
revoke execute on function public.fn_agm_analisis_publicar_config(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_publicar_config(jsonb) to authenticated;

-- ---------------------------------------------------------------- 7 · turnos para los selectores
/**
 * Turnos activos de la temporada activa (si no hay temporada activa, todos los activos) que la persona ve en Análisis.
 * -> {temporada, turnos: [{id, turno, temporada, ciclo, fecha_siembra, area_mz, zona_id, zona, variedad (primera),
 *     variedades:[…], lotes:[{lote,nombre,variedad,area_mz}], puede_registrar}]}
 */
create or replace function public.fn_agm_analisis_turnos()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_z_reg uuid[];
    v_z_vis uuid[];
    v_temp  text;
begin
    perform public._agm_an_exigir_sesion();
    v_z_reg := public._agm_an_zonas('registrar');
    v_z_vis := public._agm_an_union(public._agm_an_union(public._agm_an_zonas('ver'), v_z_reg), public._agm_an_zonas('ver_resultados'));
    select nombre into v_temp from public.temporadas where activa order by fecha_inicio desc nulls last limit 1;
    return jsonb_build_object('temporada', v_temp, 'turnos', coalesce((
        select jsonb_agg(jsonb_build_object(
                   'id', tc.id, 'turno', tu.codigo, 'temporada', tc.temporada, 'ciclo', tc.ciclo,
                   'fecha_siembra', tc.fecha_siembra, 'area_mz', tc.area_mz, 'zona_id', z.id, 'zona', z.nombre,
                   'variedad', l.variedades -> 0, 'variedades', coalesce(l.variedades, '[]'::jsonb),
                   'lotes', coalesce(l.lotes, '[]'::jsonb),
                   'puede_registrar', v_z_reg is null or z.id = any (v_z_reg))
               order by z.nombre, tu.codigo)
          from public.turnos_ciclo tc
          join public.turnos tu on tu.id = tc.turno_id
          left join public.estaciones_riego e on e.id = tc.estacion_id
          left join public.zonas z on z.id = coalesce(e.zona_id, tc.zona_id)
          left join lateral (
              select jsonb_agg(jsonb_build_object('lote', tl.lote, 'nombre', tl.nombre, 'variedad', tl.variedad, 'area_mz', tl.area_mz)
                               order by tl.orden nulls last, tl.lote) as lotes,
                     (select jsonb_agg(v.variedad order by v.o, v.variedad) from (
                          select tl2.variedad, min(coalesce(tl2.orden, 2147483647)) as o
                            from public.turno_lotes tl2 where tl2.turno_ciclo_id = tc.id and tl2.variedad is not null
                           group by tl2.variedad) v) as variedades
                from public.turno_lotes tl where tl.turno_ciclo_id = tc.id) l on true
         where tc.activo
           and (v_temp is null or tc.temporada = v_temp)
           and (v_z_vis is null or z.id = any (v_z_vis))), '[]'::jsonb));
end $$;
revoke execute on function public.fn_agm_analisis_turnos() from public, anon;
grant  execute on function public.fn_agm_analisis_turnos() to authenticated;

-- ---------------------------------------------------------------- 8 · muestras
create or replace function public._agm_an_sin_marcas(j jsonb)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
    select j - array['huella', 'bajado_a_agl_en']
$$;
revoke execute on function public._agm_an_sin_marcas(jsonb) from public, anon, authenticated;

/**
 * Documento de una muestra tal como lo baja AGL (contrato 2026-11-30). turno_ciclo_id = agl_id del turno.
 * Huella = sha256 hex de este documento como texto (jsonb canónico).
 */
drop function if exists public._agm_an_huella(jsonb);
create or replace function public._agm_an_doc(a public.agm_analisis)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
    select jsonb_build_object(
        'id', a.id, 'tipo', a.tipo, 'turno_ciclo_id', tc.agl_id, 'fecha', a.fecha, 'ddt', a.ddt,
        'ca', a.ca, 'k', a.k, 'na', a.na, 'no3', a.no3, 'ph', a.ph, 'ce', a.ce, 'p', a.p,
        'observacion', a.observacion, 'origen', a.origen, 'id_appsheet', a.id_appsheet, 'usuario_appsheet', a.usuario_appsheet,
        'creado_por', a.creado_por, 'creado_por_email', (select lower(u.email) from auth.users u where u.id = a.creado_por),
        'creado_en', a.creado_en,
        'editado_por', a.editado_por, 'editado_por_email', (select lower(u.email) from auth.users u where u.id = a.editado_por),
        'editado_en', a.editado_en,
        'eliminado_en', a.eliminado_en, 'eliminado_por', a.eliminado_por,
        'eliminado_por_email', (select lower(u.email) from auth.users u where u.id = a.eliminado_por),
        'motivo_eliminacion', a.eliminado_motivo,
        'turno', tu.codigo, 'ciclo', tc.ciclo, 'temporada', tc.temporada, 'zona', z.nombre,
        'variedad', (select tl.variedad from public.turno_lotes tl where tl.turno_ciclo_id = tc.id and tl.variedad is not null
                      order by tl.orden nulls last, tl.lote limit 1))
      from public.turnos_ciclo tc
      join public.turnos tu on tu.id = tc.turno_id
      left join public.estaciones_riego e on e.id = tc.estacion_id
      left join public.zonas z on z.id = coalesce(e.zona_id, tc.zona_id)
     where tc.id = a.turno_ciclo_id
$$;
revoke execute on function public._agm_an_doc(public.agm_analisis) from public, anon, authenticated;

create or replace function public._agm_an_huella(a public.agm_analisis)
returns text language sql stable security definer set search_path = public, pg_temp as $$
    select encode(sha256(convert_to(public._agm_an_doc(a)::text, 'UTF8')), 'hex')
$$;
revoke execute on function public._agm_an_huella(public.agm_analisis) from public, anon, authenticated;

/** UUID del histórico: sha256('agm_analisis_appsheet:' || id), 32 primeros hex con formato v5 (igual que _agm_uuid_appsheet, 125). */
create or replace function public._agm_an_uuid_appsheet(p_id text)
returns uuid language sql immutable set search_path = public, pg_temp as $$
    select (substr(h, 1, 8) || '-' || substr(h, 9, 4) || '-5' || substr(h, 14, 3) || '-'
            || substr('89ab', (('x' || substr(h, 17, 1))::bit(4)::int & 3) + 1, 1) || substr(h, 18, 3) || '-' || substr(h, 21, 12))::uuid
      from (select encode(sha256(convert_to('agm_analisis_appsheet:' || p_id, 'UTF8')), 'hex') as h) x
$$;
revoke execute on function public._agm_an_uuid_appsheet(text) from public, anon, authenticated;

/** ¿Edita/elimina ESTA muestra? Administrador; su autor con «Registrar» en la zona; o quien tenga «Configurar» en la zona. */
create or replace function public._agm_an_puede_editar(p_creado_por uuid, p_zona uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select public.fn_es_admin()
        or (p_creado_por is not null and p_creado_por = (select auth.uid()) and public.fn_agm_an_puede_zona(p_zona, 'registrar'))
        or public.fn_agm_an_puede_zona(p_zona, 'configurar')
$$;
revoke execute on function public._agm_an_puede_editar(uuid, uuid) from public, anon, authenticated;

/**
 * Guarda una muestra. p = {id (uuid de la pantalla), tipo, turno_ciclo_id, fecha, ca?, k?, na?, no3?, ph?, ce?, p?, observacion?}
 * «Registrar» en la zona del turno. DDT = fecha − siembra (lo calcula la base). Al menos un elemento medido.
 * Reenvío con el mismo id: devuelve lo guardado sin cambiar nada (ya_existia = true).
 * -> {ya_existia, registro}
 */
create or replace function public.fn_agm_analisis_guardar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_id    uuid := nullif(p ->> 'id', '')::uuid;
    v_fecha date := nullif(p ->> 'fecha', '')::date;
    v_tipo  text := upper(btrim(coalesce(p ->> 'tipo', '')));
    v_hoy   date := (now() at time zone 'America/Tegucigalpa')::date;
    v_tc    public.turnos_ciclo%rowtype;
    v_zona  uuid;
    v_prev  public.agm_analisis%rowtype;
    v_fila  public.agm_analisis%rowtype;
    v_obs   text;
    v_ca numeric; v_k numeric; v_na numeric; v_no3 numeric; v_ph numeric; v_ce numeric; v_p numeric;
begin
    perform public._agm_an_exigir_sesion();
    if v_id is null or v_fecha is null or v_tipo = '' then
        raise exception 'Faltan el identificador, el tipo o la fecha de la muestra.' using errcode = '22023';
    end if;
    select * into v_prev from public.agm_analisis where id = v_id;
    if found then
        if v_prev.eliminado_en is not null then
            raise exception 'Esta muestra fue eliminada y no se vuelve a guardar.' using errcode = '22023';
        end if;
        return jsonb_build_object('ya_existia', true, 'registro', public._agm_an_sin_marcas(to_jsonb(v_prev)));
    end if;
    if not exists (select 1 from public.agm_analisis_tipos where codigo = v_tipo and activo) then
        raise exception 'El tipo de muestra no existe o está inactivo.' using errcode = '22023';
    end if;
    select * into v_tc from public.turnos_ciclo where id = nullif(p ->> 'turno_ciclo_id', '')::uuid;
    if not found then
        raise exception 'El turno no existe o ya no está publicado por AGL.' using errcode = '22023';
    end if;
    select coalesce(e.zona_id, v_tc.zona_id) into v_zona from (select 1) x left join public.estaciones_riego e on e.id = v_tc.estacion_id;
    if not public.fn_agm_an_puede_zona(v_zona, 'registrar') then
        raise exception 'No tienes «Registrar» de Análisis en la zona de este turno.' using errcode = '42501';
    end if;
    if v_tc.archivado_at is not null then
        raise exception 'El turno ya fue terminado en AGL.' using errcode = '22023';
    end if;
    if v_fecha > v_hoy then
        raise exception 'No se registran muestras de días futuros.' using errcode = '22023';
    end if;
    v_ca := public._agm_an_valor(p, 'ca');   v_k := public._agm_an_valor(p, 'k');     v_na := public._agm_an_valor(p, 'na');
    v_no3 := public._agm_an_valor(p, 'no3'); v_ph := public._agm_an_valor(p, 'ph');   v_ce := public._agm_an_valor(p, 'ce');
    v_p := public._agm_an_valor(p, 'p');
    v_obs := nullif(btrim(coalesce(p ->> 'observacion', '')), '');
    if v_ph > 14 then
        raise exception 'El pH va de 0 a 14.' using errcode = '22023';
    end if;
    if coalesce(v_ca, v_k, v_na, v_no3, v_ph, v_ce, v_p) is null then
        raise exception 'Escribe al menos un resultado.' using errcode = '22023';
    end if;
    insert into public.agm_analisis (id, tipo, turno_ciclo_id, fecha, ddt, ca, k, na, no3, ph, ce, p, observacion, origen, creado_por)
    values (v_id, v_tipo, v_tc.id, v_fecha, case when v_tc.fecha_siembra is not null then v_fecha - v_tc.fecha_siembra end,
            v_ca, v_k, v_na, v_no3, v_ph, v_ce, v_p, v_obs, 'CAMPO', (select auth.uid()))
    returning * into v_fila;
    return jsonb_build_object('ya_existia', false, 'registro', public._agm_an_sin_marcas(to_jsonb(v_fila)));
end $$;
revoke execute on function public.fn_agm_analisis_guardar(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_guardar(jsonb) to authenticated;

/**
 * Edita una muestra. p = {id, tipo?, fecha?, ca?…p? (clave vacía = no medido), observacion?}. Solo cambia lo que viene.
 * Autor (con «Registrar» en la zona), quien tenga «Configurar» en la zona, o administrador. El turno no cambia.
 * -> {cambio, registro}
 */
create or replace function public.fn_agm_analisis_editar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_id   uuid := nullif(p ->> 'id', '')::uuid;
    v_a    public.agm_analisis%rowtype;
    v_tc   public.turnos_ciclo%rowtype;
    v_zona uuid;
    v_fila public.agm_analisis%rowtype;
    v_hoy  date := (now() at time zone 'America/Tegucigalpa')::date;
    v_fecha date;
    v_tipo text;
    v_ant  jsonb;
    v_in   jsonb;
    v_n    jsonb;
begin
    perform public._agm_an_exigir_sesion();
    if v_id is null then
        raise exception 'Indica la muestra a editar.' using errcode = '22023';
    end if;
    select * into v_a from public.agm_analisis where id = v_id for update;
    if not found or v_a.eliminado_en is not null then
        raise exception 'La muestra no existe o ya fue eliminada.' using errcode = '22023';
    end if;
    select * into v_tc from public.turnos_ciclo where id = v_a.turno_ciclo_id;
    select coalesce(e.zona_id, v_tc.zona_id) into v_zona from (select 1) x left join public.estaciones_riego e on e.id = v_tc.estacion_id;
    if not public._agm_an_puede_editar(v_a.creado_por, v_zona) then
        raise exception 'No puedes editar esta muestra (solo quien la registró, quien configura la zona o el administrador).'
            using errcode = '42501';
    end if;
    if v_tc.archivado_at is not null then
        raise exception 'El turno ya fue terminado en AGL: reactívalo allá para editar.' using errcode = '22023';
    end if;
    v_fecha := case when p ? 'fecha' then nullif(p ->> 'fecha', '')::date else v_a.fecha end;
    if v_fecha is null or v_fecha > v_hoy then
        raise exception 'La fecha no es válida.' using errcode = '22023';
    end if;
    v_tipo := case when p ? 'tipo' then upper(btrim(coalesce(p ->> 'tipo', ''))) else v_a.tipo end;
    if v_tipo is distinct from v_a.tipo and not exists (select 1 from public.agm_analisis_tipos where codigo = v_tipo and activo) then
        raise exception 'El tipo de muestra no existe o está inactivo.' using errcode = '22023';
    end if;
    v_ant := to_jsonb(v_a);
    -- la columna «p» (fósforo) se llama igual que el parámetro: dentro del UPDATE solo se usa v_in
    v_in := p;
    v_n := jsonb_build_object(
        'ca',  case when v_in ? 'ca'  then public._agm_an_valor(v_in, 'ca')  else v_a.ca end,
        'k',   case when v_in ? 'k'   then public._agm_an_valor(v_in, 'k')   else v_a.k end,
        'na',  case when v_in ? 'na'  then public._agm_an_valor(v_in, 'na')  else v_a.na end,
        'no3', case when v_in ? 'no3' then public._agm_an_valor(v_in, 'no3') else v_a.no3 end,
        'ph',  case when v_in ? 'ph'  then public._agm_an_valor(v_in, 'ph')  else v_a.ph end,
        'ce',  case when v_in ? 'ce'  then public._agm_an_valor(v_in, 'ce')  else v_a.ce end,
        'p',   case when v_in ? 'p'   then public._agm_an_valor(v_in, 'p')   else v_a.p end,
        'observacion', case when v_in ? 'observacion' then nullif(btrim(coalesce(v_in ->> 'observacion', '')), '') else v_a.observacion end);
    update public.agm_analisis a set
        tipo = v_tipo, fecha = v_fecha,
        ddt  = case when v_tc.fecha_siembra is not null then v_fecha - v_tc.fecha_siembra end,
        ca   = (v_n ->> 'ca')::numeric,
        k    = (v_n ->> 'k')::numeric,
        na   = (v_n ->> 'na')::numeric,
        no3  = (v_n ->> 'no3')::numeric,
        ph   = (v_n ->> 'ph')::numeric,
        ce   = (v_n ->> 'ce')::numeric,
        p    = (v_n ->> 'p')::numeric,
        observacion = v_n ->> 'observacion'
     where a.id = v_id
    returning * into v_fila;
    if v_fila.ph > 14 then
        raise exception 'El pH va de 0 a 14.' using errcode = '22023';
    end if;
    if coalesce(v_fila.ca, v_fila.k, v_fila.na, v_fila.no3, v_fila.ph, v_fila.ce, v_fila.p) is null then
        raise exception 'La muestra necesita al menos un resultado.' using errcode = '22023';
    end if;
    if to_jsonb(v_fila) = v_ant then
        return jsonb_build_object('cambio', false, 'registro', public._agm_an_sin_marcas(to_jsonb(v_fila)));
    end if;
    update public.agm_analisis set editado_en = now(), editado_por = (select auth.uid()) where id = v_id
    returning * into v_fila;
    return jsonb_build_object('cambio', true, 'registro', public._agm_an_sin_marcas(to_jsonb(v_fila)));
end $$;
revoke execute on function public.fn_agm_analisis_editar(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_editar(jsonb) to authenticated;

/** Eliminación lógica (tumba que AGL aplica). p = {id, motivo (≥ 10 letras)}. Mismos permisos que editar. -> {id, eliminado_en} */
create or replace function public.fn_agm_analisis_eliminar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_id     uuid := nullif(p ->> 'id', '')::uuid;
    v_motivo text := btrim(coalesce(p ->> 'motivo', ''));
    v_a      public.agm_analisis%rowtype;
    v_zona   uuid;
    v_cuando timestamptz := now();
begin
    perform public._agm_an_exigir_sesion();
    if v_id is null then
        raise exception 'Indica la muestra a eliminar.' using errcode = '22023';
    end if;
    if char_length(v_motivo) < 10 then
        raise exception 'Explica por qué se elimina (mínimo 10 letras).' using errcode = '22023';
    end if;
    select * into v_a from public.agm_analisis where id = v_id for update;
    if not found or v_a.eliminado_en is not null then
        raise exception 'La muestra no existe o ya fue eliminada.' using errcode = '22023';
    end if;
    select coalesce(e.zona_id, tc.zona_id) into v_zona
      from public.turnos_ciclo tc left join public.estaciones_riego e on e.id = tc.estacion_id where tc.id = v_a.turno_ciclo_id;
    if not public._agm_an_puede_editar(v_a.creado_por, v_zona) then
        raise exception 'No puedes eliminar esta muestra (solo quien la registró, quien configura la zona o el administrador).'
            using errcode = '42501';
    end if;
    update public.agm_analisis set eliminado_en = v_cuando, eliminado_por = (select auth.uid()), eliminado_motivo = v_motivo
     where id = v_id;
    return jsonb_build_object('id', v_id, 'eliminado_en', v_cuando);
end $$;
revoke execute on function public.fn_agm_analisis_eliminar(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_eliminar(jsonb) to authenticated;

/**
 * Lista paginada de muestras visibles: zonas con «Ver resultados» o «Registrar» (o «Configurar»), o administrador.
 * p = {temporada?, zonas?: [uuid], turnos?: [turno_ciclo_id], tipos?: [codigo], ddts?: [int], variedades?: [text],
 *      desde?, hasta?, solo_activos? (bool), limite? (1..1000, 100), pagina? (desde 0), orden? 'desc' (fecha) | 'asc'}
 * -> {total, limite, pagina, filas: [{id, tipo, tipo_nombre, turno_ciclo_id, turno, temporada, ciclo, fecha_siembra, area_mz,
 *     zona_id, zona, fecha, ddt, ca, k, na, no3, ph, ce, p, observacion, origen, creado_en, creado_por_nombre,
 *     editado_en, editado_por_nombre, variedad (primera), variedades, lotes:[{lote,nombre,variedad}], puede_editar}]}
 */
create or replace function public.fn_agm_analisis_listar(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_p      jsonb := coalesce(p, '{}'::jsonb);
    v_lim    integer := least(greatest(coalesce(nullif(v_p ->> 'limite', '')::integer, 100), 1), 1000);
    v_pag    integer := greatest(coalesce(nullif(v_p ->> 'pagina', '')::integer, 0), 0);
    v_asc    boolean := lower(coalesce(v_p ->> 'orden', 'desc')) = 'asc';
    v_temp   text := nullif(btrim(v_p ->> 'temporada'), '');
    v_desde  date := nullif(v_p ->> 'desde', '')::date;
    v_hasta  date := nullif(v_p ->> 'hasta', '')::date;
    v_act    boolean := coalesce((v_p ->> 'solo_activos')::boolean, false);
    v_zonas  uuid[];
    v_turnos uuid[];
    v_tipos  text[];
    v_ddts   integer[];
    v_vars   text[];
    v_z_vis  uuid[];
    v_z_reg  uuid[];
    v_z_conf uuid[];
    v_admin  boolean;
    v_yo     uuid := (select auth.uid());
    v_total  integer;
    v_filas  jsonb;
begin
    perform public._agm_an_exigir_sesion();
    v_admin  := public.fn_es_admin();
    v_z_reg  := public._agm_an_zonas('registrar');
    v_z_conf := public._agm_an_zonas('configurar');
    v_z_vis  := public._agm_an_union(public._agm_an_union(public._agm_an_zonas('ver_resultados'), v_z_reg), v_z_conf);
    if v_z_vis is not null and cardinality(v_z_vis) = 0 then
        return jsonb_build_object('total', 0, 'limite', v_lim, 'pagina', v_pag, 'filas', '[]'::jsonb);
    end if;
    select array_agg(x::uuid) into v_zonas from jsonb_array_elements_text(case when jsonb_typeof(v_p -> 'zonas') = 'array' then v_p -> 'zonas' else '[]' end) x where x <> '';
    select array_agg(x::uuid) into v_turnos from jsonb_array_elements_text(case when jsonb_typeof(v_p -> 'turnos') = 'array' then v_p -> 'turnos' else '[]' end) x where x <> '';
    select array_agg(upper(x)) into v_tipos from jsonb_array_elements_text(case when jsonb_typeof(v_p -> 'tipos') = 'array' then v_p -> 'tipos' else '[]' end) x where x <> '';
    select array_agg(x::integer) into v_ddts from jsonb_array_elements_text(case when jsonb_typeof(v_p -> 'ddts') = 'array' then v_p -> 'ddts' else '[]' end) x where x ~ '^-?[0-9]+$';
    select array_agg(lower(btrim(x))) into v_vars from jsonb_array_elements_text(case when jsonb_typeof(v_p -> 'variedades') = 'array' then v_p -> 'variedades' else '[]' end) x where btrim(x) <> '';

    with base as (
        select a.id, a.fecha, a.ddt, tu.codigo as turno, coalesce(e.zona_id, tc.zona_id) as zona_id
          from public.agm_analisis a
          join public.turnos_ciclo tc on tc.id = a.turno_ciclo_id
          join public.turnos tu on tu.id = tc.turno_id
          left join public.estaciones_riego e on e.id = tc.estacion_id
         where a.eliminado_en is null
           and (v_z_vis is null or coalesce(e.zona_id, tc.zona_id) = any (v_z_vis))
           and (v_zonas is null or coalesce(e.zona_id, tc.zona_id) = any (v_zonas))
           and (v_turnos is null or a.turno_ciclo_id = any (v_turnos))
           and (v_tipos is null or a.tipo = any (v_tipos))
           and (v_ddts is null or a.ddt = any (v_ddts))
           and (v_temp is null or tc.temporada = v_temp)
           and (not v_act or tc.activo)
           and (v_desde is null or a.fecha >= v_desde)
           and (v_hasta is null or a.fecha <= v_hasta)
           and (v_vars is null or exists (select 1 from public.turno_lotes tl
                                           where tl.turno_ciclo_id = a.turno_ciclo_id and lower(btrim(tl.variedad)) = any (v_vars)))
    ), pg as (
        select b.id from base b
         order by case when v_asc then b.fecha end asc, case when not v_asc then b.fecha end desc, b.turno, b.id
         limit v_lim offset v_pag * v_lim
    )
    select (select count(*) from base),
           coalesce(jsonb_agg(jsonb_build_object(
               'id', a.id, 'tipo', a.tipo, 'tipo_nombre', ty.nombre, 'turno_ciclo_id', a.turno_ciclo_id, 'turno', tu.codigo,
               'temporada', tc.temporada, 'ciclo', tc.ciclo, 'fecha_siembra', tc.fecha_siembra, 'area_mz', tc.area_mz,
               'zona_id', z.id, 'zona', z.nombre, 'fecha', a.fecha, 'ddt', a.ddt,
               'ca', a.ca, 'k', a.k, 'na', a.na, 'no3', a.no3, 'ph', a.ph, 'ce', a.ce, 'p', a.p,
               'observacion', a.observacion, 'origen', a.origen, 'creado_en', a.creado_en,
               'creado_por_nombre', coalesce(pf.nombre, a.usuario_appsheet), 'editado_en', a.editado_en, 'editado_por_nombre', pe.nombre,
               'variedad', l.variedades -> 0, 'variedades', coalesce(l.variedades, '[]'::jsonb), 'lotes', coalesce(l.lotes, '[]'::jsonb),
               'puede_editar', v_admin
                               or (a.creado_por = v_yo and (v_z_reg is null or z.id = any (v_z_reg)))
                               or v_z_conf is null or z.id = any (v_z_conf))
               order by case when v_asc then a.fecha end asc, case when not v_asc then a.fecha end desc, tu.codigo, a.id), '[]'::jsonb)
      into v_total, v_filas
      from pg
      join public.agm_analisis a on a.id = pg.id
      join public.agm_analisis_tipos ty on ty.codigo = a.tipo
      join public.turnos_ciclo tc on tc.id = a.turno_ciclo_id
      join public.turnos tu on tu.id = tc.turno_id
      left join public.estaciones_riego e on e.id = tc.estacion_id
      left join public.zonas z on z.id = coalesce(e.zona_id, tc.zona_id)
      left join public.perfiles pf on pf.id = a.creado_por
      left join public.perfiles pe on pe.id = a.editado_por
      left join lateral (
          select jsonb_agg(jsonb_build_object('lote', tl.lote, 'nombre', tl.nombre, 'variedad', tl.variedad)
                           order by tl.orden nulls last, tl.lote) as lotes,
                 (select jsonb_agg(v.variedad order by v.o, v.variedad) from (
                      select tl2.variedad, min(coalesce(tl2.orden, 2147483647)) as o
                        from public.turno_lotes tl2 where tl2.turno_ciclo_id = a.turno_ciclo_id and tl2.variedad is not null
                       group by tl2.variedad) v) as variedades
            from public.turno_lotes tl where tl.turno_ciclo_id = a.turno_ciclo_id) l on true;
    return jsonb_build_object('total', coalesce(v_total, 0), 'limite', v_lim, 'pagina', v_pag, 'filas', v_filas);
end $$;
revoke execute on function public.fn_agm_analisis_listar(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_listar(jsonb) to authenticated;

-- ---------------------------------------------------------------- 9 · seguimiento semanal
/**
 * Semana (lunes a domingo, UTC-6) con los análisis programados: turno activo (temporada activa) × tipo activo × DDT plan
 * de la PRIMERA variedad del turno (si la variedad no tiene plan propio, el de '*'); fecha plan = siembra + DDT.
 * Hecho = hay muestra del mismo tipo con |DDT − DDT plan| ≤ 3; atrasado = sin muestra y ya pasó fecha plan + 3; si no, pendiente.
 * Visibles: zonas con «Ver» o «Registrar» (o administrador).
 * -> {lunes, domingo, hoy, filas:[{turno_ciclo_id, turno, zona_id, zona, ciclo, temporada, variedad, fecha_siembra, tipo,
 *     tipo_nombre, ddt_plan, fecha_plan, estado, muestra_id, muestra_fecha, muestra_ddt, puede_registrar}]}
 */
create or replace function public.fn_agm_analisis_seguimiento(p_lunes date default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_hoy   date := (now() at time zone 'America/Tegucigalpa')::date;
    v_lunes date := date_trunc('week', coalesce(p_lunes, (now() at time zone 'America/Tegucigalpa')::date))::date;
    v_dom   date;
    v_z_reg uuid[];
    v_z_vis uuid[];
    v_temp  text;
    v_filas jsonb;
begin
    perform public._agm_an_exigir_sesion();
    v_dom := v_lunes + 6;
    v_z_reg := public._agm_an_zonas('registrar');
    v_z_vis := public._agm_an_union(public._agm_an_zonas('ver'), v_z_reg);
    if v_z_vis is not null and cardinality(v_z_vis) = 0 then
        return jsonb_build_object('lunes', v_lunes, 'domingo', v_dom, 'hoy', v_hoy, 'filas', '[]'::jsonb);
    end if;
    select nombre into v_temp from public.temporadas where activa order by fecha_inicio desc nulls last limit 1;

    with t as (
        select tc.id, tu.codigo as turno, z.id as zona_id, z.nombre as zona, tc.ciclo, tc.temporada, tc.fecha_siembra,
               (select tl.variedad from public.turno_lotes tl
                 where tl.turno_ciclo_id = tc.id and tl.variedad is not null
                 order by tl.orden nulls last, tl.lote limit 1) as variedad
          from public.turnos_ciclo tc
          join public.turnos tu on tu.id = tc.turno_id
          left join public.estaciones_riego e on e.id = tc.estacion_id
          left join public.zonas z on z.id = coalesce(e.zona_id, tc.zona_id)
         where tc.activo and tc.fecha_siembra is not null
           and (v_temp is null or tc.temporada = v_temp)
           and (v_z_vis is null or z.id = any (v_z_vis))
           and tc.fecha_siembra <= v_dom
    ), pl as (
        select t.*, d.ddt as ddt_plan, t.fecha_siembra + d.ddt as fecha_plan
          from t
          join public.agm_analisis_ddt_plan d
            on d.variedad = case when exists (select 1 from public.agm_analisis_ddt_plan x where lower(x.variedad) = lower(t.variedad))
                                 then (select x.variedad from public.agm_analisis_ddt_plan x where lower(x.variedad) = lower(t.variedad) limit 1)
                                 else '*' end
         where t.fecha_siembra + d.ddt between v_lunes and v_dom
    )
    select coalesce(jsonb_agg(jsonb_build_object(
               'turno_ciclo_id', pl.id, 'turno', pl.turno, 'zona_id', pl.zona_id, 'zona', pl.zona, 'ciclo', pl.ciclo,
               'temporada', pl.temporada, 'variedad', pl.variedad, 'fecha_siembra', pl.fecha_siembra,
               'tipo', ty.codigo, 'tipo_nombre', ty.nombre, 'ddt_plan', pl.ddt_plan, 'fecha_plan', pl.fecha_plan,
               'estado', case when m.id is not null then 'hecho' when pl.fecha_plan + 3 < v_hoy then 'atrasado' else 'pendiente' end,
               'muestra_id', m.id, 'muestra_fecha', m.fecha, 'muestra_ddt', m.ddt,
               'puede_registrar', v_z_reg is null or pl.zona_id = any (v_z_reg))
               order by pl.fecha_plan, pl.zona, pl.turno, ty.orden), '[]'::jsonb)
      into v_filas
      from pl
      cross join public.agm_analisis_tipos ty
      left join lateral (
          select a.id, a.fecha, a.ddt from public.agm_analisis a
           where a.turno_ciclo_id = pl.id and a.tipo = ty.codigo and a.eliminado_en is null
             and a.ddt is not null and abs(a.ddt - pl.ddt_plan) <= 3
           order by abs(a.ddt - pl.ddt_plan), a.fecha limit 1) m on true
     where ty.activo;
    return jsonb_build_object('lunes', v_lunes, 'domingo', v_dom, 'hoy', v_hoy, 'temporada', v_temp, 'filas', v_filas);
end $$;
revoke execute on function public.fn_agm_analisis_seguimiento(date) from public, anon;
grant  execute on function public.fn_agm_analisis_seguimiento(date) to authenticated;

-- ---------------------------------------------------------------- 10 · AGL: exportar, confirmar, purgar, histórico
/**
 * Lo «por bajar» (nunca confirmado o cambiado desde la confirmación), incluidas las tumbas. Conexión AGL · ver.
 * Contrato con AGL (igual que fn_agm_exportar de la 122):
 * p = {limite? (1..1000, 200), despues_de? (cursor = id texto)}
 * -> {generado, hay_mas, siguiente, cuantos, sha256_lote, filas:[{cursor, id, huella, texto}]}
 *    texto = _agm_an_doc (id, tipo, turno_ciclo_id = agl_id, fecha, ddt, ca…p, observacion, origen, id_appsheet,
 *            usuario_appsheet, creado_por(+_email), creado_en, editado_por(+_email), editado_en, eliminado_en,
 *            eliminado_por(+_email), motivo_eliminacion, turno, ciclo, temporada, zona, variedad)
 *    huella = sha256 hex de texto; sha256_lote = sha256 de las huellas unidas con '|', ordenadas por cursor (collate "C").
 */
create or replace function public.fn_agm_analisis_exportar(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_p    jsonb := coalesce(p, '{}'::jsonb);
    v_lim  integer := least(greatest(coalesce(nullif(v_p ->> 'limite', '')::integer, 200), 1), 1000);
    v_desp text := nullif(v_p ->> 'despues_de', '');
    v_mas  boolean;
    v_filas jsonb;
    v_sig  text;
    v_n    integer;
    v_lote text;
begin
    perform public._agm_exigir_agl('ver');
    with d as (
        select a.id, a.id::text as cursor, public._agm_an_doc(a) as doc, a.huella as hg, a.bajado_a_agl_en as bj
          from public.agm_analisis a
         where (v_desp is null or a.id::text collate "C" > v_desp collate "C")
    ), f as (
        select d.id, d.cursor, d.doc::text as texto, encode(sha256(convert_to(d.doc::text, 'UTF8')), 'hex') as huella
          from d
         where d.bj is null or d.hg is distinct from encode(sha256(convert_to(d.doc::text, 'UTF8')), 'hex')
         order by d.cursor collate "C"
         limit v_lim + 1
    ), lim as (
        select * from f order by cursor collate "C" limit v_lim
    )
    select (select count(*) > v_lim from f),
           coalesce(jsonb_agg(jsonb_build_object('cursor', l.cursor, 'id', l.id, 'huella', l.huella, 'texto', l.texto)
                              order by l.cursor collate "C"), '[]'::jsonb),
           max(l.cursor collate "C"), count(*),
           encode(sha256(convert_to(coalesce(string_agg(l.huella, '|' order by l.cursor collate "C"), ''), 'UTF8')), 'hex')
      into v_mas, v_filas, v_sig, v_n, v_lote
      from lim l;
    return jsonb_build_object('generado', now(), 'hay_mas', coalesce(v_mas, false), 'siguiente', v_sig,
                              'cuantos', v_n, 'sha256_lote', v_lote, 'filas', v_filas);
end $$;
revoke execute on function public.fn_agm_analisis_exportar(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_exportar(jsonb) to authenticated;

/**
 * AGL confirma lo que guardó. p = {lote: [{id, huella}], cuantos?, sha256_lote?} (también acepta el arreglo solo).
 * Si viene sha256_lote y no coincide con las huellas recibidas (o cuantos no coincide), se rechaza TODO el lote.
 * La base recalcula la huella de cada muestra: si coincide, marca bajado_a_agl_en y huella; si cambió entre la lectura y
 * la confirmación, va a «rechazadas» y queda por bajar. Conexión AGL · publicar.
 * -> {confirmadas:[id], rechazadas:[id], error?}
 */
create or replace function public.fn_agm_analisis_confirmar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_lote jsonb := case when jsonb_typeof(p) = 'array' then p else p -> 'lote' end;
    v_sha  text := case when jsonb_typeof(p) = 'object' then nullif(p ->> 'sha256_lote', '') end;
    v_cuan integer := case when jsonb_typeof(p) = 'object' then nullif(p ->> 'cuantos', '')::integer end;
    v_ok   jsonb;
    v_mal  jsonb;
begin
    perform public._agm_exigir_agl('publicar');
    if jsonb_typeof(v_lote) is distinct from 'array' then
        raise exception 'Se esperaba {lote: [{id, huella}]}.' using errcode = '22023';
    end if;
    if (v_cuan is not null and v_cuan <> jsonb_array_length(v_lote))
       or (v_sha is not null and v_sha <> (
            select encode(sha256(convert_to(coalesce(string_agg(e ->> 'huella', '|' order by (e ->> 'id') collate "C"), ''), 'UTF8')), 'hex')
              from jsonb_array_elements(v_lote) e)) then
        return jsonb_build_object('confirmadas', '[]'::jsonb,
                                  'rechazadas', coalesce((select jsonb_agg(e -> 'id') from jsonb_array_elements(v_lote) e), '[]'::jsonb),
                                  'error', 'El lote no coincide (cuantos o sha256_lote).');
    end if;
    with x as (
        select nullif(e ->> 'id', '')::uuid as id, e ->> 'huella' as huella from jsonb_array_elements(v_lote) e
    ), u as (
        update public.agm_analisis a set bajado_a_agl_en = now(), huella = x.huella
          from x
         where a.id = x.id and x.huella is not null and public._agm_an_huella(a) = x.huella
        returning a.id
    )
    select coalesce((select jsonb_agg(u.id) from u), '[]'::jsonb),
           coalesce((select jsonb_agg(x.id) from x where not exists (select 1 from u where u.id = x.id)), '[]'::jsonb)
      into v_ok, v_mal;
    return jsonb_build_object('confirmadas', v_ok, 'rechazadas', v_mal);
end $$;
revoke execute on function public.fn_agm_analisis_confirmar(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_confirmar(jsonb) to authenticated;

/**
 * Purga lo confirmado cuya huella sigue igual y que pasó la retención (agm_bajada_config), SOLO si es tumba o su turno ya
 * no está activo (Terminar ciclo). Una muestra de un turno activo se queda. Conexión AGL · publicar.
 * p = {limite? (1..5000, 500), retencion_dias?} -> {analisis, hay_mas, retencion_dias}
 */
create or replace function public.fn_agm_analisis_purgar(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_p   jsonb := coalesce(p, '{}'::jsonb);
    v_lim integer := least(greatest(coalesce(nullif(v_p ->> 'limite', '')::integer, 500), 1), 5000);
    v_ret integer;
    v_n   integer;
    v_mas boolean;
begin
    perform public._agm_exigir_agl('publicar');
    select retencion_dias into v_ret from public.agm_bajada_config where id;
    v_ret := greatest(coalesce(v_ret, 7), coalesce(nullif(v_p ->> 'retencion_dias', '')::integer, 0));
    with c as (
        select a.id from public.agm_analisis a
          join public.turnos_ciclo tc on tc.id = a.turno_ciclo_id
         where a.bajado_a_agl_en is not null and a.huella is not null
           and a.bajado_a_agl_en < now() - make_interval(days => v_ret)
           and (a.eliminado_en is not null or not tc.activo)
           and public._agm_an_huella(a) = a.huella
         order by a.id
         limit v_lim + 1
    ), d as (
        delete from public.agm_analisis a
         where a.id in (select id from c order by id limit v_lim)
        returning a.id
    )
    select (select count(*) from d), (select count(*) > v_lim from c) into v_n, v_mas;
    return jsonb_build_object('analisis', v_n, 'hay_mas', coalesce(v_mas, false) and v_n > 0, 'retencion_dias', v_ret);
end $$;
revoke execute on function public.fn_agm_analisis_purgar(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_purgar(jsonb) to authenticated;

-- fn_agm_purgar_bajadas (125) queda envuelta: purga también los análisis (AGL no tiene que llamar nada nuevo).
do $$
begin
    if not exists (select 1 from pg_proc where proname = '_agm_purgar_bajadas_125' and pronamespace = 'public'::regnamespace) then
        alter function public.fn_agm_purgar_bajadas(jsonb) rename to _agm_purgar_bajadas_125;
    elsif exists (select 1 from pg_proc p where p.proname = 'fn_agm_purgar_bajadas' and p.pronamespace = 'public'::regnamespace
                     and position('171:envoltura' in pg_get_functiondef(p.oid)) = 0) then
        -- se volvió a correr la 125: su versión nueva pasa a ser la base
        drop function public._agm_purgar_bajadas_125(jsonb);
        alter function public.fn_agm_purgar_bajadas(jsonb) rename to _agm_purgar_bajadas_125;
    end if;
end $$;
revoke execute on function public._agm_purgar_bajadas_125(jsonb) from public, anon, authenticated;

create or replace function public.fn_agm_purgar_bajadas(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
-- 171:envoltura
declare
    v_base jsonb;
    v_an   jsonb;
begin
    v_base := public._agm_purgar_bajadas_125(p);
    v_an := public.fn_agm_analisis_purgar(p);
    return v_base || jsonb_build_object('analisis', v_an -> 'analisis',
                                        'hay_mas', coalesce((v_base ->> 'hay_mas')::boolean, false) or coalesce((v_an ->> 'hay_mas')::boolean, false));
end $$;
revoke execute on function public.fn_agm_purgar_bajadas(jsonb) from public, anon;
grant  execute on function public.fn_agm_purgar_bajadas(jsonb) to authenticated;

/**
 * Histórico de AppSheet (hoja RegistroAnalisis), Conexión AGL · publicar.
 * p = {registros (o muestras): [{id_appsheet, tipo (código o nombre: Extractor/Savia), fecha, turno_ciclo_id (= turnos_ciclo.agl_id),
 *                  usuario_appsheet, ca…p, observacion?, creado_en?, lotes?: [{lote,nombre?,area_mz?,variedad?,orden?}]}],
 *      mapa_usuarios: {usuarioAppSheet: 'correo@…'}}
 * id = _agm_an_uuid_appsheet(id_appsheet) = sha256('agm_analisis_appsheet:' || id_appsheet), 32 primeros hex en formato
 * uuid v5 (carácter 13 = '5'; carácter 17 = 8|9|a|b según los 2 bits bajos de ese hex), igual que _agm_uuid_appsheet (125).
 * Idempotente: lo ya cargado no se toca. Sin turno: no se carga. Sin autor: se carga igual (queda el
 * usuario de AppSheet como nombre) y se informa. Nacen «bajados» (AGL ya los tiene).
 * -> {insertadas, ya_existian, sin_usuario:[{id_appsheet, usuario_appsheet}], sin_turno:[{id_appsheet, turno}], invalidas:[{id_appsheet, error}]}
 */
create or replace function public.fn_agm_analisis_cargar_appsheet(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_mapa  jsonb;
    r       jsonb;
    v_idapp text;
    v_fecha date;
    v_tipo  text;
    v_tc    public.turnos_ciclo%rowtype;
    v_user  uuid;
    v_mail  text;
    v_id    uuid;
    v_ins   integer := 0;
    v_ya    integer := 0;
    v_sinu  jsonb := '[]'::jsonb;
    v_sint  jsonb := '[]'::jsonb;
    v_inv   jsonb := '[]'::jsonb;
    v_ca numeric; v_k numeric; v_na numeric; v_no3 numeric; v_ph numeric; v_ce numeric; v_p numeric;
    v_lista jsonb;
    v_creado timestamptz;
begin
    perform public._agm_exigir_agl('publicar');
    v_lista := coalesce(p -> 'registros', p -> 'muestras');
    if jsonb_typeof(v_lista) is distinct from 'array' then
        raise exception 'Se esperaba {registros: [...], mapa_usuarios: {...}}.' using errcode = '22023';
    end if;
    select coalesce(jsonb_object_agg(lower(btrim(k)), lower(btrim(v))), '{}'::jsonb) into v_mapa
      from jsonb_each_text(coalesce(p -> 'mapa_usuarios', '{}'::jsonb)) as t(k, v);

    for r in select x from jsonb_array_elements(v_lista) x loop
        v_idapp := nullif(btrim(r ->> 'id_appsheet'), '');
        begin
            if v_idapp is null then
                v_inv := v_inv || jsonb_build_object('id_appsheet', null, 'error', 'Falta id_appsheet.');
                continue;
            end if;
            v_id := public._agm_an_uuid_appsheet(v_idapp);
            if exists (select 1 from public.agm_analisis where id = v_id or id_appsheet = v_idapp) then
                v_ya := v_ya + 1;
                continue;
            end if;
            v_fecha := nullif(r ->> 'fecha', '')::date;
            if v_fecha is null then
                v_inv := v_inv || jsonb_build_object('id_appsheet', v_idapp, 'error', 'Falta la fecha.');
                continue;
            end if;
            select t.codigo into v_tipo from public.agm_analisis_tipos t
             where t.codigo = upper(btrim(coalesce(r ->> 'tipo', ''))) or lower(t.nombre) = lower(btrim(coalesce(r ->> 'tipo', '')))
             limit 1;
            if v_tipo is null then
                v_inv := v_inv || jsonb_build_object('id_appsheet', v_idapp, 'error', 'Tipo de muestra desconocido: ' || coalesce(r ->> 'tipo', '(vacío)'));
                continue;
            end if;
            select * into v_tc from public.turnos_ciclo where agl_id = nullif(btrim(r ->> 'turno_ciclo_id'), '');
            if not found then
                v_sint := v_sint || jsonb_build_object('id_appsheet', v_idapp, 'turno', r ->> 'turno_ciclo_id');
                continue;
            end if;
            v_ca := public._agm_an_valor(r, 'ca');   v_k := public._agm_an_valor(r, 'k');   v_na := public._agm_an_valor(r, 'na');
            v_no3 := public._agm_an_valor(r, 'no3'); v_ph := public._agm_an_valor(r, 'ph'); v_ce := public._agm_an_valor(r, 'ce');
            v_p := public._agm_an_valor(r, 'p');
            v_mail := v_mapa ->> lower(btrim(coalesce(r ->> 'usuario_appsheet', '')));
            v_user := null;
            if v_mail is not null then
                select u.id into v_user from auth.users u join public.perfiles pf on pf.id = u.id where lower(u.email) = v_mail limit 1;
            end if;
            if v_user is null then
                v_sinu := v_sinu || jsonb_build_object('id_appsheet', v_idapp, 'usuario_appsheet', r ->> 'usuario_appsheet');
            end if;
            begin
                v_creado := nullif(r ->> 'creado_en', '')::timestamptz;
            exception when others then
                v_creado := null;
            end;
            v_creado := coalesce(v_creado, ((v_fecha::timestamp + interval '12 hours') at time zone 'America/Tegucigalpa'));
            insert into public.agm_analisis (id, tipo, turno_ciclo_id, fecha, ddt, ca, k, na, no3, ph, ce, p, observacion,
                                             origen, id_appsheet, usuario_appsheet, creado_por, creado_en)
            values (v_id, v_tipo, v_tc.id, v_fecha, case when v_tc.fecha_siembra is not null then v_fecha - v_tc.fecha_siembra end,
                    v_ca, v_k, v_na, v_no3, v_ph, v_ce, v_p, nullif(btrim(coalesce(r ->> 'observacion', '')), ''),
                    'APPSHEET', v_idapp, nullif(btrim(r ->> 'usuario_appsheet'), ''), v_user, v_creado)
            on conflict do nothing;
            -- sentencia aparte: ya ve la fila
            update public.agm_analisis a set bajado_a_agl_en = now(), huella = public._agm_an_huella(a) where a.id = v_id;
            v_ins := v_ins + 1;
            if jsonb_typeof(r -> 'lotes') = 'array' and not exists (select 1 from public.turno_lotes where turno_ciclo_id = v_tc.id) then
                begin
                    perform public._agm_poner_lotes(v_tc.id, r -> 'lotes', false);
                exception when others then null;
                end;
            end if;
        exception when others then
            v_inv := v_inv || jsonb_build_object('id_appsheet', v_idapp, 'error', sqlerrm);
        end;
    end loop;
    return jsonb_build_object('insertadas', v_ins, 'ya_existian', v_ya, 'sin_usuario', v_sinu, 'sin_turno', v_sint, 'invalidas', v_inv);
end $$;
revoke execute on function public.fn_agm_analisis_cargar_appsheet(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_cargar_appsheet(jsonb) to authenticated;

notify pgrst, 'reload schema';
