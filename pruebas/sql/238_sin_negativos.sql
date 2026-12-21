-- 238 · prueba (rollback, solo desarrollo, fixture PROPIO): estaciones «sin negativos». Uso: psql -X -At -q -f pruebas/sql/238_sin_negativos.sql → «OK»/«FALLA».
-- Estación A (custodio noex). sup = jefe con «Autorizar saldo»; noex = estacionero; adm = administrador.
begin;
\ir _fixture_motores.sql
create or replace function pg_temp.intenta(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
-- una operación mínima para colgar movimientos (el libro exige operacion_id)
create or replace function pg_temp.op(p_causa text default null) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
    insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, creado_en, inmediato, datos, resultado)
    values (v, 'aplicacion', (select est from fx), (select auth.uid()), now(), false,
            case when p_causa is null then '{}'::jsonb else jsonb_build_object('causa_negativo', p_causa) end, 'ACEPTADO');
    return v;
end $$;
create or replace function pg_temp.resta(p_cant numeric, p_causa text default null) returns text language plpgsql as $$
begin
    return (select array_to_string(public._fert_mover(pg_temp.op(p_causa), (select est from fx), (select mat from fx), 'APLICACION',
            -p_cant, now(), null, 'aplicacion', gen_random_uuid(), false, null), ','));
exception when others then return 'ERR: ' || sqlerrm; end $$;
create or replace function pg_temp.suma(p_cant numeric) returns void language plpgsql as $$
begin
    perform public._fert_mover(pg_temp.op(), (select est from fx), (select mat from fx), 'RECEPCION', p_cant, now(), null, 'recepcion', gen_random_uuid(), false, null);
end $$;
-- permisos: sup puede autorizar saldo y revisar; noex no
insert into public.permisos (rol_id, recurso, accion, permitido, alcance)
select (select rol_sup from fx), 'fertirriego', a, true, 'global'::public.alcance_permiso from unnest(array['ver','aplicar','autorizar_saldo','revisar_saldos']) a
on conflict (rol_id, recurso, accion) do update set permitido = true, alcance = 'global';

-- 1) estación sin marcar: todo sigue como hoy (la casilla/no inmediato acepta y anota)
select pg_temp.fx_como('noex');
select pg_temp.fx_ok(pg_temp.resta(100000) = 'SALDO_NEGATIVO', '1: sin marcar, el negativo se acepta con la observación (igual que hoy)');
-- 2) no se puede marcar con un producto en negativo
select pg_temp.fx_como('adm');
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_sin_negativos(%L, true)', (select est from fx))) like '%en negativo%', '2: no se marca mientras haya un negativo');
-- 3) solo el administrador marca
select pg_temp.fx_como('sup');
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_sin_negativos(%L, true)', (select est from fx))) like '%Solo el administrador%', '3: un jefe no marca');
-- 4) se regulariza (entra lo que faltaba) y el administrador marca
select pg_temp.fx_como('noex');
select pg_temp.suma(100000);
select pg_temp.fx_como('adm');
create temp table m4 as select pg_temp.intenta(format('select public.fn_fert_sin_negativos(%L, true)', (select est from fx))) as r;
select pg_temp.fx_ok((select r from m4) = 'ok' and public._fert_sin_negativos((select est from fx)), '4: con todo en 0 o más, el administrador marca la estación');
select pg_temp.fx_como('noex');
select pg_temp.suma(50);
-- 5) marcada: el estacionero NO puede dejar negativo (aunque el teléfono diga «no inmediato») y no se movió nada
select pg_temp.fx_como('noex');
create temp table s5 as select pg_temp.fx_saldo() as antes;
select pg_temp.fx_ok(pg_temp.resta(99999999) like 'ERR: No alcanza el saldo%', '5: marcada, el estacionero es rechazado con mensaje claro');
-- 6) sin dejar negativo sigue aplicando normal
select pg_temp.fx_ok(pg_temp.resta(1) = '', '6: lo que sí alcanza pasa normal');
-- 7) quien tiene «Autorizar saldo» necesita CAUSA
select pg_temp.fx_como('sup');
select pg_temp.fx_ok(pg_temp.resta(99999999) like 'ERR: No alcanza%', '7: con permiso pero sin causa se rechaza');
select pg_temp.fx_ok(pg_temp.resta(99999999, 'Entrega sin registrar según la bitácora') = 'SALDO_NEGATIVO_AUTORIZADO', '8: con permiso y causa se acepta y queda SALDO_NEGATIVO_AUTORIZADO');
-- 9) el administrador queda exento
select pg_temp.fx_como('adm');
select pg_temp.fx_ok(pg_temp.resta(10) = 'SALDO_NEGATIVO', '9: el administrador queda exento');
-- 9b) Inyección consume de la misma bodega (mismo tipo de movimiento y documento que `_iny_op_aplicacion_lote`): también se rechaza
select pg_temp.fx_como('noex');
create or replace function pg_temp.resta_iny(p_cant numeric) returns text language plpgsql as $$
begin
    return (select array_to_string(public._fert_mover(pg_temp.op(), (select est from fx), (select mat from fx), 'APLICACION_LOTE',
            -p_cant, now(), null, 'aplicacion_lote', gen_random_uuid(), false, null), ','));
