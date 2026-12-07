-- =====================================================================
-- 199 · LABORES CULTURALES (Campo) · catálogo publicado por AGL + registro diario por lote
--
-- Diseño y contrato: docs/superpowers/specs/2026-12-06-labores-culturales-design.md
--   1. Pantalla `labores_culturales` (ruta (la `labores` ya es Control de Labores de maquinaria) /labores-culturales, módulo Campo, fuera del menú) con acciones ver, registrar y anular.
--      Sin concesiones: la reparte el usuario en Permisos. Administrador por fn_es_admin(). Alcance por zona (como la 171).
--   2. lab_catalogo: lo manda AGL (fn_lab_publicar_catalogo). El PLAN NO se guarda: se calcula = catálogo × lotes de cada
--      turno activo (fecha = siembra + DDT; jornales = jornal_mz × mz del lote). Una labor aplica si sus listas
--      ciclos/variedades/zonas (vacías = todas) contienen el ciclo, la variedad del lote y la zona del turno, comparando
--      igual que `labor_aplica` de AGL (planificador_datos._k): sin tildes, mayúsculas, espacios ni guiones.
--   3. lab_registros: un evento = lote + fecha + labor (personas, mz). `fuera_plan` lo calcula la base.
--   4. AGL baja (fn_lab_exportar con huella sha256), confirma (fn_lab_confirmar) y purga (fn_lab_purgar, enganchada a
--      fn_agm_purgar_bajadas como la 171). Tablas sin acceso directo: solo funciones security definer.
--
-- Requiere 125 y 171 (turno_lotes con variedad, _agm_exigir_agl, _agm_an_zonas/_agm_an_union, envoltura de purga).
-- Idempotente. Todo UPDATE/DELETE con WHERE.
-- RE-CORRIDAS: si se vuelve a correr la 125 o la 171 (redefinen fn_agm_purgar_bajadas) → CORRER LA 199 OTRA VEZ.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

do $$
begin
    if to_regclass('public.turno_lotes') is null
       or to_regprocedure('public._agm_exigir_agl(text)') is null
       or to_regprocedure('public._agm_an_union(uuid[],uuid[])') is null
       or to_regprocedure('public._agm_purgar_bajadas_125(jsonb)') is null
       or to_regprocedure('public.fn_agm_purgar_bajadas(jsonb)') is null
       or to_regprocedure('public._agm_num(jsonb,text)') is null
       or to_regclass('public.agm_bajada_config') is null then
        raise exception '199: faltan migraciones anteriores (125, 171).';
    end if;
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'turno_lotes' and column_name = 'variedad') then
        raise exception '199: falta correr antes la 171.';
    end if;
end $$;

-- ---------------------------------------------------------------- 1 · acciones y pantalla
insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel) values
    ('ver',      'Ver',      'Ver los registros.',        10, false, 1),
    ('registrar','Registrar','Crear registros nuevos.',   20, true,  2),
    ('anular',   'Anular',   'Anular registros hechos por otra persona.', 60, true, 3)
on conflict (codigo) do nothing;

insert into public.pantallas (codigo, nombre, descripcion, ruta, orden, acciones, modulo, en_menu, etiquetas_alcance) values
    ('labores_culturales', 'Labores Culturales',
     'Cronograma de labores por lote (plan por DDT que publica AGL) y registro diario de personas y manzanas avanzadas. Alcance «zonal» = los turnos de sus zonas.',
     '/labores-culturales', 133, array['ver','registrar','anular'], 'Campo', false,
     '{"global": "Todas las zonas", "zonal": "Sus zonas", "propietario": "Zonas de sus estaciones"}'::jsonb)
on conflict (codigo) do update
set nombre = excluded.nombre, descripcion = excluded.descripcion, ruta = excluded.ruta,
    modulo = coalesce(public.pantallas.modulo, excluded.modulo),
    etiquetas_alcance = coalesce(public.pantallas.etiquetas_alcance, excluded.etiquetas_alcance);
