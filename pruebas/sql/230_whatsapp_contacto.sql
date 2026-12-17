-- 230 · prueba (rollback, solo desarrollo, fixture PROPIO): formato del WhatsApp y contacto del encargado.
-- Uso: psql -X -At -q -f pruebas/sql/230_whatsapp_contacto.sql → solo líneas «OK» (o «FALLA …»).
begin;
create function pg_temp.ok(c boolean, t text, d text default '') returns void language plpgsql as $$
begin raise notice '%', case when c then 'OK ' || t else 'FALLA ' || t || ' ' || d end; end $$;

select pg_temp.ok(public._whatsapp_formato('99887766') = '+504 9988-7766', '1 ocho dígitos');
select pg_temp.ok(public._whatsapp_formato('9988-7766') = '+504 9988-7766', '2 con guion');
select pg_temp.ok(public._whatsapp_formato('+504 99887766') = '+504 9988-7766', '3 +504 pegado');
select pg_temp.ok(public._whatsapp_formato('504-9988-7766') = '+504 9988-7766', '4 504 con guiones');
select pg_temp.ok(public._whatsapp_formato('  ') is null and public._whatsapp_formato(null) is null, '5 vacío = sin número');
create function pg_temp.falla(p text) returns boolean language plpgsql as $$
begin perform public._whatsapp_formato(p); return false; exception when others then return true; end $$;
select pg_temp.ok(pg_temp.falla('1234') and pg_temp.falla('+1 305 555 0100'), '6 número inválido se rechaza');

-- el disparador formatea al guardar
create temp table fx (usr uuid, est uuid) on commit drop;
insert into fx select (select id from public.perfiles limit 1), (select id from public.estaciones_riego where prueba_de is null limit 1);
update public.perfiles set whatsapp = '99112233' where id = (select usr from fx);
select pg_temp.ok((select whatsapp from public.perfiles where id = (select usr from fx)) = '+504 9911-2233', '7 el disparador deja el formato');

-- contacto: sin sesión se rechaza
select pg_temp.ok((select count(*) from public.acciones where codigo = 'contactar') = 1
                  and exists (select 1 from public.pantallas where codigo = 'fertirriego' and 'contactar' = any(acciones)),
                  '8 permiso registrado en Fertirriego');
select pg_temp.ok(pg_get_functiondef('public._fert_estado_campo_base(date)'::regprocedure) like '%''contactar''%'
                  and pg_get_functiondef('public.fn_fert_estado_campo_liviano(text)'::regprocedure) like '%''contactar''%',
                  '9 el permiso baja al teléfono');
create function pg_temp.sin_sesion() returns boolean language plpgsql as $$
begin perform public.fn_fert_contacto_custodio((select est from fx)); return false; exception when others then return true; end $$;
select pg_temp.ok(pg_temp.sin_sesion(), '10 sin sesión no entrega el contacto');
rollback;
