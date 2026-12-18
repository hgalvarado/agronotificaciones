-- =====================================================================
-- 232 · Fertirriego: carga por partes (el teléfono ya no baja toda la temporada ni todo el plan de golpe)
--
--   Antes fn_fert_estado_campo() bajaba, en CADA recarga de CADA teléfono, el plan completo de todos los turnos (2.5 MB en
--   producción) y los movimientos, recepciones, aplicaciones y bitácora desde 30 días antes de la primera siembra
--   (hasta 365 días): 4.5 MB y 2 s para un administrador. Con muchos teléfonos a la vez se pasaba de los 8 s
--   («canceling statement due to statement timeout»).
--
--   1. _fert_estado_campo_base: la ventana por defecto es de 14 días, alineada a la medianoche de Honduras
--      (movimientos, recepciones, aplicaciones, bitácora, conteos, envases, devoluciones, correcciones y el saldo
--      «anterior» que acompaña) y el PLAN baja solo de ese mismo día a hoy+14 (así cada aplicación del núcleo trae el plan
--      contra el que se compara). Devuelve `plan_desde`, `plan_hasta` y `en_uso` (estaciones con una aplicación vigente en los
--      últimos 30 días: lo que antes se deducía de 30 días de aplicaciones para las pendientes).
--   2. fn_fert_historial(p_desde, p_hasta): UN tramo anterior (plan, movimientos, recepciones, aplicaciones, bitácora, conteos,
--      envases, devoluciones y correcciones de esas fechas). Máx. 92 días por tramo y hasta 365 días atrás. `hay_mas`.
--      Usa fn_fert_estado_campo para dar la misma forma y las mismas reglas de permiso (un solo lugar).
--   3. fn_fert_turno_completo(p_turno): TODO el plan, las aplicaciones, los movimientos de sus documentos y la bitácora de
--      UN turno (al abrirlo en «Por turno» o al elegirlo en Aplicar).
--
-- Idempotente. Parche con pg_temp.parchar a _fert_estado_campo_base(date) (marcas «232:»).
-- Si se re-corre 91/99/100/112/116/131/152/165/170/197/228/230 (que redefinen la base) → volver a correr esta 232.
-- Reversa: volver a correr la última migración que redefine _fert_estado_campo_base (230) y
--   drop function public.fn_fert_historial(date, date); drop function public.fn_fert_turno_completo(uuid);
-- =====================================================================

do $$
begin
    if to_regprocedure('public._fert_estado_campo_base(date)') is null or to_regprocedure('public.fn_fert_estado_campo(date)') is null
       or to_regprocedure('public._fert_operacion_json(uuid)') is null then
        raise exception '232: faltan migraciones anteriores (99, 100, 165, 230).';
    end if;
end $$;

create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
    v_nuevo text := replace(p_nuevo, E'\r\n', E'\n');
    v_def   text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n     integer;
begin
    if position(p_marca in v_def) > 0 then
        return;   -- ya estaba parchada
    end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '232: en % se esperaba 1 aparición de «%» y hay %', p_fn, left(v_viejo, 80), v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '232: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- 1a · ventana por defecto de 45 días, a la medianoche de Honduras (antes: desde 30 días antes de la primera siembra, hasta 365)
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$v$    v_desde := greatest(
        coalesce(p_desde::timestamptz,
                 (select min(tc.fecha_siembra) - 30 from public.turnos_ciclo tc where tc.id = any(v_turnos))::timestamptz,
                 now() - interval '120 days'),
        now() - interval '365 days');$v$,
$n$    v_desde := greatest(
        coalesce(p_desde::timestamp at time zone 'America/Tegucigalpa',
                 (((now() at time zone 'America/Tegucigalpa')::date - 45)::timestamp) at time zone 'America/Tegucigalpa' /* 232:ventana */),
        now() - interval '365 days');$n$,
$m$232:ventana$m$);

-- 1b · el plan baja solo alrededor de hoy (el de un turno completo se pide al abrirlo)
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$v$            from public.fert_plan fp where fp.turno_ciclo_id = any(v_turnos)), '[]'::jsonb),$v$,
$n$            from public.fert_plan fp where fp.turno_ciclo_id = any(v_turnos)
               and fp.fecha between (now() at time zone 'America/Tegucigalpa')::date - 30 and (now() at time zone 'America/Tegucigalpa')::date + 30 /* 232:plan */), '[]'::jsonb),$n$,
