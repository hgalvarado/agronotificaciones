-- 198 · Pruebas con ROLLBACK (no deja nada): motor de cada recepción/devolución, recálculo al cambiar la custodia, orden
-- corregido (idempotente y auditado), descarte por persona y avisos con neto 0 / compensados. Además escribe el fixture del
-- contrato SQL↔TS: \o pruebas/unit/fixtures/motores_motor_por_documento.json
-- Correr: psql -v ON_ERROR_STOP=1 -q -f pruebas/sql/198_motor_por_documento.sql   (desarrollo o réplica con la 198)
\set ON_ERROR_STOP 1
set client_min_messages = warning;
begin;
create temp table ok (n serial, caso text, pasa boolean);

-- escenario Espino: tanque T; A80 17/08 13:48 → 10/09 15:38; A84 30/10 10:32 → 28/11 11:33; A06 28/11 11:35 → …
select id as est from public.estaciones_riego limit 1 \gset
select gen_random_uuid() as t, gen_random_uuid() as perf \gset
select array_agg(id order by codigo) as eqs from (select e.id, e.codigo from public.equipos e where not exists (select 1 from public.mot_custodias c where c.equipo_id = e.id) order by e.codigo limit 3) q \gset
select (:'eqs'::uuid[])[1] as a80, (:'eqs'::uuid[])[2] as a84, (:'eqs'::uuid[])[3] as a06 \gset
insert into public.mot_tanques (id, estacion_id, nombre) values (:'t', :'est', 'QA198 Tanque');
insert into public.mot_custodias (equipo_id, ubicacion, estacion_id, tanque_id, desde, hasta) values
  (:'a80', 'ESTACION', :'est', :'t', '2026-08-17 13:48-06', '2026-09-10 15:38-06'),
  (:'a84', 'ESTACION', :'est', :'t', '2026-10-30 10:32-06', '2026-11-28 11:33-06');
-- documentos (operación + fila)
create temp table docs (id uuid, tipo text, fh timestamptz, gal numeric);
insert into docs values
  (gen_random_uuid(), 'recepcion', '2026-08-17 14:20-06', 100), (gen_random_uuid(), 'recepcion', '2026-09-07 14:02-06', 50),
  (gen_random_uuid(), 'devolucion', '2026-09-10 15:14-06', 43), (gen_random_uuid(), 'recepcion', '2026-10-30 10:35-06', 300),
  (gen_random_uuid(), 'recepcion', '2026-11-28 11:34-06', 10),   -- hueco de 2 minutos: solo tanque
  (gen_random_uuid(), 'recepcion', '2026-11-28 11:35-06', 20),   -- instante exacto de instalar A06 (aún no insertado)
  (gen_random_uuid(), 'recepcion', '2026-09-10 15:38-06', 5);    -- instante exacto de retirar A80: ya no es de A80
insert into public.fert_operaciones (id, tipo, perfil_id, resultado) select id, case tipo when 'recepcion' then 'diesel_recibir' else 'diesel_devolver' end, '00000000-0000-0000-0000-000000000000', 'ACEPTADO' from docs;
insert into public.mot_recepciones (id, tanque_id, estacion_id, galones, fecha_hora) select id, :'t', :'est', gal, fh from docs where tipo = 'recepcion';
insert into public.mot_devoluciones (id, tanque_id, estacion_id, galones, fecha_hora, destino, motivo) select id, :'t', :'est', gal, fh, 'SUMINISTROS', 'QA' from docs where tipo = 'devolucion';

insert into ok (caso, pasa) select 'recepción 17/08 y 07/09 y devolución 10/09 → A80',
  (select count(*) from public.mot_doc_motor dm join docs d on d.id = dm.documento_id where d.fh < '2026-09-10 15:38-06' and dm.motor_equipo_id = :'a80') = 3;
insert into ok (caso, pasa) select 'recepción 30/10 → A84', (select dm.motor_equipo_id from public.mot_doc_motor dm join docs d on d.id = dm.documento_id where d.gal = 300) = :'a84';
insert into ok (caso, pasa) select 'instante exacto de retirar: ya no es del que se fue (solo tanque)', (select dm.motor_equipo_id from public.mot_doc_motor dm join docs d on d.id = dm.documento_id where d.gal = 5) is null;
insert into ok (caso, pasa) select 'hueco sin motor = solo tanque', (select dm.motor_equipo_id from public.mot_doc_motor dm join docs d on d.id = dm.documento_id where d.gal = 10) is null;
-- instalar A06 después: se recalcula el tanque (instante exacto de instalar SÍ cuenta)
insert into public.mot_custodias (equipo_id, ubicacion, estacion_id, tanque_id, desde) values (:'a06', 'ESTACION', :'est', :'t', '2026-11-28 11:35-06');
insert into ok (caso, pasa) select 'instalar recalcula: instante exacto de instalar → A06', (select dm.motor_equipo_id from public.mot_doc_motor dm join docs d on d.id = dm.documento_id where d.gal = 20) = :'a06';
-- anular la instalación de A84 (el disparador de la 147 borra su tramo): la recepción del 30/10 queda solo del tanque
delete from public.mot_custodias where equipo_id = :'a84' and tanque_id = :'t';
insert into ok (caso, pasa) select 'quitar tramo recalcula: 30/10 → solo tanque', (select dm.motor_equipo_id from public.mot_doc_motor dm join docs d on d.id = dm.documento_id where d.gal = 300) is null;
insert into public.mot_custodias (equipo_id, ubicacion, estacion_id, tanque_id, desde, hasta) values (:'a84', 'ESTACION', :'est', :'t', '2026-10-30 10:32-06', '2026-11-28 11:33-06');
insert into ok (caso, pasa) select 'volver a poner el tramo: 30/10 → A84', (select dm.motor_equipo_id from public.mot_doc_motor dm join docs d on d.id = dm.documento_id where d.gal = 300) = :'a84';
insert into ok (caso, pasa) select '_mot_motor_en = lo guardado (regla única)',
  not exists (select 1 from public.mot_doc_motor dm where dm.tanque_id = :'t' and public._mot_motor_en(dm.tanque_id, dm.instante) is distinct from dm.motor_equipo_id);

