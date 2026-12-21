-- 232 · prueba (rollback, solo desarrollo): Fertirriego baja 7 días (sql 248) + plan hasta hoy+14; lo demás por tramos y por turno.
-- Uso: psql -X -At -q -f pruebas/sql/232_fertirriego_carga_por_partes.sql → solo líneas «OK» (o «FALLA …»).
begin;
create function pg_temp.ok(c boolean, t text, d text default '') returns void language plpgsql as $$
begin raise notice '%', case when c then 'OK ' || t else 'FALLA ' || t || ' ' || d end; end $$;

select set_config('request.jwt.claims', json_build_object('sub', (select pr.perfil_id::text from seguridad.perfiles_roles pr where pr.rol_id = 1 limit 1), 'role', 'authenticated')::text, true);

create temp table fx on commit drop as
select (now() at time zone 'America/Tegucigalpa')::date as hoy, public.fn_fert_estado_campo() as nucleo;

select pg_temp.ok((select (nucleo->>'desde')::timestamptz from fx) = ((select hoy - 7 from fx)::timestamp at time zone 'America/Tegucigalpa'), '1 la ventana es de 7 días a la medianoche de Honduras', (select nucleo->>'desde' from fx));
select pg_temp.ok((select nucleo->>'plan_desde' from fx) = (select (hoy - 7)::text from fx) and (select nucleo->>'plan_hasta' from fx) = (select (hoy + 14)::text from fx), '2 el estado dice de qué fechas es el plan (desde el inicio de la ventana hasta hoy+14)');
select pg_temp.ok(jsonb_typeof((select nucleo->'en_uso' from fx)) = 'array', '3b el estado trae la lista de estaciones en uso');
select pg_temp.ok(not exists (select 1 from fx, jsonb_array_elements(nucleo->'plan') p where (p->>'fecha')::date not between hoy - 7 and hoy + 14), '3 el plan del núcleo solo trae de la ventana a hoy+14');
select pg_temp.ok(not exists (select 1 from fx, jsonb_array_elements(nucleo->'movimientos') m where (m->>'fecha_hora')::timestamptz < (nucleo->>'desde')::timestamptz), '4 los movimientos del núcleo no son más viejos que la ventana');

-- núcleo + tramo = lo que bajaría pedir todo desde esa fecha (por cada parte)
create temp table tr on commit drop as select public.fn_fert_historial((select hoy - 100 from fx), (select hoy - 8 from fx)) as h;
create temp table todo on commit drop as select public.fn_fert_estado_campo((select hoy - 100 from fx)) as e;
select pg_temp.ok((select jsonb_array_length(nucleo->'movimientos') from fx) + (select jsonb_array_length(h->'movimientos') from tr) = (select jsonb_array_length(e->'movimientos') from todo), '5 núcleo + tramo = todo desde esa fecha (movimientos)');
select pg_temp.ok((select jsonb_array_length(nucleo->'aplicaciones') from fx) + (select jsonb_array_length(h->'aplicaciones') from tr) = (select jsonb_array_length(e->'aplicaciones') from todo), '6 núcleo + tramo = todo (aplicaciones)');
select pg_temp.ok((select jsonb_array_length(nucleo->'recepciones') from fx) + (select jsonb_array_length(h->'recepciones') from tr) = (select jsonb_array_length(e->'recepciones') from todo), '7 núcleo + tramo = todo (recepciones)');
select pg_temp.ok((select jsonb_array_length(nucleo->'bitacora_riego') from fx) + (select jsonb_array_length(h->'bitacora_riego') from tr) = (select jsonb_array_length(e->'bitacora_riego') from todo), '8 núcleo + tramo = todo (bitácora)');
select pg_temp.ok((select jsonb_array_length(nucleo->'conteos') from fx) + (select jsonb_array_length(h->'conteos') from tr) = (select jsonb_array_length(e->'conteos') from todo), '9 núcleo + tramo = todo (conteos)');
select pg_temp.ok((select jsonb_array_length(nucleo->'plan') from fx) + (select jsonb_array_length(h->'plan') from tr) = (select jsonb_array_length(e->'plan') from todo)
                  and not exists (select 1 from tr, jsonb_array_elements(h->'plan') p, fx where (p->>'fecha')::date not between hoy - 100 and hoy - 8), '9b núcleo + tramo = todo (plan) y el tramo respeta sus fechas');