$m$232:plan$m$);

select pg_temp.parchar('public._fert_estado_campo_base(date)',
$v$        'desde', v_desde,$v$,
$n$        'desde', v_desde,
        'plan_desde', (now() at time zone 'America/Tegucigalpa')::date - 30 /* 232:fechas-plan */,
        'plan_hasta', (now() at time zone 'America/Tegucigalpa')::date + 30,$n$,
$m$232:fechas-plan$m$);

-- 1c · el plan del núcleo cubre el mismo periodo que las aplicaciones (desde el inicio de la ventana hasta hoy+30)
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$v$               and fp.fecha between (now() at time zone 'America/Tegucigalpa')::date - 30 and (now() at time zone 'America/Tegucigalpa')::date + 30 /* 232:plan */), '[]'::jsonb),$v$,
$n$               and fp.fecha between (v_desde at time zone 'America/Tegucigalpa')::date and (now() at time zone 'America/Tegucigalpa')::date + 30 /* 232:plan-b */), '[]'::jsonb),$n$,
$m$232:plan-c$m$);
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$v$        'plan_desde', (now() at time zone 'America/Tegucigalpa')::date - 30 /* 232:fechas-plan */,$v$,
$n$        'plan_desde', (v_desde at time zone 'America/Tegucigalpa')::date /* 232:fechas-plan-b */,$n$,
$m$232:fechas-plan-b$m$);

-- 1d · la ventana pasa de 45 a 14 días (la producción tiene casi todo dentro de 45 días: no ahorraba)
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$v$((now() at time zone 'America/Tegucigalpa')::date - 45)::timestamp) at time zone 'America/Tegucigalpa' /* 232:ventana */),$v$,
$n$((now() at time zone 'America/Tegucigalpa')::date - 14)::timestamp) at time zone 'America/Tegucigalpa' /* 232:ventana-b */),$n$,
$m$232:ventana-b$m$);
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$v$(now() at time zone 'America/Tegucigalpa')::date + 30 /* 232:plan-b */), '[]'::jsonb),$v$,
$n$(now() at time zone 'America/Tegucigalpa')::date + 14 /* 232:plan-c */), '[]'::jsonb),$n$,
$m$232:plan-c$m$);
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$v$        'plan_hasta', (now() at time zone 'America/Tegucigalpa')::date + 30,$v$,
$n$        'plan_hasta', (now() at time zone 'America/Tegucigalpa')::date + 14 /* 232:plan-hasta-b */,
        'en_uso', coalesce((select jsonb_agg(distinct a.estacion_id) from public.fert_aplicaciones a
                             where a.estacion_id = any(v_est) and a.anulado_at is null
                               and a.fecha >= (now() at time zone 'America/Tegucigalpa')::date - 30), '[]'::jsonb) /* 232:en-uso */,$n$,
$m$232:plan-hasta-b$m$);

-- 2 · un tramo de historial anterior
create or replace function public.fn_fert_historial(p_desde date, p_hasta date)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_hoy date := (now() at time zone 'America/Tegucigalpa')::date;
    v     jsonb;
    v_est uuid[];
    v_ini timestamptz;
    v_hay boolean;
