-- =====================================================================
-- 167 · INYECCIÓN POR ZONA: «Eliminar por completo», modo de pruebas y teléfono (huecos que dejó la 166)
-- =====================================================================
-- Desde la 166 un registro de Inyección puede ir SIN estación (`iny_aplicaciones.estacion_id` null, `zona_id` = la del lote)
-- y la estación va en cada producto (`iny_aplicaciones_detalle.estacion_id`, la bodega de la que salió). Lo que buscaba por
-- estación no lo veía:
--
--   1. «Eliminar por completo» (140, parchada por 144/147/153):
--      · fn_campo_eliminar_documento: localiza la zona del registro; quien no es administrador debe tener esa zona (si el
--        registro no tiene estación). La copia de auditoría guarda la zona (`fert_eliminaciones.zona_id`, columna nueva) y en
--        «estación» el texto «Zona X». Lo demás (libro de cada bodega, saldos, operaciones) ya iba por movimiento.
--      · fn_campo_eliminar_listar: los registros por zona aparecen (zona de la persona; con filtro de estación, los que tienen
--        un producto de esa estación). Los que tienen un producto de una estación de prueba que la persona no ve, no salen.
--      · fn_campo_eliminaciones_listar y fn_campo_eliminacion_copia: la auditoría de un registro por zona la ve quien tiene
--        «Eliminar por completo» y la zona.
--   2. Modo de pruebas (145): `_campo_pruebas_borrar` borra también los registros por zona con algún producto que salió de
--      una estación de prueba (son de prueba: ya no bajaban a AGL por la 166). Si además un producto salió de una estación
--      REAL (registro mezclado), ese movimiento se revierte en el saldo real y se borra del libro (con su anulación).
--      Los registros reales (ningún producto de una estación de prueba) no se tocan.
--   3. Teléfono (fn_iny_estado_campo, parche 166:zona-apl): un registro de una estación de prueba o con un producto de una
--      estación de prueba solo lo ve quien ve esa estación (modo de pruebas apagado = nadie lo ve por la zona).
--
-- Correr DESPUÉS de la 166. Idempotente (marcas «167:»). UPDATE/DELETE con WHERE.
-- Si se vuelve a correr la 140 → 144, 147, 153 y LA 167. Si se vuelve a correr la 145 → la 167.
-- Si se vuelve a correr la 141, 142 o 146 → 166 y LA 167 (fn_iny_estado_campo).
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

do $$
begin
    if to_regprocedure('public._iny_zona_estacion(uuid)') is null
       or to_regprocedure('public._campo_pruebas_borrar(uuid[])') is null
       or to_regprocedure('public.fn_campo_eliminar_documento(text,uuid,text)') is null then
        raise exception '167: falta correr antes la 140, 145 y 166.';
    end if;
end $$;


-- ---------------------------------------------------------------- columna
alter table public.fert_eliminaciones add column if not exists zona_id uuid;
comment on column public.fert_eliminaciones.zona_id is
    '167: zona del registro eliminado (Inyección). Sirve para ver la auditoría de un registro por zona (sin estación).';


-- ---------------------------------------------------------------- parches (marca propia 167)
create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
    v_nuevo text := replace(p_nuevo, E'\r\n', E'\n');
    v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n   integer;
begin
    if position(p_marca in v_def) > 0 then
        return;   -- ya estaba parchada
    end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '167: en % se esperaba 1 aparición de «%» y hay % (¿faltan la 140, 144, 147, 153 o 166?)', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '167: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;


-- 1 · Eliminar por completo ------------------------------------------------------------
select pg_temp.parchar('public.fn_campo_eliminar_documento(text, uuid, text)',
    $p$    v_est      uuid;
$p$,
    $p$    v_est      uuid;
    v_zona     uuid;   -- 167:decl · zona del registro de Inyección
$p$,
    '167:decl');

select pg_temp.parchar('public.fn_campo_eliminar_documento(text, uuid, text)',
    $p$              from public.iny_aplicaciones y where y.id = p_documento for update;
            v_found := found;$p$,
    $p$              from public.iny_aplicaciones y where y.id = p_documento for update;
            v_found := found;
            if v_found then   -- 167:localizar · la zona del registro (por zona: la suya; viejo: la de su estación)
                select coalesce(y.zona_id, public._iny_zona_estacion(y.estacion_id)) into v_zona
                  from public.iny_aplicaciones y where y.id = p_documento;
            end if;$p$,
    '167:localizar');

select pg_temp.parchar('public.fn_campo_eliminar_documento(text, uuid, text)',
    $p$        raise exception 'No tienes acceso a la estación de este registro.' using errcode = '42501';
    end if;$p$,
    $p$        raise exception 'No tienes acceso a la estación de este registro.' using errcode = '42501';
    end if;
    -- 167:acceso · Inyección por zona (sin estación): quien no es administrador debe tener la zona del registro
    if p_tipo = 'iny_aplicacion' and v_est is null and not public.fn_es_admin() and not public._iny_zona_visible(v_zona) then
        raise exception 'No tienes acceso a la zona de este registro.' using errcode = '42501';
    end if;$p$,
    '167:acceso');

