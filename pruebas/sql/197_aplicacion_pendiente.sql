-- 197 · prueba (rollback, solo desarrollo, fixture PROPIO): alerta «aplicación pendiente».
-- Uso: psql -X -At -q -f pruebas/sql/197_aplicacion_pendiente.sql → solo líneas «OK» (o «FALLA …»).
begin;
create temp table fx (hoy date, est uuid, tc uuid, mA uuid, mB uuid, yo uuid) on commit drop;
create function pg_temp.ok(c boolean, t text, d text default '') returns void language plpgsql as $$
begin raise notice '%', case when c then 'OK ' || t else 'FALLA ' || t || ' ' || d end; end $$;

insert into fx
select (now() at time zone 'America/Tegucigalpa')::date, gen_random_uuid(), gen_random_uuid(),
       (select id from public.materiales order by codigo limit 1),
       (select id from public.materiales order by codigo offset 1 limit 1),
       (select id from public.perfiles limit 1);

insert into public.estaciones_riego (id, codigo, nombre, activo, zona_id) select est, 'ZZ197', 'ZZ197 Estación', true, (select id from public.zonas limit 1) from fx;
insert into public.turnos (id, codigo, nombre, activo) values (gen_random_uuid(), 'ZZ197-T1', 'ZZ197', true);
insert into public.turnos_ciclo (id, agl_id, turno_id, temporada, ciclo, fecha_siembra, estacion_id, zona_id, activo)
select tc, 'ZZ197-TC', (select id from public.turnos where codigo = 'ZZ197-T1'), '2026-2027', 'Ciclo 1', hoy - 30, est,
       (select zona_id from public.estaciones_riego where id = est), true from fx;

-- plan: a(hoy-5) A100 · b(hoy-4) A100 · c(hoy-3) A50 + B20 · d(hoy-2) A10 · e(hoy+2) A10 · f(hoy-10) A10 · g(hoy-6) A10
insert into public.fert_plan (turno_ciclo_id, fecha, ddt, material_id, cantidad)
select tc, hoy + o, 30 + o, m, c from fx, (values
  (-5, 'A', 100), (-4, 'A', 100), (-3, 'A', 50), (-3, 'B', 20), (-2, 'A', 10), (2, 'A', 10), (-10, 'A', 10), (-6, 'A', 10)) v(o, p, c)
join lateral (select case v.p when 'A' then fx.mA else fx.mB end as m) x on true;

create function pg_temp.aplicar(p_fecha date, p_fplan date, p_mat uuid, p_cant numeric, p_extra boolean default false) returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid(); f record;
begin
  select * into f from fx;
  insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, recibido_en, inmediato, datos, resultado, observaciones)
  values (v_id, 'aplicacion', f.est, f.yo, now(), false, '{}'::jsonb, 'ACEPTADO', '{}');
  insert into public.fert_aplicaciones (id, estacion_id, turno_ciclo_id, fecha, fecha_hora, registrado_por, fecha_plan, ddt_plan, extra)
  values (v_id, f.est, f.tc, p_fecha, p_fecha + time '12:00', f.yo, p_fplan, case when p_fplan is null then null else 30 + (p_fplan - f.hoy) end, p_extra);
  insert into public.fert_aplicaciones_detalle (aplicacion_id, material_id, cantidad, en_plan) values (v_id, p_mat, p_cant, not p_extra);
  return v_id;
end $$;

-- a: a tiempo; b: tarde (fecha_plan = hoy-4, aplicada hoy-2); c: solo A; g: vieja sin fecha_plan, mismo día; extra de B hoy-1
select pg_temp.aplicar(hoy - 5, hoy - 5, mA, 100) from fx;
select pg_temp.aplicar(hoy - 2, hoy - 4, mA, 100) from fx;
select pg_temp.aplicar(hoy - 3, hoy - 3, mA, 50) from fx;
select pg_temp.aplicar(hoy - 6, null, mA, 10) from fx;
select pg_temp.aplicar(hoy - 1, null, mB, 5, true) from fx;

select pg_temp.ok((select count(*) from public._fert_pendientes() p, fx where p.turno_ciclo_id = fx.tc) = 2, 'a: 2 pendientes (c·B y d·A)',
  (select count(*)::text from public._fert_pendientes() p, fx where p.turno_ciclo_id = fx.tc));
select pg_temp.ok(exists (select 1 from public._fert_pendientes() p, fx where p.turno_ciclo_id = fx.tc and p.ddt = 27 and p.material_id = fx.mB and p.atraso = 3 and p.alta), 'b: c·B atraso 3 → alta');
select pg_temp.ok(exists (select 1 from public._fert_pendientes() p, fx where p.turno_ciclo_id = fx.tc and p.ddt = 28 and p.material_id = fx.mA and p.atraso = 2 and not p.alta), 'c: d·A atraso 2 → media');
select pg_temp.ok(not exists (select 1 from public._fert_pendientes() p, fx where p.turno_ciclo_id = fx.tc and p.ddt in (32, 20, 25, 26)), 'd: futuro, fuera de ventana, aplicada tarde y vieja sin fecha_plan NO son pendientes');

