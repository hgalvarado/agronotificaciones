-- 240 · prueba (rollback, solo desarrollo, fixture PROPIO): conteo sorpresa. Uso: psql -X -At -q -f pruebas/sql/240_conteo_sorpresa.sql → «OK»/«FALLA».
begin;
\ir _fixture_motores.sql
create or replace function pg_temp.intenta(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create or replace function pg_temp.op() returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
    insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, creado_en, inmediato, datos, resultado)
    values (v, 'recepcion', (select est from fx), (select auth.uid()), now(), false, '{}'::jsonb, 'ACEPTADO');
    return v;
end $$;
insert into public.permisos (rol_id, recurso, accion, permitido, alcance)
select (select rol_sup from fx), 'fertirriego', a, true, 'global'::public.alcance_permiso from unnest(array['ver','contar','pedir_conteo']) a
on conflict (rol_id, recurso, accion) do update set permitido = true, alcance = 'global';

insert into public.permisos (rol_id, recurso, accion, permitido, alcance)
select (select rol_noex from fx), 'fertirriego', a, true, 'global'::public.alcance_permiso from unnest(array['ver']) a
on conflict (rol_id, recurso, accion) do update set permitido = true, alcance = 'global';

-- el estacionero tiene saldo 100 del producto
select pg_temp.fx_como('noex');
select public._fert_mover(pg_temp.op(), (select est from fx), (select mat from fx), 'RECEPCION', 100, now(), null, 'recepcion', gen_random_uuid(), false, null);

-- 1) un estacionero sin el permiso no puede pedir un conteo
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_conteo_pedir(%L, null, null)', (select est from fx))) like '%No tienes permiso%', '1: sin permiso no se pide');
-- 2) el administrador lo pide y sale la alerta
select pg_temp.fx_como('adm');
create temp table p2 as select public.fn_fert_conteo_pedir((select est from fx), null, 'Cuenta todo') as id;
select pg_temp.fx_ok((select id from p2) is not null and exists (select 1 from public.alertas where clave = 'conteo|' || (select id from p2) and estado = 'abierta'), '2: pedido creado y alerta abierta');
-- 3) no se pide otro mientras haya uno pendiente
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_conteo_pedir(%L, null, null)', (select est from fx))) like '%Ya hay un conteo%', '3: un solo pendiente por estación');
-- 4) el estacionero ve los productos SIN saldo del sistema
select pg_temp.fx_como('noex');
create temp table v4 as select public.fn_fert_conteo_pendientes((select est from fx)) as j;
select pg_temp.fx_ok(jsonb_array_length((select j from v4)) = 1 and (select j from v4)::text not like '%saldo%' and (select j from v4)::text not like '%sistema%', '4: el estacionero ve el pedido sin ninguna cifra del sistema');
-- 4b) (243) solo el TITULAR: otra persona de la estación (con permisos) no lo ve, no lo responde, y la alerta va dirigida al titular
select pg_temp.fx_como('sup');
select pg_temp.fx_ok(public.fn_fert_conteo_pendientes((select est from fx)) = '[]'::jsonb, '4b: quien no es titular no ve el pedido');
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_conteo_responder(%L, ''[]''::jsonb, null)', (select id from p2))) like '%titular%', '4c: quien no es titular no lo responde');
select pg_temp.fx_como('adm');
select pg_temp.fx_ok((select datos->>'solo_perfil' from public.alertas where clave = 'conteo|' || (select id from p2)) = (select noex::text from fx), '4d: la alerta va dirigida solo al titular');
select pg_temp.fx_como('noex');
-- 5) no puede ver la revisión
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_conteo_revision(%L)', (select est from fx))) like '%No tienes permiso%', '5: el estacionero no ve la revisión');
-- 6) conteo que NO cuadra: no cambia el saldo y no revela el resultado
create temp table s6 as select (select s.disponible from public.fert_saldos s where s.estacion_id = (select est from fx) and s.material_id = (select mat from fx)) as antes;
create temp table r6 as select public.fn_fert_conteo_responder((select id from p2),
    (select jsonb_agg(jsonb_build_object('material_id', material_id, 'cantidad_real', 90)) from public._fert_conteo_productos((select est from fx), null)), 'faltan 10') as j;
