-- =====================================================================
-- 266 · FERTIRRIEGO · RIEGOS SIN FERTILIZANTE Y AGUA REGADA (huella hídrica)
-- =====================================================================
-- 1) `fert_riegos`: un registro por riego (varios por turno y día). La bitácora de la 91 (una fila por turno y día) no sirve
--    para esto porque se reemplaza. Entra por la misma cola sin señal: operación «riego».
--    Distancia entre camas: 1.80 m salvo que el turno tenga otra en `fert_turno_cinta`.
--    Distancia entre camas: 1.80 m salvo que el turno tenga otra en `fert_turno_cinta`.
-- 2) Motivos: los agrega cualquiera al registrar (van por nombre); el administrador los renombra y los une.
-- 3) `fert_turno_cinta`: solo las excepciones a 1.80 m. La distancia es un dato del turno en AGL (/TR02) y AGL la publica con
--    `fn_riego_publicar_camas`; en AgroNotificaciones solo se ve.
-- 4) Lectura por funciones propias (no cambia el estado del teléfono).
-- Idempotente. Parcha _fert_procesar, _fert_exigir_turno_vivo (102) y _fert_pruebas_borrar_todo (262): si se re-corren, volver a correr esta.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create or replace function public._riego_clave(t text) returns text language sql immutable as $$
    select btrim(regexp_replace(translate(lower(coalesce(t, '')), 'áéíóúüàèìòù', 'aeiouuaeiou'), '\s+', ' ', 'g'))
$$;

create table if not exists public.fert_riego_motivos (
    id          uuid primary key default gen_random_uuid(),
    nombre      text not null,
    clave       text not null unique,
    unido_a     uuid references public.fert_riego_motivos(id),   -- unido o renombrado: el que vale
    creado_por  uuid references public.perfiles(id),
    creado_en   timestamptz not null default now()
);
insert into public.fert_riego_motivos (nombre, clave)
select n, public._riego_clave(n) from unnest(array['Refrescamiento', 'Bajar temperatura', 'Humedecer antes de sembrar']) n
on conflict (clave) do nothing;

create table if not exists public.fert_riegos (
    id              uuid primary key,                            -- = id de la operación
    turno_ciclo_id  uuid not null references public.turnos_ciclo(id),
    estacion_id     uuid not null references public.estaciones_riego(id),
    fecha           date not null,
    horas           numeric(5,2) not null check (horas > 0 and horas <= 24),
    motivo_id       uuid not null references public.fert_riego_motivos(id),
    perfil_id       uuid not null references public.perfiles(id),
    creado_en       timestamptz not null default now(),
    anulado_en      timestamptz,
    anulado_por     uuid references public.perfiles(id),
    anulado_motivo  text
);
create index if not exists fert_riegos_estacion_idx on public.fert_riegos (estacion_id, fecha);
create index if not exists fert_riegos_turno_idx on public.fert_riegos (turno_ciclo_id, fecha);

create table if not exists public.fert_turno_cinta (
    turno_ciclo_id  uuid primary key references public.turnos_ciclo(id) on delete cascade,
    cama_m          numeric(4,2) not null check (cama_m between 0.3 and 5),
    goteros_m       numeric(4,2) not null default 5 check (goteros_m > 0),
    lph             numeric(5,3) not null default 1.012 check (lph > 0)
);

alter table public.fert_riego_motivos enable row level security;
alter table public.fert_riegos enable row level security;
alter table public.fert_turno_cinta enable row level security;
revoke all on public.fert_riego_motivos, public.fert_riegos, public.fert_turno_cinta from anon, authenticated;

-- ---------------------------------------------------------------- la operación «riego»
create or replace function public._riego_motivo_vigente(p uuid) returns uuid language sql stable set search_path = public, pg_temp as $$
    with recursive c(id, unido_a, n) as (
        select id, unido_a, 1 from public.fert_riego_motivos where id = p
        union all
        select m.id, m.unido_a, c.n + 1 from public.fert_riego_motivos m join c on m.id = c.unido_a where c.n < 20
    )
    select id from c order by n desc limit 1
$$;

create or replace function public._fert_op_riego(p_id uuid, d jsonb, p_creado timestamptz)
returns text[] language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_turno  uuid := public._fert_uuid(d->>'turno_ciclo_id');
    v_fecha  date := (d->>'fecha')::date;
    v_horas  numeric := nullif(btrim(replace(coalesce(d->>'horas', ''), ',', '.')), '')::numeric;
    v_nombre text := btrim(regexp_replace(coalesce(d->>'motivo', ''), '\s+', ' ', 'g'));
    v_motivo uuid;
    v_tc     public.turnos_ciclo%rowtype;
    v_est    uuid;
