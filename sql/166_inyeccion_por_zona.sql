-- =====================================================================
-- 166 · INYECCIÓN POR ZONA (pedido del usuario 2026-11-29: «Inyección es mi módulo más importante»)
-- =====================================================================
-- Antes el registro iba atado a UNA estación (custodia y bodega de esa estación). Ahora:
--   * Lo principal es la ZONA: lotes, plan e historial se eligen por zona. El registro guarda `zona_id` (la del lote).
--   * La estación es POR PRODUCTO y solo cuando salió de una bodega: cada línea trae `de_bodega` (sql/163) y, si es «Sí»,
--     `estacion_id` = la estación (de la zona del lote) de la que salió; se descuenta de ESA bodega. «No, llegó directo»
--     no descuenta ni pide estación.
--   * Envío por zona = `datos.estacion_id` vacío (`datos.zona_id` = la zona elegida). Se exige el permiso «Registrar» de
--     Inyección y que el lote sea de una zona de la persona (141). No se exige custodia (decisión: digitadores de campo que no
--     son estacioneros también registran); queda en el libro quién movió el producto y de qué estación.
--   * COMPATIBLE: los envíos viejos de la cola (con `datos.estacion_id`) siguen igual que antes (custodia de esa estación y
--     cada línea sale de ella si no trae su propia estación). El registro HISTÓRICO sigue pidiendo la estación del permiso.
--
-- Cambios:
--   iny_aplicaciones.estacion_id pasa a NULL permitido; columna nueva iny_aplicaciones.zona_id.
--   iny_aplicaciones_detalle.estacion_id: estación de cuya bodega salió ESE producto (null = no descontó o registro viejo).
--   _iny_op_aplicacion_lote: redefinida completa (trae los parches 132/139/140/141/163 con sus marcas).
--   _iny_op_anulacion_aplicacion_lote: redefinida (registro por zona: permiso por zona; los movimientos vuelven a SU estación).
--   _iny_fila: zona_id y estacion_id por línea SOLO cuando existen (las filas ya bajadas conservan su huella).
--   fn_iny_estado_campo: aplicaciones visibles por zona, `zona_id` y `estacion_id` por línea, y `estaciones` (las de las zonas
--     de la persona con su saldo) para elegir de qué bodega salió.
--   fn_iny_exportar: la zona sale del registro cuando no hay estación. _iny_filas: un registro con un producto de una estación
--     de prueba no baja a AGL.
--
-- Correr DESPUÉS de la 163. Idempotente. UPDATE/DELETE con WHERE.
-- Si se vuelve a correr la 129, 132, 139, 140, 141, 143 o 163 (redefinen o parchan estas funciones) → CORRER LA 166 OTRA VEZ.
-- Si se vuelve a correr la 141, 142 o 146 (parchan fn_iny_estado_campo) → correr la 166 otra vez.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

do $$
begin
    if to_regprocedure('public._iny_linea_de_bodega(jsonb,jsonb,uuid)') is null
       or to_regprocedure('public._iny_plan_ids_visibles()') is null
       or to_regprocedure('public._campo_autorizar_historico(text,uuid,date,timestamptz)') is null then
        raise exception '166: falta correr antes la 140, 141, 146 y 163.';
    end if;
end $$;


-- ---------------------------------------------------------------- columnas
alter table public.iny_aplicaciones alter column estacion_id drop not null;
alter table public.iny_aplicaciones add column if not exists zona_id uuid references public.zonas(id);
alter table public.iny_aplicaciones_detalle add column if not exists estacion_id uuid references public.estaciones_riego(id);
create index if not exists iny_aplicaciones_zona_idx on public.iny_aplicaciones (zona_id, fecha);

comment on column public.iny_aplicaciones.estacion_id is
    '166: estación del registro SOLO en envíos viejos o históricos. Registro por zona = null (la estación va en cada producto).';
comment on column public.iny_aplicaciones.zona_id is
    '166: zona del lote (lo principal del registro). null = registro anterior a la 166.';
comment on column public.iny_aplicaciones_detalle.estacion_id is
    '166: estación de cuya bodega salió este producto (descontó). null = llegó directo al lote, histórico o registro anterior a la 166.';


