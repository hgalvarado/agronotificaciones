-- 252 · prueba (rollback, solo desarrollo, fixture PROPIO): «Corregir» en una estación «sin negativos» se revisa con el saldo FINAL.
-- Uso: psql -X -At -q -f pruebas/sql/252_corregir_saldo_final.sql → «OK»/«FALLA».
begin;
\ir _fixture_motores.sql
create or replace function pg_temp.intenta(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
insert into public.permisos (rol_id, recurso, accion, permitido, alcance)
select (select rol_noex from fx), 'fertirriego', a, true, 'global'::public.alcance_permiso from unnest(array['ver','recibir','registrar','corregir','anular']) a
on conflict (rol_id, recurso, accion) do update set permitido = true, alcance = 'global';

create temp table k as select
    (select id from public.materiales where fertirriego and activo and id <> (select mat from fx) order by codigo limit 1) as mat2,
    (select id from public.fert_choferes order by id limit 1) as chofer,
    gen_random_uuid() as doc1, gen_random_uuid() as doc2, gen_random_uuid() as doc3, gen_random_uuid() as doc4, gen_random_uuid() as doc5;
create or replace function pg_temp.rec(p_cant numeric, p_mat uuid default null) returns jsonb language sql as $$
    select jsonb_build_object('estacion_id', (select est from fx), 'chofer_id', (select chofer from k),
        'lineas', jsonb_build_array(jsonb_build_object('material_id', coalesce(p_mat, (select mat from fx)), 'cantidad', p_cant))) $$;
create or replace function pg_temp.saldo(p_mat uuid default null) returns numeric language sql as $$
    select coalesce((select disponible from public.fert_saldos where estacion_id = (select est from fx)
                      and material_id = coalesce(p_mat, (select mat from fx))), 0) $$;
create or replace function pg_temp.corregir(p_doc uuid, p_datos jsonb, p_id uuid) returns text language sql as $$
    select pg_temp.intenta(format('select public.fn_fert_corregir(%L, %L, %L::jsonb, %L, %L)', 'recepcion', p_doc, p_datos,
                                  'La cantidad estaba mal digitada', p_id)) $$;
create or replace function pg_temp.alerta() returns integer language sql as $$
    select count(*)::int from public.alertas where tipo = 'saldo_negativo' and estado = 'abierta'
       and clave like 'saldoneg|' || (select est from fx) || '|%' $$;

-- datos: se reciben 97, se usan 35 (quedan 62) y el administrador marca la estación
select pg_temp.fx_como('noex');
create temp table e0 as select pg_temp.fx_enviar('recepcion', pg_temp.rec(97), (select doc1 from k)) as r;
select pg_temp.fx_ok(pg_temp.saldo() = 97, '0: entra la recepción de 97', (select r::text from e0));
do $$ declare v uuid := gen_random_uuid(); begin
    insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, creado_en, inmediato, datos, resultado)
    values (v, 'aplicacion', (select est from fx), (select noex from fx), now(), false, '{}'::jsonb, 'ACEPTADO');
    perform public._fert_mover(v, (select est from fx), (select mat from fx), 'APLICACION', -35, now(), null, 'aplicacion', gen_random_uuid(), false, null);
end $$;
select pg_temp.fx_como('adm');
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_sin_negativos(%L, true)', (select est from fx))) = 'ok', '0b: estación marcada');

-- 1) el caso de Zamora: 97 -> 93 con 62 en bodega
select pg_temp.fx_como('noex');
create temp table r1 as select pg_temp.corregir((select doc1 from k), pg_temp.rec(93), (select doc2 from k)) as r;
select pg_temp.fx_ok((select r from r1) = 'ok' and pg_temp.saldo() = 58, '1: el estacionero corrige 97→93 y queda 58', (select r from r1));
select pg_temp.fx_ok(not exists (select 1 from public.fert_correcciones where documento_nuevo = (select doc2 from k) and 'SALDO_NEGATIVO' = any(observaciones))
                     and pg_temp.alerta() = 0, '1b: sin observación ni alerta de saldo negativo');
