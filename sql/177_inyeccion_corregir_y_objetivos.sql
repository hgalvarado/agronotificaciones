-- 177 · INYECCIÓN · CORREGIR UN REGISTRO Y AGREGAR/CAMBIAR OBJETIVOS (pedido 2026-12-02)
-- «Yo como administrador debo poder modificar cualquier registro sin dejar huella; el objetivo es opcional y el jefe de
-- zona (o quien tenga permiso) lo agrega o modifica después.»
--   (a) Permisos de la pantalla `inyeccion`: «Corregir» (la acción `corregir` ya existe desde la 170) y «Objetivos»
--       (`editar_objetivo`, nueva). SIN concesiones automáticas: el administrador (fn_es_admin) siempre puede; los roles
--       las reciben a mano en Permisos.
--   (b) public.iny_correcciones: el rastro técnico de cada corrección. Si corrige el ADMINISTRADOR es `silenciosa` (el
--       teléfono no muestra insignia ni el original anulado); si corrige otra persona queda visible («Corregido»).
--   (c) fn_iny_corregir: anula el original (la misma lógica de «Anular») y guarda el corregido (la misma de registrar),
--       en UNA transacción e idempotente por el UUID del corregido. Las reglas de cada paso las pone la base como siempre.
--   (d) fn_iny_objetivos_asignar: agrega o cambia el objetivo de cada producto EN SU LUGAR (no mueve inventario). Solo si
--       el registro aún no bajó a AGL (si ya bajó: «Corregir»).
--   (e) fn_iny_estado_campo (parchada, marcas 177:*): trae los permisos nuevos, esconde los originales de correcciones
--       silenciosas y marca `corregida` en las visibles.
-- Si se vuelve a correr la 129, 132, 139, 141, 146, 166 o 167 (redefinen fn_iny_estado_campo) → volver a correr la 177.
-- Idempotente. Todo UPDATE/DELETE con WHERE.

do $$
begin
    if to_regprocedure('public._iny_op_aplicacion_lote(uuid,jsonb,timestamptz,boolean,uuid)') is null
       or to_regprocedure('public._fert_procesar(jsonb)') is null
       or to_regprocedure('public._iny_zona_visible(uuid)') is null then
        raise exception '177: faltan migraciones anteriores (129, 166, 170).';
    end if;
    if not exists (select 1 from pg_proc where proname = '_iny_op_aplicacion_lote'
                      and pg_get_functiondef(oid) like '%176:obj-opcional%') then
        raise exception '177: falta correr antes la 176.';
    end if;
end $$;


-- ---------------------------------------------------------------- (a) permisos
insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel) values
    ('editar_objetivo', 'Objetivos',
     'Inyección: agrega o cambia el objetivo de lo ya registrado (quien registra puede dejarlo vacío).', 135, true, 3)
on conflict (codigo) do update
set nombre = excluded.nombre, descripcion = excluded.descripcion, escribe = excluded.escribe, nivel = excluded.nivel;

update public.pantallas set acciones = acciones || 'corregir'::text
 where codigo = 'inyeccion' and not ('corregir' = any(acciones));
update public.pantallas set acciones = acciones || 'editar_objetivo'::text
 where codigo = 'inyeccion' and not ('editar_objetivo' = any(acciones));


-- ---------------------------------------------------------------- (b) rastro
create table if not exists public.iny_correcciones (
    id                  uuid primary key default gen_random_uuid(),
    documento_original  uuid not null unique,
    documento_nuevo     uuid not null unique,
    zona_id             uuid,
    motivo              text not null,
    silenciosa          boolean not null,
    antes               jsonb,
    despues             jsonb,
    corregido_por       uuid,
    creado_en           timestamptz not null default now()
);
alter table public.iny_correcciones enable row level security;   -- sin políticas: solo las funciones (security definer)
revoke all on public.iny_correcciones from public, anon, authenticated;