-- el saldo «anterior» del núcleo = el de pedir más atrás + lo del tramo (la cuenta del libro no se descuadra al juntar)
select pg_temp.ok(not exists (
    select 1 from (
        select coalesce(a.estacion_id, b.estacion_id) est, coalesce(a.material_id, b.material_id) mat,
               coalesce(a.saldo, 0) as nucleo, coalesce(b.saldo, 0) + coalesce(t.suma, 0) as atras
          from (select (p->>'estacion_id')::uuid estacion_id, (p->>'material_id')::uuid material_id, (p->>'saldo')::numeric saldo from fx, jsonb_array_elements(nucleo->'saldos_previos') p) a
          full join (select (p->>'estacion_id')::uuid estacion_id, (p->>'material_id')::uuid material_id, (p->>'saldo')::numeric saldo from todo, jsonb_array_elements(e->'saldos_previos') p) b
                 on a.estacion_id = b.estacion_id and a.material_id = b.material_id
          left join (select (m->>'estacion_id')::uuid estacion_id, (m->>'material_id')::uuid material_id, sum((m->>'cantidad')::numeric) suma from tr, jsonb_array_elements(h->'movimientos') m group by 1, 2) t
                 on t.estacion_id = coalesce(a.estacion_id, b.estacion_id) and t.material_id = coalesce(a.material_id, b.material_id)) z
     where abs(z.nucleo - z.atras) > 0.0001), '10 saldos_previos del núcleo = los de más atrás + el tramo');

select pg_temp.ok(not exists (select 1 from tr, jsonb_array_elements(h->'movimientos') m, fx where ((m->>'fecha_hora')::timestamptz at time zone 'America/Tegucigalpa')::date not between hoy - 100 and hoy - 8), '11 el tramo respeta sus fechas');
select pg_temp.ok(jsonb_typeof((select h->'hay_mas' from tr)) = 'boolean', '12 hay_mas es verdadero o falso');

create function pg_temp.falla(d1 date, d2 date) returns boolean language plpgsql as $$
begin perform public.fn_fert_historial(d1, d2); return false; exception when others then return true; end $$;
select pg_temp.ok(pg_temp.falla((select hoy - 10 from fx), (select hoy - 20 from fx)), '13 desde mayor que hasta se rechaza');
select pg_temp.ok(pg_temp.falla((select hoy - 200 from fx), (select hoy - 8 from fx)), '14 más de 92 días se rechaza');
select pg_temp.ok(pg_temp.falla((select hoy - 420 from fx), (select hoy - 400 from fx)), '15 más de 365 días atrás se rechaza');
select pg_temp.ok(pg_temp.falla(null, (select hoy from fx)), '16 fechas vacías se rechazan');

-- un turno completo
create temp table t1 on commit drop as
select (x->>'id')::uuid as id from fx, jsonb_array_elements(nucleo->'turnos') x
 where exists (select 1 from public.fert_plan p where p.turno_ciclo_id = (x->>'id')::uuid) limit 1;
create temp table tc on commit drop as select public.fn_fert_turno_completo((select id from t1)) as d;
select pg_temp.ok((select count(*) from t1) = 1, '17 hay un turno con plan para probar');
select pg_temp.ok((select jsonb_array_length(d->'plan') from tc) = (select count(*) from public.fert_plan where turno_ciclo_id = (select id from t1)), '18 el turno trae TODO su plan');
select pg_temp.ok((select jsonb_array_length(d->'aplicaciones') from tc) = (select count(*) from public.fert_aplicaciones a where a.turno_ciclo_id = (select id from t1)
                    and a.estacion_id in (select (e->>'id')::uuid from fx, jsonb_array_elements(nucleo->'estaciones') e)), '19 el turno trae TODAS sus aplicaciones');
select pg_temp.ok(not exists (select 1 from tc, jsonb_array_elements(d->'plan') p where p->>'turno_ciclo_id' <> (select id::text from t1)), '20 solo trae lo de ese turno');
create function pg_temp.turno_ajeno() returns boolean language plpgsql as $$
begin perform public.fn_fert_turno_completo(gen_random_uuid()); return false; exception when others then return true; end $$;
select pg_temp.ok(pg_temp.turno_ajeno(), '21 un turno que no es suyo se rechaza');
select pg_temp.ok(not has_function_privilege('anon', 'public.fn_fert_historial(date, date)', 'execute') and not has_function_privilege('anon', 'public.fn_fert_turno_completo(uuid)', 'execute')
                  and has_function_privilege('authenticated', 'public.fn_fert_historial(date, date)', 'execute') and has_function_privilege('authenticated', 'public.fn_fert_turno_completo(uuid)', 'execute'), '22 solo usuarios con sesión');

select set_config('request.jwt.claims', '', true);
select pg_temp.ok(pg_temp.falla((select hoy - 60 from fx), (select hoy - 8 from fx)), '23 sin sesión se rechaza');
rollback;
