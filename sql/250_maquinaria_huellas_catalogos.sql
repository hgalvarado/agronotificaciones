-- 250 · Maquinaria: AGL no vuelve a bajar un catálogo que no cambió (egress de Supabase, 2026-12-21).
-- Antes AGL bajaba los 23 catálogos completos (≈ 0.3 MB) cada vez que le tocaba (cada 3 h por PC; el 21 dic hubo 12 bajadas, 4 en una hora de
-- una sola PC) aunque nada hubiera cambiado. Ahora pregunta primero por la huella de cada tabla (≈ 2 KB en total) y baja SOLO las que cambiaron.
-- fn_maq_huellas() -> {tabla: sha256}; misma lista de tablas y mismas columnas quitadas que fn_maq_exportar (206), mismo permiso que fn_maq_cambios.
-- Idempotente. Si cambia la lista de tablas de fn_maq_exportar → actualizar esta función.

create or replace function public.fn_maq_huellas()
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_t      text;
    v_h      text;
    v_quitar text[];
    v_out    jsonb := '{}'::jsonb;
    v_tablas constant text[] := array[
        'equipos','familias_equipo','operadores','labores','categorias_labor','implementos','implementos_fisicos',
        'puestos_trabajo','tarifas_puesto','proveedores','contadores_equipo','departamentos','planes',
        'lotes','lotes_temporada','temporadas','zonas','tareas_sap','procesos_sap','perfiles',
        'labores_implementos','labores_implementos_fisicos','labores_tareas'];
begin
    perform public._maq_exigir_agl();
    foreach v_t in array v_tablas loop
        v_quitar := case v_t
            when 'perfiles' then array['whatsapp']
            when 'zonas'    then array['correo_electronico','telefono','responsable']
            else array[]::text[] end;
        execute format($f$
            select encode(sha256(convert_to(coalesce(string_agg(s.t, '|' order by s.t collate "C"), ''), 'UTF8')), 'hex')
              from (select (to_jsonb(x) - $1)::text as t from public.%I x) s$f$, v_t)
          into v_h using v_quitar;
        v_out := v_out || jsonb_build_object(v_t, v_h);
    end loop;
    return v_out;
end $$;

revoke execute on function public.fn_maq_huellas() from public, anon;
grant  execute on function public.fn_maq_huellas() to authenticated;