-- alertas por los disparadores (se creó al insertar las aplicaciones)
select pg_temp.ok((select count(*) from public.alertas a, fx where a.tipo = 'aplicacion_pendiente' and a.estado = 'abierta' and a.clave like 'aplpend|' || fx.tc || '|%') = 2, 'e: 2 alertas abiertas por el disparador');
select pg_temp.ok((select count(*) from public.alertas a, fx where a.clave = 'aplpend|' || fx.tc || '|27|' || fx.mB and a.gravedad = 'alta' and a.cuerpo like '%faltó aplicar hace 3 días%' and a.url like '/fertirriego?pestana=bitacora&estacion=%registro=%' and a.estacion_id = fx.est and a.zona_id is not null) = 1, 'f: alerta alta, texto, enlace a la Bitácora y alcance');
select pg_temp.ok((select count(*) from public.alertas a, fx where a.clave = 'aplpend|' || fx.tc || '|28|' || fx.mA and a.gravedad = 'media' and a.cuerpo like '%faltó aplicar hace 2 días%') = 1, 'g: alerta media del DDT 28');

-- idempotente: otra revisión no duplica
select public._fert_revisar_pendientes();
select pg_temp.ok((select count(*) from public.alertas a, fx where a.tipo = 'aplicacion_pendiente' and a.estado = 'abierta' and a.clave like 'aplpend|' || fx.tc || '|%') = 2
  and (select count(distinct clave) = count(*) from public.alertas a, fx where a.clave like 'aplpend|' || fx.tc || '|%'), 'h: sin duplicar al revisar otra vez');

-- se aplica d·A → su alerta se resuelve sola
select pg_temp.aplicar(hoy - 1, hoy - 2, mA, 10) from fx;
select pg_temp.ok((select estado from public.alertas a, fx where a.clave = 'aplpend|' || fx.tc || '|28|' || fx.mA) = 'resuelta', 'i: aplicada → resuelta sola');
select pg_temp.ok((select count(*) from public.alertas a, fx where a.tipo = 'aplicacion_pendiente' and a.estado = 'abierta' and a.clave like 'aplpend|' || fx.tc || '|%') = 1, 'j: queda 1 abierta');

-- se anula esa aplicación → reaparece (reabre)
update public.fert_aplicaciones set anulado_at = now() where turno_ciclo_id = (select tc from fx) and fecha = (select hoy - 1 from fx) and fecha_plan is not null;
select pg_temp.ok((select estado from public.alertas a, fx where a.clave = 'aplpend|' || fx.tc || '|28|' || fx.mA) = 'abierta', 'k: anulada → vuelve a abrirse');

-- atendida: no se reabre sola al revisar
update public.alertas set estado = 'atendida', atendida_at = now() where clave = (select 'aplpend|' || tc || '|27|' || mB from fx);
select public._fert_revisar_pendientes();
select pg_temp.ok((select estado from public.alertas a, fx where a.clave = 'aplpend|' || fx.tc || '|27|' || fx.mB) = 'atendida', 'l: atendida no se reabre');

-- umbral configurable: con 2 días la del DDT 28 pasa a alta
update public.alertas_config set aplicacion_atraso_alta_dias = 2 where id;
select public._fert_revisar_pendientes();
select pg_temp.ok((select gravedad from public.alertas a, fx where a.clave = 'aplpend|' || fx.tc || '|28|' || fx.mA) = 'alta', 'm: umbral configurable (2 días → alta)');

-- estación de práctica no alerta; estación sin uso no reclama
update public.estaciones_riego set prueba_de = (select id from public.estaciones_riego where prueba_de is null and id <> (select est from fx) limit 1) where id = (select est from fx);
select pg_temp.ok((select count(*) from public._fert_pendientes() p, fx where p.turno_ciclo_id = fx.tc) = 0, 'n: estación PRUEBA no genera pendientes');
select public._fert_revisar_pendientes();
select pg_temp.ok((select count(*) from public.alertas a, fx where a.tipo = 'aplicacion_pendiente' and a.estado = 'abierta' and a.clave like 'aplpend|' || fx.tc || '|%') = 0, 'o: y sus alertas abiertas se resuelven');
update public.estaciones_riego set prueba_de = null where id = (select est from fx);
update public.fert_aplicaciones set fecha = fecha - 60 where turno_ciclo_id = (select tc from fx);
select pg_temp.ok((select count(*) from public._fert_pendientes() p, fx where p.turno_ciclo_id = fx.tc) = 0, 'p: estación sin aplicaciones en 30 días no reclama');

-- freno de la llamada pública (con sesión)
select set_config('request.jwt.claim.sub', (select yo::text from fx), true);
update public.alertas_config set aplicacion_revisado_at = now() where id;
select pg_temp.ok((public.fn_fert_revisar_pendientes(false)->>'omitida') = 'true', 'q: la llamada pública se frena 5 min');
select pg_temp.ok((public.fn_fert_revisar_pendientes(true)->>'omitida') is null, 'r: forzada sí revisa');
-- el despacho de push sigue apagado
select pg_temp.ok((select coalesce(despacho_url, '') = '' from public.alertas_config where id), 's: despacho_url sigue vacío');
rollback;