select pg_temp.fx_ok((select j from r6)::text = '{"enviado": true}'
    and (select s.disponible from public.fert_saldos s where s.estacion_id = (select est from fx) and s.material_id = (select mat from fx)) = (select antes from s6), '6: la diferencia NO cambia el saldo y el estacionero no ve el resultado');
-- 7) queda en DIFERENCIA y se cierra la alerta del pedido y se abre la del administrador
select pg_temp.fx_como('adm');
select pg_temp.fx_ok((select estado from public.fert_conteo_pedidos where id = (select id from p2)) = 'DIFERENCIA'
    and not exists (select 1 from public.alertas where clave = 'conteo|' || (select id from p2) and estado = 'abierta')
    and exists (select 1 from public.alertas where clave = 'conteodif|' || (select id from p2) and estado = 'abierta'), '7: DIFERENCIA, alerta al estacionero cerrada y alerta al administrador abierta');
-- 8) la revisión trae la diferencia -10
create temp table v8 as select public.fn_fert_conteo_revision((select est from fx)) as j;
select pg_temp.fx_ok(((select j from v8)->'pedidos'->0->'lineas'->0->>'diferencia')::numeric = -10, '8: la revisión trae la diferencia por producto');
-- 9) un jefe con el permiso no resuelve (solo el administrador)
select pg_temp.fx_como('sup');
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_conteo_resolver(%L, %L, ''x'', false)', (select id from p2), (select mat from fx))) like '%Solo el administrador%', '9: solo el administrador resuelve');
-- 10) sin causa no se resuelve
select pg_temp.fx_como('adm');
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_conteo_resolver(%L, %L, '' '', true)', (select id from p2), (select mat from fx))) like '%causa%', '10: sin causa no se resuelve');
-- 11) con causa y ajustando: el saldo pasa a lo contado y el pedido queda RESUELTO
select public.fn_fert_conteo_resolver((select id from p2), (select mat from fx), 'Entrega sin registrar', true);
select pg_temp.fx_ok((select s.disponible from public.fert_saldos s where s.estacion_id = (select est from fx) and s.material_id = (select mat from fx)) = 90
    and (select estado from public.fert_conteo_pedidos where id = (select id from p2)) = 'RESUELTO'
    and not exists (select 1 from public.alertas where clave = 'conteodif|' || (select id from p2) and estado = 'abierta'), '11: se ajusta a lo contado, queda RESUELTO y se cierra la alerta');
-- 12) un conteo que cuadra se cierra solo; cancelar un pendiente
create temp table p12 as select public.fn_fert_conteo_pedir((select est from fx), null, null) as id;
select pg_temp.fx_como('noex');
select public.fn_fert_conteo_responder((select id from p12),
    (select jsonb_agg(jsonb_build_object('material_id', material_id, 'cantidad_real', 90)) from public._fert_conteo_productos((select est from fx), null)), null);
select pg_temp.fx_ok((select estado from public.fert_conteo_pedidos where id = (select id from p12)) = 'CUADRA', '12: si cuadra, el pedido se cierra solo');
select pg_temp.fx_como('adm');
create temp table p13 as select public.fn_fert_conteo_pedir((select est from fx), null, null) as id;
select public.fn_fert_conteo_cancelar((select id from p13));
select pg_temp.fx_ok((select estado from public.fert_conteo_pedidos where id = (select id from p13)) = 'CANCELADO'
    and not exists (select 1 from public.alertas where clave = 'conteo|' || (select id from p13) and estado = 'abierta'), '13: cancelar cierra el pedido y su alerta');
-- 13b) el estacionero NO tiene el permiso «Contar» y aun así responde (el botón normal sigue oculto)
select pg_temp.fx_ok(not exists (select 1 from public.permisos where rol_id = (select rol_noex from fx) and recurso = 'fertirriego' and accion = 'contar' and permitido), '13b: el estacionero de la prueba no tiene Contar');
-- 14) faltan productos por contar
create temp table p14 as select public.fn_fert_conteo_pedir((select est from fx), null, null) as id;
select pg_temp.fx_como('noex');
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_conteo_responder(%L, ''[]''::jsonb, null)', (select id from p14))) like '%Escribe lo que contaste%', '14: no se envía vacío');
rollback;
