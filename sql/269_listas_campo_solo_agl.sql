-- 269 · SOLO DESPUÉS de publicar el AgroNotificaciones que ya no trae «Choferes y catálogos de campo».
-- El teléfono únicamente agrega (queda «por validar» en AGL); corregir y unir es de AGL.
create or replace function public._fert_gestiona_catalogos() returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.';
    end if;
    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego_agl', 'publicar')) then
        raise exception 'Los choferes y catálogos de campo se administran en AGL.' using errcode = '42501';
    end if;
end;
$$;

-- Cierra la edición en las operaciones del teléfono sin copiar las funciones: «gestiona» deja de dar paso.
do $$
declare f text; v text; nuevo text;
begin
    foreach f in array array['_fert_op_chofer', '_fert_op_vehiculo', '_fert_op_envase_tipo', '_fert_op_producto'] loop
        v := pg_get_functiondef((f || '(uuid,jsonb)')::regprocedure);
        nuevo := regexp_replace(v, 'v_gestiona boolean := [^;]+;', 'v_gestiona boolean := false;   -- 269');
        if nuevo !~ '-- 269' then
            raise exception 'No se pudo cerrar %', f;
        end if;
        execute nuevo;
    end loop;
end $$;
