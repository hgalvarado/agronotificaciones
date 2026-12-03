-- 176 · INYECCIÓN · EL OBJETIVO ES OPCIONAL (pedido 2026-12-02)
-- «El objetivo a elegir debe ser opcional: un usuario quizá no lo sepa; el jefe de zona o quien tenga permiso lo
-- modifica y lo agrega después.»  Hasta la 175 la base rechazaba el registro sin objetivo ('Elige al menos un objetivo').
--   (a) se quita el CHECK cardinality(objetivos) > 0 de iny_aplicaciones (la columna sigue NOT NULL: sin objetivo = '{}');
--   (b) _iny_op_aplicacion_lote (parchada, marca 176:obj-opcional): sin objetivos guarda arreglos vacíos;
--   (c) _iny_linea_objetivos: sin objetivo devuelve vacío en vez de fallar.
-- Si se vuelve a correr la 129, 132, 141 o 166 → volver a correr la 176.
-- Idempotente. Todo UPDATE/DELETE con WHERE (Supabase lo exige).

-- (a)
do $$
declare c record;
begin
    for c in select conname from pg_constraint
              where conrelid = 'public.iny_aplicaciones'::regclass and contype = 'c'
                and pg_get_constraintdef(oid) like '%cardinality(objetivos)%' loop
        execute format('alter table public.iny_aplicaciones drop constraint %I', c.conname);
    end loop;
end $$;

-- (c)
create or replace function public._iny_linea_objetivos(d jsonb, p_lineas jsonb, p_material uuid, p_user uuid)
returns table (ids uuid[], nombres text[])
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_obj jsonb;
begin
    select x.value->'objetivos' into v_obj
      from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) x
     where public._fert_uuid(x.value->>'material_id') = p_material
     limit 1;
    if v_obj is null or jsonb_typeof(v_obj) <> 'array' or jsonb_array_length(v_obj) = 0 then
        v_obj := d->'objetivos';
    end if;
    if v_obj is null or jsonb_typeof(v_obj) <> 'array' or jsonb_array_length(v_obj) = 0 then
        return query select '{}'::uuid[], '{}'::text[];   -- 176:obj-opcional · sin objetivo: se guarda vacío
        return;
    end if;
    return query select r.ids, r.nombres from public._iny_resolver_objetivos(v_obj, p_user) r;
end $$;
revoke execute on function public._iny_linea_objetivos(jsonb, jsonb, uuid, uuid) from public, anon, authenticated;

-- (b)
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
        raise exception '176: en % se esperaba 1 aparición del bloque y hay % (¿faltan la 141 o la 166?)', p_fn, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '176: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

select pg_temp.parchar('public._iny_op_aplicacion_lote(uuid,jsonb,timestamptz,boolean,uuid)',
$p$    if jsonb_typeof(public._iny_objetivos_registro(d)) is distinct from 'array' then   -- 141:obj-registro
        raise exception 'Elige al menos un objetivo.';
    end if;
    select r.ids, r.nombres into v_obj_ids, v_obj from public._iny_resolver_objetivos(public._iny_objetivos_registro(d), (select auth.uid())) r;
    if cardinality(coalesce(v_obj_ids, '{}')) = 0 then
        raise exception 'Elige al menos un objetivo.';
    end if;
$p$,
$p$    -- 176:obj-opcional · el objetivo es opcional: sin objetivo se guarda vacío (el jefe de zona lo agrega después)
    v_obj_ids := '{}';
    v_obj := '{}';
    if jsonb_typeof(public._iny_objetivos_registro(d)) = 'array' and jsonb_array_length(public._iny_objetivos_registro(d)) > 0 then
        select r.ids, r.nombres into v_obj_ids, v_obj from public._iny_resolver_objetivos(public._iny_objetivos_registro(d), (select auth.uid())) r;
    end if;
$p$,
'176:obj-opcional');