-- ---------------------------------------------------------------- ayudas
/** La estación de la que salió un producto (la de su línea; si no trae, la del registro). */
create or replace function public._iny_linea_estacion(p_lineas jsonb, p_material uuid, p_defecto uuid)
returns uuid
language sql stable set search_path = public, pg_temp as $$
    select coalesce((select public._fert_uuid(x.value->>'estacion_id')
                       from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) x
                      where public._fert_uuid(x.value->>'material_id') = p_material
                        and public._fert_uuid(x.value->>'estacion_id') is not null
                      limit 1), p_defecto)
$$;
revoke execute on function public._iny_linea_estacion(jsonb, uuid, uuid) from public, anon, authenticated;

/** Zona de una estación (la de prueba usa la de su estación real). */
create or replace function public._iny_zona_estacion(p_est uuid)
returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
    select coalesce((select r.zona_id from public.estaciones_riego r where r.id = e.prueba_de), e.zona_id)
      from public.estaciones_riego e where e.id = p_est
$$;
revoke execute on function public._iny_zona_estacion(uuid) from public, anon, authenticated;

/**
 * Estaciones (bodegas) para elegir «¿de qué estación salió?»: las de las zonas de la persona (o las que puede ver), con su
 * saldo distinto de cero. Las de prueba solo para quien está en modo de pruebas y las ve.
 */
create or replace function public._iny_estaciones_campo()
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
    with yo as (select (select auth.uid()) as id, (select not public.fn_tiene_zonas()) as todas),
    mz as (select pz.zona_id from public.perfiles_zonas pz, yo where pz.perfil_id = yo.id),
    est as (
        select e.id, e.nombre, coalesce(r.zona_id, e.zona_id) as zona_id, (e.prueba_de is not null) as prueba
          from public.estaciones_riego e
          left join public.estaciones_riego r on r.id = e.prueba_de
         where coalesce(e.activo, true)
           and (case when e.prueba_de is null
                     then (select todas from yo) or e.zona_id in (select zona_id from mz) or public.fn_fert_puede(e.id, 'ver')
                     else public.fn_fert_puede(e.id, 'ver') end)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
               'id', est.id, 'nombre', est.nombre, 'zona_id', est.zona_id, 'zona', z.nombre, 'prueba', est.prueba,
               'saldos', coalesce((select jsonb_object_agg(s.material_id, s.disponible)
                                     from public.fert_saldos s where s.estacion_id = est.id and s.disponible <> 0), '{}'::jsonb))
               order by z.nombre, est.nombre), '[]'::jsonb)
      from est left join public.zonas z on z.id = est.zona_id
$$;
revoke execute on function public._iny_estaciones_campo() from public, anon, authenticated;


-- ---------------------------------------------------------------- registrar (redefinida completa)
-- Trae los parches anteriores (marcas 132:lote, 139:de_bodega, 140:historica, 140:autorizar, 140:sin-bodega,
-- 141:obj-registro, 141:obj-linea, 141:zona, _iny_resolver_objetivos(public._iny_objetivos_registro(d)) y 166:zona).
create or replace function public._iny_op_aplicacion_lote(p_id uuid, d jsonb, p_creado timestamptz, p_inmediato boolean, p_en_nombre uuid)
returns text[]
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_estacion uuid := public._fert_uuid(d->>'estacion_id');   -- 166: solo envíos viejos o histórico
    v_zona     uuid := public._fert_uuid(d->>'zona_id');       -- 166:zona · la zona elegida en el teléfono
    v_zona_lote uuid;
    v_fecha    timestamptz := coalesce(nullif(btrim(coalesce(d->>'fecha_hora', '')), '')::timestamptz, p_creado);
    v_dia      date;
    v_lote     text := nullif(btrim(coalesce(d->>'lote', '')), '');
    v_temp     text := nullif(btrim(coalesce(d->>'temporada', '')), '');
    v_ciclo    text := nullif(btrim(coalesce(d->>'ciclo', '')), '');
    v_turno    text := nullif(btrim(coalesce(d->>'turno_agl_id', '')), '');
    v_clave    text := nullif(btrim(coalesce(d->>'categoria_clave', '')), '');
    v_cat      public.iny_categorias%rowtype;
    v_area     numeric;
    v_area_lote numeric;
    v_obj      text[];
    v_obj_ids  uuid[];
    v_lt       uuid;
    v_canon    text;
    v_hist     boolean := lower(btrim(coalesce(d->>'historica', ''))) in ('true', 't', '1');   -- 140:historica
    v_lineas   jsonb;
    v_obs      text[];
    v_plan     public.iny_plan%rowtype;
    v_t        text;
    v_c        text;
    v_bodega   boolean;
    v_est_l    uuid;
    v_zona_e   uuid;
    l          record;