update public.pantallas
   set acciones = acciones || (select array_agg(a) from unnest(array['ver','registrar','anular']) a
                                where not (a = any(public.pantallas.acciones)))
 where codigo = 'labores_culturales'
   and not (array['ver','registrar','anular'] <@ acciones);
-- Sin concesiones: el usuario la reparte en Permisos.

-- ---------------------------------------------------------------- 2 · tablas
create table if not exists public.lab_catalogo (
    id             text primary key,                         -- código de la labor (AGL)
    nombre         text not null,
    ddt            integer not null,                          -- DDT negativo = antes del trasplante (ej. -7)
    jornal_mz      numeric(12,4) not null default 0 check (jornal_mz >= 0),
    ciclos         text[] not null default '{}',
    variedades     text[] not null default '{}',
    zonas          text[] not null default '{}',
    activo         boolean not null default true,
    nota           text,
    actualizado_at timestamptz not null default now()
);

create table if not exists public.lab_registros (
    id               uuid primary key,                        -- lo genera la pantalla (reenvío idempotente)
    turno_ciclo_id   uuid not null references public.turnos_ciclo(id),
    lote             text not null,
    labor_id         text not null references public.lab_catalogo(id) on update cascade,
    fecha            date not null,                           -- día de la labor (UTC-6)
    personas         numeric(12,2) not null check (personas >= 0),
    area_mz          numeric(12,3) not null check (area_mz >= 0),
    fuera_plan       boolean not null default false,
    nota             text,
    creado_por       uuid,
    creado_en        timestamptz not null default now(),
    eliminado_at     timestamptz,
    eliminado_por    uuid,
    eliminado_motivo text,
    bajado_a_agl_en  timestamptz,
    huella           text
);
create index if not exists idx_lab_reg_turno_fecha on public.lab_registros (turno_ciclo_id, fecha);
create index if not exists idx_lab_reg_lote on public.lab_registros (turno_ciclo_id, lote, labor_id, fecha);

-- DDT de -400 a 400 (negativo = antes del trasplante). Reemplaza el límite 0..400 de la primera versión.
alter table public.lab_catalogo drop constraint if exists lab_catalogo_ddt_check;
alter table public.lab_catalogo add constraint lab_catalogo_ddt_check check (ddt between -400 and 400);
alter table public.lab_catalogo  enable row level security;
alter table public.lab_registros enable row level security;
revoke all on public.lab_catalogo, public.lab_registros from anon, authenticated;

-- ---------------------------------------------------------------- 3 · ayudas
/** Llave tolerante, igual que planificador_datos._k de AGL: minúsculas, sin tildes, solo letras y números. */
create or replace function public._lab_k(t text)
returns text language sql immutable set search_path = public, pg_temp as $$
    select regexp_replace(
               translate(lower(coalesce(t, '')),
                         'áàäâãåéèëêíìïîóòöôõúùüûñç', 'aaaaaaeeeeiiiiooooouuuunc'),
               '[^a-z0-9]', '', 'g')
$$;
revoke execute on function public._lab_k(text) from public, anon, authenticated;