-- ---------------------------------------------------------------- (c) corregir
create or replace function public._iny_corr_foto(p_doc uuid)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
    select jsonb_build_object(
        'zona_id', a.zona_id, 'lote', a.lote, 'ciclo', a.ciclo, 'temporada', a.temporada, 'categoria_clave', a.categoria_clave,
        'fecha_hora', a.fecha_hora, 'area_mz', a.area_mz, 'comentario', a.comentario, 'objetivos', to_jsonb(a.objetivos),
        'lineas', coalesce((select jsonb_agg(jsonb_build_object('material_id', d.material_id, 'cantidad', d.cantidad,
                                 'de_bodega', d.de_bodega, 'estacion_id', d.estacion_id, 'objetivos', to_jsonb(d.objetivos))
                                 order by d.material_id)
                              from public.iny_aplicaciones_detalle d where d.aplicacion_id = a.id), '[]'::jsonb))
      from public.iny_aplicaciones a where a.id = p_doc
$$;
revoke execute on function public._iny_corr_foto(uuid) from public, anon, authenticated;

create or replace function public.fn_iny_corregir(p_documento uuid, p_datos jsonb, p_motivo text, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_yo       uuid := (select auth.uid());
    v_admin    boolean := public.fn_es_admin();
    v_motivo   text := nullif(btrim(coalesce(p_motivo, '')), '');
    v_prev     public.iny_correcciones%rowtype;
    v_orig     public.iny_aplicaciones%rowtype;
    v_zona     uuid;
    v_antes    jsonb;
    v_despues  jsonb;
    v_anul     uuid := gen_random_uuid();
    v_obs      text[] := '{}';
    v_id       uuid;
begin
    if v_yo is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;
    -- Reintento: ya se corrigió con este mismo id → se responde lo mismo
    select * into v_prev from public.iny_correcciones where documento_nuevo = p_id;
    if found then
        return jsonb_build_object('id', v_prev.id, 'documento_nuevo', v_prev.documento_nuevo, 'silenciosa', v_prev.silenciosa, 'ya_existia', true);
    end if;
    if exists (select 1 from public.fert_operaciones where id = p_id) then
        raise exception 'Ese identificador ya se usó en otro registro. Vuelve a abrir la corrección.';
    end if;
    if p_datos is null or jsonb_typeof(p_datos) <> 'object' then
        raise exception 'Faltan los datos corregidos.';
    end if;
    -- El administrador no necesita motivo (no deja huella); los demás sí
    if v_motivo is null then
        if v_admin then v_motivo := 'Corrección del administrador';
        else raise exception 'Escribe el motivo de la corrección.'; end if;
    end if;
    if char_length(v_motivo) > 500 then
        raise exception 'El motivo es muy largo (máximo 500 letras).';
    end if;

    select * into v_orig from public.iny_aplicaciones where id = p_documento for update;
    if not found then
        raise exception 'El registro a corregir no existe (puede que ya esté en AGL: corrígelo allá).';
    end if;
    if v_orig.anulado_at is not null then
        raise exception 'Ese registro está anulado: no se corrige.';
    end if;
    if exists (select 1 from public.iny_correcciones where documento_original = p_documento) then
        raise exception 'Ese registro ya fue corregido.';
    end if;
    v_zona := coalesce(v_orig.zona_id, public._iny_zona_estacion(v_orig.estacion_id));
    if not (v_admin or (public.fn_tiene_permiso('inyeccion', 'corregir') and public._iny_zona_visible(v_zona))) then
        raise exception 'Tu rol no tiene «Corregir» en Inyección para esta zona. Se configura en Permisos.' using errcode = '42501';
    end if;

    v_antes := public._iny_corr_foto(p_documento);

    -- 1 · anular el original (la misma lógica de «Anular»), fechado a la hora del original
    v_obs := public._fert_obs(v_obs, public._fert_procesar(jsonb_build_object(
        'id', v_anul, 'tipo', 'anulacion', 'creado_en', v_orig.fecha_hora, 'inmediato', false, 'dispositivo', 'corregir',
        'datos', jsonb_build_object('estacion_id', v_orig.estacion_id, 'zona_id', v_orig.zona_id,
                                    'documento_tipo', 'aplicacion_lote', 'documento_id', p_documento,
                                    'motivo', 'Corrección: ' || v_motivo))));

    -- 2 · registrar el corregido (la misma lógica de registro); la zona no cambia al corregir (un registro viejo por estación pasa a su zona)
    v_obs := public._fert_obs(v_obs, public._fert_procesar(jsonb_build_object(
        'id', p_id, 'tipo', 'aplicacion_lote', 'creado_en', now(), 'inmediato', false, 'dispositivo', 'corregir',
        'datos', (p_datos - '_ubicacion' - 'estacion_id') || jsonb_build_object('zona_id', v_zona))));

    v_despues := public._iny_corr_foto(p_id);
    if v_despues is null then
        raise exception 'No se pudo leer el registro corregido.';
    end if;
    v_obs := array(select o from unnest(v_obs) o where o <> 'SIN_UBICACION');

    insert into public.iny_correcciones (documento_original, documento_nuevo, zona_id, motivo, silenciosa, antes, despues, corregido_por)
    values (p_documento, p_id, v_zona, v_motivo, v_admin, v_antes, v_despues, v_yo)
    returning id into v_id;

    return jsonb_build_object('id', v_id, 'documento_nuevo', p_id, 'observaciones', to_jsonb(v_obs), 'silenciosa', v_admin, 'ya_existia', false);
end;
$$;
revoke execute on function public.fn_iny_corregir(uuid, jsonb, text, uuid) from public, anon;
grant execute on function public.fn_iny_corregir(uuid, jsonb, text, uuid) to authenticated;


-- ---------------------------------------------------------------- (d) objetivos en su lugar
-- p_lineas: [{ material_id, objetivos: [ {id?, nombre?, tipo?} | texto ] }]  (vacío = quitar el objetivo de ese producto)
create or replace function public.fn_iny_objetivos_asignar(p_aplicacion uuid, p_lineas jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_yo   uuid := (select auth.uid());
    v_a    public.iny_aplicaciones%rowtype;
    v_zona uuid;
    l      jsonb;
    v_mat  uuid;
    v_ids  uuid[];
    v_nom  text[];
    v_n    integer := 0;
begin
    if v_yo is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;
    if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' then
        raise exception 'Faltan los objetivos.';
    end if;
    select * into v_a from public.iny_aplicaciones where id = p_aplicacion for update;
    if not found then
        raise exception 'El registro no existe.';
    end if;
    if v_a.anulado_at is not null then
        raise exception 'Ese registro está anulado.';
    end if;
    v_zona := coalesce(v_a.zona_id, public._iny_zona_estacion(v_a.estacion_id));
    if not (public.fn_es_admin() or (public.fn_tiene_permiso('inyeccion', 'editar_objetivo') and public._iny_zona_visible(v_zona))) then
        raise exception 'Tu rol no tiene «Objetivos» en Inyección para esta zona. Se configura en Permisos.' using errcode = '42501';
    end if;
    if v_a.bajado_a_agl_en is not null then
        raise exception 'Ese registro ya bajó a AGL: usa «Corregir» o cámbialo allá.';
    end if;

    for l in select x.value from jsonb_array_elements(p_lineas) x loop
        v_mat := public._fert_uuid(l->>'material_id');
        if v_mat is null or not exists (select 1 from public.iny_aplicaciones_detalle d where d.aplicacion_id = p_aplicacion and d.material_id = v_mat) then
            continue;
        end if;
        v_ids := '{}'; v_nom := '{}';
        if jsonb_typeof(l->'objetivos') = 'array' and jsonb_array_length(l->'objetivos') > 0 then
            select r.ids, r.nombres into v_ids, v_nom from public._iny_resolver_objetivos(l->'objetivos', v_yo) r;
        end if;
        update public.iny_aplicaciones_detalle
           set objetivo_ids = v_ids, objetivos = v_nom
         where aplicacion_id = p_aplicacion and material_id = v_mat;
        v_n := v_n + 1;
    end loop;

    -- El objetivo del registro = la unión de los de sus productos
    update public.iny_aplicaciones a
       set objetivo_ids = coalesce((select array_agg(distinct u) from public.iny_aplicaciones_detalle d, unnest(coalesce(d.objetivo_ids, '{}')) u where d.aplicacion_id = a.id), '{}'),
           objetivos    = coalesce((select array_agg(distinct o.nombre) from public.iny_aplicaciones_detalle d, unnest(coalesce(d.objetivo_ids, '{}')) u
                                      join public.iny_objetivos o on o.id = u where d.aplicacion_id = a.id), '{}')
     where a.id = p_aplicacion;
    return jsonb_build_object('productos', v_n);
end;
$$;
revoke execute on function public.fn_iny_objetivos_asignar(uuid, jsonb) from public, anon;
grant execute on function public.fn_iny_objetivos_asignar(uuid, jsonb) to authenticated;


-- ---------------------------------------------------------------- (e) estado del teléfono (parches)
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
        raise exception '177: en % se esperaba 1 aparición de «%» y hay % (¿faltan la 141, 166 o 167?)', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '177: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

select pg_temp.parchar('public.fn_iny_estado_campo(date)',
    $p$'anular', public.fn_es_admin() or public.fn_tiene_permiso('inyeccion', 'anular')),$p$,
    $p$'anular', public.fn_es_admin() or public.fn_tiene_permiso('inyeccion', 'anular'),
            'corregir', public.fn_es_admin() or public.fn_tiene_permiso('inyeccion', 'corregir'),   /* 177:permisos */
            'editar_objetivo', public.fn_es_admin() or public.fn_tiene_permiso('inyeccion', 'editar_objetivo')),$p$,
    '177:permisos');
