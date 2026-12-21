-- =====================================================================
-- 249 · ESTADO POR SECCIONES: el teléfono baja SOLO lo que cambió (egress de Supabase, 2026-12-21)
--
-- Problema medido: la huella de la 239 es de todo o nada. El estado del administrador pesa 2.2 MB y cualquier registro de cualquiera
-- lo cambia, así que se bajaba completo decenas de veces al día (la causa principal del egress al 74 %).
-- Medido con datos reales de producción (administrador, dos fotos con 48 minutos de diferencia): completo 2,209,822 bytes;
-- por sección 1,136,642 (51 %); por sección + DÍA 65,108 (3 %).
--
-- Solución: fn_estado_si_cambio recibe (p_secciones) el mapa de huellas que el teléfono guardó:
--   · una huella (md5) por sección del estado; las listas grandes (movimientos, aplicaciones, plan…) se parten en DÍAS (una huella por día);
--   · si nada cambió responde {sin_cambios} (como la 239);
--   · si cambió algo responde {parcial}: solo las secciones planas que cambiaron y, de las listas por día, solo los días que cambiaron
--     (más el orden en que van las filas y el mapa nuevo). El teléfono arma el estado completo con lo que ya tenía + eso.
--   · p_secciones = '{}' pide el estado completo MÁS el mapa (primera vez). p_secciones null = como la 239 (teléfonos viejos).
-- Quién calcula el estado sigue siendo la MISMA función de siempre (mismos permisos y datos; no se toca ninguna función parchada).
-- La huella completa excluye `servidor_en` (cambia en cada llamada).
-- Reemplaza la función de la 239 (misma firma + un parámetro con valor por omisión: los teléfonos viejos siguen funcionando).
-- Idempotente. Si se re-corre la 239 → re-correr esta 249.
-- =====================================================================

drop function if exists public.fn_estado_si_cambio(text, text, text);

