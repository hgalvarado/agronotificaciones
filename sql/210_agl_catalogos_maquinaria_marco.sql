-- =====================================================================================================================
-- 210 · AGL manda en los catálogos de maquinaria (BLOQUE 1: marco + departamentos + puestos de trabajo + familias)
-- ---------------------------------------------------------------------------------------------------------------------
-- Pedido: «AGL manda y todo lo migramos aquí; Supabase solo intermediario». Patrón de la 105 (cruce por agl_id, vista previa
-- con huella, nada se borra). Diseño: docs/maquinaria-fase1-analisis.md (§2.4, §2.5, §2.2) y docs/maquinaria-catalogos-marco.md.
--
--   1 · Respaldo de las 3 tablas en el esquema `respaldo` (*_m210). No se borra nada: solo se agrega la columna agl_id.
--   2 · `agl_id` en departamentos, puestos_trabajo y equipos (índice único parcial). Las familias NO llevan agl_id propio:
--       la familia ES el puesto de trabajo (familias_equipo.puesto_trabajo_id apunta al puesto tipo FAMILIA).
--   3 · MARCO común (funciones _agl_maq_*): permiso, tabla temporal del plan, huella SHA-256 y bitácora. Cada catálogo
--       agrega solo su fn_agl_publicar_<catalogo>(p jsonb). La 211 hace lo mismo para equipos.
--   4 · fn_agl_publicar_departamentos(p) y fn_agl_publicar_puestos(p) (puestos + sus familias).
--
-- REGLAS DEL MARCO (valen para todos los catálogos):
--   · `simular: true` (por defecto) = vista previa SIN escribir. La publicación real exige la MISMA huella (sha256 de lo que
--     se vio; los ids nuevos no cuentan, se generan cada vez).
--   · Cruce: primero por agl_id; la primera vez, por la llave natural normalizada (sin mayúsculas, espacios ni guiones).
--   · Los ids de Supabase NO cambian (tickets, horómetros y registros apuntan a ellos).
--   · SOLO se desactiva lo que YA estaba enlazado con AGL (agl_id) y AGL dejó de traer. Lo que nunca cruzó (solo está
--     aquí) se REPORTA como `sin_cruce` y no se toca. Nunca se borra nada.
--   · Lo que tiene movimientos en la temporada activa no se desactiva (accion `protegida`, con el motivo).
--   · Permiso: «Catálogos · Conexión AGL» (catalogos_agl): «Ver» = vista previa, «Publicar» = publicar.
--
-- Reversa: drop de las funciones y de las columnas agl_id; los datos no se tocan.
-- Idempotente: correrla dos veces deja lo mismo. Re-correr si se re-corre la 105 (no toca estas tablas, solo por orden).
-- =====================================================================================================================

-- ---------------------------------------------------------------- 1 · respaldo (cuerpo chico, sin CASCADE)
create schema if not exists respaldo;
do $$
begin
    if to_regclass('respaldo.departamentos_m210') is null then
        create table respaldo.departamentos_m210 as table public.departamentos;
    end if;
    if to_regclass('respaldo.puestos_trabajo_m210') is null then
        create table respaldo.puestos_trabajo_m210 as table public.puestos_trabajo;
    end if;
    if to_regclass('respaldo.familias_equipo_m210') is null then
        create table respaldo.familias_equipo_m210 as table public.familias_equipo;
    end if;
    if to_regclass('respaldo.equipos_m210') is null then
        create table respaldo.equipos_m210 as table public.equipos;
    end if;
end $$;
revoke all on respaldo.departamentos_m210, respaldo.puestos_trabajo_m210, respaldo.familias_equipo_m210, respaldo.equipos_m210
    from public, anon, authenticated;

-- ---------------------------------------------------------------- 2 · agl_id
alter table public.departamentos    add column if not exists agl_id text;
alter table public.puestos_trabajo  add column if not exists agl_id text;
alter table public.equipos          add column if not exists agl_id text;

create unique index if not exists departamentos_agl_id_key   on public.departamentos   (agl_id) where agl_id is not null;
create unique index if not exists puestos_trabajo_agl_id_key on public.puestos_trabajo (agl_id) where agl_id is not null;
create unique index if not exists equipos_agl_id_key         on public.equipos         (agl_id) where agl_id is not null;

