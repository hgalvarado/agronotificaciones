-- =====================================================================================================================
-- 211 · AGL manda en los EQUIPOS (BLOQUE 1 · M3). Usa el marco de la 210 (permiso, huella SHA-256, bitácora, cruce por agl_id).
-- ---------------------------------------------------------------------------------------------------------------------
-- fn_agl_publicar_equipos(p jsonb)
--   p = { simular, huella, completo, crear_nuevos, equipos: [{agl_id, codigo, nombre, familia, distrito, visible_app, activo}] }
--   · AGL = /TL04 (Flota). `codigo` = ID_Equipo. `familia` = código del puesto de trabajo tipo FAMILIA (la familia ES el puesto).
--   · Lo que AGL MANDA en campo: nombre, familia, distrito, visible_app, activo. Un valor null/ausente = «AGL no lo define»:
--     se deja lo que hay (así la primera publicación no borra la familia ni el distrito de los tractores).
--   · NO se publica: contador_sap (lo lleva fn_cambiar_contador con su historial), en_mantenimiento y comentario (de campo).
--   · Cruce: agl_id; la primera vez por código normalizado. Los ids de equipos NO cambian (horómetros, Motores, registros).
--   · Equipos que solo existen en AGL: NO se crean salvo `crear_nuevos: true` (se reportan como sin_cruce). Equipos que solo
--     existen aquí (p. ej. CAT-120G, los PRUEBA-M-* del modo de pruebas): sin_cruce, nunca se tocan.
--   · Solo se desactiva un equipo ya enlazado con AGL que AGL dejó de traer, y nunca uno con movimientos en la temporada
--     activa (horómetros, registros de Motores) ni un motor de riego activo: queda `protegida` con el motivo.
--   · Las bombas (fn_mot_publicar, sql/130) siguen creándose allá con visible_app=false; esta función las cruza por código.
-- Re-correr si se re-corre la 210. Reversa: drop function fn_agl_publicar_equipos(jsonb).
-- =====================================================================================================================