begin
    if p_desde is null or p_hasta is null or p_desde > p_hasta then
        raise exception 'Las fechas del historial no son válidas.' using errcode = '22023';
    end if;
    if p_hasta - p_desde > 92 then
        raise exception 'Pide el historial de a 92 días como máximo.' using errcode = '22023';
    end if;
    if p_desde < v_hoy - 365 then
        raise exception 'Lo anterior a 365 días ya está en AGL.' using errcode = '22023';
    end if;
    -- valida sesión y permiso «Ver» y entrega solo lo que esta persona puede ver (una sola regla)
    v := public.fn_fert_estado_campo(p_desde);
    v_est := array(select (e->>'id')::uuid from jsonb_array_elements(v->'estaciones') e);
    v_ini := p_desde::timestamp at time zone 'America/Tegucigalpa';
    v_hay := p_desde > v_hoy - 365 and (
                exists (select 1 from public.fert_movimientos m where m.estacion_id = any(v_est) and m.fecha_hora < v_ini)
             or exists (select 1 from public.fert_aplicaciones a where a.estacion_id = any(v_est) and a.fecha_hora < v_ini)
             or exists (select 1 from public.fert_recepciones r where r.estacion_id = any(v_est) and r.fecha_hora < v_ini));
    return jsonb_build_object(
        'desde', p_desde,
        'hasta', p_hasta,
        'hay_mas', v_hay,
        'plan', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(v->'plan') with ordinality x(e, n)
                           where (x.e->>'fecha')::date between p_desde and p_hasta), '[]'::jsonb),
        'movimientos', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(v->'movimientos') with ordinality x(e, n)
                                  where ((x.e->>'fecha_hora')::timestamptz at time zone 'America/Tegucigalpa')::date between p_desde and p_hasta), '[]'::jsonb),
        'recepciones', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(v->'recepciones') with ordinality x(e, n)
                                  where ((x.e->>'fecha_hora')::timestamptz at time zone 'America/Tegucigalpa')::date between p_desde and p_hasta), '[]'::jsonb),
        'aplicaciones', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(v->'aplicaciones') with ordinality x(e, n)
                                   where ((x.e->>'fecha_hora')::timestamptz at time zone 'America/Tegucigalpa')::date between p_desde and p_hasta), '[]'::jsonb),
        'bitacora_riego', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(v->'bitacora_riego') with ordinality x(e, n)
                                     where (x.e->>'fecha')::date between p_desde and p_hasta), '[]'::jsonb),
        'conteos', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(coalesce(v->'conteos', '[]'::jsonb)) with ordinality x(e, n)
                              where ((x.e->>'fecha_hora')::timestamptz at time zone 'America/Tegucigalpa')::date between p_desde and p_hasta), '[]'::jsonb),
        'envases_movimientos', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(coalesce(v->'envases_movimientos', '[]'::jsonb)) with ordinality x(e, n)
                                          where ((x.e->>'fecha_hora')::timestamptz at time zone 'America/Tegucigalpa')::date between p_desde and p_hasta), '[]'::jsonb),
        'devoluciones_bodega', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(coalesce(v->'devoluciones_bodega', '[]'::jsonb)) with ordinality x(e, n)
                                          where ((x.e->>'fecha_hora')::timestamptz at time zone 'America/Tegucigalpa')::date between p_desde and p_hasta), '[]'::jsonb),
        'correcciones_visibles', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(coalesce(v->'correcciones'->'visibles', '[]'::jsonb)) with ordinality x(e, n)
                                            where ((x.e->>'corregido_en')::timestamptz at time zone 'America/Tegucigalpa')::date between p_desde and p_hasta), '[]'::jsonb),
        'nombres', coalesce(v->'nombres', '{}'::jsonb)
    );
end $$;

revoke execute on function public.fn_fert_historial(date, date) from public, anon;
grant execute on function public.fn_fert_historial(date, date) to authenticated;