comment on column public.departamentos.agl_id   is '210: id del departamento en AGL (/LN02). AGL manda; se cruza por este id.';
comment on column public.puestos_trabajo.agl_id is '210: id del puesto de trabajo en AGL (/PT01). AGL manda; se cruza por este id.';
comment on column public.equipos.agl_id         is '210: id del equipo en AGL (/TL04). AGL manda; se cruza por este id.';

-- ---------------------------------------------------------------- 3 · marco común
/** Permiso: «Catálogos · Conexión AGL» (catalogos_agl). «Ver» = vista previa; «Publicar» = publicar. Admin siempre. */
create or replace function public._agl_maq_exigir(p_simular boolean)
returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.' using errcode = '42501';
    end if;
    if p_simular then
        if not (public.fn_es_admin() or public.fn_tiene_permiso('catalogos_agl', 'ver')
                or public.fn_tiene_permiso('catalogos_agl', 'publicar')) then
            raise exception 'Este usuario no tiene «Ver» en «Catálogos · Conexión AGL».' using errcode = '42501';
        end if;
    elsif not (public.fn_es_admin() or public.fn_tiene_permiso('catalogos_agl', 'publicar')) then
        raise exception 'Este usuario no tiene «Publicar» en «Catálogos · Conexión AGL».' using errcode = '42501';
    end if;
end $$;
revoke execute on function public._agl_maq_exigir(boolean) from public, anon;
grant  execute on function public._agl_maq_exigir(boolean) to authenticated;

/** Tabla temporal del plan (una por transacción). Se vacía si ya existe (varias llamadas en una misma transacción). */
create or replace function public._agl_maq_plan_crear()
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if to_regclass('pg_temp._maq_plan') is null then
        create temp table _maq_plan (
            n        serial,
            orden    integer,
            catalogo text,
            accion   text,        -- crear · actualizar · sin_cambios · desactivar · protegida · sin_cruce
            local_id uuid,
            agl_id   text,
            nombre   text,
            por      text,        -- agl_id · llave · nueva
            antes    jsonb,
            despues  jsonb,
            motivo   text
        ) on commit drop;
    else
        delete from _maq_plan where true;
    end if;
end $$;
revoke execute on function public._agl_maq_plan_crear() from public, anon, authenticated;

/** Llave de comparación: sin mayúsculas, espacios, guiones ni guiones bajos (la misma de Fertirriego). */
create or replace function public._agl_maq_llave(p text)
returns text
language sql immutable set search_path = public, pg_temp as $$
    select nullif(regexp_replace(lower(btrim(coalesce(p, ''))), '[\s\-_]+', '', 'g'), '')
$$;
revoke execute on function public._agl_maq_llave(text) from public, anon;
grant  execute on function public._agl_maq_llave(text) to authenticated;

/** SHA-256 de lo que se vio: catálogo, acción, id local (solo si ya existe), id AGL, el «después» y el motivo. */
create or replace function public._agl_maq_huella()
returns text
language plpgsql stable set search_path = public, pg_temp as $$
declare v text;
begin
    select encode(sha256(convert_to(coalesce(string_agg(
               concat_ws('|', catalogo, accion, case when antes is null then '' else local_id::text end, agl_id, despues::text, motivo),
               '¦' order by catalogo, coalesce(agl_id, ''), case when antes is null then '' else local_id::text end, accion), ''), 'UTF8')), 'hex')
      into v from _maq_plan where accion <> 'sin_cambios';
    return v;
end $$;
revoke execute on function public._agl_maq_huella() from public, anon, authenticated;

/** Si es publicación real, la huella que mandó AGL debe ser la de la vista previa. */
create or replace function public._agl_maq_validar_huella(p jsonb, p_simular boolean, p_huella text)
returns void
language plpgsql stable set search_path = public, pg_temp as $$
begin
    if p_simular then
        return;
    end if;
    if nullif(p->>'huella', '') is null then
        raise exception 'Falta la huella de la vista previa: primero mira la vista previa y luego publica.' using errcode = '22023';
    end if;
    if p->>'huella' <> p_huella then
        raise exception 'Los datos cambiaron desde la vista previa (en AGL o en AgroNotificaciones). Mira la vista previa otra vez antes de publicar.'
            using errcode = 'P0001';
    end if;
end $$;
revoke execute on function public._agl_maq_validar_huella(jsonb, boolean, text) from public, anon, authenticated;