create or replace function public.fn_agl_publicar_equipos(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_simular  boolean := coalesce((p->>'simular')::boolean, true);
    v_completo boolean := coalesce((p->>'completo')::boolean, true);
    v_crear    boolean := coalesce((p->>'crear_nuevos')::boolean, false);
    v_avisos   text[] := '{}';
    v_huella   text;
    v_lista    text;
    v_desde    date;
    v_hasta    date;
    r record;
    v_id uuid;
    v_por text;
    v_fam uuid;
    v_fam_ok boolean;
    v_uso text;
    v_activo boolean;
    v_antes jsonb;
    v_despues jsonb;
begin
    perform public._agl_maq_exigir(v_simular);
    if jsonb_typeof(p->'equipos') is distinct from 'array' then
        raise exception 'El paquete no trae la lista «equipos».' using errcode = '22023';
    end if;
    perform public._agl_maq_plan_crear();
    select w.desde, w.hasta into v_desde, v_hasta from public._agl_maq_ventana() w;

    drop table if exists pg_temp._eq_in;
    create temp table _eq_in on commit drop as
    select nullif(btrim(x->>'agl_id'), '') agl_id, nullif(btrim(x->>'codigo'), '') codigo, public._agl_maq_llave(x->>'codigo') llave,
           nullif(btrim(x->>'nombre'), '') nombre, nullif(btrim(x->>'familia'), '') familia, nullif(btrim(x->>'distrito'), '') distrito,
           (x->>'visible_app')::boolean visible_app, (x->>'activo')::boolean activo
      from jsonb_array_elements(p->'equipos') x;

    select string_agg(coalesce(codigo, agl_id, '?'), ', ') into v_lista from _eq_in where agl_id is null or codigo is null;
    if v_lista is not null then
        raise exception 'Equipos sin id o sin código: %.', v_lista using errcode = '22023';
    end if;
    select string_agg(min_codigo, ', ') into v_lista from (select min(codigo) min_codigo from _eq_in group by llave having count(*) > 1) q;
    if v_lista is not null then
        raise exception 'Equipos repetidos en AGL (mismo código escrito distinto): %.', v_lista using errcode = '22023';
    end if;
    select string_agg(min_codigo, ', ') into v_lista from (select min(codigo) min_codigo from _eq_in group by agl_id having count(*) > 1) q;
    if v_lista is not null then
        raise exception 'El mismo id de AGL viene en dos equipos (%).', v_lista using errcode = '22023';
    end if;

    for r in select * from _eq_in order by codigo loop
        v_id := (select e.id from public.equipos e where e.agl_id = r.agl_id);
        v_por := 'agl_id';
        if v_id is null then
            v_id := (select e.id from public.equipos e
                      where e.agl_id is null and public._agl_maq_llave(e.codigo) = r.llave
                        and not exists (select 1 from _maq_plan pl where pl.local_id = e.id) limit 1);
            v_por := 'llave';
        end if;

        -- familia = puesto tipo FAMILIA con su fila en familias_equipo
        v_fam := null;
        v_fam_ok := true;
        if r.familia is not null then
            select f.id into v_fam from public.familias_equipo f join public.puestos_trabajo t on t.id = f.puesto_trabajo_id
             where t.tipo = 'FAMILIA' and public._agl_maq_llave(t.codigo) = public._agl_maq_llave(r.familia) limit 1;
            if v_fam is null then
                v_fam_ok := false;
                v_avisos := v_avisos || format('El equipo %s trae la familia «%s» y no existe como puesto tipo FAMILIA en campo: publica primero los puestos de trabajo. La familia no se cambió.', r.codigo, r.familia);
            end if;
        end if;

        if v_id is null then
            if v_crear then
                insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, despues)
                values (4, 'equipos', 'crear', gen_random_uuid(), r.agl_id, r.codigo, 'nueva',
                        jsonb_build_object('codigo', r.codigo, 'nombre', coalesce(r.nombre, r.codigo), 'familia', case when v_fam_ok then r.familia end,
                                           'distrito', r.distrito, 'visible_app', coalesce(r.visible_app, false), 'activo', coalesce(r.activo, true)));
            else
                insert into _maq_plan (orden, catalogo, accion, agl_id, nombre, por, motivo)
                values (4, 'equipos', 'sin_cruce', r.agl_id, r.codigo, 'nueva', 'Solo está en AGL: no se crea en campo. Decide si va a campo y vuelve a publicar con «crear equipos nuevos».');
            end if;
            continue;
        end if;

        -- ¿tiene movimientos? (horómetros o registros de Motores dentro de la temporada activa, o motor de riego activo)
        v_uso := case
            when exists (select 1 from public.horometros h where h.equipo_id = v_id and h.fecha between v_desde and v_hasta) then 'Tiene horómetros en la temporada activa.'
            when exists (select 1 from public.mot_registros m where m.equipo_id = v_id and m.anulado_at is null and m.fecha between v_desde and v_hasta) then 'Tiene registros de Motores en la temporada activa.'
            when exists (select 1 from public.mot_motores m where m.equipo_id = v_id and m.activo) then 'Es un motor de riego activo en Motores.'
        end;

        select jsonb_build_object('codigo', e.codigo, 'nombre', e.nombre,
                                  'familia', (select t.codigo from public.familias_equipo f join public.puestos_trabajo t on t.id = f.puesto_trabajo_id where f.id = e.familia_id),
                                  'distrito', e.distrito, 'visible_app', e.visible_app, 'activo', e.activo),
               e.activo
          into v_antes, v_activo
          from public.equipos e where e.id = v_id;
        -- «después»: lo que AGL define pisa; lo que no define se queda como está
        v_despues := v_antes
            || jsonb_build_object('codigo', r.codigo)
            || case when r.nombre is not null then jsonb_build_object('nombre', r.nombre) else '{}'::jsonb end
            || case when r.familia is not null and v_fam_ok then jsonb_build_object('familia', r.familia) else '{}'::jsonb end
            || case when r.distrito is not null then jsonb_build_object('distrito', r.distrito) else '{}'::jsonb end
            || case when r.visible_app is not null then jsonb_build_object('visible_app', r.visible_app) else '{}'::jsonb end
            || case when r.activo is not null then jsonb_build_object('activo', r.activo) else '{}'::jsonb end;
        if v_uso is not null and v_activo and (v_despues->>'activo')::boolean = false then
            v_despues := v_despues || jsonb_build_object('activo', true);   -- no se desactiva: se avisa
            v_avisos := v_avisos || format('El equipo %s sigue activo en campo (AGL lo trae inactivo): %s', r.codigo, v_uso);
        end if;
        insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, antes, despues, motivo)
        values (4, 'equipos',
                case when v_antes = v_despues and exists (select 1 from public.equipos e where e.id = v_id and e.agl_id is not distinct from r.agl_id) then 'sin_cambios'
                     else 'actualizar' end,
                v_id, r.agl_id, r.codigo, v_por, v_antes, v_despues, null);
    end loop;

    if v_completo then
        insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, antes, despues, motivo)
        select 4, 'equipos', case when q.uso is null then 'desactivar' else 'protegida' end, e.id, e.agl_id, e.codigo, 'agl_id',
               jsonb_build_object('codigo', e.codigo, 'activo', e.activo), jsonb_build_object('codigo', e.codigo, 'activo', q.uso is not null),
               case when q.uso is null then 'Ya no está en AGL.' else 'Ya no está en AGL, pero: ' || q.uso end
          from public.equipos e
          left join lateral (select case
                    when exists (select 1 from public.horometros h where h.equipo_id = e.id and h.fecha between v_desde and v_hasta) then 'tiene horómetros en la temporada activa.'
                    when exists (select 1 from public.mot_registros m where m.equipo_id = e.id and m.anulado_at is null and m.fecha between v_desde and v_hasta) then 'tiene registros de Motores en la temporada activa.'
                    when exists (select 1 from public.mot_motores m where m.equipo_id = e.id and m.activo) then 'es un motor de riego activo.' end uso) q on true
         where e.activo and e.agl_id is not null and e.agl_id not in (select agl_id from _eq_in);
    end if;
    insert into _maq_plan (orden, catalogo, accion, local_id, nombre, antes, motivo)
    select 4, 'equipos', 'sin_cruce', e.id, e.codigo, jsonb_build_object('codigo', e.codigo, 'nombre', e.nombre, 'activo', e.activo),
           'Está en AgroNotificaciones y no en AGL: no se toca. Decide si se agrega a /TL04 o se desactiva.'
      from public.equipos e
     where e.agl_id is null and e.codigo not like 'PRUEBA-M-%' and not exists (select 1 from _maq_plan pl where pl.local_id = e.id);

    if exists (select 1 from _maq_plan where accion = 'sin_cruce' and local_id is not null) then
        v_avisos := v_avisos || format('Solo en AgroNotificaciones (sin cruce): %s.',
            (select string_agg(nombre, ', ' order by nombre) from _maq_plan where accion = 'sin_cruce' and local_id is not null));
    end if;
    if exists (select 1 from _maq_plan where accion = 'sin_cruce' and local_id is null) then
        v_avisos := v_avisos || format('Solo en AGL (no se crean): %s.',
            (select string_agg(nombre, ', ' order by nombre) from _maq_plan where accion = 'sin_cruce' and local_id is null));
    end if;
    if exists (select 1 from _maq_plan where accion = 'protegida') then
        v_avisos := v_avisos || format('No se desactivó (con movimientos): %s.',
            (select string_agg(nombre, ', ' order by nombre) from _maq_plan where accion = 'protegida'));
    end if;

    v_huella := public._agl_maq_huella();
    perform public._agl_maq_validar_huella(p, v_simular, v_huella);

    if not v_simular then
        begin
            insert into public.equipos (id, codigo, nombre, familia_id, distrito, visible_app, activo, agl_id)
            select pl.local_id, pl.despues->>'codigo', pl.despues->>'nombre',
                   (select f.id from public.familias_equipo f join public.puestos_trabajo t on t.id = f.puesto_trabajo_id
                     where t.tipo = 'FAMILIA' and public._agl_maq_llave(t.codigo) = public._agl_maq_llave(pl.despues->>'familia') limit 1),
                   pl.despues->>'distrito', (pl.despues->>'visible_app')::boolean, (pl.despues->>'activo')::boolean, pl.agl_id
              from _maq_plan pl where pl.catalogo = 'equipos' and pl.accion = 'crear';
            update public.equipos e
               set codigo = pl.despues->>'codigo', nombre = pl.despues->>'nombre',
                   familia_id = case when pl.despues->>'familia' is null then e.familia_id else
                       coalesce((select f.id from public.familias_equipo f join public.puestos_trabajo t on t.id = f.puesto_trabajo_id
                                  where t.tipo = 'FAMILIA' and public._agl_maq_llave(t.codigo) = public._agl_maq_llave(pl.despues->>'familia') limit 1), e.familia_id) end,
                   distrito = pl.despues->>'distrito', visible_app = (pl.despues->>'visible_app')::boolean,
                   activo = (pl.despues->>'activo')::boolean, agl_id = pl.agl_id
              from _maq_plan pl where pl.catalogo = 'equipos' and pl.accion = 'actualizar' and e.id = pl.local_id;
            update public.equipos e set activo = false
              from _maq_plan pl where pl.catalogo = 'equipos' and pl.accion = 'desactivar' and e.id = pl.local_id and e.activo;
        exception when unique_violation then
            raise exception 'No se pudo publicar: dos equipos quedarían con el mismo código (%). No se cambió nada.', sqlerrm
                using errcode = 'P0001';
        end;
    end if;
    return public._agl_maq_informe('equipos', v_simular, v_huella, v_completo, v_avisos);
end $$;
revoke execute on function public.fn_agl_publicar_equipos(jsonb) from public, anon;
grant  execute on function public.fn_agl_publicar_equipos(jsonb) to authenticated;
