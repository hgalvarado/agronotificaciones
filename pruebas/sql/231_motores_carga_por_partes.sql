-- 231 · prueba (rollback, solo desarrollo): Motores baja 21 días y el resto por tramos.
-- Uso: psql -X -At -q -f pruebas/sql/231_motores_carga_por_partes.sql → solo líneas «OK» (o «FALLA …»).
begin;
create function pg_temp.ok(c boolean, t text, d text default '') returns void language plpgsql as $$
begin raise notice '%', case when c then 'OK ' || t else 'FALLA ' || t || ' ' || d end; end $$;

select set_config('request.jwt.claims', json_build_object('sub', (select pr.perfil_id::text from seguridad.perfiles_roles pr where pr.rol_id = 1 limit 1), 'role', 'authenticated')::text, true);

create temp table fx on commit drop as
select public._mot_dia(now()) as hoy,
       public.fn_mot_estado_campo() as nucleo;

select pg_temp.ok((select (nucleo->>'desde')::date from fx) = (select hoy - 21 from fx), '1 la ventana por defecto es de 21 días', (select nucleo->>'desde' from fx));
select pg_temp.ok(not exists (select 1 from fx, jsonb_array_elements(nucleo->'registros') r where (r->>'fecha')::date < hoy - 21), '2 ningún registro del núcleo es más viejo que la ventana');
select pg_temp.ok((select (public.fn_mot_estado_campo(hoy - 100)->>'desde')::date from fx) = (select hoy - 100 from fx), '3 con p_desde se sigue pudiendo pedir otra fecha');

-- el tramo + el núcleo = lo que bajaría pedir todo desde esa fecha
create temp table tr on commit drop as select public.fn_mot_historial((select hoy - 100 from fx), (select hoy - 22 from fx)) as h;
select pg_temp.ok((select jsonb_array_length(nucleo->'registros') from fx) + (select jsonb_array_length(h->'registros') from tr)
                  = (select jsonb_array_length(public.fn_mot_estado_campo((select hoy - 100 from fx))->'registros')), '4 núcleo + tramo = todo desde esa fecha (registros)');
select pg_temp.ok(not exists (select 1 from tr, jsonb_array_elements(h->'registros') r, fx where (r->>'fecha')::date < hoy - 100 or (r->>'fecha')::date > hoy - 22), '5 el tramo respeta sus fechas (registros)');
select pg_temp.ok(not exists (select 1 from tr, jsonb_array_elements(h->'recepciones') r, fx where public._mot_dia((r->>'fecha_hora')::timestamptz) not between hoy - 100 and hoy - 22), '6 el tramo respeta sus fechas (recepciones)');
select pg_temp.ok((select h->>'desde' from tr) = (select (hoy - 100)::text from fx) and (select h->>'hasta' from tr) = (select (hoy - 22)::text from fx), '7 el tramo dice de qué fechas es');
select pg_temp.ok(jsonb_typeof((select h->'hay_mas' from tr)) = 'boolean', '8 hay_mas es verdadero o falso');

create function pg_temp.falla(d1 date, d2 date) returns boolean language plpgsql as $$
begin perform public.fn_mot_historial(d1, d2); return false; exception when others then return true; end $$;
select pg_temp.ok(pg_temp.falla((select hoy - 10 from fx), (select hoy - 20 from fx)), '9 desde mayor que hasta se rechaza');
select pg_temp.ok(pg_temp.falla((select hoy - 200 from fx), (select hoy - 22 from fx)), '10 más de 92 días se rechaza');
select pg_temp.ok(pg_temp.falla((select hoy - 450 from fx), (select hoy - 400 from fx)), '11 más de 400 días atrás se rechaza');
select pg_temp.ok(pg_temp.falla(null, (select hoy from fx)), '12 fechas vacías se rechazan');
select pg_temp.ok(not has_function_privilege('anon', 'public.fn_mot_historial(date, date)', 'execute')
                  and has_function_privilege('authenticated', 'public.fn_mot_historial(date, date)', 'execute'), '13 solo usuarios con sesión');

select set_config('request.jwt.claims', '', true);
select pg_temp.ok(pg_temp.falla((select hoy - 30 from fx), (select hoy - 22 from fx)), '14 sin sesión se rechaza');
rollback;
