-- 220 · Alertas: no reescribir una alerta abierta si NADA cambió.
--
-- Hallazgo (2026-12-10): `alertas` tenía 176 altas y 41.298 modificaciones. `_alerta_emitir` (sql/154) rehacía el UPDATE de una
-- alerta ya abierta cada vez que AGL o un disparador la volvía a emitir, aunque el texto fuera idéntico. Cada UPDATE sale por
-- Realtime a TODOS los usuarios conectados, que vuelven a consultar: ruido sin ningún cambio visible (y más líneas de log).
--
-- Ahora el UPDATE solo se hace si algo es distinto (`is distinct from`). El resto de la función queda IGUAL que en la 154:
-- alta nueva y reapertura avisan como siempre. Idempotente. Si se vuelve a correr la 154, correr esta después.

create or replace function public._alerta_emitir(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_p       jsonb := coalesce(p, '{}'::jsonb);
    v_clave   text := nullif(btrim(coalesce(v_p->>'clave', '')), '');
    v_tipo    text := coalesce(nullif(btrim(v_p->>'tipo'), ''), 'otro');
    v_grav    text := lower(coalesce(nullif(btrim(v_p->>'gravedad'), ''), 'media'));
    v_dest    jsonb := case when jsonb_typeof(v_p->'destino') = 'object' then v_p->'destino' else null end;
    v_zona    uuid;
    v_est     uuid;
    v_nombre  text;
    v_url     text;
    v_id      uuid;
    v_estado  text;
    v_titulo  text := left(btrim(coalesce(v_p->>'titulo', '')), 60);
    v_cuerpo  text := left(btrim(coalesce(v_p->>'cuerpo', '')), 140);
begin
    if v_clave is null then raise exception 'La alerta necesita una clave.' using errcode = '22023'; end if;
    if v_titulo = '' then raise exception 'La alerta necesita un título.' using errcode = '22023'; end if;
    if not (v_tipo = any (public._alerta_tipos())) then v_tipo := 'otro'; end if;
    if v_grav not in ('alta', 'media', 'baja') then v_grav := 'media'; end if;

    v_nombre := nullif(btrim(coalesce(v_p->>'estacion', '')), '');
    if v_dest is not null and nullif(v_dest->>'estacion_id', '') is not null then
        v_est := (select e.id from public.estaciones_riego e where e.id::text = v_dest->>'estacion_id');
    end if;
    if v_est is null and v_nombre is not null then
        v_est := (select e.id from public.estaciones_riego e where lower(btrim(e.nombre)) = lower(v_nombre) order by e.activo desc limit 1);
    end if;
    v_nombre := nullif(btrim(coalesce(v_p->>'zona', '')), '');
    if v_nombre is not null then
        v_zona := (select z.id from public.zonas z where lower(btrim(z.nombre)) = lower(v_nombre) limit 1);
    end if;
    if v_zona is null and v_est is not null then
        v_zona := (select e.zona_id from public.estaciones_riego e where e.id = v_est);
    end if;
    -- El destino siempre lleva la estación resuelta
    if v_est is not null then
        v_dest := coalesce(v_dest, '{}'::jsonb) || jsonb_build_object('estacion_id', v_est::text);
    end if;
    v_url := public._alerta_armar_url(v_dest, v_p->>'url');

    select a.id, a.estado into v_id, v_estado from public.alertas a where a.clave = v_clave for update;
    if v_id is null then
        insert into public.alertas (clave, tipo, gravedad, zona_id, estacion_id, titulo, cuerpo, url, destino, valida_hasta)
        values (v_clave, v_tipo, v_grav, v_zona, v_est, v_titulo, v_cuerpo, v_url, v_dest, nullif(v_p->>'valida_hasta', '')::timestamptz)
        returning id into v_id;
        perform public._alerta_disparar();
        return jsonb_build_object('nuevo', true, 'id', v_id);
    elsif v_estado = 'abierta' then
        -- Ya está abierta: no se crea otra ni se vuelve a avisar (solo se refresca el texto)
        update public.alertas set titulo = v_titulo, cuerpo = v_cuerpo, url = v_url, destino = coalesce(v_dest, destino), gravedad = v_grav
         where id = v_id
           and (titulo, cuerpo, url, destino, gravedad) is distinct from (v_titulo, v_cuerpo, v_url, coalesce(v_dest, destino), v_grav);
        return jsonb_build_object('nuevo', false, 'id', v_id);
    else
        -- Estaba resuelta o atendida y reapareció: se reabre y se avisa otra vez
        update public.alertas
           set estado = 'abierta', titulo = v_titulo, cuerpo = v_cuerpo, url = v_url, destino = coalesce(v_dest, destino), gravedad = v_grav,
               tipo = v_tipo, zona_id = v_zona, estacion_id = v_est, creada_at = now(), notificada_at = null, despacho_inicio = null,
               resuelta_at = null, atendida_at = null, atendida_por = null, atendida_nota = null, reaperturas = reaperturas + 1,
               valida_hasta = nullif(v_p->>'valida_hasta', '')::timestamptz
         where id = v_id;
        delete from public.alertas_lecturas where alerta_id = v_id;
        perform public._alerta_disparar();
        return jsonb_build_object('nuevo', true, 'id', v_id);
    end if;
end $$;
revoke execute on function public._alerta_emitir(jsonb) from public, anon, authenticated;
