-- =====================================================================
-- 214 · CATÁLOGOS CON AGL DUEÑO: operadores, categorías, tareas SAP, labores, implementos (y físicos),
--       proveedores, tarifas y los vínculos de cada labor
--
-- Requiere la 105 (temporadas.agl_id) y la 210/211 (marco _agl_maq_* y puestos con agl_id).
--
-- fn_agl_publicar_mq(p = {catalogo, simular, huella, filas: [{agl_id, v: {columna: valor}}]})
--   · Una referencia (categoría, puesto, implemento, temporada) viaja como el id de AGL y aquí se traduce.
--   · Cruce por agl_id y, la primera vez, por la llave natural normalizada. Los ids de campo no cambian.
--   · Un valor vacío = «AGL no lo define»: campo conserva el suyo.
--   · Nunca borra ni desactiva por ausencia: lo que solo está en campo se reporta.
-- fn_agl_publicar_vinculos(p = {simular, huella, tareas|implementos|fisicos: [{labor, otro}]})  (ids de AGL)
--   · Por cada labor que AGL manda con al menos un vínculo de ese tipo, campo queda IGUAL que AGL (agrega y quita).
--     Los vínculos no tienen movimientos (los registros apuntan a la labor y a la tarea, no al vínculo).
-- Idempotente.
-- =====================================================================

alter table public.operadores          add column if not exists agl_id text;
alter table public.categorias_labor    add column if not exists agl_id text;
alter table public.tareas_sap          add column if not exists agl_id text;
alter table public.labores             add column if not exists agl_id text;
alter table public.implementos         add column if not exists agl_id text;
alter table public.implementos_fisicos add column if not exists agl_id text;
alter table public.proveedores         add column if not exists agl_id text;
alter table public.tarifas_puesto      add column if not exists agl_id text;
create unique index if not exists operadores_agl_uidx          on public.operadores (agl_id)          where agl_id is not null;
create unique index if not exists categorias_labor_agl_uidx    on public.categorias_labor (agl_id)    where agl_id is not null;
create unique index if not exists tareas_sap_agl_uidx          on public.tareas_sap (agl_id)          where agl_id is not null;
create unique index if not exists labores_agl_uidx             on public.labores (agl_id)             where agl_id is not null;
create unique index if not exists implementos_agl_uidx         on public.implementos (agl_id)         where agl_id is not null;
create unique index if not exists implementos_fisicos_agl_uidx on public.implementos_fisicos (agl_id) where agl_id is not null;
create unique index if not exists proveedores_agl_uidx         on public.proveedores (agl_id)         where agl_id is not null;
create unique index if not exists tarifas_puesto_agl_uidx      on public.tarifas_puesto (agl_id)      where agl_id is not null;

-- Definición FIJA (no la manda el cliente): columnas que AGL manda, llaves de cruce, referencias y valores al crear.
create or replace function public._agl_mq_definicion(p_catalogo text)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
    select case p_catalogo
      when 'operadores' then '{"cols":["codigo","nombre","tipo_perfil","activo"],"llaves":[["codigo"],["nombre"]],"refs":{},"nuevo":{},"nombre":"nombre"}'
      when 'categorias_labor' then '{"cols":["nombre","activo"],"llaves":[["nombre"]],"refs":{},"nuevo":{},"nombre":"nombre"}'
      when 'tareas_sap' then '{"cols":["codigo","nombre","activo"],"llaves":[["codigo"]],"refs":{},"nuevo":{},"nombre":"codigo"}'
      when 'labores' then '{"cols":["nombre","categoria_labor_id","usa_proveedor_plastico","usa_proveedor_manguera","seguimiento_emplasticado","activo"],"llaves":[["nombre"]],"refs":{"categoria_labor_id":"categorias_labor"},"nuevo":{},"nombre":"nombre"}'
      when 'implementos' then '{"cols":["codigo","nombre","puesto_trabajo_id","activo"],"llaves":[["codigo"],["nombre"]],"refs":{"puesto_trabajo_id":"puestos_trabajo"},"nuevo":{},"nombre":"codigo"}'
      when 'implementos_fisicos' then '{"cols":["codigo","descripcion","implemento_id","activo"],"llaves":[["codigo"]],"refs":{"implemento_id":"implementos"},"nuevo":{"tipo_equipo":"Implementos"},"nombre":"codigo"}'
      when 'proveedores' then '{"cols":["nombre","tipo","activo"],"llaves":[["nombre","tipo"]],"refs":{},"nuevo":{},"nombre":"nombre"}'
      when 'tarifas_puesto' then '{"cols":["temporada_id","puesto_trabajo_id","costo_hora","moneda","vigente_desde","vigente_hasta"],"llaves":[["temporada_id","puesto_trabajo_id","vigente_desde"]],"refs":{"temporada_id":"temporadas","puesto_trabajo_id":"puestos_trabajo"},"nuevo":{},"nombre":null}'
    end::jsonb