-- 2) si el resultado FINAL queda negativo, se rechaza y no cambia nada
create temp table r2 as select pg_temp.corregir((select doc2 from k), pg_temp.rec(30), (select doc3 from k)) as r;
select pg_temp.fx_ok((select r from r2) like 'No alcanza el saldo%' and pg_temp.saldo() = 58
                     and (select anulado_at is null from public.fert_recepciones where id = (select doc2 from k)),
                     '2: corregir a 30 se rechaza y el original queda intacto', (select r from r2));
-- 3) cambiar de producto cuando el primero ya se usó
create temp table r3 as select pg_temp.corregir((select doc2 from k), pg_temp.rec(93, (select mat2 from k)), (select doc3 from k)) as r;
select pg_temp.fx_ok((select r from r3) like 'No alcanza el saldo%' and pg_temp.saldo() = 58 and pg_temp.saldo((select mat2 from k)) = 0,
                     '3: cambiar de producto se rechaza', (select r from r3));
-- 4) «Anular» suelto sigue rechazado, con un mensaje que manda a «Corregir»
create temp table r4 as select pg_temp.fx_enviar('anulacion', jsonb_build_object('estacion_id', (select est from fx),
    'documento_tipo', 'recepcion', 'documento_id', (select doc2 from k), 'motivo', 'prueba de anular')) as r;
select pg_temp.fx_ok((select r->>'estado' from r4) = 'RECHAZADO' and (select r->>'mensaje' from r4) like 'No alcanza el saldo%usa «Corregir»%' and pg_temp.saldo() = 58,
                     '4: anular suelto se rechaza y explica qué hacer', (select r::text from r4));
-- 4b) corregir una APLICACIÓN: en la estación quedan 58
insert into public.turnos_ciclo
select (jsonb_populate_record(t, jsonb_build_object('id', gen_random_uuid(), 'agl_id', 'QA-252', 'estacion_id', (select est from fx),
        'zona_id', (select zona from fx), 'activo', true, 'archivado_at', null))).* from public.turnos_ciclo t where t.activo limit 1;
insert into public.permisos (rol_id, recurso, accion, permitido, alcance)
select (select rol_noex from fx), 'fertirriego', 'aplicar', true, 'global'::public.alcance_permiso on conflict (rol_id, recurso, accion) do update set permitido = true, alcance = 'global';
create temp table ap as select gen_random_uuid() as a1, gen_random_uuid() as a2, gen_random_uuid() as a3,
    (select id from public.turnos_ciclo where agl_id = 'QA-252') as turno;
create or replace function pg_temp.apl(p_cant numeric) returns jsonb language sql as $$
    select jsonb_build_object('estacion_id', (select est from fx), 'turno_ciclo_id', (select turno from ap), 'extra', true,
        'fecha', (select hoy from fx)::text, 'lineas', jsonb_build_array(jsonb_build_object('material_id', (select mat from fx), 'cantidad', p_cant))) $$;
create or replace function pg_temp.corregir_apl(p_doc uuid, p_cant numeric, p_id uuid) returns text language sql as $$
    select pg_temp.intenta(format('select public.fn_fert_corregir(%L, %L, %L::jsonb, %L, %L)', 'aplicacion', p_doc, pg_temp.apl(p_cant),
                                  'La cantidad estaba mal digitada', p_id)) $$;
create temp table a0 as select pg_temp.fx_enviar('aplicacion', pg_temp.apl(50), (select a1 from ap)) as r;
select pg_temp.fx_ok(pg_temp.saldo() = 8, '4b: se aplican 50 y quedan 8', (select r::text from a0));
create temp table a4 as select pg_temp.corregir_apl((select a1 from ap), 55, (select a2 from ap)) as r;
select pg_temp.fx_ok((select r from a4) = 'ok' and pg_temp.saldo() = 3, '4c: corregir la aplicación de 50 a 55 (alcanza) se acepta', (select r from a4));
create temp table a5 as select pg_temp.corregir_apl((select a2 from ap), 90, (select a3 from ap)) as r;
select pg_temp.fx_ok((select r from a5) like 'No alcanza el saldo%' and pg_temp.saldo() = 3, '4d: a 90 (no alcanza) se rechaza', (select r from a5));
create temp table a6 as select pg_temp.corregir_apl((select a2 from ap), 0.5, (select a3 from ap)) as r;
select pg_temp.fx_ok((select r from a6) = 'ok' and pg_temp.saldo() = 57.5, '4e: bajar la aplicación se acepta', (select r from a6));
-- se deja la bodega en 58 como estaba
select pg_temp.fx_enviar('anulacion', jsonb_build_object('estacion_id', (select est from fx), 'documento_tipo', 'aplicacion',
    'documento_id', (select a3 from ap), 'motivo', 'fin de la prueba de aplicación'));