select pg_temp.parchar('public.fn_iny_estado_campo(date)',
    $p$'corregir', public.fn_es_admin() or public.fn_tiene_permiso('inyeccion', 'corregir'),$p$,
    $p$'es_admin', public.fn_es_admin(),   /* 177:admin */
            'corregir', public.fn_es_admin() or public.fn_tiene_permiso('inyeccion', 'corregir'),$p$,
    '177:admin');
select pg_temp.parchar('public.fn_iny_estado_campo(date)',
    $p$'motivo_anulacion', a.motivo_anulacion,$p$,
    $p$'motivo_anulacion', a.motivo_anulacion,
                       'corregida', exists (select 1 from public.iny_correcciones cz where cz.documento_nuevo = a.id and not cz.silenciosa),   /* 177:corregida */
                       'bajado_a_agl', a.bajado_a_agl_en is not null,$p$,
    '177:corregida');
select pg_temp.parchar('public.fn_iny_estado_campo(date)',
    $p$             where a.fecha >= v_hoy - 120$p$,
    $p$             where a.fecha >= v_hoy - 120
               and not exists (select 1 from public.iny_correcciones cs where cs.documento_original = a.id and cs.silenciosa)   /* 177:oculta */$p$,
    '177:oculta');

-- (f) Fertirriego (Bitácora y Bodega del teléfono): los originales corregidos EN SILENCIO por el administrador en Inyección
-- también se ocultan (sus movimientos de inventario y la anulación llevan el id del original).
select pg_temp.parchar('public.fn_fert_estado_campo(date)',
    $p$select c.documento_original as x from public.fert_correcciones c where c.silenciosa and c.estacion_id = any(v_est)$p$,
    $p$select c.documento_original as x from public.fert_correcciones c where c.silenciosa and c.estacion_id = any(v_est)
                union all
                select ic.documento_original from public.iny_correcciones ic where ic.silenciosa   /* 177:ocultos-fert */$p$,
    '177:ocultos-fert');