begin
    select * into v_tc from public.turnos_ciclo where id = v_turno;
    if not found then
        raise exception 'El turno no existe. Actualiza la aplicación.';
    end if;
    -- igual que las horas (227): en pruebas se registra en la estación gemela
    v_est := public._fert_uuid(d->>'estacion_id');
    if v_est is null or (v_est is distinct from v_tc.estacion_id
                         and not exists (select 1 from public.estaciones_riego e where e.id = v_est and e.prueba_de = v_tc.estacion_id)) then
        v_est := v_tc.estacion_id;
    end if;
    if v_est is null or not public.fn_fert_puede(v_est, 'aplicar') then
        raise exception 'Tu rol no tiene «Aplicar» en la estación de este turno.' using errcode = '42501';
    end if;
    if v_fecha is null or v_fecha > (now() at time zone 'America/Tegucigalpa')::date then
        raise exception 'La fecha del riego no puede estar vacía ni ser futura.';
    end if;
    if v_horas is null or v_horas <= 0 or v_horas > 24 then
        raise exception 'Las horas deben ser más de 0 y hasta 24.';
    end if;
    if length(v_nombre) < 3 or length(v_nombre) > 40 then
        raise exception 'Indica el motivo del riego (de 3 a 40 letras).';
    end if;
    select id into v_motivo from public.fert_riego_motivos where clave = public._riego_clave(v_nombre);
    if v_motivo is null then
        insert into public.fert_riego_motivos (nombre, clave, creado_por)
        values (upper(left(v_nombre, 1)) || substr(v_nombre, 2), public._riego_clave(v_nombre), (select auth.uid()))
        on conflict (clave) do update set clave = excluded.clave
        returning id into v_motivo;
    end if;
    insert into public.fert_riegos (id, turno_ciclo_id, estacion_id, fecha, horas, motivo_id, perfil_id, creado_en)
    values (p_id, v_turno, v_est, v_fecha, v_horas, public._riego_motivo_vigente(v_motivo), (select auth.uid()), p_creado);
    return '{}'::text[];
end $$;
revoke all on function public._fert_op_riego(uuid, jsonb, timestamptz) from public, anon, authenticated;

create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
    v_nuevo text := replace(p_nuevo, E'\r\n', E'\n');
    v_def   text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n     integer;
begin
    if position(p_marca in v_def) > 0 then return; end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '266: en % se esperaba 1 aparición de «%» y hay %', p_fn, left(v_viejo, 80), v_n;
    end if;
    execute replace(v_def, v_viejo, v_nuevo);
end $$;

select pg_temp.parchar('public._fert_procesar(jsonb)',
    $v$'traslado_rechazar', 'traslado_cancelar') then$v$,
    $n$'traslado_rechazar', 'traslado_cancelar', 'riego') then   -- 266:tipo$n$, '266:tipo');
select pg_temp.parchar('public._fert_procesar(jsonb)',
    $v$when 'traslado_cancelar'  then public._fert_op_traslado_cancelar(v_id, v_datos)$v$,
    $n$when 'traslado_cancelar'  then public._fert_op_traslado_cancelar(v_id, v_datos)
        when 'riego'              then public._fert_op_riego(v_id, v_datos, v_creado)   -- 266:case$n$, '266:case');
select pg_temp.parchar('public._fert_exigir_turno_vivo(text,jsonb)',
    $v$if p_tipo in ('aplicacion', 'aplicacion_historica', 'bitacora') then$v$,
    $n$if p_tipo in ('aplicacion', 'aplicacion_historica', 'bitacora', 'riego') then   -- 266:vivo$n$, '266:vivo');
select pg_temp.parchar('public._fert_pruebas_borrar_todo()',
    $v$delete from public.fert_apoyos where estacion_id = any(v_est);$v$,
    $n$delete from public.fert_riegos where estacion_id = any(v_est);   -- 266:borrar
    delete from public.fert_apoyos where estacion_id = any(v_est);$n$, '266:borrar');

