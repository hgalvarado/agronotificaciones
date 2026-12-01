-- DEMO (solo DESARROLLO) · Análisis de extractor y savia: muestras para ver Seguimiento, Resultados e informe.
-- Marca: usuario_appsheet = 'DEMO'. Se borra con scripts/borrar-demo-analisis.sql. Idempotente (ids fijos).
\set ON_ERROR_STOP 1
do $$
begin
    if current_database() is null or not exists (select 1 from public.turnos_ciclo) then
        raise exception 'sin turnos';
    end if;
end $$;

-- Variedad de los lotes (AGL la publica; en desarrollo aún vacía). AGL la pisa al volver a publicar.
update public.turno_lotes l set variedad = case when t.codigo in ('T1003-T50','T1003-T51') then 'Galia' else 'Sugar Kiss' end,
       orden = coalesce(l.orden, 1)
  from public.turnos_ciclo tc join public.turnos t on t.id = tc.turno_id
 where l.turno_ciclo_id = tc.id and l.variedad is null;

with admin as (
    select p.id from public.perfiles p join public.roles r on r.id = p.rol_id
     where r.nombre ilike 'admin%' order by p.id limit 1
), plan(tipo, ddt) as (
    values ('SAVIA',24),('SAVIA',29),('SAVIA',35),('EXTRACTOR',24),('EXTRACTOR',29),('EXTRACTOR',35)
), base as (
    select tc.id turno_ciclo_id, t.codigo, tc.fecha_siembra, p.tipo, p.ddt,
           (tc.fecha_siembra + p.ddt)::date fecha,
           row_number() over (order by t.codigo, p.tipo, p.ddt) n
      from public.turnos_ciclo tc join public.turnos t on t.id = tc.turno_id cross join plan p
     where tc.activo and t.codigo in ('T1002-T36','T1002-T37','T1002-T38','T1003-T50','T1003-T51','T1002-T46')
       and tc.fecha_siembra + p.ddt <= (now() at time zone 'America/Tegucigalpa')::date
       and (p.tipo = 'SAVIA' or t.codigo in ('T1002-T36','T1003-T50'))
)
insert into public.agm_analisis (id, tipo, turno_ciclo_id, fecha, ddt, ca, k, na, no3, ph, ce, p, observacion, origen,
                                 usuario_appsheet, creado_por, creado_en)
select md5('demo-agm|' || b.codigo || '|' || b.tipo || '|' || b.ddt)::uuid, b.tipo, b.turno_ciclo_id, b.fecha, b.ddt,
       -- valores: casi todos en rango; algunos fuera a propósito (Ca bajo, K alto, NO3 bajo, pH alto, CE alta)
       case when b.n % 5 = 0 then 260 else 420 + (b.n * 37) % 450 end,
       case when b.n % 7 = 0 then 5400 else 2100 + (b.n * 211) % 2500 end,
       150 + (b.n * 53) % 500,
       case when b.n % 4 = 0 then 2650 else 3200 + (b.n * 97) % 1600 end,
       case when b.n % 6 = 0 then 7.3 else 6.5 + ((b.n * 7) % 5) / 10.0 end,
       case when b.n % 8 = 0 then 6.6 else 4.2 + ((b.n * 3) % 17) / 10.0 end,
       35 + (b.n * 11) % 40,
       case b.ddt
         when 24 then E'## Observación técnica\nPlanta en **buen estado**. Calcio estable; vigilar *potasio* en la próxima toma.\n- Mantener la fórmula actual\n- Revisar CE del gotero'
         when 29 then E'## Recomendación\n**Nitrato** por debajo de lo esperado en algunos puntos. Ajustar la *dosis de nitrato de calcio* en el turno.\n- Repetir muestra en 5 días'
         else E'Resultados dentro de lo esperado para el **inicio de floración**. Sin cambios en el programa.'
       end,
       'CAMPO', 'DEMO', (select id from admin), (b.fecha + time '10:00') at time zone 'America/Tegucigalpa'
  from base b
on conflict (id) do nothing;

select tipo, count(*) muestras from public.agm_analisis where usuario_appsheet = 'DEMO' group by tipo;
