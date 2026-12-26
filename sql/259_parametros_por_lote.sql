-- =====================================================================
-- 259 · Parámetros de riego e índice de crecimiento POR LOTE (subturnos)
--   AGL marca el turno («Parámetros por lote») y manda el nombre corto de cada lote (ST3, ST4…). El turno NO se divide:
--   solo las lecturas, el índice de crecimiento y la calicata guardan de qué lote son. Vacío = turno completo (lo de siempre).
--   Parcha las funciones vivas (109/110/122/125/127/171/173). Idempotente (marcas «259:»). Sin ninguna marca, todo igual.
--   RE-CORRIDAS: si se vuelve a correr 109, 110, 122, 125, 127, 158, 168, 171 o 173 → CORRER LA 259 OTRA VEZ.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- ---------------------------------------------------------------- 1 · columnas e índices
alter table public.turnos_ciclo      add column if not exists parametros_por_lote boolean not null default false;
alter table public.turno_lotes       add column if not exists sub text;
alter table public.agm_parametros    add column if not exists lote text;
alter table public.agm_ic_registros  add column if not exists lote text;
alter table public.agm_calicatas     add column if not exists lote text not null default '';

do $$
begin
    -- una lectura viva por turno, día Y lote
    if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'agm_parametros_turno_dia_viva' and indexdef like '%lote%') then
        drop index if exists public.agm_parametros_turno_dia_viva;
        create unique index agm_parametros_turno_dia_viva on public.agm_parametros (turno_ciclo_id, fecha, (coalesce(lote, ''))) where eliminado_en is null;
    end if;
    if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'agm_ic_registros_turno_dia_viva' and indexdef like '%lote%') then
        drop index if exists public.agm_ic_registros_turno_dia_viva;
        create unique index agm_ic_registros_turno_dia_viva on public.agm_ic_registros (turno_ciclo_id, fecha, (coalesce(lote, ''))) where eliminado_en is null;
    end if;
    if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'agm_calicatas_pkey' and indexdef like '%lote%') then
        alter table public.agm_calicatas drop constraint if exists agm_calicatas_pkey;
        alter table public.agm_calicatas add constraint agm_calicatas_pkey primary key (turno_ciclo_id, lote);
    end if;
end $$;

-- ---------------------------------------------------------------- 2 · ayudantes
/** Identificador de una calicata para la bajada: el del turno si es del turno completo (como siempre); propio si es de un lote. */
create or replace function public._agm_calicata_id(p_tc uuid, p_lote text)
returns uuid language sql immutable set search_path = public, pg_temp as $$
    select case when coalesce(p_lote, '') = '' then p_tc else md5(p_tc::text || '|' || p_lote)::uuid end
$$;
revoke execute on function public._agm_calicata_id(uuid, text) from public, anon, authenticated;

/** Lote de lo que se guarda. Teléfono viejo (sin la clave «lote») reenviando un registro suyo: conserva el que ya tenía. */
create or replace function public._agm_lote_pedido(p jsonb, p_previo text)
returns text language sql immutable set search_path = public, pg_temp as $$
    select case when p ? 'lote' then left(coalesce(btrim(p ->> 'lote'), ''), 40) else coalesce(p_previo, '') end
$$;
revoke execute on function public._agm_lote_pedido(jsonb, text) from public, anon, authenticated;

-- El lote vacío NO entra en la huella: lo ya bajado a AGL no se vuelve a bajar.
create or replace function public._agm_limpiar(p_fila jsonb)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
    select ((p_fila - 'bajado_a_agl_en') - 'huella')
           - coalesce((select array_agg(k) from unnest(array['id_appsheet', 'editado_en', 'editado_por',
                                                              'eliminado_en', 'eliminado_por', 'eliminado_motivo']) k
                        where (p_fila -> k) = 'null'::jsonb), '{}'::text[])
           - (case when coalesce(p_fila ->> 'lote', '') = '' then array['lote'] else '{}'::text[] end)  -- 259:huella
$$;

create or replace function public._agm_ic_limpiar(p_fila jsonb)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
    select ((p_fila - 'bajado_a_agl_en') - 'huella')
           - (case when coalesce(p_fila ->> 'lote', '') = '' then array['lote'] else '{}'::text[] end)
$$;
revoke execute on function public._agm_ic_limpiar(jsonb) from public, anon, authenticated;

create or replace function public._agm_ic_huella(p_fila jsonb)
returns text language sql immutable set search_path = public, pg_temp as $$
    select encode(sha256(convert_to(public._agm_ic_limpiar(p_fila)::text, 'UTF8')), 'hex')
