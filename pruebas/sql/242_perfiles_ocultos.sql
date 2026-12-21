-- 242 · prueba (rollback): los perfiles ocultos no salen en las listas de personas. Correr con: psql -v ADM=<uuid de un administrador> -X -At -q -f ...
\set ON_ERROR_STOP on
begin;
-- un perfil asignado a una estación y marcado oculto debe desaparecer de «personas», «apoyables» y «autorizadores»
create temp table ctx as select e.id as est, p.id as per from public.estaciones_riego e, public.perfiles p
 where p.activo and exists (select 1 from public.perfiles_estaciones pe where pe.perfil_id = p.id and pe.estacion_id = e.id) limit 1;
select case when exists (select 1 from ctx) then 'OK 0: hay un perfil asignado para probar' else 'FALLA 0: no hay perfil asignado' end;
update public.perfiles set oculto = true where id = (select per from ctx);
grant select on ctx to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'ADM', 'role', 'authenticated')::text, true);
create temp table estado as select public.fn_fert_estado_campo(null) j;
select case when not exists (select 1 from jsonb_array_elements((select j from estado)->'estaciones') e, jsonb_array_elements(e->'personas') p
                              where p->>'id' = (select per::text from ctx)) then 'OK 1: un perfil oculto no sale en personas'
            else 'FALLA 1: sale en personas' end;
select case when not exists (select 1 from jsonb_array_elements((select j from estado)->'estaciones') e, jsonb_array_elements(e->'apoyables') p
                              where p->>'id' = (select per::text from ctx)) then 'OK 2: ni en apoyables'
            else 'FALLA 2: sale en apoyables' end;
select case when not exists (select 1 from jsonb_array_elements((select j from estado)->'estaciones') e, jsonb_array_elements(e->'autorizadores') p
                              where p->>'id' = (select per::text from ctx)) then 'OK 3: ni en autorizadores'
            else 'FALLA 3: sale en autorizadores' end;
reset role;
select case when not exists (select 1 from public.perfiles where oculto and rol_id not in (select id from public.roles where nombre = 'Integración AGL') and id <> (select per from ctx))
            then 'OK 4: el único oculto fuera de AGL es el de la prueba' else 'FALLA 4: hay otros ocultos' end;
rollback;