/** Resumen por acción (plan de ESTE catálogo y sus hijos). */
create or replace function public._agl_maq_resumen()
returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare v jsonb;
begin
    select jsonb_build_object(
        'creados',       count(*) filter (where accion = 'crear'),
        'actualizados',  count(*) filter (where accion = 'actualizar'),
        'sin_cambios',   count(*) filter (where accion = 'sin_cambios'),
        'desactivados',  count(*) filter (where accion = 'desactivar'),
        'omitidos',      count(*) filter (where accion = 'protegida'),
        'sin_cruce',     count(*) filter (where accion = 'sin_cruce'),
        'por_catalogo', coalesce((select jsonb_object_agg(catalogo, n) from (
                select catalogo, jsonb_object_agg(accion, k) n from (
                    select catalogo, accion, count(*) k from _maq_plan group by 1, 2) a group by 1) b), '{}'::jsonb))
      into v from _maq_plan;
    return v;
end $$;
revoke execute on function public._agl_maq_resumen() from public, anon, authenticated;

/** Bitácora (seguridad.agl_publicaciones) + informe. Una sola forma de respuesta para todos los catálogos. */
create or replace function public._agl_maq_informe(p_catalogo text, p_simular boolean, p_huella text, p_completo boolean, p_avisos text[])
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_pub_id bigint;
    v_resumen jsonb := public._agl_maq_resumen();
begin
    if not p_simular then
        insert into seguridad.agl_publicaciones (publicado_por, huella, completo, resumen, cambios, avisos)
        values ((select auth.uid()), p_huella, p_completo, v_resumen || jsonb_build_object('catalogo', p_catalogo),
                (select coalesce(jsonb_agg(jsonb_build_object('catalogo', catalogo, 'accion', accion, 'id', local_id,
                                                              'agl_id', agl_id, 'antes', antes, 'despues', despues) order by orden, nombre), '[]')
                   from _maq_plan where accion in ('crear', 'actualizar', 'desactivar')),
                p_avisos)
        returning id into v_pub_id;
    end if;
    return jsonb_build_object(
        'catalogo', p_catalogo, 'simulado', p_simular, 'publicacion', v_pub_id, 'huella', p_huella, 'completo', p_completo,
        'resumen', v_resumen,
        'cambios', (select coalesce(jsonb_agg(jsonb_build_object(
                        'catalogo', pl.catalogo, 'accion', pl.accion, 'local_id', case when pl.antes is null then null else pl.local_id end,
                        'agl_id', pl.agl_id, 'nombre', pl.nombre, 'por', pl.por, 'motivo', pl.motivo,
                        'campos', (select coalesce(jsonb_agg(k order by k), '[]'::jsonb) from jsonb_object_keys(coalesce(pl.despues, '{}'::jsonb)) k
                                    where pl.antes is not null and pl.antes->k is distinct from pl.despues->k),
                        'antes', pl.antes, 'despues', pl.despues)
                        order by pl.orden, case pl.accion when 'protegida' then 0 when 'sin_cruce' then 1 when 'desactivar' then 2
                                                          when 'crear' then 3 when 'actualizar' then 4 else 5 end, pl.nombre), '[]'::jsonb)
                      from _maq_plan pl),
        'avisos', to_jsonb(p_avisos));
end $$;
revoke execute on function public._agl_maq_informe(text, boolean, text, boolean, text[]) from public, anon, authenticated;

/** Temporada activa (rango de fechas) para saber qué tiene «movimientos». Sin temporada activa: los últimos 365 días. */
create or replace function public._agl_maq_ventana(out desde date, out hasta date)
language plpgsql stable set search_path = public, pg_temp as $$
begin
    select t.fecha_inicio, t.fecha_fin into desde, hasta
      from public.temporadas t where t.activa order by t.fecha_inicio desc limit 1;
    if desde is null then
        desde := (now() at time zone 'America/Tegucigalpa')::date - 365;
        hasta := (now() at time zone 'America/Tegucigalpa')::date;
    end if;
end $$;
revoke execute on function public._agl_maq_ventana() from public, anon, authenticated;

-- ---------------------------------------------------------------- 4a · departamentos (M1)
/**
 * p = { simular, huella, completo, crear_nuevos, departamentos: [{agl_id, nombre, activo}] }
 * AGL = /LN02 › Departamentos (+ «Torre Control»). tickets.departamento y perfiles.departamento son TEXTO: no se tocan.
 */