$$;

-- ---------------------------------------------------------------- 3 · parches a las funciones vivas
create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
begin
    if position(p_marca in v_def) > 0 then return; end if;
    if position(v_viejo in v_def) = 0 then
        raise exception '259: no se encontró el texto a cambiar en % (%).', p_fn, p_marca;
    end if;
    execute replace(v_def, v_viejo, replace(p_nuevo, E'\r\n', E'\n'));
end $$;

-- 3.1 guardar parámetros
select pg_temp.parchar('public.fn_agm_guardar_parametros(jsonb)',
$v$    v_existe  boolean;
begin$v$,
$n$    v_existe  boolean;
    v_lote    text;   /* 259:decl */
begin$n$, '259:decl');
select pg_temp.parchar('public.fn_agm_guardar_parametros(jsonb)',
$v$     where id = v_id or (turno_ciclo_id = v_turno.id and fecha = v_fecha and eliminado_en is null)$v$,
$n$     where id = v_id or (turno_ciclo_id = v_turno.id and fecha = v_fecha and eliminado_en is null
                         and coalesce(lote, '') = public._agm_lote_pedido(p, ''))  /* 259:previo */$n$, '259:previo');
select pg_temp.parchar('public.fn_agm_guardar_parametros(jsonb)',
$v$    if v_existe and (v_previa.turno_ciclo_id <> v_turno.id or v_previa.fecha <> v_fecha) then$v$,
$n$    v_lote := public._agm_lote_pedido(p, case when v_existe then v_previa.lote end);  /* 259:otro */
    if v_existe and (v_previa.turno_ciclo_id <> v_turno.id or v_previa.fecha <> v_fecha or coalesce(v_previa.lote, '') <> v_lote) then$n$, '259:otro');
select pg_temp.parchar('public.fn_agm_guardar_parametros(jsonb)',
$v$        insert into public.agm_parametros (id, turno_ciclo_id, fecha) values (v_id, v_turno.id, v_fecha)$v$,
$n$        insert into public.agm_parametros (id, turno_ciclo_id, fecha, lote) values (v_id, v_turno.id, v_fecha, nullif(v_lote, ''))  /* 259:alta */$n$, '259:alta');

-- 3.2 índice de crecimiento
select pg_temp.parchar('public._agm_ic_guardar_uno(jsonb)',
$v$    v_zona   uuid;
begin$v$,
$n$    v_zona   uuid;
    v_lote   text;   /* 259:decl */
begin$n$, '259:decl');
select pg_temp.parchar('public._agm_ic_guardar_uno(jsonb)',
$v$     where id = v_id or (turno_ciclo_id = v_turno.id and fecha = v_fecha and eliminado_en is null)$v$,
$n$     where id = v_id or (turno_ciclo_id = v_turno.id and fecha = v_fecha and eliminado_en is null
                         and coalesce(lote, '') = public._agm_lote_pedido(p, ''))  /* 259:previo */$n$, '259:previo');
select pg_temp.parchar('public._agm_ic_guardar_uno(jsonb)',
$v$        if v_prev.turno_ciclo_id <> v_turno.id or v_prev.fecha <> v_fecha then$v$,
$n$        if v_prev.turno_ciclo_id <> v_turno.id or v_prev.fecha <> v_fecha
           or coalesce(v_prev.lote, '') <> public._agm_lote_pedido(p, v_prev.lote) then  /* 259:otro */$n$, '259:otro');
select pg_temp.parchar('public._agm_ic_guardar_uno(jsonb)',
$v$    v_ver := public._agm_ic_version(v_fecha);$v$,
$n$    v_lote := public._agm_lote_pedido(p, v_prev.lote);  /* 259:lote */
    v_ver := public._agm_ic_version(v_fecha);$n$, '259:lote');