select pg_temp.parchar('public.fn_campo_eliminar_documento(text, uuid, text)',
    $p$(v_aud, v_modulo, p_tipo, p_documento, v_est, (select nombre from public.estaciones_riego where id = v_est), null, v_cuando,$p$,
    $p$(v_aud, v_modulo, p_tipo, p_documento, v_est,
         coalesce((select nombre from public.estaciones_riego where id = v_est),
                  (select zz.nombre from public.zonas zz where zz.id = v_zona)) /* 167:audit-est */, null, v_cuando,$p$,
    '167:audit-est');

select pg_temp.parchar('public.fn_campo_eliminar_documento(text, uuid, text)',
    $p$update public.fert_eliminaciones set conteos = v_cont, operaciones_ids = v_borradas where id = v_aud;$p$,
    $p$update public.fert_eliminaciones set conteos = v_cont, operaciones_ids = v_borradas, zona_id = v_zona /* 167:audit-zona */ where id = v_aud;$p$,
    '167:audit-zona');

select pg_temp.parchar('public.fn_campo_eliminar_listar(text, uuid, text, date, date, integer)',
    $p$a.id as documento_id, a.estacion_id, e.nombre as estacion,$p$,
    $p$a.id as documento_id, a.estacion_id, coalesce(e.nombre, zz.nombre) as estacion, /* 167:listar-est */$p$,
    '167:listar-est');
select pg_temp.parchar('public.fn_campo_eliminar_listar(text, uuid, text, date, date, integer)',
    $p$            from public.iny_aplicaciones a
            join public.estaciones_riego e on e.id = a.estacion_id
            left join public.perfiles p on p.id = a.registrado_por
            left join public.fert_operaciones o on o.id = a.id
            where v_iny and a.estacion_id = any(v_est)$p$,
    $p$            from public.iny_aplicaciones a
            left join public.estaciones_riego e on e.id = a.estacion_id
            left join public.zonas zz on zz.id = a.zona_id
            left join public.perfiles p on p.id = a.registrado_por
            left join public.fert_operaciones o on o.id = a.id
            where v_iny and (a.estacion_id = any(v_est)
                  or (a.estacion_id is null   -- 167:listar-zona · registro por zona
                      and ((p_estacion is null and public._iny_zona_visible(a.zona_id))
                           or exists (select 1 from public.iny_aplicaciones_detalle dz
                                       where dz.aplicacion_id = a.id and dz.estacion_id = any(v_est)))
                      and not exists (select 1 from public.iny_aplicaciones_detalle dz
                                        join public.estaciones_riego ez on ez.id = dz.estacion_id
                                       where dz.aplicacion_id = a.id and ez.prueba_de is not null
                                         and not public.fn_fert_puede(ez.id, 'ver'))))$p$,
    '167:listar-zona');

select pg_temp.parchar('public.fn_campo_eliminaciones_listar(integer)',
    $p$public.fn_fert_puede(e.estacion_id, 'ver'))$p$,
    $p$(public.fn_fert_puede(e.estacion_id, 'ver')
                        or (e.estacion_id is null and e.zona_id is not null and public._iny_zona_visible(e.zona_id))) /* 167:zona-aud */)$p$,
    '167:zona-aud');
select pg_temp.parchar('public.fn_campo_eliminacion_copia(uuid)',
    $p$public.fn_fert_puede(e.estacion_id, 'ver'))$p$,
    $p$(public.fn_fert_puede(e.estacion_id, 'ver')
                        or (e.estacion_id is null and e.zona_id is not null and public._iny_zona_visible(e.zona_id))) /* 167:zona-aud */)$p$,
    '167:zona-aud');


-- 2 · Modo de pruebas: purga (redefinida completa; trae la 145) ------------------------------
/** Borra lo de Inyección y Motores de las estaciones de prueba dadas (la 98 borra después bodega, custodia y estaciones). */
create or replace function public._campo_pruebas_borrar(p_est uuid[])
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_eq  uuid[] := array(select m.equipo_id from public.mot_motores m where m.prueba_de = any(p_est));
    v_tq  uuid[];
    v_iny uuid[];
    v_ops uuid[];