create or replace function public.fn_agl_publicar_departamentos(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_simular  boolean := coalesce((p->>'simular')::boolean, true);
    v_completo boolean := coalesce((p->>'completo')::boolean, true);
    v_crear    boolean := coalesce((p->>'crear_nuevos')::boolean, true);
    v_avisos   text[] := '{}';
    v_huella   text;
    v_lista    text;
    r record;
    v_id uuid;
    v_por text;
begin
    perform public._agl_maq_exigir(v_simular);
    if jsonb_typeof(p->'departamentos') is distinct from 'array' then
        raise exception 'El paquete no trae la lista «departamentos».' using errcode = '22023';
    end if;
    perform public._agl_maq_plan_crear();

    drop table if exists pg_temp._dep_in;
    create temp table _dep_in on commit drop as
    select nullif(btrim(x->>'agl_id'), '') agl_id, nullif(btrim(x->>'nombre'), '') nombre,
           public._agl_maq_llave(x->>'nombre') llave, coalesce((x->>'activo')::boolean, true) activo
      from jsonb_array_elements(p->'departamentos') x;

    select string_agg(coalesce(nombre, agl_id, '?'), ', ') into v_lista from _dep_in where agl_id is null or nombre is null;
    if v_lista is not null then
        raise exception 'Departamentos sin id o sin nombre: %.', v_lista using errcode = '22023';
    end if;
    select string_agg(min_nombre, ', ') into v_lista from (
        select min(nombre) min_nombre from _dep_in group by llave having count(*) > 1) q;
    if v_lista is not null then
        raise exception 'Departamentos repetidos en AGL (mismo nombre escrito distinto): %.', v_lista using errcode = '22023';
    end if;
    select string_agg(min_nombre, ', ') into v_lista from (
        select min(nombre) min_nombre from _dep_in group by agl_id having count(*) > 1) q;
    if v_lista is not null then
        raise exception 'El mismo id de AGL viene en dos departamentos (%).', v_lista using errcode = '22023';
    end if;

    for r in select * from _dep_in order by nombre loop
        v_id := (select d.id from public.departamentos d where d.agl_id = r.agl_id);
        v_por := 'agl_id';
        if v_id is null then
            v_id := (select d.id from public.departamentos d
                      where d.agl_id is null and public._agl_maq_llave(d.nombre) = r.llave
                        and not exists (select 1 from _maq_plan pl where pl.local_id = d.id) limit 1);
            v_por := 'llave';
        end if;
        if v_id is null then
            if v_crear then
                insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, despues)
                values (1, 'departamentos', 'crear', gen_random_uuid(), r.agl_id, r.nombre, 'nueva',
                        jsonb_build_object('nombre', r.nombre, 'activo', r.activo));
            else
                insert into _maq_plan (orden, catalogo, accion, agl_id, nombre, por, motivo)
                values (1, 'departamentos', 'sin_cruce', r.agl_id, r.nombre, 'nueva', 'Solo está en AGL: no se crea en campo en esta publicación.');
            end if;
        else
            insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, antes, despues)
            select 1, 'departamentos',
                   case when d.nombre = r.nombre and d.activo = r.activo and d.agl_id is not distinct from r.agl_id then 'sin_cambios' else 'actualizar' end,
                   d.id, r.agl_id, r.nombre, v_por,
                   jsonb_build_object('nombre', d.nombre, 'activo', d.activo),
                   jsonb_build_object('nombre', r.nombre, 'activo', r.activo)
              from public.departamentos d where d.id = v_id;
        end if;
    end loop;

    -- Lo que estaba enlazado con AGL y AGL ya no trae: se desactiva. Lo que nunca cruzó: solo se reporta.
    if v_completo then
        insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, antes, despues, motivo)
        select 1, 'departamentos', 'desactivar', d.id, d.agl_id, d.nombre, 'agl_id',
               jsonb_build_object('nombre', d.nombre, 'activo', d.activo), jsonb_build_object('nombre', d.nombre, 'activo', false),
               'Ya no está en AGL.'
          from public.departamentos d
         where d.activo and d.agl_id is not null and d.agl_id not in (select agl_id from _dep_in);
    end if;
    insert into _maq_plan (orden, catalogo, accion, local_id, nombre, antes, motivo)
    select 1, 'departamentos', 'sin_cruce', d.id, d.nombre, jsonb_build_object('nombre', d.nombre, 'activo', d.activo),
           'Está en AgroNotificaciones y no en AGL: no se toca. Agrégalo en /LN02 o decide qué hacer.'
      from public.departamentos d
     where d.agl_id is null and not exists (select 1 from _maq_plan pl where pl.local_id = d.id);

    if exists (select 1 from _maq_plan where accion = 'sin_cruce' and local_id is not null) then
        v_avisos := v_avisos || format('Solo en AgroNotificaciones (sin cruce): %s.',
            (select string_agg(nombre, ', ' order by nombre) from _maq_plan where accion = 'sin_cruce' and local_id is not null));
    end if;

    v_huella := public._agl_maq_huella();
    perform public._agl_maq_validar_huella(p, v_simular, v_huella);

    if not v_simular then
        begin
            insert into public.departamentos (id, nombre, activo, agl_id)
            select pl.local_id, pl.despues->>'nombre', (pl.despues->>'activo')::boolean, pl.agl_id
              from _maq_plan pl where pl.catalogo = 'departamentos' and pl.accion = 'crear';
            update public.departamentos d
               set nombre = pl.despues->>'nombre', activo = (pl.despues->>'activo')::boolean, agl_id = pl.agl_id
              from _maq_plan pl where pl.catalogo = 'departamentos' and pl.accion = 'actualizar' and d.id = pl.local_id;
            update public.departamentos d set activo = false
              from _maq_plan pl where pl.catalogo = 'departamentos' and pl.accion = 'desactivar' and d.id = pl.local_id and d.activo;
        exception when unique_violation then
            raise exception 'No se pudo publicar: dos departamentos quedarían con el mismo nombre (%). No se cambió nada.', sqlerrm
                using errcode = 'P0001';
        end;
    end if;
    return public._agl_maq_informe('departamentos', v_simular, v_huella, v_completo, v_avisos);