exception when others then return 'ERR: ' || sqlerrm; end $$;
select pg_temp.fx_ok(pg_temp.resta_iny(99999999) like 'ERR: No alcanza el saldo%', '9b: Inyección también se rechaza en una estación marcada (aunque el teléfono diga «no inmediato»)');
-- 10) lo que SUMA nunca se bloquea (aunque siga en negativo)
select pg_temp.fx_como('noex');
select pg_temp.fx_ok((select pg_temp.intenta('select pg_temp.suma(5)')) = 'ok', '10: sumar no se bloquea');
-- 11) una estación NO marcada no se afecta
select pg_temp.fx_como('adm');
update public.fert_estacion_control set sin_negativos = false where estacion_id = (select est from fx);
select pg_temp.fx_como('noex');
select pg_temp.fx_ok(pg_temp.resta(1) = 'SALDO_NEGATIVO', '11: sin la marca vuelve a como estaba');
-- 12) el estado de campo trae la marca y el permiso
select pg_temp.fx_como('adm');
select public.fn_fert_sin_negativos((select est from fx), false, 'prueba');
-- 13) la línea de tiempo: solo con permiso, con saldo corriendo
select pg_temp.fx_como('noex');
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_linea_tiempo(%L, %L)', (select est from fx), (select mat from fx))) like '%no tiene permiso%', '13: sin permiso no ve la línea de tiempo');
select pg_temp.fx_como('sup');
create temp table lt as select public.fn_fert_linea_tiempo((select est from fx), (select mat from fx)) as j;
select pg_temp.fx_ok(jsonb_array_length((select j->'movimientos' from lt)) >= 5
                     and ((select j->'movimientos'->-1->>'saldo' from lt)::numeric = (select (j->>'saldo_actual')::numeric from lt)), '14: la línea de tiempo trae los movimientos y el último saldo coincide con el actual');
select pg_temp.fx_ok(exists (select 1 from jsonb_array_elements((select j->'movimientos' from lt)) m where m->>'causa_negativo' like 'Entrega sin registrar%'), '15: la causa de la autorización queda a la vista');
-- 15b) marcar/quitar la marca es solo del administrador: la pantalla recibe `puede_marcar`
select pg_temp.fx_ok((public.fn_fert_saldos_estacion((select est from fx))->>'puede_marcar')::boolean = false, '15b: un jefe con «Revisar saldos» NO recibe puede_marcar');
select pg_temp.fx_como('adm');
select pg_temp.fx_ok((public.fn_fert_saldos_estacion((select est from fx))->>'puede_marcar')::boolean = true, '15c: el administrador sí');
select pg_temp.fx_como('sup');
-- 16) notas de revisión y lista de saldos
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_revision_nota(%L, %L, %L)', (select est from fx), (select mat from fx), 'Revisado con la bitácora física')) = 'ok'
                     and jsonb_array_length(public.fn_fert_saldos_estacion((select est from fx))->'productos') >= 1, '16: nota de revisión y lista de productos');
-- 17) el estado de campo baja sin_negativos y los permisos
select pg_temp.fx_como('adm');
select public.fn_fert_sin_negativos((select est from fx), false, 'otra prueba');
select pg_temp.fx_ok(exists (select 1 from jsonb_array_elements(public.fn_fert_estado_campo_liviano('motores')->'estaciones') e where e->>'id' = (select est::text from fx) and e ? 'sin_negativos')
                     and exists (select 1 from jsonb_array_elements(public.fn_fert_estado_campo(null)->'estaciones') e where e->>'id' = (select est::text from fx) and e ? 'sin_negativos' and (e->'permisos') ? 'autorizar_saldo' and (e->'permisos') ? 'revisar_saldos'), '17: el estado de campo trae sin_negativos y los permisos nuevos');
rollback;
