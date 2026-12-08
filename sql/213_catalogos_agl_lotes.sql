-- =====================================================================
-- 213 · CATÁLOGOS CON AGL DUEÑO: LOTES (lote × temporada)
--
-- Requiere la 105 (zonas.agl_id, temporadas.agl_id) y la 210 (marco _agl_maq_*).
-- p = { simular, huella, temporada_agl_id, lotes: [{agl_id, ut, nombre, tipo, zona_agl_id, area_bruta, area_neta, padre_ut, activo}] }
--
-- Reglas:
--   · El enlace con AGL vive en lotes_temporada (en AGL un lote es UT × temporada). El maestro `lotes` se cruza por UT.
--   · AGL «ubicacion_tecnica» = campo `nomenclatura`; AGL «nomenclatura» = campo `nombre`.
--   · Solo se toca la temporada que se publica. Nunca se borra ni se desactiva algo porque AGL no lo traiga.
--   · NUNCA se cambia el `tipo` de un lote que ya existe: pasar a ADMINISTRATIVO le borraría zona y áreas en TODAS las
--     temporadas (disparador trg_lote_limpiar_administrativo). Si no coincide, solo se avisa.
--   · Un valor vacío en AGL = «AGL no lo define»: campo conserva el suyo.
-- Idempotente.
-- =====================================================================

alter table public.lotes_temporada add column if not exists agl_id text;
create unique index if not exists lotes_temporada_agl_uidx on public.lotes_temporada (agl_id) where agl_id is not null;