begin
    if v_estacion is not null and not exists (select 1 from public.estaciones_riego where id = v_estacion) then
        raise exception 'La estación no existe. Actualiza la aplicación.';
    end if;
    if v_hist and v_estacion is null then
        raise exception 'El registro histórico necesita la estación del permiso. Actualiza la aplicación.';
    end if;
    if v_lote is null then
        raise exception 'Indica el lote.';
    end if;
    begin
        v_area := nullif(replace(btrim(coalesce(d->>'area_mz', '')), ',', '.'), '')::numeric;
    exception when others then
        v_area := null;
    end;
    if v_area is null or v_area <= 0 then
        raise exception 'Indica el área cubierta.';
    end if;

    if jsonb_typeof(public._iny_objetivos_registro(d)) is distinct from 'array' then   -- 141:obj-registro
        raise exception 'Elige al menos un objetivo.';
    end if;
    select r.ids, r.nombres into v_obj_ids, v_obj from public._iny_resolver_objetivos(public._iny_objetivos_registro(d), (select auth.uid())) r;
    if cardinality(coalesce(v_obj_ids, '{}')) = 0 then
        raise exception 'Elige al menos un objetivo.';
    end if;

    -- Las líneas con cantidad 0 o vacía se ignoran (igual que en el teléfono)
    if d->'lineas' is null or jsonb_typeof(d->'lineas') <> 'array' then
        raise exception 'Indica al menos un producto.';
    end if;
    select coalesce(jsonb_agg(x.value), '[]'::jsonb) into v_lineas
      from jsonb_array_elements(d->'lineas') x
     where not (coalesce(nullif(btrim(x.value->>'cantidad'), ''), '0') ~ '^0*([.,]0*)?$');
    if jsonb_array_length(v_lineas) = 0 then
        raise exception 'Indica al menos un producto.';
    end if;

    if v_hist then
        -- 140:autorizar · registro histórico: permiso temporal, sin custodia, día pasado
        v_obs := public._campo_autorizar_historico('inyeccion', v_estacion, (v_fecha at time zone 'America/Tegucigalpa')::date, p_creado);
    elsif v_estacion is not null then
        v_obs := public._iny_autorizar(v_estacion, 'registrar', p_creado, p_inmediato, p_en_nombre);   -- envío viejo (por estación)
    else
        perform public._iny_exigir_permiso('registrar');   -- 166:zona · por zona: el permiso de Inyección y la zona del lote
        v_obs := '{}';
    end if;
    v_dia := (v_fecha at time zone 'America/Tegucigalpa')::date;

    -- 132:lote · el lote tiene que ser del catálogo (nomenclatura normalizada) y de la temporada
    select lc.nomenclatura into v_canon from public.lotes lc
     where public._iny_norm_lote(lc.nomenclatura) = public._iny_norm_lote(v_lote)
     order by lc.nomenclatura limit 1;
    if v_canon is null then
        raise exception 'El lote «%» no existe en el catálogo de lotes. Elígelo de la lista.', v_lote;
    end if;
    select lt.id, lt.zona_id into v_lt, v_zona_lote
      from public.lotes_temporada lt
      join public.lotes lc on lc.id = lt.lote_id
      join public.temporadas t on t.id = lt.temporada_id
     where lc.nomenclatura = v_canon
       and case when v_temp is null then t.activa else public._fert_llave(t.nombre) = public._fert_llave(v_temp) end
     order by lt.activo desc, t.activa desc, t.fecha_inicio desc
     limit 1;
    if v_lt is null then
        raise exception 'El lote «%» no está asignado a la temporada «%».', v_canon,
            coalesce(v_temp, (select t.nombre from public.temporadas t where t.activa limit 1), 'vigente');
    end if;
    v_lote := v_canon;
    -- 141:zona · el lote tiene que ser de una zona asignada a la persona (admin / «Todas las zonas» = cualquiera)
    if not public._iny_zona_visible(v_zona_lote) then
        raise exception 'El lote «%» es de otra zona y no está asignado a tu usuario. Elige un lote de tu zona.', v_canon;
    end if;
    if v_zona is not null and v_zona_lote is not null and v_zona_lote <> v_zona then
        raise exception 'El lote «%» no es de la zona elegida. Elige un lote de esa zona.', v_canon;
    end if;

    -- Categoría: una desactivada (o ausente) se acepta si llega de la cola sin señal; queda anotada
    if v_clave is not null then
        select * into v_cat from public.iny_categorias where clave = v_clave;
        if not found then
            v_clave := null;
            v_obs := public._fert_obs(v_obs, array['CATEGORIA_INACTIVA']);
        elsif not v_cat.activo then
            v_obs := public._fert_obs(v_obs, array['CATEGORIA_INACTIVA']);
        end if;
    end if;

    -- Área contra el área del lote: en línea se rechaza; si llegó tarde (sin señal) se acepta con observación
    v_area_lote := public._iny_area_lote(v_lote, v_temp, v_ciclo);
    if v_area_lote > 0 and v_area > v_area_lote * 1.0001 then
        if p_inmediato then
            raise exception 'El área cubierta (% mz) es mayor que el área del lote (% mz).', round(v_area, 4), round(v_area_lote, 4);
        end if;
        v_obs := public._fert_obs(v_obs, array['AREA_MAYOR_AL_LOTE']);
    end if;

    insert into public.iny_aplicaciones
        (id, estacion_id, zona_id, lote, lote_temporada_id, temporada, ciclo, turno_agl_id, categoria_clave, fecha, fecha_hora,
         area_mz, objetivos, comentario, registrado_por, objetivo_ids)
    values
        (p_id, v_estacion, coalesce(v_zona_lote, v_zona), v_lote, v_lt, v_temp, v_ciclo, v_turno, v_clave, v_dia, v_fecha,
         v_area, v_obj, nullif(btrim(coalesce(d->>'comentario', '')), ''), (select auth.uid()), v_obj_ids);

    for l in select * from public._fert_lineas(v_lineas) loop
        -- línea del plan más cercana a la fecha de la aplicación (varias cohortes del mismo lote: la más próxima)
        select p.* into v_plan
          from public.iny_plan p
         where lower(btrim(p.lote)) = lower(v_lote)
           and p.material_id = l.material_id
           and (v_temp is null or public._fert_llave(p.temporada) = public._fert_llave(v_temp))
           and (v_clave is null or p.categoria_clave = v_clave)
           and (v_turno is null or p.turno_agl_id = v_turno)
           and (v_ciclo is null or p.ciclo is null or p.ciclo = v_ciclo)
         order by abs(p.fecha_plan - v_dia), p.fecha_plan
         limit 1;
        if found then
            v_t := coalesce(v_t, v_plan.turno_agl_id);
            v_c := coalesce(v_c, v_plan.ciclo);
            insert into public.iny_aplicaciones_detalle (aplicacion_id, material_id, cantidad, dosis_mz, en_plan, plan_id, ddt_plan)
            values (p_id, l.material_id, l.cantidad, round(l.cantidad / v_area, 4), true, v_plan.id, v_plan.ddt);
        else
            v_obs := public._fert_obs(v_obs, array['SIN_PLAN']);
            insert into public.iny_aplicaciones_detalle (aplicacion_id, material_id, cantidad, dosis_mz, en_plan, plan_id, ddt_plan)
            values (p_id, l.material_id, l.cantidad, round(l.cantidad / v_area, 4), false, null, null);
        end if;
        -- 141:obj-linea · el objetivo es de CADA producto (si la línea no lo trae, hereda el del registro)
        update public.iny_aplicaciones_detalle dd
           set objetivo_ids = r.ids, objetivos = r.nombres
          from public._iny_linea_objetivos(d, v_lineas, l.material_id, (select auth.uid())) r
         where dd.aplicacion_id = p_id and dd.material_id = l.material_id;
        -- 139:de_bodega · 163: solo «No, llegó directo» (false explícito) evita el descuento; el histórico nunca descuenta
        v_bodega := public._iny_linea_de_bodega(d, v_lineas, l.material_id) and not v_hist;   -- 140:sin-bodega
        v_est_l := null;
        if v_bodega then
            -- 166:estacion-linea · la bodega de la que salió ESTE producto (si no trae, la del registro viejo)
            v_est_l := public._iny_linea_estacion(v_lineas, l.material_id, v_estacion);
            if v_est_l is null then
                raise exception 'Elige de qué estación salió «%» (o marca «No, llegó directo»).',
                    (select coalesce(m.descripcion, m.codigo) from public.materiales m where m.id = l.material_id);
            end if;
            if v_est_l is distinct from v_estacion then
                if not exists (select 1 from public.estaciones_riego where id = v_est_l) then
                    raise exception 'La estación de «%» no existe. Actualiza la aplicación.',
                        (select coalesce(m.descripcion, m.codigo) from public.materiales m where m.id = l.material_id);
                end if;
                v_zona_e := public._iny_zona_estacion(v_est_l);
                if coalesce(v_zona_lote, v_zona) is not null and v_zona_e is distinct from coalesce(v_zona_lote, v_zona) then
                    raise exception 'La estación «%» no es de la zona del lote. Elige una estación de esa zona.',
                        (select e.nombre from public.estaciones_riego e where e.id = v_est_l);
                end if;
                if not (public.fn_fert_puede(v_est_l, 'ver') or (not public._fert_es_prueba(v_est_l) and public._iny_zona_visible(v_zona_e))) then
                    raise exception 'No tienes acceso a la estación «%».',
                        (select e.nombre from public.estaciones_riego e where e.id = v_est_l) using errcode = '42501';
                end if;
            end if;
        end if;
        update public.iny_aplicaciones_detalle
           set de_bodega = v_bodega, estacion_id = v_est_l
         where aplicacion_id = p_id and material_id = l.material_id;
        if v_bodega then
            v_obs := public._fert_obs(v_obs, public._fert_mover(p_id, v_est_l, l.material_id, 'APLICACION_LOTE',
                         -l.cantidad, v_fecha, null, 'aplicacion_lote', p_id, p_inmediato));
        end if;
    end loop;

    -- Con plan, la aplicación hereda turno y ciclo del plan que cubrió (lo que el teléfono no mandó)
    update public.iny_aplicaciones
       set turno_agl_id = coalesce(turno_agl_id, v_t), ciclo = coalesce(ciclo, v_c)
     where id = p_id;
    return v_obs;
