-- =====================================================================
-- 244 · ESTADO LIVIANO DE CAMPO: PERMISOS COMPLETOS (2026-12-21)
-- =====================================================================
-- Hallazgo del usuario (administrador, en producción): después de trabajar en Motores desaparecían «Corregir» y la pestaña «Revisar» de
-- Fertirriego. Causa: el teléfono baja el estado LIVIANO (Motores/Inyección) y lo mezcla sobre el completo; las estaciones del liviano
-- reemplazaban a las completas y NO traían los permisos `corregir`, `equipo` ni `revisar_saldos`. Arreglo en dos capas:
--   · teléfono (liviano.ts): lo que el liviano no trae de cada estación se conserva del estado completo;
--   · base (esta migración): el liviano trae los mismos permisos que el completo (misma expresión: el administrador siempre los tiene).
-- Idempotente (marca «244:»). Si se re-corre 165/228/235/238/242 (redefinen el liviano) → re-correr la 244.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
    v_nuevo text := replace(p_nuevo, E'\r\n', E'\n');
    v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n   integer;
begin
    if position(p_marca in v_def) > 0 then return; end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '244: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '244: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

select pg_temp.parchar('public.fn_fert_estado_campo_liviano(text)',
$p$                    'capacidad', public.fn_fert_puede(e.id, 'capacidad')),$p$,
$p$                    'capacidad', public.fn_fert_puede(e.id, 'capacidad'),
                    'corregir', public.fn_fert_puede(e.id, 'corregir') /* 244:permisos */,
                    'equipo', public._fert_puede_armar_equipo(e.id),
                    'revisar_saldos', (public.fn_es_admin() or public.fn_fert_puede(e.id, 'revisar_saldos'))),$p$,
$p$244:permisos$p$);
notify pgrst, 'reload schema';