-- 5) el administrador sigue exento; su negativo REAL sí avisa, y al arreglarlo el aviso se cierra
select pg_temp.fx_como('adm');
create temp table r5 as select pg_temp.corregir((select doc2 from k), pg_temp.rec(10), (select doc3 from k)) as r;
select pg_temp.fx_ok((select r from r5) = 'ok' and pg_temp.saldo() = -25 and pg_temp.alerta() = 1, '5: el administrador puede dejar negativo y queda el aviso', (select r from r5));
create temp table r6 as select pg_temp.corregir((select doc3 from k), pg_temp.rec(93), (select doc4 from k)) as r;
select pg_temp.fx_ok((select r from r6) = 'ok' and pg_temp.saldo() = 58 and pg_temp.alerta() = 0, '6: al corregirlo el aviso se cierra', (select r from r6));
-- 7) estación SIN marcar: igual que antes (acepta el negativo y avisa)
select pg_temp.fx_como('adm');
select pg_temp.fx_ok(pg_temp.intenta(format('select public.fn_fert_sin_negativos(%L, false, %L)', (select est from fx), 'prueba')) = 'ok', '7a: se quita la marca');
select pg_temp.fx_como('noex');
create temp table r7 as select pg_temp.corregir((select doc4 from k), pg_temp.rec(10), (select doc5 from k)) as r;
select pg_temp.fx_ok((select r from r7) = 'ok' and pg_temp.saldo() = -25 and pg_temp.alerta() = 1, '7: sin marcar, se acepta y avisa', (select r from r7));
-- 8) estación SIN marcar (saldo -25), teléfono CON señal: nada se bloquea
create temp table ids as select gen_random_uuid() as r8, gen_random_uuid() as r9;
create temp table r8 as select pg_temp.fx_enviar('recepcion', pg_temp.rec(5), (select r8 from ids)) as r;
select pg_temp.fx_ok((select r->>'estado' from r8) <> 'RECHAZADO' and pg_temp.saldo() = -20, '8: entra una recepción aunque el saldo siga negativo', (select r::text from r8));
create temp table r9 as select pg_temp.fx_enviar('aplicacion', pg_temp.apl(10), (select r9 from ids)) as r;
select pg_temp.fx_ok((select r->>'estado' from r9) = 'ACEPTADO_CON_OBSERVACIONES' and pg_temp.saldo() = -30, '9: se aplica con saldo negativo y queda anotado', (select r::text from r9));
create temp table r10 as select pg_temp.fx_enviar('anulacion', jsonb_build_object('estacion_id', (select est from fx),
    'documento_tipo', 'recepcion', 'documento_id', (select r8 from ids), 'motivo', 'prueba sin marca')) as r;
select pg_temp.fx_ok((select r->>'estado' from r10) <> 'RECHAZADO' and pg_temp.saldo() = -35, '10: se puede anular sin marca', (select r::text from r10));
-- 11) estación MARCADA con saldo ya negativo (quedó así antes): lo que suma producto siempre entra
insert into public.fert_estacion_control (estacion_id, sin_negativos) values ((select est from fx), true)
on conflict (estacion_id) do update set sin_negativos = true;
create temp table r11 as select pg_temp.fx_enviar('recepcion', pg_temp.rec(5)) as r;
select pg_temp.fx_ok((select r->>'estado' from r11) <> 'RECHAZADO' and pg_temp.saldo() = -30, '11: en una marcada, recibir nunca se bloquea', (select r::text from r11));
create temp table r12 as select pg_temp.fx_enviar('aplicacion', pg_temp.apl(1)) as r;
select pg_temp.fx_ok((select r->>'estado' from r12) = 'RECHAZADO', '12: en una marcada, restar de más sigue rechazado', (select r::text from r12));
rollback;
