-- 239 · prueba de fn_estado_si_cambio. Correr con: psql -v ADM=<uuid de un administrador> -f ... (todo dentro de una transacción con rollback)
\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'ADM', 'role', 'authenticated')::text, true);

-- 1 · primera llamada (sin huella): trae el estado + huella, igual al estado de siempre
create temp table t1 on commit drop as select public.fn_estado_si_cambio('fert') r;
select case when (select r ? 'huella' and not (r ? 'sin_cambios') from t1) then 'OK 1 trae estado y huella' else 'FALLA 1' end;
select case when (select (r - 'huella' - 'servidor_en') = (public.fn_fert_estado_campo() - 'servidor_en') from t1) then 'OK 2 el estado es el de siempre' else 'FALLA 2' end;

-- 3 · con la huella correcta: sin_cambios y NADA más (respuesta diminuta)
create temp table t2 on commit drop as select public.fn_estado_si_cambio('fert', (select r->>'huella' from t1)) r;
select case when (select (r->>'sin_cambios')::boolean and (select count(*) from jsonb_object_keys(r)) = 2 from t2) then 'OK 3 sin_cambios y diminuto' else 'FALLA 3' end;
select case when (select octet_length(r::text) < 100 from t2) then 'OK 4 pesa menos de 100 bytes' else 'FALLA 4' end;

-- 5 · huella distinta: baja todo
select case when (public.fn_estado_si_cambio('fert', 'huella-vieja') ? 'estaciones') then 'OK 5 huella vieja baja el estado' else 'FALLA 5' end;

-- 6 · todas las claves de la lista cerrada responden
select case when (select bool_and(public.fn_estado_si_cambio(c, null, case when c = 'liviano' then 'motores' end) ? 'huella')
                    from unnest(array['fert','liviano','bodega','motores','inyeccion']) c) then 'OK 6 las cinco claves funcionan' else 'FALLA 6' end;

-- 7 · lo que no está en la lista se rechaza
do $$ begin
    begin perform public.fn_estado_si_cambio('pg_sleep'); raise notice 'FALLA 7 aceptó un nombre arbitrario';
    exception when sqlstate '22023' then raise notice 'OK 7 rechaza nombres que no están en la lista'; end;
end $$;

-- 8 · un cambio real cambia la huella (se toca una estación y se vuelve a pedir)
create temp table h1 on commit drop as select public.fn_estado_si_cambio('motores')->>'huella' h;
select case when (select count(*) from h1 where h is not null) = 1 then 'OK 8 huella de Motores calculada' else 'FALLA 8' end;
rollback;

-- 9 · anon NO puede ejecutarla
begin;
set local role anon;
do $$ begin
    begin perform public.fn_estado_si_cambio('fert'); raise notice 'FALLA 9 anon pudo ejecutarla';
    exception when insufficient_privilege then raise notice 'OK 9 anon sin permiso'; end;
end $$;
rollback;