create or replace function public.fn_agl_publicar_lotes(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_simular boolean := coalesce((p->>'simular')::boolean, true);
    v_temp    uuid;
    v_avisos  text[] := '{}';
    v_huella  text;
    v_lista   text;
    r record;
    v_lote record;
    v_lt record;
    v_zona uuid;
    v_antes jsonb;
    v_desp jsonb;
begin
    perform public._agl_maq_exigir(v_simular);
    if jsonb_typeof(p->'lotes') is distinct from 'array' then
        raise exception 'El paquete no trae la lista «lotes».' using errcode = '22023';
    end if;
    select t.id into v_temp from public.temporadas t where t.agl_id = p->>'temporada_agl_id';
    if v_temp is null then
        raise exception 'La temporada de AGL todavía no está publicada en campo. Publica primero las temporadas.' using errcode = '22023';
    end if;
    perform public._agl_maq_plan_crear();

    drop table if exists pg_temp._lot_in;
    create temp table _lot_in on commit drop as
    select nullif(btrim(x->>'agl_id'), '') agl_id, nullif(btrim(x->>'ut'), '') ut, public._agl_maq_llave(x->>'ut') llave,
           nullif(btrim(x->>'nombre'), '') nombre, nullif(btrim(x->>'tipo'), '') tipo, nullif(btrim(x->>'zona_agl_id'), '') zona_agl_id,
           round((x->>'area_bruta')::numeric, 2) area_bruta, round((x->>'area_neta')::numeric, 2) area_neta,   -- campo guarda 2 decimales
           public._agl_maq_llave(x->>'padre_ut') padre, coalesce((x->>'activo')::boolean, true) activo
      from jsonb_array_elements(p->'lotes') x;

    select string_agg(coalesce(ut, agl_id, '?'), ', ') into v_lista from _lot_in where agl_id is null or llave is null;
    if v_lista is not null then
        raise exception 'Lotes sin id o sin ubicación técnica: %.', v_lista using errcode = '22023';
    end if;
    select string_agg(u, ', ') into v_lista from (select min(ut) u from _lot_in group by llave having count(*) > 1) q;
    if v_lista is not null then
        raise exception 'Lotes repetidos en AGL para la misma temporada: %.', v_lista using errcode = '22023';
    end if;
    select string_agg(ut, ', ') into v_lista from _lot_in where tipo is not null and tipo not in ('AGRICOLA', 'ADMINISTRATIVO');
    if v_lista is not null then
        raise exception 'Tipo de lote desconocido en: %.', v_lista using errcode = '22023';
    end if;

    for r in select * from _lot_in order by ut loop
        v_zona := (select z.id from public.zonas z where z.agl_id = r.zona_agl_id);
        if r.zona_agl_id is not null and v_zona is null then
            v_avisos := v_avisos || format('El lote %s trae una zona que no está publicada en campo: la zona no se cambió.', r.ut);
        end if;
        select * into v_lote from public.lotes l where public._agl_maq_llave(l.nomenclatura) = r.llave order by l.activo desc limit 1;
        if not found then
            insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, despues)
            values (1, 'lotes', 'crear', gen_random_uuid(), r.agl_id, r.ut, 'nueva',
                    jsonb_build_object('ut', r.ut, 'nombre', r.nombre, 'tipo', coalesce(r.tipo, 'AGRICOLA'), 'zona_id', v_zona,
                                       'area_bruta', r.area_bruta, 'area_neta', coalesce(r.area_neta, 0), 'activo', r.activo,
                                       'padre', r.padre, 'lote_id', null));
            continue;
        end if;
        if r.tipo is not null and r.tipo <> v_lote.tipo::text then
            v_avisos := v_avisos || format('El lote %s es %s en campo y %s en AGL: el tipo no se cambia desde aquí.', r.ut, v_lote.tipo, r.tipo);
        end if;
        select * into v_lt from public.lotes_temporada lt where lt.lote_id = v_lote.id and lt.temporada_id = v_temp;
        if not found then
            insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, despues)
            values (1, 'lotes', 'crear', gen_random_uuid(), r.agl_id, r.ut, 'llave',
                    jsonb_build_object('ut', r.ut, 'nombre', coalesce(r.nombre, v_lote.nombre), 'tipo', v_lote.tipo, 'zona_id', v_zona,
                                       'area_bruta', r.area_bruta, 'area_neta', coalesce(r.area_neta, 0), 'activo', r.activo,
                                       'padre', r.padre, 'lote_id', v_lote.id));
            continue;
        end if;
        v_antes := jsonb_build_object('ut', v_lote.nomenclatura, 'nombre', v_lote.nombre, 'zona_id', v_lt.zona_id,
                                      'area_bruta', v_lt.area_bruta, 'area_neta', v_lt.area_neta, 'activo', v_lt.activo);
        v_desp := jsonb_build_object('ut', v_lote.nomenclatura, 'nombre', coalesce(r.nombre, v_lote.nombre),
                                     'zona_id', case when v_lote.tipo::text = 'ADMINISTRATIVO' then v_lt.zona_id else coalesce(v_zona, v_lt.zona_id) end,
                                     'area_bruta', case when v_lote.tipo::text = 'ADMINISTRATIVO' then v_lt.area_bruta else coalesce(r.area_bruta, v_lt.area_bruta) end,
                                     'area_neta', case when v_lote.tipo::text = 'ADMINISTRATIVO' then v_lt.area_neta else coalesce(r.area_neta, v_lt.area_neta) end,
                                     'activo', r.activo);
        -- numeric 5.00 y 5 son el mismo valor: se comparan como número, no como texto
        insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, antes, despues)
        values (1, 'lotes',
                case when v_lt.agl_id is not distinct from r.agl_id
                      and v_lote.nombre is not distinct from (v_desp->>'nombre')
                      and v_lt.zona_id is not distinct from (v_desp->>'zona_id')::uuid
                      and v_lt.area_bruta is not distinct from (v_desp->>'area_bruta')::numeric
                      and v_lt.area_neta is not distinct from (v_desp->>'area_neta')::numeric
                      and v_lt.activo = r.activo then 'sin_cambios' else 'actualizar' end,
                v_lt.id, r.agl_id, r.ut, 'llave', v_antes, v_desp || jsonb_build_object('lote_id', v_lote.id));
    end loop;

    insert into _maq_plan (orden, catalogo, accion, local_id, nombre, antes, motivo)
    select 1, 'lotes', 'sin_cruce', lt.id, l.nomenclatura, jsonb_build_object('ut', l.nomenclatura, 'nombre', l.nombre, 'activo', lt.activo),
           'Está en AgroNotificaciones y no en AGL: no se toca.'
      from public.lotes_temporada lt join public.lotes l on l.id = lt.lote_id
     where lt.temporada_id = v_temp and not exists (select 1 from _maq_plan pl where pl.local_id = lt.id);
    if exists (select 1 from _maq_plan where accion = 'sin_cruce') then
        v_avisos := v_avisos || format('Solo en AgroNotificaciones (sin cruce): %s.',
            (select string_agg(nombre, ', ' order by nombre) from _maq_plan where accion = 'sin_cruce'));
    end if;

    v_huella := public._agl_maq_huella();
    perform public._agl_maq_validar_huella(p, v_simular, v_huella);

    if not v_simular then
        for r in select * from _maq_plan where catalogo = 'lotes' and accion in ('crear', 'actualizar') order by nombre loop
            if r.accion = 'crear' then
                -- el maestro puede haberse creado en una vuelta anterior de este mismo ciclo
                select l.id into v_zona from public.lotes l where public._agl_maq_llave(l.nomenclatura) = public._agl_maq_llave(r.despues->>'ut') limit 1;
                if v_zona is null then
                    insert into public.lotes (id, nomenclatura, nombre, activo, tipo)
                    select gen_random_uuid(), x.nomenclatura, x.nombre, true, x.tipo
                      from jsonb_populate_record(null::public.lotes, jsonb_build_object('nomenclatura', r.despues->>'ut',
                           'nombre', r.despues->>'nombre', 'tipo', r.despues->>'tipo')) x
                    returning id into v_zona;
                end if;
                insert into public.lotes_temporada (id, lote_id, temporada_id, zona_id, area_bruta, area_neta, activo, ciclo, agl_id)
                values (r.local_id, v_zona, v_temp, (r.despues->>'zona_id')::uuid, (r.despues->>'area_bruta')::numeric,
                        (r.despues->>'area_neta')::numeric, (r.despues->>'activo')::boolean, 1, r.agl_id);
            else
                update public.lotes set nombre = r.despues->>'nombre'
                 where id = (r.despues->>'lote_id')::uuid and nombre is distinct from r.despues->>'nombre';
                update public.lotes_temporada
                   set zona_id = (r.despues->>'zona_id')::uuid, area_bruta = (r.despues->>'area_bruta')::numeric,
                       area_neta = (r.despues->>'area_neta')::numeric, activo = (r.despues->>'activo')::boolean, agl_id = r.agl_id
                 where id = r.local_id;
            end if;
        end loop;
        -- sublotes: solo se llena el padre que falta (nunca se pisa ni se quita uno puesto en campo)
        update public.lotes h set lote_padre_id = pa.id
          from _lot_in i, public.lotes pa
         where i.padre is not null and public._agl_maq_llave(h.nomenclatura) = i.llave and h.lote_padre_id is null
           and public._agl_maq_llave(pa.nomenclatura) = i.padre and pa.id <> h.id;
    end if;
    return public._agl_maq_informe('lotes', v_simular, v_huella, false, v_avisos);
end $$;

revoke all on function public.fn_agl_publicar_lotes(jsonb) from public, anon;
grant execute on function public.fn_agl_publicar_lotes(jsonb) to authenticated;