$$;

-- Llave natural de una fila (jsonb) para las columnas dadas; null si alguna falta
create or replace function public._agl_mq_llave(p_fila jsonb, p_cols jsonb)
returns text language sql immutable set search_path = public, pg_temp as $$
    select case when bool_and(public._agl_maq_llave(p_fila->>c) is not null)
                then string_agg(public._agl_maq_llave(p_fila->>c), '|' order by o) end
      from jsonb_array_elements_text(p_cols) with ordinality x(c, o)
$$;

create or replace function public.fn_agl_publicar_mq(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_cat     text := p->>'catalogo';
    v_def     jsonb := public._agl_mq_definicion(p->>'catalogo');
    v_simular boolean := coalesce((p->>'simular')::boolean, true);
    v_avisos  text[] := '{}';
    v_huella  text;
    v_item    jsonb;
    v_vals    jsonb;
    v_antes   jsonb;
    v_desp    jsonb;
    v_llave   jsonb;
    v_id      uuid;
    v_ref     uuid;
    v_nombre  text;
    v_cols    text;
    k text;
    r record;
begin
    perform public._agl_maq_exigir(v_simular);
    if v_def is null then
        raise exception 'Catálogo desconocido: %.', v_cat using errcode = '22023';
    end if;
    if jsonb_typeof(p->'filas') is distinct from 'array' then
        raise exception 'El paquete no trae la lista «filas».' using errcode = '22023';
    end if;
    perform public._agl_maq_plan_crear();

    for v_item in select x from jsonb_array_elements(p->'filas') x loop
        if nullif(v_item->>'agl_id', '') is null then
            raise exception 'Hay una fila sin id de AGL.' using errcode = '22023';
        end if;
        -- solo las columnas definidas y con valor
        select coalesce(jsonb_object_agg(e.key, e.value), '{}') into v_vals
          from jsonb_each(v_item->'v') e
         where (v_def->'cols') ? e.key and e.value <> 'null'::jsonb and e.value <> '""'::jsonb;
        v_nombre := coalesce(v_vals->>(v_def->>'nombre'), v_item->>'rotulo', v_item->>'agl_id');
        for k in select jsonb_object_keys(v_def->'refs') loop
            continue when not v_vals ? k;
            execute format('select id from public.%I where agl_id = $1', v_def->'refs'->>k) into v_ref using v_vals->>k;
            if v_ref is null then
                v_avisos := v_avisos || format('%s: su referencia a %s todavía no está publicada en campo; ese dato no se cambia.', v_nombre, v_def->'refs'->>k);
                v_vals := v_vals - k;
            else
                v_vals := v_vals || jsonb_build_object(k, v_ref);
            end if;
        end loop;

        v_id := null;
        execute format('select id from public.%I where agl_id = $1', v_cat) into v_id using v_item->>'agl_id';
        if v_id is null then
            for v_llave in select x from jsonb_array_elements(v_def->'llaves') x loop
                continue when public._agl_mq_llave(v_vals, v_llave) is null;
                execute format('select t.id from public.%I t where t.agl_id is null and public._agl_mq_llave(to_jsonb(t), $1) = $2
                                   and not exists (select 1 from _maq_plan pl where pl.local_id = t.id) limit 1', v_cat)
                   into v_id using v_llave, public._agl_mq_llave(v_vals, v_llave);
                exit when v_id is not null;
            end loop;
        end if;

        if v_id is null then
            insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, despues)
            values (1, v_cat, 'crear', gen_random_uuid(), v_item->>'agl_id', v_nombre, 'nueva', (v_def->'nuevo') || v_vals);
        else
            execute format('select to_jsonb(t) from public.%I t where t.id = $1', v_cat) into v_antes using v_id;
            -- el perfil del operador es un conjunto: el mismo en otro orden no es un cambio
            if v_vals ? 'tipo_perfil' and (v_antes->'tipo_perfil') @> (v_vals->'tipo_perfil') and (v_vals->'tipo_perfil') @> (v_antes->'tipo_perfil') then
                v_vals := v_vals - 'tipo_perfil';
            end if;
            -- se mezcla sobre la fila real y se vuelve a jsonb: así 5 y 5.00, fechas y arreglos se comparan igual
            execute format('select to_jsonb(jsonb_populate_record(t, $2)) from public.%I t where t.id = $1', v_cat) into v_desp using v_id, v_vals;
            insert into _maq_plan (orden, catalogo, accion, local_id, agl_id, nombre, por, antes, despues)
            values (1, v_cat, case when v_desp = v_antes and (v_antes->>'agl_id') = (v_item->>'agl_id') then 'sin_cambios' else 'actualizar' end,
                    v_id, v_item->>'agl_id', v_nombre, 'llave',
                    (select jsonb_object_agg(c, v_antes->c) from jsonb_array_elements_text(v_def->'cols') c),
                    (select jsonb_object_agg(c, v_desp->c) from jsonb_array_elements_text(v_def->'cols') c));
        end if;
    end loop;

    execute format('insert into _maq_plan (orden, catalogo, accion, local_id, nombre, motivo)
                    select 1, $1, ''sin_cruce'', t.id, coalesce(to_jsonb(t)->>$2, t.id::text), ''Está en AgroNotificaciones y no en AGL: no se toca.''
                      from public.%I t where t.agl_id is null and not exists (select 1 from _maq_plan pl where pl.local_id = t.id)', v_cat)
      using v_cat, coalesce(v_def->>'nombre', 'id');
    if exists (select 1 from _maq_plan where accion = 'sin_cruce') then
        v_avisos := v_avisos || format('Solo en AgroNotificaciones (sin cruce): %s.',
            (select string_agg(nombre, ', ' order by nombre) from (select nombre from _maq_plan where accion = 'sin_cruce' order by nombre limit 30) q));
    end if;

    v_huella := public._agl_maq_huella();
    perform public._agl_maq_validar_huella(p, v_simular, v_huella);

    if not v_simular then
        begin
            for r in select * from _maq_plan where catalogo = v_cat and accion in ('crear', 'actualizar') loop
                v_vals := (select coalesce(jsonb_object_agg(e.key, e.value), '{}') from jsonb_each(r.despues) e where e.value <> 'null'::jsonb)
                          || jsonb_build_object('id', r.local_id, 'agl_id', r.agl_id);
                select string_agg(quote_ident(x), ', ') into v_cols from jsonb_object_keys(v_vals) x;
                if r.accion = 'crear' then
                    execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1)', v_cat, v_cols, v_cols, v_cat) using v_vals;
                else
                    execute format('update public.%I t set (%s) = (select %s from jsonb_populate_record(t, $1)) where t.id = $2', v_cat, v_cols, v_cols) using v_vals, r.local_id;
                end if;
            end loop;
        exception when unique_violation or not_null_violation or check_violation then
            raise exception 'No se pudo publicar «%»: %. No se cambió nada.', v_cat, sqlerrm using errcode = 'P0001';
        end;
    end if;
    return public._agl_maq_informe(v_cat, v_simular, v_huella, false, v_avisos);
end $$;

create or replace function public.fn_agl_publicar_vinculos(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_simular boolean := coalesce((p->>'simular')::boolean, true);
    v_avisos  text[] := '{}';
    v_huella  text;
    d record;
    v_n int;
begin
    perform public._agl_maq_exigir(v_simular);
    perform public._agl_maq_plan_crear();
    for d in select * from (values ('tareas', 'labores_tareas', 'tarea_id', 'tareas_sap'),
                                   ('implementos', 'labores_implementos', 'implemento_id', 'implementos'),
                                   ('fisicos', 'labores_implementos_fisicos', 'implemento_fisico_id', 'implementos_fisicos')) x(clave, tabla, col, ref) loop
        drop table if exists pg_temp._vin;
        create temp table _vin (labor_id uuid, otro_id uuid) on commit drop;
        execute format('insert into _vin select distinct l.id, o.id from jsonb_array_elements($1) x
                          join public.labores l on l.agl_id = x->>''labor'' join public.%I o on o.agl_id = x->>''otro''', d.ref)
          using coalesce(p->d.clave, '[]'::jsonb);
        select jsonb_array_length(coalesce(p->d.clave, '[]'::jsonb)) - count(*) into v_n from _vin;
        if v_n > 0 then
            v_avisos := v_avisos || format('%s vínculo(s) de %s apuntan a algo no publicado en campo (publica antes labores y catálogos).', v_n, d.clave);
        end if;
        execute format('insert into _maq_plan (orden, catalogo, accion, local_id, nombre, despues)
                        select 1, $1, ''crear'', md5($1 || v.labor_id::text || v.otro_id::text)::uuid, lb.nombre, jsonb_build_object(''labor_id'', v.labor_id, ''otro_id'', v.otro_id)
                          from _vin v join public.labores lb on lb.id = v.labor_id
                         where not exists (select 1 from public.%I t where t.labor_id = v.labor_id and t.%I = v.otro_id)', d.tabla, d.col)
          using d.tabla;
        execute format('insert into _maq_plan (orden, catalogo, accion, local_id, nombre, antes, motivo)
                        select 1, $1, ''desactivar'', md5($1 || t.labor_id::text || t.%I::text)::uuid, lb.nombre, jsonb_build_object(''labor_id'', t.labor_id, ''otro_id'', t.%I), ''AGL ya no lo vincula.''
                          from public.%I t join public.labores lb on lb.id = t.labor_id
                         where t.labor_id in (select labor_id from _vin) and not exists (select 1 from _vin v where v.labor_id = t.labor_id and v.otro_id = t.%I)', d.col, d.col, d.tabla, d.col)
          using d.tabla;
    end loop;

    v_huella := public._agl_maq_huella();
    perform public._agl_maq_validar_huella(p, v_simular, v_huella);
    if not v_simular then
        for d in select * from (values ('labores_tareas', 'tarea_id'), ('labores_implementos', 'implemento_id'),
                                       ('labores_implementos_fisicos', 'implemento_fisico_id')) x(tabla, col) loop
            execute format('insert into public.%I (labor_id, %I) select (despues->>''labor_id'')::uuid, (despues->>''otro_id'')::uuid
                              from _maq_plan where catalogo = $1 and accion = ''crear''', d.tabla, d.col) using d.tabla;
            execute format('delete from public.%I t using _maq_plan pl where pl.catalogo = $1 and pl.accion = ''desactivar''
                              and t.labor_id = (pl.antes->>''labor_id'')::uuid and t.%I = (pl.antes->>''otro_id'')::uuid', d.tabla, d.col) using d.tabla;
        end loop;
    end if;
    return public._agl_maq_informe('vinculos', v_simular, v_huella, false, v_avisos);
end $$;

revoke all on function public.fn_agl_publicar_mq(jsonb) from public, anon;
revoke all on function public.fn_agl_publicar_vinculos(jsonb) from public, anon;
grant execute on function public.fn_agl_publicar_mq(jsonb) to authenticated;
grant execute on function public.fn_agl_publicar_vinculos(jsonb) to authenticated;