-- ---------------------------------------------------------------- lectura
-- Una sola llamada: motivos + todo lo que suma agua (riegos, horas anotadas en Fertirriego y desinfección), ya con los m³.
create or replace function public.fn_riego_datos(p_desde date default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_est   uuid[];
    v_desde date := coalesce(p_desde, (now() at time zone 'America/Tegucigalpa')::date - 400);
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.';
    end if;
    select coalesce(array_agg(e.id), '{}') into v_est from public.estaciones_riego e where public.fn_fert_puede(e.id, 'ver');
    return jsonb_build_object(
        'administra', public.fn_es_admin(),
        'motivos', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'nombre', m.nombre) order by m.creado_en, m.nombre)
                               from public.fert_riego_motivos m where m.unido_a is null), '[]'::jsonb),
        'filas', coalesce((
            with f as (
                select r.id::text as id, r.turno_ciclo_id as tc, r.estacion_id as est, r.fecha, r.horas::numeric as horas,
                       'Riego'::text as origen, m.nombre as motivo, r.perfil_id as perfil
                  from public.fert_riegos r join public.fert_riego_motivos m on m.id = r.motivo_id
                 where r.estacion_id = any(v_est) and r.fecha >= v_desde and r.anulado_en is null
                union all
                -- lo anotado en «horas de riego» es el TOTAL del día (ya incluye la fertilización)
                select 'b:' || b.turno_ciclo_id || ':' || b.fecha, b.turno_ciclo_id, b.estacion_id, b.fecha, b.horas_riego,
                       'Fertirriego', case when b.horas_fertilizacion > 0 then trim(to_char(b.horas_fertilizacion, 'FM990.##'), '.') || ' h con fertilizante' else '' end, b.ejecutor_id
                  from public.fert_bitacora_riego b
                 where b.estacion_id = any(v_est) and b.fecha >= v_desde and b.horas_riego > 0
                union all
                -- desinfección: preriego y, aparte, presurización + inyección + lavado
                select 'd:' || d.id || ':' || x.parte, tc.id, tc.estacion_id, x.fecha, x.horas, 'Desinfección', x.parte, d.usuario_id
                  from public.desinfeccion_ejecucion d
                  join public.temporadas tp on tp.id = d.temporada_id
                  join public.turnos_ciclo tc on tc.turno_id = d.turno_id and tc.temporada = tp.nombre
                       and regexp_replace(coalesce(tc.ciclo, ''), '\D', '', 'g') = regexp_replace(coalesce(d.ciclo::text, ''), '\D', '', 'g')
                  cross join lateral (values ('Preriego', d.fecha_preriego, d.horas_preriego::numeric),
                                             ('Aplicación y lavado', d.fecha_aplicacion, d.total_horas_riego::numeric)) x(parte, fecha, horas)
                 where tc.estacion_id = any(v_est) and x.fecha >= v_desde and x.horas > 0
            )
            select jsonb_agg(jsonb_build_object(
                       'id', f.id, 'turno_ciclo_id', f.tc, 'turno', t.codigo, 'ciclo', c.ciclo, 'area_mz', c.area_mz,
                       'estacion', e.nombre, 'zona', z.nombre, 'fecha', f.fecha, 'horas', f.horas, 'origen', f.origen, 'motivo', f.motivo,
                       'quien', p.nombre,
                       'm3_hora_mz', round(7000 / coalesce(k.cama_m, 1.8) * coalesce(k.goteros_m, 5) * coalesce(k.lph, 1.012) / 1000, 2),
                       'cama_m', coalesce(k.cama_m, 1.8),
                       'm3', round(f.horas * c.area_mz * 7000 / coalesce(k.cama_m, 1.8) * coalesce(k.goteros_m, 5) * coalesce(k.lph, 1.012) / 1000, 1))
                   order by f.fecha desc, t.codigo)
              from f
              join public.turnos_ciclo c on c.id = f.tc
              join public.turnos t on t.id = c.turno_id
              join public.estaciones_riego e on e.id = f.est
              left join public.zonas z on z.id = e.zona_id
              left join public.fert_turno_cinta k on k.turno_ciclo_id = f.tc
              left join public.perfiles p on p.id = f.perfil), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- anular (con señal)
create or replace function public.fn_riego_anular(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_r public.fert_riegos%rowtype;
begin
    select * into v_r from public.fert_riegos where id = p_id;
    if not found or v_r.anulado_en is not null then
        raise exception 'Ese riego ya no está. Actualiza la pantalla.';
    end if;
    if not public.fn_es_admin() then
        if not public.fn_fert_puede(v_r.estacion_id, 'aplicar') then
            raise exception 'Tu rol no tiene «Aplicar» en esa estación.' using errcode = '42501';
        end if;
        if length(btrim(coalesce(p_motivo, ''))) < 10 then
            raise exception 'Escribe por qué se anula (al menos 10 letras).';
        end if;
    end if;
    update public.fert_riegos set anulado_en = now(), anulado_por = (select auth.uid()), anulado_motivo = nullif(btrim(p_motivo), '')
     where id = p_id;
end $$;

-- ---------------------------------------------------------------- distancia entre camas: la publica AGL junto con los turnos
drop function if exists public.fn_riego_cama(uuid, numeric);

-- p = {turnos: [{agl_id, cama_m}]}. Vacío o 1.80 = sin excepción. Un turno que no viene en el envío no se toca.
create or replace function public.fn_riego_publicar_camas(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n integer := 0;
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.';
    end if;
    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego_agl', 'publicar')) then
        raise exception 'Este usuario no tiene «Publicar» en «Fertirriego · Conexión AGL».' using errcode = '42501';
    end if;
    delete from public.fert_turno_cinta k
     using public.turnos_ciclo tc, jsonb_to_recordset(coalesce(p->'turnos', '[]')) as x(agl_id text, cama_m numeric)
     where k.turno_ciclo_id = tc.id and tc.agl_id = x.agl_id and (x.cama_m is null or x.cama_m = 1.8);
    insert into public.fert_turno_cinta (turno_ciclo_id, cama_m)
    select tc.id, x.cama_m
      from jsonb_to_recordset(coalesce(p->'turnos', '[]')) as x(agl_id text, cama_m numeric)
      join public.turnos_ciclo tc on tc.agl_id = x.agl_id
     where x.cama_m is not null and x.cama_m <> 1.8
    on conflict (turno_ciclo_id) do update set cama_m = excluded.cama_m;
    get diagnostics v_n = row_count;
    return jsonb_build_object('camas_distintas', v_n);
end $$;
revoke all on function public.fn_riego_publicar_camas(jsonb) from public, anon;
grant execute on function public.fn_riego_publicar_camas(jsonb) to authenticated;

-- ---------------------------------------------------------------- motivos: AGL es el dueño (nombre y unir)
-- El teléfono puede agregar uno nuevo; corregir o unir se hace SOLO en AGL.
drop function if exists public.fn_riego_motivo_unir(uuid, uuid);
drop function if exists public.fn_riego_motivo_renombrar(uuid, text);

-- p = {motivos: [{nombre, destino}]} (destino = nombre del que vale, o null). Uno que no viene NO se toca.
-- Devuelve la lista completa con la misma forma, para que AGL adopte los que se agregaron en campo.
create or replace function public.fn_riego_publicar_motivos(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.';
    end if;
    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego_agl', 'publicar')) then
        raise exception 'Este usuario no tiene «Publicar» en «Fertirriego · Conexión AGL».' using errcode = '42501';
    end if;
    insert into public.fert_riego_motivos (nombre, clave, creado_por)
    select distinct on (public._riego_clave(x.nombre)) btrim(x.nombre), public._riego_clave(x.nombre), (select auth.uid())
      from jsonb_to_recordset(coalesce(p->'motivos', '[]')) as x(nombre text)
     where length(btrim(x.nombre)) >= 3
    on conflict (clave) do update set nombre = excluded.nombre;
    update public.fert_riego_motivos m
       set unido_a = d.id
      from jsonb_to_recordset(coalesce(p->'motivos', '[]')) as x(nombre text, destino text)
      left join public.fert_riego_motivos d on d.clave = public._riego_clave(x.destino)
     where m.clave = public._riego_clave(x.nombre) and d.id is distinct from m.id;
    update public.fert_riegos r set motivo_id = public._riego_motivo_vigente(r.motivo_id)
      from public.fert_riego_motivos m where m.id = r.motivo_id and m.unido_a is not null;
    return jsonb_build_object('motivos', coalesce((
        select jsonb_agg(jsonb_build_object('nombre', m.nombre, 'destino', d.nombre) order by m.creado_en, m.nombre)
          from public.fert_riego_motivos m left join public.fert_riego_motivos d on d.id = m.unido_a), '[]'::jsonb));
end $$;

revoke all on function public.fn_riego_datos(date), public.fn_riego_anular(uuid, text), public.fn_riego_publicar_motivos(jsonb) from public, anon;
grant execute on function public.fn_riego_datos(date), public.fn_riego_anular(uuid, text), public.fn_riego_publicar_motivos(jsonb) to authenticated;
notify pgrst, 'reload schema';