create or replace function public.fn_estado_si_cambio(p_cual text, p_huella text default null, p_arg text default null, p_secciones jsonb default null)
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
    v_res    jsonb;
    v_huella text;
    v_campos jsonb;        -- sección -> campo (fecha) por el que se parte en días
    v_k      text;
    v_v      jsonb;
    v_campo  text;
    v_ant    jsonb;
    v_h      text;
    v_bm     jsonb;
    v_cam    text[];
    v_mapa   jsonb := '{}'::jsonb;
    v_planas jsonb := '{}'::jsonb;
    v_mapas  jsonb := '{}'::jsonb;
    v_bk     jsonb := '{}'::jsonb;
    v_datos  jsonb;
    v_orden  jsonb;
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

    -- Teléfono sin mapa (versión vieja) o estado que no es un objeto (la bodega es una lista chica): como la 239
    if p_secciones is null or jsonb_typeof(p_secciones) <> 'object' or jsonb_typeof(v_res) <> 'object' then
        if jsonb_typeof(v_res) = 'object' then
            return v_res || jsonb_build_object('huella', v_huella);
        end if;
        return jsonb_build_object('datos', coalesce(v_res, 'null'::jsonb), 'huella', v_huella);
    end if;

    -- Qué listas se parten en días y por qué campo (el teléfono recibe esta tabla y la guarda: no hay otra copia que mantener)
    v_campos := case p_cual
        when 'fert' then '{"movimientos":"fecha_hora","envases_movimientos":"fecha_hora","recepciones":"fecha_hora","devoluciones_bodega":"fecha_hora","aplicaciones":"fecha","bitacora_riego":"fecha","plan":"fecha"}'::jsonb
        when 'liviano' then '{}'::jsonb
        when 'motores' then '{"registros":"fecha","recepciones":"fecha_hora","ajustes":"fecha_hora","asignaciones":"fecha_hora","senales":"fecha"}'::jsonb
        when 'inyeccion' then '{"plan":"fecha_plan","aplicaciones":"fecha"}'::jsonb
        else '{}'::jsonb
    end;

    for v_k, v_v in select key, value from jsonb_each(v_res) where key <> 'servidor_en' order by key loop
        v_campo := v_campos ->> v_k;
        v_ant := p_secciones -> v_k;
        if v_campo is not null and jsonb_typeof(v_v) = 'array' then
            -- lista partida en días: una huella por día (las filas de cada día en su orden original)
            select coalesce(jsonb_object_agg(x.b, x.h), '{}'::jsonb) into v_bm
              from (select left(coalesce(t.e ->> v_campo, ''), 10) as b, md5((jsonb_agg(t.e order by t.ord))::text) as h
                      from jsonb_array_elements(v_v) with ordinality as t(e, ord) group by 1) x;
            -- orden de las filas = tramos seguidos de un mismo día (sirve aunque las filas de un día no vayan juntas)
            select coalesce(jsonb_agg(jsonb_build_array(d.b, d.n) order by d.mn), '[]'::jsonb) into v_orden
              from (select c.b, count(*) as n, min(c.ord) as mn
                      from (select a.b, a.ord, a.ord - row_number() over (partition by a.b order by a.ord) as g
                              from (select left(coalesce(t.e ->> v_campo, ''), 10) as b, t.ord
                                      from jsonb_array_elements(v_v) with ordinality as t(e, ord)) a) c
                     group by c.b, c.g) d;
            -- el orden TAMBIÉN cuenta para la huella: las filas de un día pueden quedar igual y el orden entre días cambiar
            -- (las aplicaciones van por hora de registro, no por su fecha). La llave «~o» no choca con ningún día.
            v_bm := v_bm || jsonb_build_object('~o', md5(v_orden::text));
            v_mapa := v_mapa || jsonb_build_object(v_k, v_bm);
            if v_ant is distinct from v_bm then
                select coalesce(array_agg(k.b), '{}') into v_cam
                  from jsonb_object_keys(v_bm) as k(b)
                 where k.b <> '~o' and (jsonb_typeof(v_ant) <> 'object' or (v_ant ->> k.b) is distinct from (v_bm ->> k.b));
                select coalesce(jsonb_object_agg(z.b, z.arr), '{}'::jsonb) into v_datos
                  from (select y.b, jsonb_agg(y.e order by y.ord) as arr
                          from (select left(coalesce(t.e ->> v_campo, ''), 10) as b, t.e, t.ord
                                  from jsonb_array_elements(v_v) with ordinality as t(e, ord)) y
                         where y.b = any (v_cam) group by y.b) z;
                v_bk := v_bk || jsonb_build_object(v_k, jsonb_build_object('orden', v_orden, 'datos', v_datos, 'mapa', v_bm, 'n', jsonb_array_length(v_v)));
            end if;
        else
            v_h := md5(v_v::text);
            v_mapa := v_mapa || jsonb_build_object(v_k, v_h);
            if v_ant is distinct from to_jsonb(v_h) then
                v_planas := v_planas || jsonb_build_object(v_k, v_v);
                v_mapas := v_mapas || jsonb_build_object(v_k, v_h);
            end if;
        end if;
    end loop;

    -- Primera vez (mapa vacío): el estado completo + el mapa para guardar
    if p_secciones = '{}'::jsonb then
        return v_res || jsonb_build_object('huella', v_huella, 'secciones', v_mapa, 'campos', v_campos);
    end if;

    return jsonb_build_object('parcial', true, 'huella', v_huella, 'servidor_en', v_res -> 'servidor_en',
                              'claves', (select coalesce(jsonb_agg(key), '[]'::jsonb) from jsonb_object_keys(v_res) as key where key <> 'servidor_en'),
                              'campos', v_campos, 'planas', v_planas, 'mapas', v_mapas, 'listas', v_bk);
end $$;

revoke all on function public.fn_estado_si_cambio(text, text, text, jsonb) from public, anon;
grant execute on function public.fn_estado_si_cambio(text, text, text, jsonb) to authenticated;