-- 3 · un turno completo
create or replace function public.fn_fert_turno_completo(p_turno uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_yo     uuid := (select auth.uid());
    v_est    uuid[];
    v_turnos uuid[];
    v_ids    uuid[];
begin
    if v_yo is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.' using errcode = '42501';
    end if;
    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego', 'ver')) then
        raise exception 'Tu rol no tiene «Ver» en Fertirriego.' using errcode = '42501';
    end if;
    -- los mismos turnos que ve en su estado (estaciones que puede ver, y los turnos activos de esas estaciones o de sus estaciones de práctica)
    v_est := array(select e.id from public.estaciones_riego e where e.activo and public.fn_fert_puede(e.id, 'ver') order by e.nombre);
    v_turnos := array(select tc.id from public.turnos_ciclo tc
                       where (tc.estacion_id = any(v_est) or tc.estacion_id in (select e9.prueba_de from public.estaciones_riego e9 where e9.id = any(v_est))) and tc.activo);
    if p_turno is null or not (p_turno = any(v_turnos)) then
        raise exception 'No tienes acceso a ese turno.' using errcode = '42501';
    end if;
    v_ids := array(select a.id from public.fert_aplicaciones a where a.turno_ciclo_id = p_turno and a.estacion_id = any(v_est));
    return jsonb_build_object(
        'turno_ciclo_id', p_turno,
        'plan', coalesce((
            select jsonb_agg(jsonb_build_object(
                'turno_ciclo_id', fp.turno_ciclo_id, 'fecha', fp.fecha, 'ddt', fp.ddt, 'material_id', fp.material_id,
                'cantidad', fp.cantidad, 'horas_riego', fp.horas_riego) order by fp.fecha)
            from public.fert_plan fp where fp.turno_ciclo_id = p_turno), '[]'::jsonb),
        'aplicaciones', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', a.id, 'estacion_id', a.estacion_id, 'turno_ciclo_id', a.turno_ciclo_id, 'fecha', a.fecha,
                'fecha_hora', a.fecha_hora, 'ejecutor_id', a.ejecutor_id, 'ejecutor2_id', a.ejecutor2_id,
                'comentario', a.comentario, 'registrado_por', a.registrado_por, 'anulado_at', a.anulado_at,
                'motivo_anulacion', a.motivo_anulacion,
                'ddt_plan', a.ddt_plan, 'fecha_plan', a.fecha_plan, 'extra', a.extra, 'ddt_real', a.ddt_real, 'historica', coalesce(a.historica, false),
                'lineas', (select jsonb_agg(jsonb_build_object('material_id', d.material_id, 'cantidad', d.cantidad, 'en_plan', d.en_plan))
                           from public.fert_aplicaciones_detalle d where d.aplicacion_id = a.id),
                'operacion', public._fert_operacion_json(a.id)) order by a.fecha_hora)
            from public.fert_aplicaciones a where a.id = any(v_ids)), '[]'::jsonb),
        'movimientos', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', m.id, 'cursor', m.cursor, 'estacion_id', m.estacion_id, 'material_id', m.material_id,
                'tipo', m.tipo, 'cantidad', m.cantidad, 'fecha_hora', m.fecha_hora, 'turno_ciclo_id', m.turno_ciclo_id,
                'documento_tipo', m.documento_tipo, 'documento_id', m.documento_id, 'anula_id', m.anula_id,
                'registrado_por', m.registrado_por) order by m.fecha_hora, m.cursor)
            from public.fert_movimientos m
            where m.estacion_id = any(v_est) and (m.turno_ciclo_id = p_turno or m.documento_id = any(v_ids))), '[]'::jsonb),
        'bitacora_riego', coalesce((
            select jsonb_agg(jsonb_build_object(
                'turno_ciclo_id', b.turno_ciclo_id, 'fecha', b.fecha, 'horas_fertilizacion', b.horas_fertilizacion,
                'horas_riego', b.horas_riego, 'hora_inicio', b.hora_inicio, 'hora_fin', b.hora_fin,
                'ejecutor_id', b.ejecutor_id, 'ejecutor2_id', b.ejecutor2_id, 'comentario', b.comentario,
                'ppm_cloro_cabezal', b.ppm_cloro_cabezal, 'ppm_cloro_campo', b.ppm_cloro_campo, 'pct_fertilizacion', b.pct_fertilizacion))
            from public.fert_bitacora_riego b where b.turno_ciclo_id = p_turno and b.estacion_id = any(v_est)), '[]'::jsonb),
        'nombres', coalesce((
            select jsonb_object_agg(p.id, p.nombre) from public.perfiles p
             where p.id in (select a.registrado_por from public.fert_aplicaciones a where a.id = any(v_ids)
                            union select a.ejecutor_id from public.fert_aplicaciones a where a.id = any(v_ids)
                            union select a.ejecutor2_id from public.fert_aplicaciones a where a.id = any(v_ids)
                            union select o.perfil_id from public.fert_operaciones o where o.id = any(v_ids)
                            union select b.ejecutor_id from public.fert_bitacora_riego b where b.turno_ciclo_id = p_turno)), '{}'::jsonb)
    );
end $$;

revoke execute on function public.fn_fert_turno_completo(uuid) from public, anon;
grant execute on function public.fn_fert_turno_completo(uuid) to authenticated;