/** Lista vacía = todas; si no, ¿contiene el valor (comparación tolerante)? */
create or replace function public._lab_en_lista(p_lista text[], p_valor text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
    select coalesce(cardinality(p_lista), 0) = 0
        or exists (select 1 from unnest(p_lista) x where public._lab_k(x) = public._lab_k(p_valor))
$$;
revoke execute on function public._lab_en_lista(text[], text) from public, anon, authenticated;

/** ¿La labor (activa) aplica a ese ciclo, variedad y zona (nombre o id)? Misma regla que labor_aplica de AGL. */
create or replace function public._lab_aplica(p_labor text, p_ciclo text, p_variedad text, p_zona_nombre text, p_zona_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select exists (
        select 1 from public.lab_catalogo c
         where c.id = p_labor and c.activo
           and public._lab_en_lista(c.ciclos, p_ciclo)
           and public._lab_en_lista(c.variedades, p_variedad)
           and (coalesce(cardinality(c.zonas), 0) = 0
                or exists (select 1 from unnest(c.zonas) z
                            where public._lab_k(z) = public._lab_k(p_zona_nombre)
                               or (p_zona_id is not null and public._lab_k(z) = public._lab_k(p_zona_id::text)))))
$$;
revoke execute on function public._lab_aplica(text, text, text, text, uuid) from public, anon, authenticated;

create or replace function public._lab_exigir_sesion()
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.' using errcode = '42501';
    end if;
end $$;
revoke execute on function public._lab_exigir_sesion() from public, anon, authenticated;

/** Zonas donde la persona puede hacer ESTA acción de Labores. null = todas; '{}' = ninguna. Reglas de la 156/158/171. */
create or replace function public._lab_zonas(p_accion text)
returns uuid[] language sql stable security definer set search_path = public, pg_temp as $$
    select case
        when public.fn_es_admin() then null::uuid[]
        when not public.fn_tiene_permiso('labores_culturales', p_accion) then '{}'::uuid[]
        else case public.fn_mi_alcance('labores_culturales', p_accion)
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
revoke execute on function public._lab_zonas(text) from public, anon, authenticated;

/** ¿Puede ESTA acción en ESTA zona? (una sola fila). */
create or replace function public._lab_puede_zona(p_zona uuid, p_accion text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select zs is null or (p_zona is not null and p_zona = any (zs)) from (select public._lab_zonas(p_accion) as zs) x
$$;
revoke execute on function public._lab_puede_zona(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- 4 · AGL publica el catálogo
/**
 * p = {labores: [{codigo, nombre, ddt, jornal_mz, ciclos?, variedades?, zonas?, activo?, nota?}], reemplazar?: bool}
 * Con reemplazar = true, las labores que NO vienen quedan inactivas (no se borran: pueden tener registros).
 * -> {publicadas, desactivadas, omitidos:[{dato, error}]}
 */
create or replace function public.fn_lab_publicar_catalogo(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    x      jsonb;
    v_cod  text;
    v_nom  text;
    v_ddt  integer;
    v_jor  numeric;
    v_n    integer := 0;
    v_des  integer := 0;
    v_inv  jsonb := '[]'::jsonb;
    v_vistos text[] := '{}';
    v_rep  boolean;
begin
    perform public._agm_exigir_agl('publicar');
    p := coalesce(p, '{}'::jsonb);
    if jsonb_typeof(p -> 'labores') is distinct from 'array' then
        raise exception 'Se esperaba {labores: [...]}.' using errcode = '22023';
    end if;
    v_rep := coalesce((p ->> 'reemplazar')::boolean, false);
    for x in select e from jsonb_array_elements(p -> 'labores') e loop
        begin
            v_cod := nullif(btrim(coalesce(x ->> 'codigo', '')), '');
            v_nom := nullif(btrim(coalesce(x ->> 'nombre', '')), '');
            if v_cod is null or v_nom is null then
                v_inv := v_inv || jsonb_build_object('dato', x, 'error', 'Falta código o nombre.');
                continue;
            end if;
            if not (coalesce(x ->> 'ddt', '') ~ '^-?[0-9]+$') or abs((x ->> 'ddt')::integer) > 400 then
                v_inv := v_inv || jsonb_build_object('dato', v_cod, 'error', 'DDT inválido (-400 a 400).');
                continue;
            end if;
            v_ddt := (x ->> 'ddt')::integer;
            v_jor := coalesce(public._agm_num(x, 'jornal_mz'), 0);
            if v_jor < 0 or v_jor >= 100000000 then
                v_inv := v_inv || jsonb_build_object('dato', v_cod, 'error', 'Jornal por mz inválido.');
                continue;
            end if;
            insert into public.lab_catalogo (id, nombre, ddt, jornal_mz, ciclos, variedades, zonas, activo, nota, actualizado_at)
            values (v_cod, v_nom, v_ddt, v_jor,
                    coalesce(array(select btrim(t) from jsonb_array_elements_text(case when jsonb_typeof(x -> 'ciclos') = 'array' then x -> 'ciclos' else '[]' end) t where btrim(t) <> ''), '{}'),
                    coalesce(array(select btrim(t) from jsonb_array_elements_text(case when jsonb_typeof(x -> 'variedades') = 'array' then x -> 'variedades' else '[]' end) t where btrim(t) <> ''), '{}'),
                    coalesce(array(select btrim(t) from jsonb_array_elements_text(case when jsonb_typeof(x -> 'zonas') = 'array' then x -> 'zonas' else '[]' end) t where btrim(t) <> ''), '{}'),
                    coalesce((x ->> 'activo')::boolean, true), nullif(btrim(coalesce(x ->> 'nota', '')), ''), now())
            on conflict (id) do update
               set nombre = excluded.nombre, ddt = excluded.ddt, jornal_mz = excluded.jornal_mz, ciclos = excluded.ciclos,
                   variedades = excluded.variedades, zonas = excluded.zonas, activo = excluded.activo, nota = excluded.nota,
                   actualizado_at = now();
            v_vistos := v_vistos || v_cod;
            v_n := v_n + 1;
        exception when others then
            v_inv := v_inv || jsonb_build_object('dato', v_cod, 'error', sqlerrm);
        end;
    end loop;
    if v_rep then
        update public.lab_catalogo set activo = false, actualizado_at = now()
         where activo and not (id = any (v_vistos));
        get diagnostics v_des = row_count;
    end if;
    return jsonb_build_object('publicadas', v_n, 'desactivadas', v_des, 'omitidos', v_inv);
end $$;
revoke execute on function public.fn_lab_publicar_catalogo(jsonb) from public, anon;
grant  execute on function public.fn_lab_publicar_catalogo(jsonb) to authenticated;

-- ---------------------------------------------------------------- 5 · estado para la pantalla
/**
 * Lo que ve la persona (turnos activos, no archivados, de la temporada activa si hay; zonas con «Ver» o «Registrar»).
 * -> {hoy, temporada,
 *     catalogo: [{id, nombre, ddt, jornal_mz, ciclos, variedades, zonas, nota}]  (solo activas),
 *     lotes: [{turno_ciclo_id, turno, lote, nombre, variedad, orden, zona, zona_id, area_mz, fecha_siembra, ciclo, puede_registrar}],
 *     registros: [{id, turno_ciclo_id, lote, labor_id, fecha, personas, area_mz, fuera_plan, nota, creado_por_nombre, creado_en}]}
 */
create or replace function public.fn_lab_estado()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_hoy   date := (now() at time zone 'America/Tegucigalpa')::date;
    v_z_reg uuid[];
    v_z_vis uuid[];
    v_temp  text;
begin
    perform public._lab_exigir_sesion();
    v_z_reg := public._lab_zonas('registrar');
    v_z_vis := public._agm_an_union(public._lab_zonas('ver'), v_z_reg);
    if v_z_vis is not null and cardinality(v_z_vis) = 0 then
        raise exception 'No tienes acceso a Labores Culturales.' using errcode = '42501';
    end if;
    select nombre into v_temp from public.temporadas where activa order by fecha_inicio desc nulls last limit 1;
    return (
        with t as (
            select tc.id, tu.codigo as turno, tc.ciclo, tc.fecha_siembra, z.id as zona_id, z.nombre as zona
              from public.turnos_ciclo tc
              join public.turnos tu on tu.id = tc.turno_id
              left join public.estaciones_riego e on e.id = tc.estacion_id
              left join public.zonas z on z.id = coalesce(e.zona_id, tc.zona_id)
             where tc.activo and tc.archivado_at is null
               and (v_temp is null or tc.temporada = v_temp)
               and (v_z_vis is null or z.id = any (v_z_vis))
        )
        select jsonb_build_object(
            'hoy', v_hoy, 'temporada', v_temp,
            'catalogo', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'ddt', c.ddt,
                                       'jornal_mz', c.jornal_mz, 'ciclos', to_jsonb(c.ciclos), 'variedades', to_jsonb(c.variedades),
                                       'zonas', to_jsonb(c.zonas), 'nota', c.nota) order by c.ddt, c.nombre)
                                    from public.lab_catalogo c where c.activo), '[]'::jsonb),
            'lotes', coalesce((select jsonb_agg(jsonb_build_object(
                                       'turno_ciclo_id', t.id, 'turno', t.turno, 'lote', tl.lote, 'nombre', tl.nombre,
                                       'variedad', tl.variedad, 'orden', tl.orden, 'zona', t.zona, 'zona_id', t.zona_id,
                                       'area_mz', tl.area_mz, 'fecha_siembra', t.fecha_siembra, 'ciclo', t.ciclo,
                                       'puede_registrar', v_z_reg is null or t.zona_id = any (v_z_reg))
                                       order by t.turno, tl.orden nulls last, tl.lote)
                                 from t join public.turno_lotes tl on tl.turno_ciclo_id = t.id), '[]'::jsonb),
            'registros', coalesce((select jsonb_agg(jsonb_build_object(
                                       'id', r.id, 'turno_ciclo_id', r.turno_ciclo_id, 'lote', r.lote, 'labor_id', r.labor_id,
                                       'fecha', r.fecha, 'personas', r.personas, 'area_mz', r.area_mz, 'fuera_plan', r.fuera_plan,
                                       'nota', r.nota, 'creado_por_nombre', pf.nombre, 'creado_en', r.creado_en)
                                       order by r.fecha desc, r.creado_en desc)
                                    from t
                                    join public.lab_registros r on r.turno_ciclo_id = t.id and r.eliminado_at is null
                                    left join public.perfiles pf on pf.id = r.creado_por), '[]'::jsonb))
    );
end $$;
revoke execute on function public.fn_lab_estado() from public, anon;
grant  execute on function public.fn_lab_estado() to authenticated;

-- ---------------------------------------------------------------- 6 · guardar y anular
/**
 * p = {id (uuid de la pantalla), turno_ciclo_id, lote, labor_id, fecha, personas, area_mz, nota?}
 * «Registrar» en la zona del turno. Idempotente por id. fuera_plan lo calcula la base.
 * -> {ya_existia, registro:{id, turno_ciclo_id, lote, labor_id, fecha, personas, area_mz, fuera_plan, nota, creado_en}}
 */
create or replace function public.fn_lab_guardar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_id    uuid := nullif(p ->> 'id', '')::uuid;
    v_fecha date := nullif(p ->> 'fecha', '')::date;
    v_lote  text := nullif(btrim(coalesce(p ->> 'lote', '')), '');
    v_labor text := nullif(btrim(coalesce(p ->> 'labor_id', '')), '');
    v_hoy   date := (now() at time zone 'America/Tegucigalpa')::date;
    v_tc    public.turnos_ciclo%rowtype;
    v_zona  uuid;
    v_znom  text;
    v_var   text;
    v_prev  public.lab_registros%rowtype;
    v_fila  public.lab_registros%rowtype;
    v_pers  numeric;
    v_area  numeric;
begin
    perform public._lab_exigir_sesion();
    if v_id is null or v_fecha is null or v_lote is null or v_labor is null then
        raise exception 'Faltan el identificador, el lote, la labor o la fecha.' using errcode = '22023';
    end if;
    select * into v_prev from public.lab_registros where id = v_id;
    if found then
        if v_prev.eliminado_at is not null then
            raise exception 'Este registro fue anulado y no se vuelve a guardar.' using errcode = '22023';
        end if;
        return jsonb_build_object('ya_existia', true, 'registro', jsonb_build_object(
            'id', v_prev.id, 'turno_ciclo_id', v_prev.turno_ciclo_id, 'lote', v_prev.lote, 'labor_id', v_prev.labor_id,
            'fecha', v_prev.fecha, 'personas', v_prev.personas, 'area_mz', v_prev.area_mz, 'fuera_plan', v_prev.fuera_plan,
            'nota', v_prev.nota, 'creado_en', v_prev.creado_en));
    end if;
    select * into v_tc from public.turnos_ciclo where id = nullif(p ->> 'turno_ciclo_id', '')::uuid;
    if not found then
        raise exception 'El turno no existe o ya no está publicado por AGL.' using errcode = '22023';
    end if;
    select z.id, z.nombre into v_zona, v_znom
      from (select 1) x left join public.estaciones_riego e on e.id = v_tc.estacion_id
      left join public.zonas z on z.id = coalesce(e.zona_id, v_tc.zona_id);
    if not public._lab_puede_zona(v_zona, 'registrar') then
        raise exception 'No tienes «Registrar» de Labores en la zona de este turno.' using errcode = '42501';
    end if;
    if not v_tc.activo or v_tc.archivado_at is not null then
        raise exception 'El turno ya fue terminado en AGL.' using errcode = '22023';
    end if;
    select tl.variedad into v_var from public.turno_lotes tl where tl.turno_ciclo_id = v_tc.id and tl.lote = v_lote;
    if not found then
        raise exception 'El lote % no pertenece a este turno.' , v_lote using errcode = '22023';
    end if;
    if not exists (select 1 from public.lab_catalogo where id = v_labor and activo) then
        raise exception 'La labor no existe en el catálogo o está inactiva.' using errcode = '22023';
    end if;
    if v_fecha > v_hoy then
        raise exception 'No se registran labores de días futuros.' using errcode = '22023';
    end if;
    if coalesce(p ->> 'personas', '') = '' or coalesce(p ->> 'area_mz', '') = '' then
        raise exception 'Escribe las personas y las manzanas avanzadas.' using errcode = '22023';
    end if;
    v_pers := public._agm_num(p, 'personas');
    v_area := public._agm_num(p, 'area_mz');
    if v_pers is null or v_area is null then
        raise exception 'Las personas y las manzanas deben ser números.' using errcode = '22023';
    end if;
    if v_pers < 0 or v_area < 0 or v_pers >= 1000000 or v_area >= 1000000 then
        raise exception 'Las personas y las manzanas están fuera de lo posible.' using errcode = '22003';
    end if;
    insert into public.lab_registros (id, turno_ciclo_id, lote, labor_id, fecha, personas, area_mz, fuera_plan, nota, creado_por)
    values (v_id, v_tc.id, v_lote, v_labor, v_fecha, v_pers, v_area,
            not public._lab_aplica(v_labor, v_tc.ciclo, v_var, v_znom, v_zona),
            nullif(btrim(coalesce(p ->> 'nota', '')), ''), (select auth.uid()))
    returning * into v_fila;
    return jsonb_build_object('ya_existia', false, 'registro', jsonb_build_object(
        'id', v_fila.id, 'turno_ciclo_id', v_fila.turno_ciclo_id, 'lote', v_fila.lote, 'labor_id', v_fila.labor_id,
        'fecha', v_fila.fecha, 'personas', v_fila.personas, 'area_mz', v_fila.area_mz, 'fuera_plan', v_fila.fuera_plan,
        'nota', v_fila.nota, 'creado_en', v_fila.creado_en));
end $$;
revoke execute on function public.fn_lab_guardar(jsonb) from public, anon;
grant  execute on function public.fn_lab_guardar(jsonb) to authenticated;

/**
 * Borrado lógico (tumba que AGL aplica). p = {id, motivo (≥ 10 letras)}.
 * Quien tenga «Anular» en la zona del turno, o el autor el mismo día (Honduras), o administrador.
 * Anular lo ya anulado devuelve ya_anulado = true. -> {id, eliminado_at, ya_anulado?}
 */
create or replace function public.fn_lab_anular(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_id     uuid := nullif(p ->> 'id', '')::uuid;
    v_motivo text := btrim(coalesce(p ->> 'motivo', ''));
    v_r      public.lab_registros%rowtype;
    v_zona   uuid;
    v_hoy    date := (now() at time zone 'America/Tegucigalpa')::date;
    v_cuando timestamptz := now();
begin
    perform public._lab_exigir_sesion();
    if v_id is null then
        raise exception 'Indica el registro a anular.' using errcode = '22023';
    end if;
    select * into v_r from public.lab_registros where id = v_id for update;
    if not found then
        raise exception 'El registro no existe.' using errcode = '22023';
    end if;
    if v_r.eliminado_at is not null then
        return jsonb_build_object('id', v_id, 'eliminado_at', v_r.eliminado_at, 'ya_anulado', true);
    end if;
    select coalesce(e.zona_id, tc.zona_id) into v_zona
      from public.turnos_ciclo tc left join public.estaciones_riego e on e.id = tc.estacion_id where tc.id = v_r.turno_ciclo_id;
    if not (public.fn_es_admin()
            or public._lab_puede_zona(v_zona, 'anular')
            or (v_r.creado_por is not null and v_r.creado_por = (select auth.uid())
                and (v_r.creado_en at time zone 'America/Tegucigalpa')::date = v_hoy
                and public._lab_puede_zona(v_zona, 'registrar'))) then
        raise exception 'No puedes anular este registro (solo con «Anular» en la zona, o su autor el mismo día).'
            using errcode = '42501';
    end if;
    if char_length(v_motivo) < 10 then
        raise exception 'Explica por qué se anula (mínimo 10 letras).' using errcode = '22023';
    end if;
    update public.lab_registros set eliminado_at = v_cuando, eliminado_por = (select auth.uid()), eliminado_motivo = v_motivo
     where id = v_id;
    return jsonb_build_object('id', v_id, 'eliminado_at', v_cuando);
end $$;
revoke execute on function public.fn_lab_anular(jsonb) from public, anon;
grant  execute on function public.fn_lab_anular(jsonb) to authenticated;

-- ---------------------------------------------------------------- 7 · AGL: exportar, confirmar, purgar
/** Documento de un registro tal como lo baja AGL. turno_ciclo_id = agl_id del turno. Huella = sha256 hex de este documento como texto. */
create or replace function public._lab_doc(r public.lab_registros)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
    select jsonb_build_object(
        'id', r.id, 'turno_ciclo_id', tc.agl_id, 'lote', r.lote, 'labor_id', r.labor_id, 'labor', c.nombre, 'ddt', c.ddt,
        'fecha', r.fecha, 'personas', r.personas, 'area_mz', r.area_mz, 'fuera_plan', r.fuera_plan, 'nota', r.nota,
        'creado_por', r.creado_por, 'creado_por_email', (select lower(u.email) from auth.users u where u.id = r.creado_por),
        'creado_en', r.creado_en,
        'eliminado_at', r.eliminado_at, 'eliminado_por', r.eliminado_por,
        'eliminado_por_email', (select lower(u.email) from auth.users u where u.id = r.eliminado_por),
        'motivo_eliminacion', r.eliminado_motivo,
        'turno', tu.codigo, 'ciclo', tc.ciclo, 'temporada', tc.temporada, 'zona', z.nombre,
        'variedad', (select tl.variedad from public.turno_lotes tl where tl.turno_ciclo_id = tc.id and tl.lote = r.lote))
      from public.turnos_ciclo tc
      join public.turnos tu on tu.id = tc.turno_id
      left join public.estaciones_riego e on e.id = tc.estacion_id
      left join public.zonas z on z.id = coalesce(e.zona_id, tc.zona_id)
      left join public.lab_catalogo c on c.id = r.labor_id
     where tc.id = r.turno_ciclo_id
$$;
revoke execute on function public._lab_doc(public.lab_registros) from public, anon, authenticated;

create or replace function public._lab_huella(r public.lab_registros)
returns text language sql stable security definer set search_path = public, pg_temp as $$
    select encode(sha256(convert_to(public._lab_doc(r)::text, 'UTF8')), 'hex')
$$;
revoke execute on function public._lab_huella(public.lab_registros) from public, anon, authenticated;

/**
 * Lo «por bajar» (nunca confirmado o cambiado desde la confirmación), incluidas las tumbas. Conexión AGL · ver.
 * p = {limite? (1..1000, 200), despues_de? (cursor = id texto)}
 * -> {generado, hay_mas, siguiente, cuantos, sha256_lote, filas:[{cursor, id, huella, texto}]}
 *    huella = sha256 hex de texto; sha256_lote = sha256 de las huellas unidas con '|', ordenadas por cursor (collate "C").
 */
create or replace function public.fn_lab_exportar(p jsonb default '{}'::jsonb)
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
        select r.id, r.id::text as cursor, public._lab_doc(r) as doc, r.huella as hg, r.bajado_a_agl_en as bj
          from public.lab_registros r
         where (v_desp is null or r.id::text collate "C" > v_desp collate "C")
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
revoke execute on function public.fn_lab_exportar(jsonb) from public, anon;
grant  execute on function public.fn_lab_exportar(jsonb) to authenticated;

/**
 * AGL confirma lo que guardó. p = {lote: [{id, huella}], cuantos?, sha256_lote?} (también acepta el arreglo solo).
 * Si sha256_lote o cuantos no coinciden con lo recibido se rechaza TODO el lote. La base recalcula la huella de cada
 * registro: si coincide marca bajado_a_agl_en y huella; si cambió, va a «rechazadas». Conexión AGL · publicar.
 * -> {confirmadas:[id], rechazadas:[id], error?}
 */
create or replace function public.fn_lab_confirmar(p jsonb)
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
        update public.lab_registros r set bajado_a_agl_en = now(), huella = x.huella
          from x
         where r.id = x.id and x.huella is not null and public._lab_huella(r) = x.huella
        returning r.id
    )
    select coalesce((select jsonb_agg(u.id) from u), '[]'::jsonb),
           coalesce((select jsonb_agg(x.id) from x where not exists (select 1 from u where u.id = x.id)), '[]'::jsonb)
      into v_ok, v_mal;
    return jsonb_build_object('confirmadas', v_ok, 'rechazadas', v_mal);
end $$;
revoke execute on function public.fn_lab_confirmar(jsonb) from public, anon;
grant  execute on function public.fn_lab_confirmar(jsonb) to authenticated;

/**
 * Purga lo confirmado cuya huella sigue igual y que pasó la retención (agm_bajada_config), SOLO si es tumba o su turno ya
 * no está activo (o fue archivado). Un registro de un turno activo se queda. Conexión AGL · publicar.
 * p = {limite? (1..5000, 500), retencion_dias?} -> {labores, hay_mas, retencion_dias}
 */
create or replace function public.fn_lab_purgar(p jsonb default '{}'::jsonb)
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
        select r.id from public.lab_registros r
          join public.turnos_ciclo tc on tc.id = r.turno_ciclo_id
         where r.bajado_a_agl_en is not null and r.huella is not null
           and r.bajado_a_agl_en < now() - make_interval(days => v_ret)
           and (r.eliminado_at is not null or not tc.activo or tc.archivado_at is not null)
           and public._lab_huella(r) = r.huella
         order by r.id
         limit v_lim + 1
    ), d as (
        delete from public.lab_registros r
         where r.id in (select id from c order by id limit v_lim)
        returning r.id
    )
    select (select count(*) from d), (select count(*) > v_lim from c) into v_n, v_mas;
    return jsonb_build_object('labores', v_n, 'hay_mas', coalesce(v_mas, false) and v_n > 0, 'retencion_dias', v_ret);
end $$;
revoke execute on function public.fn_lab_purgar(jsonb) from public, anon;
grant  execute on function public.fn_lab_purgar(jsonb) to authenticated;

-- fn_agm_purgar_bajadas (125, envuelta por la 171) purga también las labores. Conserva la marca de la 171.
create or replace function public.fn_agm_purgar_bajadas(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
-- 171:envoltura
-- 199:labores
declare
    v_base jsonb;
    v_an   jsonb;
    v_lab  jsonb;
begin
    v_base := public._agm_purgar_bajadas_125(p);
    v_an := public.fn_agm_analisis_purgar(p);
    v_lab := public.fn_lab_purgar(p);
    return v_base || jsonb_build_object('analisis', v_an -> 'analisis', 'labores', v_lab -> 'labores',
                                        'hay_mas', coalesce((v_base ->> 'hay_mas')::boolean, false)
                                                   or coalesce((v_an ->> 'hay_mas')::boolean, false)
                                                   or coalesce((v_lab ->> 'hay_mas')::boolean, false));
end $$;
revoke execute on function public.fn_agm_purgar_bajadas(jsonb) from public, anon;
grant  execute on function public.fn_agm_purgar_bajadas(jsonb) to authenticated;

notify pgrst, 'reload schema';
