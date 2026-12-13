-- Prueba de sql/225 en DESARROLLO (todo dentro de una transacción con ROLLBACK; filas «PRUEBA · ZV»). Correr desde esta carpeta:
--   psql "$SUPABASE_DB_URL_DESARROLLO" -A -f pruebas/sql/225_zona_registros.sql   (PGCLIENTENCODING=UTF8)
-- Esperado: T0=0; T2 tanques 1, labores 2, indice 1, iny 1; T4 igual; T5 iny «PRUEBA · ZV vieja» aun con temporada NULL.
\set ON_ERROR_STOP on
\set QUIET on
begin;
-- 0. Sin nada que cambiar: la 225 corre y no toca nada (no-op)
\ir ../../sql/225_registros_zona_vieja.sql
select 'T0 no-op (esperado 0)' as caso, count(*) as filas_log from respaldo.zona_registros_20261212;

-- 1. Montaje (todo PRUEBA · ZV, dentro de la transacción)
create temp table _ids (clave text primary key, id uuid);
insert into zonas (nombre) values ('PRUEBA · ZV nueva'), ('PRUEBA · ZV vieja');
insert into _ids select 'zn', id from zonas where nombre = 'PRUEBA · ZV nueva';
insert into _ids select 'zv', id from zonas where nombre = 'PRUEBA · ZV vieja';
-- estación que YA lleva la zona vieja (como tras publicar AGL) y otra que sigue en la nueva
insert into estaciones_riego (codigo, nombre, zona_id) select 'ZV1', 'PRUEBA · ZV est vieja', id from _ids where clave='zv';
insert into estaciones_riego (codigo, nombre, zona_id) select 'ZV2', 'PRUEBA · ZV est nueva', id from _ids where clave='zn';
insert into _ids select 'ev', id from estaciones_riego where nombre = 'PRUEBA · ZV est vieja';
insert into _ids select 'en', id from estaciones_riego where nombre = 'PRUEBA · ZV est nueva';
insert into turnos (codigo, nombre, zona_id, agl_id) select 'ZVT1', 'PRUEBA · ZV turno', id, 'ZVT1' from _ids where clave='zv';
-- turnos_ciclo: A (2026-27, estación vieja, zona copia nueva), B (2026-27, estación nueva), C (temporada pasada, estación vieja)
insert into turnos_ciclo (agl_id, turno_id, temporada, ciclo, estacion_id, zona_id)
select 'ZVA', (select id from turnos where codigo='ZVT1'), 'Temporada 2026-2027', 'Ciclo 1', (select id from _ids where clave='ev'), (select id from _ids where clave='zn');
insert into turnos_ciclo (agl_id, turno_id, temporada, ciclo, estacion_id, zona_id)
select 'ZVB', (select id from turnos where codigo='ZVT1'), 'Temporada 2026-2027', 'Ciclo 1', (select id from _ids where clave='en'), (select id from _ids where clave='zn');
insert into turnos_ciclo (agl_id, turno_id, temporada, ciclo, estacion_id, zona_id)
select 'ZVC', (select id from turnos where codigo='ZVT1'), 'Temporada 2025-2026', 'Ciclo 1', (select id from _ids where clave='ev'), (select id from _ids where clave='zn');
-- sin estación: el zona_id del turno manda (ya vieja) -> el registro con zona nueva debe cambiar
insert into turnos_ciclo (agl_id, turno_id, temporada, ciclo, estacion_id, zona_id)
select 'ZVD', (select id from turnos where codigo='ZVT1'), 'Temporada 2026-2027', 'Ciclo 1', null, (select id from _ids where clave='zv');
create temp table _tc as select agl_id, id from turnos_ciclo where agl_id in ('ZVA','ZVB','ZVC','ZVD');

-- tanques: T1 (estación vieja, copia nueva -> cambia), T2 (estación nueva, copia nueva -> igual), T3 (sin estación -> no se toca)
insert into mot_tanques (estacion_id, nombre, capacidad_gal, zona_id) select (select id from _ids where clave='ev'), 'PRUEBA · ZV T1', 100, (select id from _ids where clave='zn');
insert into mot_tanques (estacion_id, nombre, capacidad_gal, zona_id) select (select id from _ids where clave='en'), 'PRUEBA · ZV T2', 100, (select id from _ids where clave='zn');
insert into mot_tanques (estacion_id, nombre, capacidad_gal, zona_id) select null, 'PRUEBA · ZV T3', 100, (select id from _ids where clave='zn');

-- labores: R1 (A, cambia), R2 (B, igual), R3 (C temporada pasada, NO cambia), R4 (D sin estación, cambia), R5 (A con zona NULL, no se rellena)
insert into lab_catalogo (id, nombre, ddt) values ('ZVLAB', 'PRUEBA · ZV labor', 1);
insert into lab_registros (id, lote, labor_id, fecha, personas, area_mz, turno_ciclo_id, zona_id, temporada)
select gen_random_uuid(), 'PRUEBA · ZV R'||n, 'ZVLAB', current_date, 1, 1, (select id from _tc where agl_id = t),
       case when n=5 then null else (select id from _ids where clave='zn') end, case when t='ZVC' then 'Temporada 2025-2026' else 'Temporada 2026-2027' end