-- orden: la corrección es idempotente (correr el bloque otra vez no agrega filas) y auditada
insert into ok (caso, pasa) select 'orden: bitácora sin duplicados', (select count(*) = count(distinct documento_id) from public.mot_orden_correcciones);
insert into ok (caso, pasa) select 'orden: ninguna candidata «mover» pendiente', not exists (select 1 from public._mot_orden_candidatos() k where k.decision = 'mover'
   and not exists (select 1 from public.mot_orden_correcciones z where z.documento_id = k.documento_id));

-- descarte por persona
select set_config('request.jwt.claim.sub', :'perf', true);
select set_config('request.jwt.claims', json_build_object('sub', :'perf', 'role', 'authenticated')::text, true);
select public.fn_mot_descartar_aviso('aj|' || gen_random_uuid() || '|' || :'t', 58);
insert into ok (caso, pasa) select 'descarte guardado para la persona', (select count(*) from public.mot_avisos_descartados where perfil_id = :'perf') = 1;
do $$ begin perform public.fn_mot_descartar_aviso('basura', 1); raise exception 'no rechazó'; exception when sqlstate '22023' then null; end $$;
insert into ok (caso, pasa) values ('clave mala se rechaza', true);

-- avisos: +100 y −100 de dos operaciones se compensan; uno de +58 queda; descartado con 58 desaparece; con otro valor vuelve
select id as mat from public.materiales limit 1 \gset
create temp table ops (id uuid, cant numeric, fh timestamptz);
insert into ops values (gen_random_uuid(), 100, now() - interval '3 hour'), (gen_random_uuid(), -100, now() - interval '2 hour'), (gen_random_uuid(), 58, now() - interval '1 hour');
insert into public.fert_operaciones (id, tipo, perfil_id, resultado) select id, 'motor_realineo', '00000000-0000-0000-0000-000000000000', 'ACEPTADO' from ops;
insert into public.mot_movimientos (operacion_id, tanque_id, material_id, tipo, cantidad, fecha_hora, documento_tipo) select id, :'t', :'mat', 'AJUSTE_VISOR', cant, fh, 'motor_realineo' from ops;
select (select id from ops where cant = 58) as op58 \gset
insert into ok (caso, pasa) select 'avisos: +100/−100 compensados, queda +58',
  (select jsonb_agg(x->>'cantidad') from jsonb_array_elements(public._mot_avisos_ajuste_json(array[:'est'::uuid], (now() - interval '1 day')::date)) x where x->>'tanque_id' = :'t') = '["58.00"]'::jsonb;
select public.fn_mot_descartar_aviso('aj|' || :'op58' || '|' || :'t', 58);
insert into ok (caso, pasa) select 'avisos: descartado no vuelve',
  not exists (select 1 from jsonb_array_elements(public._mot_avisos_ajuste_json(array[:'est'::uuid], (now() - interval '1 day')::date)) x where x->>'tanque_id' = :'t');
update public.mot_avisos_descartados set valor = 57 where perfil_id = :'perf' and clave = 'aj|' || :'op58' || '|' || :'t';
insert into ok (caso, pasa) select 'avisos: si cambia el valor, vuelve',
  exists (select 1 from jsonb_array_elements(public._mot_avisos_ajuste_json(array[:'est'::uuid], (now() - interval '1 day')::date)) x where x->>'tanque_id' = :'t');

-- fixture del contrato: documentos del escenario con el motor que puso la base
\t on
\a on
\o pruebas/unit/fixtures/motores_motor_por_documento.json
select jsonb_pretty(jsonb_build_object(
  'estacion_id', :'est', 'tanque_id', :'t', 'a80', :'a80', 'a84', :'a84', 'a06', :'a06',
  'recepciones', (select jsonb_agg(jsonb_build_object('id', r.id, 'tanque_id', r.tanque_id, 'estacion_id', r.estacion_id, 'galones', r.galones,
                     'fecha_hora', r.fecha_hora, 'motor_equipo_id', dm.motor_equipo_id, 'anulado_at', null, 'registrado_por', null) order by r.fecha_hora)
                    from public.mot_recepciones r join public.mot_doc_motor dm on dm.documento_id = r.id where r.tanque_id = :'t'),
  'devoluciones', (select jsonb_agg(jsonb_build_object('id', d.id, 'tanque_id', d.tanque_id, 'estacion_id', d.estacion_id, 'galones', d.galones,
                     'fecha_hora', d.fecha_hora, 'destino', d.destino, 'motor_equipo_id', dm.motor_equipo_id, 'anulado_at', null))
                    from public.mot_devoluciones d join public.mot_doc_motor dm on dm.documento_id = d.id where d.tanque_id = :'t')));
\o
\t off
\a off
select n, caso, case when pasa then 'PASA' else 'FALLA' end from ok order by n;
select count(*) filter (where pasa) || '/' || count(*) as resultado from ok;
rollback;
