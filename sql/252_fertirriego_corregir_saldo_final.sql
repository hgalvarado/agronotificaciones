-- 252 · Fertirriego «sin negativos»: «Corregir» se revisa con el saldo FINAL, no en el paso intermedio.
--
-- Caso real (Zamora, 2026-12-23): recepción de 97, ya usados 35 (quedan 62); corregir a 93 debe dejar 58. «Corregir» anula
-- primero los 97 (62 − 97 < 0) y la regla de la 238/241 lo rechazaba antes de registrar los 93. Solo el administrador podía.
-- Ahora: durante la corrección no se corta en el paso intermedio; al final, si algún producto de una estación marcada quedó
-- negativo (y peor que antes), se rechaza todo. «Anular» suelto sigue rechazando, con un mensaje que manda a «Corregir».
-- Además (1b): en estaciones SIN marcar ya no se rechaza ningún movimiento por saldo negativo.
-- Idempotente. Si se re-corre 170/182/185/189 (fn_fert_corregir), 229 (aviso de saldo) o 238/241 (_fert_mover) → re-correr 252.

create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
    v_nuevo text := replace(p_nuevo, E'\r\n', E'\n');
    v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n   integer;
begin
    if position(p_marca in v_def) > 0 then
        return;
    end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '252: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    execute replace(v_def, v_viejo, v_nuevo);
end $$;

-- 1 · la regla: en una corrección no se corta a medias; «Anular» suelto explica qué hacer
select pg_temp.parchar('public._fert_mover(uuid,uuid,uuid,text,numeric,timestamp with time zone,uuid,text,uuid,boolean,uuid)',
$p$        if p_cantidad < 0 and public._fert_sin_negativos(p_estacion) and not public.fn_es_admin() then
$p$,
$p$        if p_cantidad < 0 and public._fert_sin_negativos(p_estacion) and not public.fn_es_admin() then
            -- 252:al-final · «Corregir» revisa la regla con el saldo final (fn_fert_corregir)
            if p_estacion::text = any(string_to_array(coalesce(current_setting('fert.corregir', true), ''), ',')) then
                return '{}';
            end if;
            if p_anula is not null and p_doc_tipo in ('recepcion', 'conteo') then
                -- empieza igual que los demás rechazos por saldo: lo reconocen el tablero (246) y la ayuda de errores
                raise exception 'No alcanza el saldo de % para anular: en la bodega quedan % y el registro es de %. Si la cantidad estaba mal, usa «Corregir» en vez de «Anular».',
                    (select coalesce(descripcion, codigo) from public.materiales where id = p_material),
                    round(v_saldo - p_cantidad, 2), round(-p_cantidad, 2);
            end if;
$p$,
$p$252:al-final$p$);

-- 1b · SIN marcar no se bloquea NADA (decisión del usuario 2026-12-23): antes, con señal, cualquier movimiento que dejara el
-- saldo en negativo se rechazaba, hasta una recepción que SUMA producto, y se perdían datos de campo. Se acepta y queda la
-- observación. El corte sigue solo en estaciones marcadas y solo para lo que RESTA (bloque de arriba).
select pg_temp.parchar('public._fert_mover(uuid,uuid,uuid,text,numeric,timestamp with time zone,uuid,text,uuid,boolean,uuid)',
$p$        if p_inmediato then
            raise exception 'No alcanza el saldo de % en la bodega: quedaría en %.',
                (select coalesce(descripcion, codigo) from public.materiales where id = p_material),
                round(v_saldo, 2);
        end if;
        return array['SALDO_NEGATIVO'];
$p$,
$p$        -- 252:libre · sin marca no se rechaza (ni con señal)
        return array['SALDO_NEGATIVO'];
$p$,
$p$252:libre$p$);

-- 2 · la corrección: foto de los saldos antes y revisión del final
select pg_temp.parchar('public.fn_fert_corregir(text, uuid, jsonb, text, uuid)',
$p$    v_id        uuid;
$p$,
$p$    v_id        uuid;
    v_saldos    jsonb;   -- 252:foto
    v_falta     text;
$p$,
$p$252:foto$p$);

select pg_temp.parchar('public.fn_fert_corregir(text, uuid, jsonb, text, uuid)',
$p$    perform set_config('fert.corregir', concat_ws(',', v_estacion::text, v_est2::text), true);
$p$,
$p$    select coalesce(jsonb_object_agg(s.estacion_id::text || '|' || s.material_id::text, s.disponible), '{}'::jsonb)   -- 252:antes
      into v_saldos from public.fert_saldos s where s.estacion_id in (v_estacion, v_est2);
    perform set_config('fert.corregir', concat_ws(',', v_estacion::text, v_est2::text), true);
$p$,
$p$252:antes$p$);

select pg_temp.parchar('public.fn_fert_corregir(text, uuid, jsonb, text, uuid)',
$p$    perform set_config('fert.corregir', '', true);
$p$,
$p$    perform set_config('fert.corregir', '', true);

    -- 252:final · «sin negativos» con el saldo que QUEDA (si no alcanza se deshace todo)
    if not public.fn_es_admin() then
        select string_agg(coalesce(m.descripcion, m.codigo) || ' quedaría en ' || round(s.disponible, 2), '; ')
          into v_falta
          from public.fert_saldos s join public.materiales m on m.id = s.material_id
         where s.estacion_id in (v_estacion, v_est2) and public._fert_sin_negativos(s.estacion_id)
           and s.disponible < -0.0001
           and s.disponible < coalesce((v_saldos->>(s.estacion_id::text || '|' || s.material_id::text))::numeric, 0) - 0.0001;
        if v_falta is not null then
            raise exception 'No alcanza el saldo en la bodega con esa corrección: %. Esta estación no acepta saldos negativos.', v_falta;
        end if;
    end if;
    -- el aviso de saldo negativo se calcula una sola vez, con el resultado
    begin
        perform public._alerta_saldo_sync(v_estacion, null);
        if v_est2 is not null and v_est2 <> v_estacion then
            perform public._alerta_saldo_sync(v_est2, null);
        end if;
    exception when others then
        null;   -- un aviso que falla nunca rompe el registro
    end;
$p$,
$p$252:final$p$);

-- 3 · durante la corrección el disparador del aviso espera (el paso intermedio no es un saldo real)
create or replace function public._alerta_trg_saldo()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if new.estacion_id::text = any(string_to_array(coalesce(current_setting('fert.corregir', true), ''), ',')) then
        return new;   -- 252: fn_fert_corregir sincroniza el aviso al terminar
    end if;
    begin
        perform public._alerta_saldo_sync(new.estacion_id, new.material_id);
    exception when others then
        null;   -- un aviso que falla NUNCA debe romper el registro del campo
    end;
    return new;
end $$;
revoke execute on function public._alerta_trg_saldo() from public, anon, authenticated;