from (values (1,'ZVA'),(2,'ZVB'),(3,'ZVC'),(4,'ZVD'),(5,'ZVA')) v(n,t);
-- índice de crecimiento: I1 (A cambia), I2 (B igual), I3 (C pasada)
insert into agm_ic_registros (id, turno_ciclo_id, fecha, hojas, zona_id)
select gen_random_uuid(), (select id from _tc where agl_id = t), current_date, 5, (select id from _ids where clave='zn') from (values ('ZVA'),('ZVB'),('ZVC')) v(t);

-- inyección: se reapuntan 2 filas existentes de 2026-27 (en la transacción): una a la estación vieja sin lote, otra a un lote cuya zona ya es vieja
create temp table _iny as select id from iny_aplicaciones where temporada = 'Temporada 2026-2027' and zona_id is not null order by id limit 2;
select 'T1 filas iny usadas' as caso, count(*) from _iny;
create temp table _iny_orig as select a.id, a.zona_id, a.estacion_id, a.lote_temporada_id from iny_aplicaciones a join _iny using (id);
update iny_aplicaciones set estacion_id = (select id from _ids where clave='ev'), lote_temporada_id = null, zona_id = (select id from _ids where clave='zn')
 where id = (select id from _iny order by id limit 1);
update lotes_temporada set zona_id = (select id from _ids where clave='zv') where id = (select lote_temporada_id from _iny_orig where id = (select id from _iny order by id desc limit 1));
update iny_aplicaciones set zona_id = (select id from _ids where clave='zn')
 where id = (select id from _iny order by id desc limit 1);

create temp table _antes_tot as select
  (select count(*) from mot_tanques where zona_id is distinct from (select id from _ids where clave='zn')) as tanques_no_zn,
  (select count(*) from iny_aplicaciones) as iny, (select count(*) from lab_registros) as lab;

-- 2. Primera corrida
\ir ../../sql/225_registros_zona_vieja.sql
select 'T2 log tras 1a corrida' as caso, tabla, count(*) from respaldo.zona_registros_20261212 group by tabla order by tabla;
select 'T2 esperado: mot_tanques 1 (T1), lab_registros 2 (R1,R4), agm_ic_registros 1 (I1), iny_aplicaciones 2 (>=2 si lote real tenia otras filas)' as nota;
select 'T3 tanques' as caso, t.nombre, (select nombre from zonas z where z.id = t.zona_id) from mot_tanques t where t.nombre like 'PRUEBA · ZV%' order by t.nombre;
select 'T3 lab' as caso, r.lote, (select nombre from zonas z where z.id = r.zona_id) from lab_registros r where r.lote like 'PRUEBA · ZV%' order by r.lote;
select 'T3 ic' as caso, tc.agl_id, (select nombre from zonas z where z.id = r.zona_id) from agm_ic_registros r join turnos_ciclo tc on tc.id=r.turno_ciclo_id where tc.agl_id like 'ZV%' order by 2;
select 'T3 iny' as caso, a.id, (select nombre from zonas z where z.id = a.zona_id) from iny_aplicaciones a join _iny using (id) order by a.id;
select 'T3 respaldo con antes/despues' as caso, count(*) filter (where valor_antes is not null and valor_despues is not null and valor_antes <> valor_despues) as buenas, count(*) as total from respaldo.zona_registros_20261212;
create temp table _log1 as select tabla, pk, valor_antes, valor_despues from respaldo.zona_registros_20261212;

-- 3. Segunda corrida = idempotente
\ir ../../sql/225_registros_zona_vieja.sql
select 'T4 log tras 2a corrida (debe ser igual)' as caso, count(*) as filas, (select count(*) from _log1) as antes from respaldo.zona_registros_20261212;
select 'T4 tercera sin diferencias' as caso, (select count(*) from respaldo.zona_registros_20261212) = (select count(*) from _log1) as igual;
-- 4. Rama «lote»: la fila vuelve a su lote real (cuya zona ya es vieja) con copia nueva -> debe cambiar a la del lote
update iny_aplicaciones a set temporada = null, lote_temporada_id = o.lote_temporada_id, zona_id = (select id from _ids where clave='zn') from _iny_orig o where a.id = o.id and o.lote_temporada_id is not null;
select 'T5 lote orig no nulo' as caso, count(*) from _iny_orig where lote_temporada_id is not null;
\ir ../../sql/225_registros_zona_vieja.sql
select 'T5 iny con TEMPORADA NULL sigue la zona de su lote (esperado PRUEBA · ZV vieja)' as caso, (select nombre from zonas z where z.id = a.zona_id) from iny_aplicaciones a join _iny using (id);
select 'T5 log total' as caso, tabla, count(*) from respaldo.zona_registros_20261212 group by 2 order by 2;
rollback;
