-- 206 · Maquinaria → AGL: lectura completa para que AGL tenga una copia de TODO lo de tickets, horómetros, labores
-- de maquinaria y sus catálogos (AGL manda; Supabase es intermediario). Solo LECTURA: no marca, no purga, no cambia nada.
-- La purga y la edición desde AGL vienen en bloques posteriores.
--   fn_maq_exportar({tabla, despues_de?, limite?}) -> {tabla, cuantos, hay_mas, siguiente, sha256_lote, filas:[texto JSON de cada fila]}
--   Paginada por id (orden binario). Cada fila viaja como TEXTO JSON exacto; sha256_lote = sha256 de esos textos unidos con '|'\n--   en el mismo orden (AGL lo recalcula antes de guardar).
--   Tablas sin id (puentes) bajan completas en una sola respuesta.
-- Permiso: administrador o «Conexión AGL · ver» (fertirriego_agl · ver), igual que Motores. Nunca baja teléfonos ni correos.
-- Idempotente.

create or replace function public._maq_exigir_agl()
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.' using errcode = '42501';
    end if;
    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego_agl', 'ver')) then
        raise exception 'Tu rol no tiene permiso para leer Maquinaria: se necesita Conexión AGL · ver.' using errcode = '42501';
    end if;
end $$;
revoke execute on function public._maq_exigir_agl() from public, anon, authenticated;

create or replace function public.fn_maq_exportar(p jsonb default '{}'::jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_p      jsonb := coalesce(p, '{}'::jsonb);
    v_tabla  text := nullif(v_p ->> 'tabla', '');
    v_lim    integer := least(greatest(coalesce(nullif(v_p ->> 'limite', '')::integer, 500), 1), 2000);
    v_desp   text := nullif(v_p ->> 'despues_de', '');
    -- tablas con id (paginadas) y lo que NO debe salir de cada una
    v_con_id constant text[] := array[
        'tickets','horometros','registros','registro_detalle',
        'equipos','familias_equipo','operadores','labores','categorias_labor','implementos','implementos_fisicos',
        'puestos_trabajo','tarifas_puesto','proveedores','contadores_equipo','departamentos','planes',
        'lotes','lotes_temporada','temporadas','zonas','tareas_sap','procesos_sap','perfiles'];
    v_puentes constant text[] := array['labores_implementos','labores_implementos_fisicos','labores_tareas'];
    v_quitar text[];
    v_filas  jsonb;
    v_mas    boolean;
    v_sig    text;
    v_cuantos integer;
    v_lote   text;
begin
    perform public._maq_exigir_agl();
    if v_tabla is null or not (v_tabla = any(v_con_id) or v_tabla = any(v_puentes)) then
        raise exception 'Tabla no permitida: %', coalesce(v_tabla, '(vacía)') using errcode = '22023';
    end if;
    v_quitar := case v_tabla
        when 'perfiles' then array['whatsapp']
        when 'zonas'    then array['correo_electronico','telefono','responsable']
        else array[]::text[] end;

    if v_tabla = any(v_puentes) then
        -- puentes: completos, ordenados por su texto
        execute format($f$
            with t as (select (to_jsonb(x) - $1) as j from public.%I x),
                 o as (select j, j::text as txt from t order by j::text collate "C")
            select coalesce(jsonb_agg(to_jsonb(txt) order by txt collate "C"), '[]'::jsonb), count(*),
                   encode(sha256(convert_to(coalesce(string_agg(txt, '|' order by txt collate "C"), ''), 'UTF8')), 'hex')
              from o$f$, v_tabla)
          into v_filas, v_cuantos, v_lote using v_quitar;
        return jsonb_build_object('tabla', v_tabla, 'generado', now(), 'hay_mas', false, 'siguiente', null,
                                  'cuantos', v_cuantos, 'sha256_lote', v_lote, 'filas', v_filas);
    end if;

    execute format($f$
        with f as (
            select x.id::text as k, (to_jsonb(x) - $1) as j
              from public.%I x
             where ($2 is null or x.id::text collate "C" > $2 collate "C")
             order by x.id::text collate "C"
             limit $3 + 1
        ), lim as (select k, j, j::text as txt from f order by k collate "C" limit $3)
        select (select count(*) > $3 from f),
               coalesce(jsonb_agg(to_jsonb(txt) order by k collate "C"), '[]'::jsonb),
               max(k collate "C"), count(*),
               encode(sha256(convert_to(coalesce(string_agg(txt, '|' order by k collate "C"), ''), 'UTF8')), 'hex')
          from lim$f$, v_tabla)
      into v_mas, v_filas, v_sig, v_cuantos, v_lote using v_quitar, v_desp, v_lim;

    return jsonb_build_object('tabla', v_tabla, 'generado', now(), 'hay_mas', coalesce(v_mas, false), 'siguiente', v_sig,
                              'cuantos', v_cuantos, 'sha256_lote', v_lote, 'filas', v_filas);
end
$$;
revoke execute on function public.fn_maq_exportar(jsonb) from public, anon;
grant  execute on function public.fn_maq_exportar(jsonb) to authenticated;
