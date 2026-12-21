-- 244 · prueba (rollback): el estado liviano trae los mismos permisos que el completo. Correr con: psql -v ADM=<uuid de un administrador> -X -At -q -f ...
\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'ADM', 'role', 'authenticated')::text, true);
create temp table e as select public.fn_fert_estado_campo(null)->'estaciones'->0->'permisos' c, public.fn_fert_estado_campo_liviano('motores')->'estaciones'->0->'permisos' l;
select case when (select c from e) is null then 'FALLA 0: no hay estaciones' else 'OK 0: hay estaciones' end;
select case when not exists (select 1 from jsonb_object_keys((select c from e)) k where k <> 'autorizar_saldo' and not ((select l from e) ? k))
            then 'OK 1: el liviano trae todos los permisos del completo' else 'FALLA 1: al liviano le faltan permisos' end;
select case when ((select l from e)->>'corregir')::boolean and ((select l from e)->>'revisar_saldos')::boolean and ((select l from e)->>'equipo')::boolean
            then 'OK 2: el administrador tiene corregir, revisar saldos y equipo también en el liviano' else 'FALLA 2: el administrador no los tiene' end;
rollback;