begin
    if coalesce(cardinality(p_est), 0) = 0 then
        return;
    end if;
    v_tq := array(select t.id from public.mot_tanques t where t.estacion_id = any(p_est) or t.motor_equipo_id = any(v_eq));
    -- 167:zona · Inyección de prueba: la de una estación de prueba, o por zona con algún producto que salió de una
    v_iny := array(
        select a.id from public.iny_aplicaciones a where a.estacion_id = any(p_est)
        union
        select d.aplicacion_id from public.iny_aplicaciones_detalle d where d.estacion_id = any(p_est));
    v_ops := array(
        select r.id from public.mot_registros r where r.estacion_id = any(p_est) or r.equipo_id = any(v_eq)
        union select r.id from public.mot_recepciones r where r.estacion_id = any(p_est)
        union select r.id from public.mot_mantenimientos r where r.estacion_id = any(p_est) or r.equipo_id = any(v_eq)
        union select r.id from public.mot_asignaciones r
               where r.equipo_id = any(v_eq) or r.estacion_origen = any(p_est) or r.estacion_destino = any(p_est)
        union select x from unnest(v_iny) x
        -- 167:zona · sus anulaciones (la operación de anular un registro por zona no tiene estación)
        union select o.id from public.fert_operaciones o
               where cardinality(v_iny) > 0 and o.tipo <> 'archivo_turno'
                 and o.datos->>'documento_id' = any(array(select x::text from unnest(v_iny) x)));

    -- 167:zona · registro mezclado: lo que salió de una estación REAL vuelve a su saldo y sale del libro
    if cardinality(v_iny) > 0 then
        perform set_config('fert.libro_permitir', 'on', true);
        update public.fert_saldos s
           set disponible = s.disponible - d.suma, updated_at = now()
          from (select m.estacion_id, m.material_id, sum(m.cantidad) as suma
                  from public.fert_movimientos m
                 where m.documento_id = any(v_iny) and not (m.estacion_id = any(p_est))
                 group by 1, 2) d
         where s.estacion_id = d.estacion_id and s.material_id = d.material_id;
        delete from public.fert_movimientos m
         where m.documento_id = any(v_iny) and not (m.estacion_id = any(p_est));
        perform set_config('fert.libro_permitir', 'off', true);
    end if;

    perform set_config('mot.libro_permitir', 'on', true);   -- el libro de tanques es inalterable; solo aquí se permite
    delete from public.mot_movimientos where tanque_id = any(v_tq);
    delete from public.mot_saldos where tanque_id = any(v_tq);
    delete from public.mot_registros where estacion_id = any(p_est) or equipo_id = any(v_eq);
    delete from public.mot_recepciones where estacion_id = any(p_est);
    delete from public.mot_mantenimientos where estacion_id = any(p_est) or equipo_id = any(v_eq);
    delete from public.mot_asignaciones
     where equipo_id = any(v_eq) or estacion_origen = any(p_est) or estacion_destino = any(p_est);
    delete from public.iny_aplicaciones_detalle where aplicacion_id = any(v_iny);
    delete from public.iny_aplicaciones where id = any(v_iny);
    delete from public.mot_tanques where id = any(v_tq);
    delete from public.mot_motores where equipo_id = any(v_eq) and prueba_de = any(p_est);
    delete from public.fert_movimientos where operacion_id = any(v_ops) and estacion_id = any(p_est);
    delete from public.fert_operaciones o
     where o.id = any(v_ops) and (o.estacion_id is null or o.estacion_id = any(p_est))
       and not exists (select 1 from public.fert_movimientos m where m.operacion_id = o.id);
    delete from public.equipos where id = any(v_eq) and codigo like 'PRUEBA-M-%';
    perform set_config('mot.libro_permitir', 'off', true);
exception when others then
    perform set_config('fert.libro_permitir', 'off', true);
    perform set_config('mot.libro_permitir', 'off', true);
    raise;
end;
$$;
revoke execute on function public._campo_pruebas_borrar(uuid[]) from public, anon, authenticated;


-- 3 · Teléfono: lo de prueba no se ve por la zona ---------------------------------------
select pg_temp.parchar('public.fn_iny_estado_campo(date)',
    $p$/* 166:zona-apl */$p$,
    $p$/* 166:zona-apl */
               and not exists (select 1 from public.estaciones_riego ep   -- 167:prueba-apl
                                where ep.prueba_de is not null
                                  and (ep.id = a.estacion_id
                                       or ep.id in (select dp.estacion_id from public.iny_aplicaciones_detalle dp where dp.aplicacion_id = a.id))
                                  and not public.fn_fert_puede(ep.id, 'ver'))$p$,
    '167:prueba-apl');

notify pgrst, 'reload schema';

-- 167 (corrección 2026-11-30): los nombres de zona ya empiezan con «Zona»; una base donde la 167 corrió con el prefijo
-- «'Zona ' ||» lo pierde aquí (idempotente: solo actúa si el texto viejo sigue en la función).
do $$
declare
    f text;
    v text;
begin
    foreach f in array array['public.fn_campo_eliminar_documento(text, uuid, text)',
                             'public.fn_campo_eliminar_listar(text, uuid, text, date, date, integer)'] loop
        v := pg_get_functiondef(f::regprocedure);
        if position($q$'Zona ' || zz.nombre$q$ in v) > 0 then
            execute replace(v, $q$'Zona ' || zz.nombre$q$, 'zz.nombre');
        end if;
    end loop;
end $$;
