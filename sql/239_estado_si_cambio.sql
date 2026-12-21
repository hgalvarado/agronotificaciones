-- =====================================================================
-- 239 · ESTADO CONDICIONAL: EL TELÉFONO NO VUELVE A BAJAR LO QUE NO CAMBIÓ (egress de Supabase)
--
-- Ejecutar DESPUÉS de la 238 (no depende de ella). Primero en DESARROLLO, luego en PRODUCCIÓN (dos corridas). Idempotente.
--
-- Problema (2026-12-20, egress al 77 % del plan gratis): cada vez que alguien abría Fertirriego/Motores/Inyección o volvía a la
-- pantalla, el teléfono bajaba el estado COMPLETO (fn_fert_estado_campo ≈ 0.4–2.5 MB) aunque no hubiera cambiado nada.
--
-- Solución: fn_estado_si_cambio(cual, huella, arg) calcula el estado con la MISMA función de siempre (mismos permisos, mismos
-- datos: no se toca ninguna función parchada) y lo compara con la huella (md5) que el teléfono guardó. Si coincide devuelve
-- solo {sin_cambios: true, huella}; si no, el estado más su nueva huella. La huella NO incluye `servidor_en` (cambia en cada
-- llamada). Por construcción nunca deja un estado viejo: si algo cambió, la huella cambia.
--
-- cual: 'fert' (fn_fert_estado_campo) · 'liviano' (fn_fert_estado_campo_liviano, arg = módulo) · 'bodega' (fn_fert_bodega_general)
--       · 'motores' (fn_mot_estado_campo) · 'inyeccion' (fn_iny_estado_campo). Lista cerrada: no ejecuta nombres arbitrarios.
-- Un teléfono sin esta migración sigue con las funciones de siempre (el código cae a ellas si esta no existe).
-- =====================================================================

create or replace function public.fn_estado_si_cambio(p_cual text, p_huella text default null, p_arg text default null)
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
    v_res   jsonb;
    v_huella text;
begin
    if auth.uid() is null then
        raise exception 'Sesión requerida' using errcode = '28000';
    end if;

    v_res := case p_cual
        when 'fert'      then public.fn_fert_estado_campo()
        when 'liviano'   then public.fn_fert_estado_campo_liviano(coalesce(nullif(p_arg, ''), 'motores'))
        when 'bodega'    then public.fn_fert_bodega_general()
        when 'motores'   then public.fn_mot_estado_campo()
        when 'inyeccion' then public.fn_iny_estado_campo()
        else null
    end;
    if p_cual not in ('fert', 'liviano', 'bodega', 'motores', 'inyeccion') then
        raise exception 'Estado desconocido: %', p_cual using errcode = '22023';
    end if;

    -- jsonb se guarda con sus llaves ordenadas: el mismo contenido da siempre el mismo texto
    v_huella := md5(case when jsonb_typeof(v_res) = 'object' then (v_res - 'servidor_en')::text else coalesce(v_res::text, '') end);

    if p_huella is not null and p_huella = v_huella then
        return jsonb_build_object('sin_cambios', true, 'huella', v_huella);
    end if;
    if jsonb_typeof(v_res) = 'object' then
        return v_res || jsonb_build_object('huella', v_huella);
    end if;
    -- listas (p. ej. la bodega general): se envuelve para llevar la huella sin cambiar el contenido
    return jsonb_build_object('datos', coalesce(v_res, 'null'::jsonb), 'huella', v_huella);
end $$;

revoke all on function public.fn_estado_si_cambio(text, text, text) from public, anon;
grant execute on function public.fn_estado_si_cambio(text, text, text) to authenticated;
