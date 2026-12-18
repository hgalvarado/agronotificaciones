-- =====================================================================
-- 233 · Inyección: el resumen del teléfono (fn_iny_estado_campo) deja de preguntar permisos FILA POR FILA
--
--   Medido en producción (2026-12-18, administrador): 2.2 s por llamada (máximo visto 7.8 s). De esos 2.2 s, 1.7 s eran
--   `fn_fert_puede(estación, 'ver')` y `_iny_plan_de_prueba(estación)` evaluadas una vez por CADA fila del plan (1,435 filas) cuando
--   solo hay unas pocas estaciones distintas. El volumen no es el problema (110 aplicaciones, plan de 1,435 filas), por eso aquí
--   no hace falta cargar «por partes»: basta preguntar una vez por estación (regla de velocidad: sin función por fila).
--
--   El resultado es EXACTAMENTE el mismo: una fila del plan se ve si no tiene estación, o si la persona puede ver su estación
--   (o es el plan de la estación de la que cuelga una de prueba), solo que ahora la estación se decide una vez.
--
-- Idempotente. Parche con pg_temp.parchar a fn_iny_estado_campo(date) (marca «233:plan-estaciones»).
-- Si se re-corre 99/141/146/166/177 (que redefinen fn_iny_estado_campo) → volver a correr esta 233.
-- Reversa: volver a correr la última migración que redefine fn_iny_estado_campo (177).
-- =====================================================================

do $$
begin
    if to_regprocedure('public.fn_iny_estado_campo(date)') is null then
        raise exception '233: falta fn_iny_estado_campo(date) (migraciones anteriores).';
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
        raise exception '233: en % se esperaba 1 aparición de «%» y hay %', p_fn, left(v_viejo, 80), v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '233: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

select pg_temp.parchar('public.fn_iny_estado_campo(date)',
$v$where (p.estacion_id is null or public.fn_fert_puede(p.estacion_id, 'ver') or public._iny_plan_de_prueba(p.estacion_id))$v$,
$v$where (p.estacion_id is null
                    or p.estacion_id in (select ee.id from public.estaciones_riego ee   /* 233:plan-estaciones */
                                          where ee.id in (select pe.estacion_id from public.iny_plan pe where pe.estacion_id is not null group by pe.estacion_id)
                                            and (public.fn_fert_puede(ee.id, 'ver') or public._iny_plan_de_prueba(ee.id))))$v$,
'233:plan-estaciones');
