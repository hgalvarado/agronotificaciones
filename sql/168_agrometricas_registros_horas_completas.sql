-- =====================================================================
-- 168 · AGROMÉTRICAS · «REGISTROS DE PARÁMETROS» CON TODO LO DE LAS HORAS DE FERTIRRIEGO
-- =====================================================================
-- Pedido del usuario (2026-11-29, punto 3): en Registros de parámetros ver también el cloro en cinta y en cabezal, la hora de
-- inicio y de fin del riego (además de horas de riego, horas de fertilización y % de fertilización que ya traía la 126), e
-- imprimir un informe con gráficas.
--
-- Qué cambia: fn_agm_mis_registros (125/126) se PARCHA (pg_temp.parchar, por texto, idempotente con marca):
--   1) cada registro trae además ppm_cloro_campo (cloro en cinta, de Fertirriego), ppm_cloro_cabezal, hora_inicio y hora_fin
--      del MISMO turno y día (`fert_bitacora_riego`, clave turno_ciclo_id + fecha: una fila, sin sumar ni ponderar). Ya estaba
--      en el join; no se agrega ninguna consulta por fila.
--   2) un día SIN parámetros pero con solo cloro u horas de inicio/fin también sale como fila «solo horas».
-- Lo demás queda igual: mismos filtros, misma paginación, misma regla de quién ve qué (`_agm_puede_ver_registro`, zonal estricto
--   de la 156 y «Ver registros» de la 158/159). No se leen productos, cantidades ni ejecutores de Fertirriego.
--
-- Idempotente (sin DDL destructivo; sin UPDATE/DELETE). Requiere 99 (ppm de cloro), 112 y 126.
-- ÓRDENES: si se vuelve a correr la 125 o la 126 → correr la 168 DESPUÉS.
-- =====================================================================

do $$
begin
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'fert_bitacora_riego' and column_name = 'ppm_cloro_campo') then
        raise exception 'Falta la migración 99 (fert_bitacora_riego.ppm_cloro_campo). Córrela antes que la 168.';
    end if;
    if position('''solo_horas''' in pg_get_functiondef('public.fn_agm_mis_registros(jsonb)'::regprocedure)) = 0 then
        raise exception 'Falta la migración 126 (fn_agm_mis_registros con horas). Córrela antes que la 168.';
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
        return;
    end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '168: en % se esperaba 1 aparición de «%» y hay %', p_fn, left(v_viejo, 80), v_n;
    end if;
    execute replace(v_def, v_viejo, v_nuevo);
end $$;

-- 1 · columnas nuevas en cada registro
select pg_temp.parchar('public.fn_agm_mis_registros(jsonb)',
    $p$'horas_riego', b.horas_riego, 'horas_fertilizacion', b.horas_fertilizacion, 'pct_fertilizacion', b.pct_fertilizacion,$p$,
    $p$'horas_riego', b.horas_riego, 'horas_fertilizacion', b.horas_fertilizacion, 'pct_fertilizacion', b.pct_fertilizacion,
                   'ppm_cloro_campo', b.ppm_cloro_campo, 'ppm_cloro_cabezal', b.ppm_cloro_cabezal,
                   'hora_inicio', b.hora_inicio, 'hora_fin', b.hora_fin /* 168:horas */,$p$,
    '168:horas');

-- 2 · días con solo cloro u horas de inicio/fin también salen
select pg_temp.parchar('public.fn_agm_mis_registros(jsonb)',
    $p$where (b.horas_riego is not null or b.horas_fertilizacion is not null or b.pct_fertilizacion is not null)$p$,
    $p$where (b.horas_riego is not null or b.horas_fertilizacion is not null or b.pct_fertilizacion is not null
                or b.ppm_cloro_campo is not null or b.ppm_cloro_cabezal is not null
                or b.hora_inicio is not null or b.hora_fin is not null /* 168:dias */)$p$,
    '168:dias');

-- create or replace (dentro de parchar) conserva los permisos; se repiten por si acaso
revoke execute on function public.fn_agm_mis_registros(jsonb) from public, anon;
grant  execute on function public.fn_agm_mis_registros(jsonb) to authenticated;

do $$
declare v_def text := pg_get_functiondef('public.fn_agm_mis_registros(jsonb)'::regprocedure);
begin
    if position('168:horas' in v_def) = 0 or position('168:dias' in v_def) = 0 then
        raise exception '168: el parche no quedó aplicado.';
    end if;
end $$;