end;
$$;
revoke execute on function public._iny_op_aplicacion_lote(uuid, jsonb, timestamptz, boolean, uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------- anular (redefinida)
create or replace function public._iny_op_anulacion_aplicacion_lote(p_id uuid, d jsonb, p_creado timestamptz, p_inmediato boolean)
returns text[]
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_doc      uuid := public._fert_uuid(d->>'documento_id');
    v_motivo   text := nullif(btrim(d->>'motivo'), '');
    v_existe   boolean;
    v_estacion uuid;
    v_zona     uuid;
    v_autor    uuid;
    v_anulado  timestamptz;
    v_registro timestamptz;
    v_custodia public.fert_custodia%rowtype;
    v_obs      text[] := '{}';
    m          record;
begin
    if v_motivo is null then
        raise exception 'Indica el motivo de la anulación.';
    end if;
    select true, x.estacion_id, coalesce(x.zona_id, public._iny_zona_estacion(x.estacion_id)), x.registrado_por, x.anulado_at
      into v_existe, v_estacion, v_zona, v_autor, v_anulado
      from public.iny_aplicaciones x where x.id = v_doc for update;
    if not coalesce(v_existe, false) then
        raise exception 'El registro a anular no existe.';
    end if;
    if v_anulado is not null then
        raise exception 'Ese registro ya estaba anulado.';
    end if;

    select coalesce(o.creado_en, o.recibido_en) into v_registro from public.fert_operaciones o where o.id = v_doc;

    if v_estacion is not null then
        -- registro viejo (por estación): la misma regla de antes
        if not (public.fn_es_admin()
                or (public.fn_tiene_permiso('inyeccion', 'anular') and public.fn_fert_puede(v_estacion, 'anular'))) then
            select * into v_custodia from public.fert_custodia where estacion_id = v_estacion;
            if not (v_autor = (select auth.uid())
                    and v_custodia.custodio_id = (select auth.uid())
                    and v_custodia.estado = 'ACTIVA'
                    and v_custodia.desde <= coalesce(v_registro, now())) then
                raise exception 'Solo puedes anular tus registros de tu jornada actual. Para otros, pide a quien tenga «Anular».'
                    using errcode = '42501';
            end if;
        end if;
    else
        -- 166:zona · registro por zona: «Anular» de Inyección en esa zona, o el autor el mismo día que lo registró
        if not (public.fn_es_admin()
                or (public.fn_tiene_permiso('inyeccion', 'anular') and public._iny_zona_visible(v_zona))
                or (v_autor = (select auth.uid())
                    and (coalesce(v_registro, now()) at time zone 'America/Tegucigalpa')::date
                        = (now() at time zone 'America/Tegucigalpa')::date)) then
            raise exception 'Solo puedes anular tus registros de hoy. Para otros, pide a quien tenga «Anular».'
                using errcode = '42501';
        end if;
    end if;

    -- cada producto vuelve a la bodega de la que salió
    for m in select * from public.fert_movimientos mv
             where mv.documento_id = v_doc and mv.anula_id is null and mv.tipo <> 'ANULACION'
             order by mv.cursor loop
        v_obs := public._fert_obs(v_obs, public._fert_mover(p_id, m.estacion_id, m.material_id, 'ANULACION',
                     -m.cantidad, p_creado, m.turno_ciclo_id, 'aplicacion_lote', v_doc, p_inmediato, m.id));
    end loop;

    update public.iny_aplicaciones
       set anulado_at = now(), anulado_por = (select auth.uid()), motivo_anulacion = v_motivo
     where id = v_doc;
    return v_obs;
end;
$$;
revoke execute on function public._iny_op_anulacion_aplicacion_lote(uuid, jsonb, timestamptz, boolean) from public, anon, authenticated;


-- ---------------------------------------------------------------- bajada a AGL (huellas de lo viejo intactas)
create or replace function public._iny_fila(a public.iny_aplicaciones)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
    select ((((to_jsonb(a) - 'bajado_a_agl_en') - 'huella') - 'objetivo_ids') - 'zona_id')
           || case when a.objetivo_ids is null then '{}'::jsonb else jsonb_build_object('objetivo_ids', to_jsonb(a.objetivo_ids)) end
           || case when a.zona_id is null then '{}'::jsonb else jsonb_build_object('zona_id', a.zona_id) end   -- 166:zona
           || jsonb_build_object('detalle', coalesce((
                select jsonb_agg(jsonb_build_object(
                           'material_id', d.material_id, 'material', m.codigo, 'cantidad', d.cantidad, 'dosis_mz', d.dosis_mz,
                           'en_plan', d.en_plan, 'plan_id', d.plan_id, 'ddt_plan', d.ddt_plan)
                       || case when d.objetivo_ids is null then '{}'::jsonb
                               else jsonb_build_object('objetivo_ids', to_jsonb(d.objetivo_ids), 'objetivos', to_jsonb(d.objetivos)) end
                       || case when d.estacion_id is null then '{}'::jsonb
                               else jsonb_build_object('estacion_id', d.estacion_id, 'estacion', e.nombre) end
                       order by d.material_id)
                  from public.iny_aplicaciones_detalle d
                  join public.materiales m on m.id = d.material_id
                  left join public.estaciones_riego e on e.id = d.estacion_id
                 where d.aplicacion_id = a.id), '[]'::jsonb))
$$;
revoke execute on function public._iny_fila(public.iny_aplicaciones) from public, anon, authenticated;

-- un registro por zona con un producto de una estación de prueba es de prueba: no baja a AGL
create or replace function public._iny_filas()
returns table (cursor text, id uuid, estacion_id uuid, fecha date, fila jsonb, texto text, huella text, huella_guardada text, bajado_a_agl_en timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
    select 'a|' || a.id::text, a.id, a.estacion_id, a.fecha, f.j, f.j::text, public._iny_huella(f.j), a.huella, a.bajado_a_agl_en
      from public.iny_aplicaciones a
     cross join lateral (select public._iny_fila(a) as j) f
     where not public._fert_es_prueba(a.estacion_id)
       and not exists (select 1 from public.iny_aplicaciones_detalle dp
                         join public.estaciones_riego ep on ep.id = dp.estacion_id
                        where dp.aplicacion_id = a.id and ep.prueba_de is not null)   -- 166:prueba
$$;
revoke execute on function public._iny_filas() from public, anon, authenticated;


-- ---------------------------------------------------------------- parches (marca propia 166)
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
        raise exception '166: en % se esperaba 1 aparición de «%» y hay % (¿faltan la 141, 142 o 146?)', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '166: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- el teléfono: aplicaciones visibles por zona (además de las de sus estaciones), zona del registro y estación por producto
select pg_temp.parchar('public.fn_iny_estado_campo(date)',
    $p$             where public.fn_fert_puede(a.estacion_id, 'ver')
               and a.fecha >= v_hoy - 120$p$,
    $p$             where a.fecha >= v_hoy - 120
               and ((a.estacion_id is not null and public.fn_fert_puede(a.estacion_id, 'ver'))
                    or (select not public.fn_tiene_zonas())
                    or coalesce(a.zona_id, (select ez.zona_id from public.estaciones_riego ez where ez.id = a.estacion_id))
                       in (select pz.zona_id from public.perfiles_zonas pz where pz.perfil_id = (select auth.uid()))) /* 166:zona-apl */$p$,
    '166:zona-apl');
select pg_temp.parchar('public.fn_iny_estado_campo(date)',
    $p$'id', a.id, 'estacion_id', a.estacion_id, 'lote', a.lote,$p$,
    $p$'id', a.id, 'estacion_id', a.estacion_id, 'zona_id', a.zona_id, 'lote', a.lote,$p$,
    $p$'zona_id', a.zona_id$p$);
select pg_temp.parchar('public.fn_iny_estado_campo(date)',
    $p$'objetivo_ids', to_jsonb(d.objetivo_ids), 'objetivos', to_jsonb(d.objetivos)) order by d.material_id)$p$,
    $p$'objetivo_ids', to_jsonb(d.objetivo_ids), 'objetivos', to_jsonb(d.objetivos),
                                     'estacion_id', d.estacion_id) order by d.material_id)$p$,
    $p$'estacion_id', d.estacion_id) order by d.material_id)$p$);
select pg_temp.parchar('public.fn_iny_estado_campo(date)',
    $p$'lotes', public._iny_lotes_campo(),$p$,
    $p$'lotes', public._iny_lotes_campo(), 'estaciones', public._iny_estaciones_campo(), /* 166:estaciones */$p$,
    '166:estaciones');

-- AGL: la zona sale del registro cuando no hay estación (registro por zona)
select pg_temp.parchar('public.fn_iny_exportar(jsonb)',
    $p$      left join public.zonas z on z.id = e.zona_id;$p$,
    $p$      left join public.iny_aplicaciones ia on ia.id = l.id
      left join public.zonas z on z.id = coalesce(e.zona_id, ia.zona_id); /* 166:zona-agl */$p$,
    '166:zona-agl');

notify pgrst, 'reload schema';