end $$;
revoke execute on function public.fn_agl_publicar_departamentos(jsonb) from public, anon;
grant  execute on function public.fn_agl_publicar_departamentos(jsonb) to authenticated;

-- ---------------------------------------------------------------- 4b · puestos de trabajo + familias (M2)
/**
 * p = { simular, huella, completo, crear_nuevos, puestos: [{agl_id, codigo, descripcion, operacion_sap, tipo, es_salario_minimo, activo}] }
 * AGL = /PT01. La familia de un equipo ES el puesto tipo FAMILIA: por cada puesto FAMILIA se mantiene su fila en familias_equipo
 * (se cruza por puesto_trabajo_id, y la primera vez por nombre = código).
 */
create or replace function public.fn_agl_publicar_puestos(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_simular  boolean := coalesce((p->>'simular')::boolean, true);
    v_completo boolean := coalesce((p->>'completo')::boolean, true);
    v_crear    boolean := coalesce((p->>'crear_nuevos')::boolean, true);
    v_avisos   text[] := '{}';
    v_huella   text;
    v_lista    text;
    v_desde    date;
    v_hasta    date;
    r record;
    v_id uuid;
    v_por text;
    v_motivo text;
begin
    perform public._agl_maq_exigir(v_simular);
    if jsonb_typeof(p->'puestos') is distinct from 'array' then
        raise exception 'El paquete no trae la lista «puestos».' using errcode = '22023';
    end if;
    perform public._agl_maq_plan_crear();
    select w.desde, w.hasta into v_desde, v_hasta from public._agl_maq_ventana() w;

    drop table if exists pg_temp._pue_in;
    create temp table _pue_in on commit drop as
    select nullif(btrim(x->>'agl_id'), '') agl_id, nullif(btrim(x->>'codigo'), '') codigo, public._agl_maq_llave(x->>'codigo') llave,
           nullif(btrim(x->>'descripcion'), '') descripcion,
           case when nullif(btrim(x->>'operacion_sap'), '') ~ '^\d+$' then (x->>'operacion_sap')::integer end operacion_sap,
           upper(coalesce(nullif(btrim(x->>'tipo'), ''), 'OTRO')) tipo,
           coalesce((x->>'es_salario_minimo')::boolean, false) es_salario_minimo,
           coalesce((x->>'activo')::boolean, true) activo
      from jsonb_array_elements(p->'puestos') x;

    select string_agg(coalesce(codigo, agl_id, '?'), ', ') into v_lista from _pue_in where agl_id is null or codigo is null;
    if v_lista is not null then
        raise exception 'Puestos sin id o sin código: %.', v_lista using errcode = '22023';
    end if;
    select string_agg(min_codigo, ', ') into v_lista from (select min(codigo) min_codigo from _pue_in group by llave having count(*) > 1) q;
    if v_lista is not null then
        raise exception 'Puestos repetidos en AGL (mismo código escrito distinto): %.', v_lista using errcode = '22023';
    end if;
    select string_agg(min_codigo, ', ') into v_lista from (select min(codigo) min_codigo from _pue_in group by agl_id having count(*) > 1) q;
    if v_lista is not null then
        raise exception 'El mismo id de AGL viene en dos puestos (%).', v_lista using errcode = '22023';
    end if;
    select string_agg(codigo, ', ') into v_lista from _pue_in where tipo not in ('FAMILIA', 'IMPLEMENTO', 'MANO_OBRA', 'OTRO');
    if v_lista is not null then
        raise exception 'Puestos con tipo no válido (FAMILIA, IMPLEMENTO, MANO_OBRA u OTRO): %.', v_lista using errcode = '22023';
    end if;
    if (select count(*) from _pue_in where es_salario_minimo and activo) > 1 then
        raise exception 'Solo un puesto puede ser el salario mínimo (hay % en AGL).', (select count(*) from _pue_in where es_salario_minimo and activo)
            using errcode = '22023';
    end if;

    for r in select * from _pue_in order by codigo loop
        v_id := (select t.id from public.puestos_trabajo t where t.agl_id = r.agl_id);
        v_por := 'agl_id';
        if v_id is null then
            v_id := (select t.id from public.puestos_trabajo t
                      where t.agl_id is null and public._agl_maq_llave(t.codigo) = r.llave
                        and not exists (select 1 from _maq_plan pl where pl.local_id = t.id) limit 1);
            v_por := 'llave';
        end if;
        if v_id is null then
            if v_crear then
                insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, despues)
                values (2, 'puestos', 'crear', gen_random_uuid(), r.agl_id, r.codigo, 'nueva',
                        jsonb_build_object('codigo', r.codigo, 'descripcion', r.descripcion, 'operacion_sap', r.operacion_sap, 'tipo', r.tipo,
                                           'es_salario_minimo', r.es_salario_minimo, 'activo', r.activo));
            else
                insert into _maq_plan (orden, catalogo, accion, agl_id, nombre, por, motivo)
                values (2, 'puestos', 'sin_cruce', r.agl_id, r.codigo, 'nueva', 'Solo está en AGL: no se crea en campo en esta publicación.');
            end if;
        else
            v_motivo := null;
            -- un puesto en uso no se desactiva (implementos activos, equipos activos de su familia, tarifas de la temporada)
            if not r.activo and exists (select 1 from public.puestos_trabajo t where t.id = v_id and t.activo) then
                if exists (select 1 from public.implementos i where i.puesto_trabajo_id = v_id and i.activo) then
                    v_motivo := 'Tiene implementos activos.';
                elsif exists (select 1 from public.familias_equipo f join public.equipos e on e.familia_id = f.id and e.activo
                               where f.puesto_trabajo_id = v_id) then
                    v_motivo := 'Es la familia de equipos activos.';
                elsif exists (select 1 from public.tarifas_puesto tp join public.temporadas te on te.id = tp.temporada_id and te.activa
                               where tp.puesto_trabajo_id = v_id) then
                    v_motivo := 'Tiene tarifas en la temporada activa.';
                end if;
            end if;
            insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, antes, despues, motivo)
            select 2, 'puestos',
                   case when v_motivo is not null then 'protegida'
                        when t.codigo = r.codigo and t.descripcion is not distinct from r.descripcion and t.operacion_sap is not distinct from r.operacion_sap
                             and t.tipo = r.tipo and t.es_salario_minimo = r.es_salario_minimo and t.activo = r.activo
                             and t.agl_id is not distinct from r.agl_id then 'sin_cambios'
                        else 'actualizar' end,
                   t.id, r.agl_id, r.codigo, v_por,
                   jsonb_build_object('codigo', t.codigo, 'descripcion', t.descripcion, 'operacion_sap', t.operacion_sap, 'tipo', t.tipo,
                                      'es_salario_minimo', t.es_salario_minimo, 'activo', t.activo),
                   jsonb_build_object('codigo', r.codigo, 'descripcion', r.descripcion, 'operacion_sap', r.operacion_sap, 'tipo', r.tipo,
                                      'es_salario_minimo', r.es_salario_minimo, 'activo', r.activo),
                   v_motivo
              from public.puestos_trabajo t where t.id = v_id;
        end if;
    end loop;

    if v_completo then
        insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, antes, despues, motivo)
        select 2, 'puestos',
               case when q.motivo is null then 'desactivar' else 'protegida' end, t.id, t.agl_id, t.codigo, 'agl_id',
               jsonb_build_object('codigo', t.codigo, 'activo', t.activo), jsonb_build_object('codigo', t.codigo, 'activo', false),
               coalesce(q.motivo, 'Ya no está en AGL.')
          from public.puestos_trabajo t
          left join lateral (select case
                    when exists (select 1 from public.implementos i where i.puesto_trabajo_id = t.id and i.activo) then 'Ya no está en AGL, pero tiene implementos activos.'
                    when exists (select 1 from public.familias_equipo f join public.equipos e on e.familia_id = f.id and e.activo where f.puesto_trabajo_id = t.id)
                         then 'Ya no está en AGL, pero es la familia de equipos activos.'
                    when exists (select 1 from public.tarifas_puesto tp join public.temporadas te on te.id = tp.temporada_id and te.activa where tp.puesto_trabajo_id = t.id)
                         then 'Ya no está en AGL, pero tiene tarifas en la temporada activa.' end motivo) q on true
         where t.activo and t.agl_id is not null and t.agl_id not in (select agl_id from _pue_in);
    end if;
    insert into _maq_plan (orden, catalogo, accion, local_id, nombre, antes, motivo)
    select 2, 'puestos', 'sin_cruce', t.id, t.codigo, jsonb_build_object('codigo', t.codigo, 'activo', t.activo),
           'Está en AgroNotificaciones y no en AGL: no se toca. Agrégalo en /PT01 o decide qué hacer.'
      from public.puestos_trabajo t
     where t.agl_id is null and not exists (select 1 from _maq_plan pl where pl.local_id = t.id);

    -- ---- familias = puestos tipo FAMILIA (se enlazan por puesto_trabajo_id; la primera vez por nombre = código) ----
    for r in select pl.local_id puesto_id, pl.despues->>'codigo' codigo, (pl.despues->>'activo')::boolean activo, pl.accion
               from _maq_plan pl
              where pl.catalogo = 'puestos' and pl.accion in ('crear', 'actualizar', 'sin_cambios') and pl.despues->>'tipo' = 'FAMILIA' loop
        v_id := (select f.id from public.familias_equipo f where f.puesto_trabajo_id = r.puesto_id);
        v_por := 'agl_id';
        if v_id is null then
            v_id := (select f.id from public.familias_equipo f
                      where f.puesto_trabajo_id is null and public._agl_maq_llave(f.nombre) = public._agl_maq_llave(r.codigo)
                        and not exists (select 1 from _maq_plan x where x.catalogo = 'familias' and x.local_id = f.id) limit 1);
            v_por := 'llave';
        end if;
        if v_id is null then
            insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, despues)
            values (3, 'familias', 'crear', gen_random_uuid(), null, r.codigo, 'nueva',
                    jsonb_build_object('nombre', r.codigo, 'activo', r.activo, 'puesto', r.codigo));
        else
            insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, antes, despues)
            select 3, 'familias',
                   case when f.nombre = r.codigo and f.activo = r.activo and f.puesto_trabajo_id is not distinct from r.puesto_id then 'sin_cambios' else 'actualizar' end,
                   f.id, null, r.codigo, v_por,
                   jsonb_build_object('nombre', f.nombre, 'activo', f.activo, 'puesto', (select codigo from public.puestos_trabajo where id = f.puesto_trabajo_id)),
                   jsonb_build_object('nombre', r.codigo, 'activo', r.activo, 'puesto', r.codigo)
              from public.familias_equipo f where f.id = v_id;
        end if;
    end loop;
    insert into _maq_plan (orden, catalogo, accion, local_id, nombre, antes, motivo)
    select 3, 'familias', 'sin_cruce', f.id, f.nombre, jsonb_build_object('nombre', f.nombre, 'activo', f.activo),
           'Familia sin puesto de trabajo tipo FAMILIA en AGL: no se toca.'
      from public.familias_equipo f
     where not exists (select 1 from _maq_plan x where x.catalogo = 'familias' and x.local_id = f.id)
       and (f.puesto_trabajo_id is null or not exists (select 1 from _maq_plan y where y.catalogo = 'puestos' and y.local_id = f.puesto_trabajo_id and y.accion <> 'sin_cruce'));

    if exists (select 1 from _maq_plan where accion = 'sin_cruce' and local_id is not null) then
        v_avisos := v_avisos || format('Solo en AgroNotificaciones (sin cruce): %s.',
            (select string_agg(catalogo || ' ' || nombre, ', ' order by catalogo, nombre) from _maq_plan where accion = 'sin_cruce' and local_id is not null));
    end if;
    if exists (select 1 from _maq_plan where accion = 'protegida') then
        v_avisos := v_avisos || format('No se desactivó (en uso): %s.',
            (select string_agg(nombre, ', ' order by nombre) from _maq_plan where accion = 'protegida'));
    end if;

    v_huella := public._agl_maq_huella();
    perform public._agl_maq_validar_huella(p, v_simular, v_huella);

    if not v_simular then
        begin
            insert into public.puestos_trabajo (id, codigo, descripcion, operacion_sap, tipo, es_salario_minimo, activo, agl_id)
            select pl.local_id, pl.despues->>'codigo', pl.despues->>'descripcion', (pl.despues->>'operacion_sap')::integer, pl.despues->>'tipo',
                   false, (pl.despues->>'activo')::boolean, pl.agl_id
              from _maq_plan pl where pl.catalogo = 'puestos' and pl.accion = 'crear';
            update public.puestos_trabajo t
               set codigo = pl.despues->>'codigo', descripcion = pl.despues->>'descripcion', operacion_sap = (pl.despues->>'operacion_sap')::integer,
                   tipo = pl.despues->>'tipo', activo = (pl.despues->>'activo')::boolean, agl_id = pl.agl_id
              from _maq_plan pl where pl.catalogo = 'puestos' and pl.accion = 'actualizar' and t.id = pl.local_id;
            update public.puestos_trabajo t set activo = false
              from _maq_plan pl where pl.catalogo = 'puestos' and pl.accion = 'desactivar' and t.id = pl.local_id and t.activo;
            -- salario mínimo: aparte (índice único parcial + disparador): primero se limpia, luego se marca
            if exists (select 1 from _maq_plan pl where pl.catalogo = 'puestos' and pl.accion in ('crear', 'actualizar', 'sin_cambios')
                          and (pl.despues->>'es_salario_minimo')::boolean) then
                update public.puestos_trabajo t set es_salario_minimo = false
                 where t.es_salario_minimo and t.id not in (select pl.local_id from _maq_plan pl where pl.catalogo = 'puestos'
                       and pl.accion in ('crear', 'actualizar', 'sin_cambios') and (pl.despues->>'es_salario_minimo')::boolean);
                update public.puestos_trabajo t set es_salario_minimo = true
                  from _maq_plan pl where pl.catalogo = 'puestos' and pl.accion in ('crear', 'actualizar', 'sin_cambios')
                   and (pl.despues->>'es_salario_minimo')::boolean and t.id = pl.local_id and not t.es_salario_minimo;
            end if;
            -- familias
            insert into public.familias_equipo (id, nombre, activo, puesto_trabajo_id)
            select pl.local_id, pl.despues->>'nombre', (pl.despues->>'activo')::boolean,
                   (select x.local_id from _maq_plan x where x.catalogo = 'puestos' and x.nombre = pl.despues->>'puesto' and x.accion <> 'sin_cruce' limit 1)
              from _maq_plan pl where pl.catalogo = 'familias' and pl.accion = 'crear';
            update public.familias_equipo f
               set nombre = pl.despues->>'nombre', activo = (pl.despues->>'activo')::boolean,
                   puesto_trabajo_id = (select x.local_id from _maq_plan x where x.catalogo = 'puestos' and x.nombre = pl.despues->>'puesto' and x.accion <> 'sin_cruce' limit 1)
              from _maq_plan pl where pl.catalogo = 'familias' and pl.accion = 'actualizar' and f.id = pl.local_id;
        exception when unique_violation then
            raise exception 'No se pudo publicar: dos filas quedarían con el mismo código o nombre (%). No se cambió nada.', sqlerrm
                using errcode = 'P0001';
        end;
    end if;
    return public._agl_maq_informe('puestos', v_simular, v_huella, v_completo, v_avisos);
end $$;
revoke execute on function public.fn_agl_publicar_puestos(jsonb) from public, anon;
grant  execute on function public.fn_agl_publicar_puestos(jsonb) to authenticated;