select pg_temp.parchar('public._agm_ic_guardar_uno(jsonb)',
$v$        insert into public.agm_ic_registros (id, turno_ciclo_id, zona_id, fecha, ddt, hojas, ic_real, ic_plan, version_formula_id, comentario)
        values (v_id, v_turno.id, v_zona, v_fecha, v_ddt, v_hojas,$v$,
$n$        insert into public.agm_ic_registros (id, turno_ciclo_id, lote, zona_id, fecha, ddt, hojas, ic_real, ic_plan, version_formula_id, comentario)
        values (v_id, v_turno.id, nullif(v_lote, ''), v_zona, v_fecha, v_ddt, v_hojas,  /* 259:alta */$n$, '259:alta');

-- 3.3 calicata: una por turno y lote
select pg_temp.parchar('public.fn_agm_guardar_calicata(jsonb)',
$v$    select * into v_previa from public.agm_calicatas where turno_ciclo_id = v_turno;$v$,
$n$    select * into v_previa from public.agm_calicatas where turno_ciclo_id = v_turno and lote = public._agm_lote_pedido(p, '');  /* 259:previo */$n$, '259:previo');
select pg_temp.parchar('public.fn_agm_guardar_calicata(jsonb)',
$v$        insert into public.agm_calicatas (turno_ciclo_id, latitud, longitud, precision_m, lecturas)
        values (v_turno, v_lat,$v$,
$n$        insert into public.agm_calicatas (turno_ciclo_id, lote, latitud, longitud, precision_m, lecturas)
        values (v_turno, public._agm_lote_pedido(p, ''), v_lat,  /* 259:alta */$n$, '259:alta');
select pg_temp.parchar('public.fn_agm_guardar_calicata(jsonb)',
$v$         where turno_ciclo_id = v_turno;
        v_cambio := true;$v$,
$n$         where turno_ciclo_id = v_turno and lote = public._agm_lote_pedido(p, '');  /* 259:cambio */
        v_cambio := true;$n$, '259:cambio');
select pg_temp.parchar('public.fn_agm_guardar_calicata(jsonb)',
$v$from public.agm_calicatas c where c.turno_ciclo_id = v_turno));$v$,
$n$from public.agm_calicatas c where c.turno_ciclo_id = v_turno and c.lote = public._agm_lote_pedido(p, '') /* 259:final */));$n$, '259:final');

-- 3.4 bajada a AGL (calicata con id propio por lote; índice sin lote vacío)
select pg_temp.parchar('public._agm_filas()',
$v$        select 'calicatas', 'l|' || l.turno_ciclo_id::text, l.turno_ciclo_id, l.turno_ciclo_id,$v$,
$n$        select 'calicatas', 'l|' || public._agm_calicata_id(l.turno_ciclo_id, l.lote)::text,
               public._agm_calicata_id(l.turno_ciclo_id, l.lote) /* 259:cal */, l.turno_ciclo_id,$n$, '259:cal');
select pg_temp.parchar('public._agm_ic_filas()',
$v$           (to_jsonb(a) - 'bajado_a_agl_en') - 'huella',
           ((to_jsonb(a) - 'bajado_a_agl_en') - 'huella')::text,$v$,
$n$           public._agm_ic_limpiar(to_jsonb(a)) /* 259:ic */,
           public._agm_ic_limpiar(to_jsonb(a))::text,$n$, '259:ic');
select pg_temp.parchar('public.fn_agm_confirmar_bajada(jsonb)',
$v$     where a.turno_ciclo_id = c.id and public._agm_huella(to_jsonb(a)) = c.h;$v$,
$n$     where public._agm_calicata_id(a.turno_ciclo_id, a.lote) = c.id and public._agm_huella(to_jsonb(a)) = c.h;  /* 259:cal */$n$, '259:cal');
select pg_temp.parchar('public._agm_purgar_bajadas_125(jsonb)',
$v$a.turno_ciclo_id = c.id$v$,
$n$public._agm_calicata_id(a.turno_ciclo_id, a.lote) = c.id /* 259:cal */$n$, '259:cal');

-- 3.5 AGL publica la marca y el nombre corto de cada lote
select pg_temp.parchar('public._agm_poner_lotes(uuid,jsonb,boolean)',
$v$    get diagnostics v_n = row_count;$v$,
$n$    get diagnostics v_n = row_count;
    update public.turno_lotes l set sub = q.sub   /* 259:sub */
      from (select btrim(x ->> 'lote') as lote, max(nullif(btrim(x ->> 'sub'), '')) as sub
              from jsonb_array_elements(p_lotes) x where jsonb_typeof(x) = 'object' group by 1) q
     where l.turno_ciclo_id = p_tc and l.lote = q.lote and l.sub is distinct from q.sub;$n$, '259:sub');
select pg_temp.parchar('public.fn_agm_publicar_turno_lotes(jsonb)',
$v$            if t ? 'responsable' then   -- 173$v$,
$n$            if t ? 'por_lote' then   /* 259:marca (sin la clave, p. ej. un AGL anterior, la marca se conserva) */
                update public.turnos_ciclo set parametros_por_lote = coalesce((t ->> 'por_lote')::boolean, false)
                 where id = v_tc and parametros_por_lote is distinct from coalesce((t ->> 'por_lote')::boolean, false);
            end if;
            if t ? 'responsable' then   -- 173$n$, '259:marca');
