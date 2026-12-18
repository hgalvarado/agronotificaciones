-- =====================================================================
-- 231 · Motores: carga por partes (ya no baja toda la temporada de golpe)
--
--   Antes fn_mot_estado_campo() bajaba el historial desde el inicio de la temporada (45–400 días: ~570 KB y 566 registros
--   en producción) en CADA recarga de CADA teléfono; con muchos teléfonos a la vez se pasaba de los 8 s y salía
--   «canceling statement due to statement timeout».
--
--   1. fn_mot_estado_campo(p_desde): por defecto baja solo los ÚLTIMOS 21 DÍAS (con p_desde se sigue pudiendo pedir otra
--      fecha) y ahora devuelve `desde` (hasta qué fecha trae historial) para que el teléfono sepa qué tiene.
--   2. fn_mot_historial(p_desde, p_hasta): UN TRAMO de historial anterior (registros, recepciones, devoluciones, ajustes y
--      señales de esas fechas) que el teléfono pide al llegar al final del Historial, al elegir una fecha vieja o al
--      registrar un día pasado. Máximo 92 días por tramo y hasta 400 días atrás (lo anterior está en AGL).
--      `hay_mas` dice si hay algo todavía más viejo.
--
-- Idempotente. Parche con pg_temp.parchar a fn_mot_estado_campo(date) (marcas «231:»).
-- Si se re-corre 130/145/147/149/160/187/189/191/193/194/198/204 (que redefinen fn_mot_estado_campo) → volver a correr esta 231.
-- Reversa: volver a correr la última migración que redefine fn_mot_estado_campo (204) y `drop function public.fn_mot_historial(date, date)`.
-- =====================================================================

do $$
begin
    if to_regprocedure('public.fn_mot_estado_campo(date)') is null or to_regprocedure('public._mot_senales(uuid[], date, date)') is null then
        raise exception '231: faltan migraciones anteriores (130–204).';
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
        raise exception '231: en % se esperaba 1 aparición de «%» y hay %', p_fn, left(v_viejo, 80), v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '231: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- 1a · ventana por defecto: 21 días (antes: desde el inicio de la temporada, 45–400 días)
select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$v$    v_desde := coalesce(p_desde,
        (select greatest(least(t.fecha_inicio, v_hoy - 45), v_hoy - 400) from public.temporadas t where t.activa order by t.fecha_inicio desc limit 1),
        v_hoy - 45);$v$,
$n$    v_desde := coalesce(p_desde, v_hoy - 21 /* 231:ventana */);$n$,
$m$231:ventana$m$);

-- 1b · el teléfono necesita saber hasta qué fecha llega lo que bajó
select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$v$'reemplazos', public._mot_reemplazos_activos(v_ests) /* 160:reemplazos */,$v$,
$n$'desde', v_desde /* 231:desde */,
        'reemplazos', public._mot_reemplazos_activos(v_ests) /* 160:reemplazos */,$n$,
$m$231:desde$m$);

-- 2 · un tramo de historial anterior
create or replace function public.fn_mot_historial(p_desde date, p_hasta date)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_hoy  date := public._mot_dia(now());
    v      jsonb;
    v_ests uuid[];
    v_hay  boolean;
begin
    if p_desde is null or p_hasta is null or p_desde > p_hasta then
        raise exception 'Las fechas del historial no son válidas.' using errcode = '22023';
    end if;
    if p_hasta - p_desde > 92 then
        raise exception 'Pide el historial de a 92 días como máximo.' using errcode = '22023';
    end if;
    if p_desde < v_hoy - 400 then
        raise exception 'Lo anterior a 400 días ya está en AGL.' using errcode = '22023';
    end if;
    -- fn_mot_estado_campo exige el permiso «ver» y solo entrega lo que esta persona puede ver (mismas reglas, un solo lugar)
    v := public.fn_mot_estado_campo(p_desde);
    select coalesce(array_agg(e.id), '{}'::uuid[]) into v_ests
      from public.estaciones_riego e
     where public.fn_fert_puede(e.id, 'ver') or public._campo_estacion_en_alcance('motores', 'ver', e.id);
    v_hay := exists (select 1 from public.mot_registros r
                      where r.estacion_id = any(v_ests) and r.fecha < p_desde and coalesce(r.motivo_anulacion, '') <> '~SILENCIO~')
          or exists (select 1 from public.mot_recepciones r
                      where r.estacion_id = any(v_ests) and public._mot_dia(r.fecha_hora) < p_desde and coalesce(r.motivo_anulacion, '') <> '~SILENCIO~');
    return jsonb_build_object(
        'desde', p_desde,
        'hasta', p_hasta,
        'hay_mas', v_hay and p_desde > v_hoy - 400,
        'registros', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(v->'registros') with ordinality x(e, n)
                                where (x.e->>'fecha')::date <= p_hasta), '[]'::jsonb),
        'recepciones', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(v->'recepciones') with ordinality x(e, n)
                                  where public._mot_dia((x.e->>'fecha_hora')::timestamptz) between p_desde and p_hasta), '[]'::jsonb),
        'devoluciones', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(coalesce(v->'devoluciones', '[]'::jsonb)) with ordinality x(e, n)
                                   where public._mot_dia((x.e->>'fecha_hora')::timestamptz) between p_desde and p_hasta), '[]'::jsonb),
        'ajustes', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(coalesce(v->'ajustes', '[]'::jsonb)) with ordinality x(e, n)
                              where public._mot_dia((x.e->>'fecha_hora')::timestamptz) between p_desde and p_hasta), '[]'::jsonb),
        'senales', coalesce((select jsonb_agg(x.e order by x.n) from jsonb_array_elements(coalesce(v->'senales', '[]'::jsonb)) with ordinality x(e, n)
                              where (x.e->>'fecha')::date between p_desde and p_hasta), '[]'::jsonb),
        'personas', coalesce(v->'personas', '{}'::jsonb),
        'motores_hist', coalesce(v->'motores_hist', '[]'::jsonb)
    );
end $$;

revoke execute on function public.fn_mot_historial(date, date) from public, anon;
grant execute on function public.fn_mot_historial(date, date) to authenticated;
