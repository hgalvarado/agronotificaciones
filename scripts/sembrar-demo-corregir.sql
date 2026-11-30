-- =====================================================================
-- DEMO de «Corregir» (sql/170) en la base de DESARROLLO, sobre «PRUEBA · DEMO Campo» (de scripts/sembrar-demo-campo.sql).
--   · d3a…0170: corrección del ADMINISTRADOR (silenciosa): la aplicación DEMO 0005 deja de verse; queda la corregida.
--   · d3a…0171: corrección VISIBLE (se marca a mano silenciosa = false para poder verla): insignia «Corregido» en la
--     Bitácora y antes → después en el detalle de la aplicación DEMO 0006.
-- Idempotente (fn_fert_corregir responde «ya existía» con el mismo id). Se borra con scripts/borrar-demo-campo.sql.
-- Uso:  psql "$SUPABASE_DB_URL_DESARROLLO" -v ON_ERROR_STOP=1 -f scripts/sembrar-demo-corregir.sql
-- =====================================================================
\set ON_ERROR_STOP 1
select set_config('request.jwt.claim.sub', '242d3401-cbc6-47b6-8272-91ce3533f24d', false);
set client_min_messages = warning;

select fn_fert_corregir('aplicacion', 'd3a00000-0000-4000-8000-000000000005',
    jsonb_build_object('turno_ciclo_id', a.turno_ciclo_id, 'fecha', a.fecha - 1, 'extra', true, 'ejecutor_id', a.ejecutor_id,
                       'lineas', jsonb_build_array(jsonb_build_object('material_id', '8ad99410-1296-46b1-822d-46dd0f3a0b28', 'cantidad', 40),
                                                   jsonb_build_object('material_id', '3854ce2b-5ac8-42b2-b8fe-d0c53ebd9621', 'cantidad', 10))),
    'DEMO · la dosis era 40 y fue el día anterior', 'd3a00000-0000-4000-8000-000000000170')
  from fert_aplicaciones a where a.id = 'd3a00000-0000-4000-8000-000000000005' and a.anulado_at is null;

select fn_fert_corregir('aplicacion', 'd3a00000-0000-4000-8000-000000000006',
    jsonb_build_object('turno_ciclo_id', a.turno_ciclo_id, 'fecha', a.fecha, 'extra', true, 'ejecutor_id', a.ejecutor_id,
                       'lineas', jsonb_build_array(jsonb_build_object('material_id', '7fde9617-6cca-4555-9d47-553ad46864aa', 'cantidad', 35))),
    'DEMO · se aplicaron 35, no 30', 'd3a00000-0000-4000-8000-000000000171')
  from fert_aplicaciones a where a.id = 'd3a00000-0000-4000-8000-000000000006' and a.anulado_at is null;

-- la segunda se deja VISIBLE (como si la hubiera hecho alguien con «Corregir» que no es administrador)
update fert_correcciones set silenciosa = false
 where documento_nuevo = 'd3a00000-0000-4000-8000-000000000171' and silenciosa;

select documento_nuevo, silenciosa, campos, motivo from fert_correcciones where documento_nuevo::text like 'd3a00000-0000-4000-8000-%' order by 1;