select pg_temp.parchar('public.fn_agm_publicar_turno_lotes(jsonb)',
$v$'responsables', v_nr,$v$,
$n$'responsables', v_nr, 'admite_por_lote', true /* 259:confirma */,$n$, '259:confirma');

-- 3.6 lo que baja el teléfono: los lotes SOLO de los turnos marcados (egress)
select pg_temp.parchar('public.fn_agm_mis_turnos()',
$v$                       'zona', z.nombre)$v$,
$n$                       'zona', z.nombre)
                   || case when t.parametros_por_lote /* 259:lotes */ then jsonb_build_object('lotes', coalesce((
                          select jsonb_agg(jsonb_build_object('lote', l.lote, 'nombre', l.nombre, 'sub', coalesce(l.sub, l.lote),
                                                              'variedad', l.variedad, 'area_mz', l.area_mz) order by l.lote)
                            from public.turno_lotes l where l.turno_ciclo_id = t.id), '[]'::jsonb))
                      else '{}'::jsonb end$n$, '259:lotes');

-- 3.7 mis registros (parámetros): una fila por lote, filtrando y mostrando SU lote
select pg_temp.parchar('public.fn_agm_mis_registros(jsonb)',
$v$               concat_ws(' ', tu.codigo, z.nombre, e.nombre, pf.nombre, a.comentario, a.id_appsheet, a.fecha::text) as txt$v$,
$n$               concat_ws(' ', tu.codigo, z.nombre, e.nombre, pf.nombre, a.comentario, a.id_appsheet, a.fecha::text,
                         a.lote, (select s.sub from public.turno_lotes s where s.turno_ciclo_id = a.turno_ciclo_id and s.lote = a.lote)) as txt,
               a.lote as lote_reg  /* 259:base */$n$, '259:base');
select pg_temp.parchar('public.fn_agm_mis_registros(jsonb)',
$v$               concat_ws(' ', tu.codigo, z.nombre, e.nombre, b.comentario, b.fecha::text)$v$,
$n$               concat_ws(' ', tu.codigo, z.nombre, e.nombre, b.comentario, b.fecha::text), null::text  /* 259:horas */$n$, '259:horas');
select pg_temp.parchar('public.fn_agm_mis_registros(jsonb)',
$v$tl.turno_ciclo_id = x.tcid and tl.lote = any (v_lotes)))$v$,
$n$tl.turno_ciclo_id = x.tcid and tl.lote = any (v_lotes)))
           and (v_lotes is null or x.lote_reg is null or x.lote_reg = any (v_lotes))  /* 259:filtro */$n$, '259:filtro');
select pg_temp.parchar('public.fn_agm_mis_registros(jsonb)',
$v$from public.turno_lotes tl where tl.turno_ciclo_id = tc.id), '[]'::jsonb),$v$,
$n$from public.turno_lotes tl where tl.turno_ciclo_id = tc.id and (a.lote is null or tl.lote = a.lote)), '[]'::jsonb),
                   'sub', (select coalesce(s.sub, s.lote) from public.turno_lotes s where s.turno_ciclo_id = tc.id and s.lote = a.lote),  /* 259:salida */
                   'por_lote', tc.parametros_por_lote,$n$, '259:salida');

-- 3.8 mis registros (índice de crecimiento)
select pg_temp.parchar('public.fn_agm_ic_mis_registros(jsonb)',
$v$tl.turno_ciclo_id = tc.id and tl.lote = any (v_lotes)))$v$,
$n$tl.turno_ciclo_id = tc.id and tl.lote = any (v_lotes)))
           and (v_lotes is null or a.lote is null or a.lote = any (v_lotes))  /* 259:filtro */$n$, '259:filtro');
select pg_temp.parchar('public.fn_agm_ic_mis_registros(jsonb)',
$v$from public.turno_lotes tl where tl.turno_ciclo_id = tc.id), '[]'::jsonb),$v$,
$n$from public.turno_lotes tl where tl.turno_ciclo_id = tc.id and (a.lote is null or tl.lote = a.lote)), '[]'::jsonb),
                   'sub', (select coalesce(s.sub, s.lote) from public.turno_lotes s where s.turno_ciclo_id = tc.id and s.lote = a.lote),  /* 259:salida */
                   'por_lote', tc.parametros_por_lote,$n$, '259:salida');

notify pgrst, 'reload schema';
