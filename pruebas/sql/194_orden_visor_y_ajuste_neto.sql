-- 194 · prueba (rollback, solo desarrollo, fixture PROPIO): orden del visor guardado, ajuste neto, versión de la alerta, autor.
-- Uso: psql -X -At -q -f pruebas/sql/194_orden_visor_y_ajuste_neto.sql → solo líneas «OK».
begin;
\ir _fixture_motores.sql
create temp table k as select 'cuadre|' || (select tanque from fx) as clave;

-- 1) F1–F3 · tanque 61 (−19), registro de HOY 90 → 85 (ajuste +29), recepción de hoy 15 guardada DESPUÉS → 100
select pg_temp.fx_descuadrar(-19);
create temp table r1 as select pg_temp.fx_enviar('motor_registro_diario', pg_temp.fx_registro((select hoy from fx), 1010, 1015, 90, 85)) as r;
create temp table a1 as select version, reaperturas, estado, (select count(*) from alertas_lecturas l where l.alerta_id = a.id) as lect from alertas a where clave = (select clave from k);
select pg_temp.fx_ok((select estado from a1) = 'abierta', '1a: el registro con ajuste +29 abre la alerta');
-- el supervisor la LEYÓ
select pg_temp.fx_como('sup');
select public.fn_alertas_marcar(array(select id from alertas where clave = (select clave from k)), 'leida', null);
select pg_temp.fx_como('noex');
select pg_temp.fx_atrasar(20);
create temp table r1b as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 15)) as r;
select pg_temp.fx_atrasar(10);
select pg_temp.fx_ok(pg_temp.fx_saldo() = 100 and pg_temp.fx_dif() = 0, '1b: recepción del mismo día guardada después suma (100)', pg_temp.fx_saldo()::text);
create temp table c1 as select pg_temp.fx_enviar('motor_registro_diario', pg_temp.fx_registro((select hoy from fx), 1010, 1015, 90, 85,
    jsonb_build_object('rpm', 1700, 'corrige_id', (select (r->>'id')::uuid from r1), 'motivo', 'Corrección: el rpm estaba mal'))) as r;
select pg_temp.fx_ok((select r->>'estado' from c1) like 'ACEPTADO%', '1c: corrección aceptada', (select r::text from c1));
select pg_temp.fx_ok(pg_temp.fx_saldo() = 100 and pg_temp.fx_dif() = 0, '1d: corregir solo el RPM deja 100', pg_temp.fx_saldo()::text);
select pg_temp.fx_ok(public._mot_ajuste_neto((select (r->>'id')::uuid from c1), (select tanque from fx)) = 0, '1e: ajuste neto 0');
select pg_temp.fx_ok((select r->'observaciones' from c1) = '["CORREGIDO"]'::jsonb, '1f: sin VISOR_*_QUE_SALDO ni CUADRE_AJUSTADO', (select r::text from c1));
select pg_temp.fx_ok((select version = (select version from a1) and reaperturas = (select reaperturas from a1) and estado = 'abierta' from alertas where clave = (select clave from k))
                     and exists (select 1 from alertas_lecturas l join alertas a on a.id = l.alerta_id where a.clave = (select clave from k)),
                     '1g: la alerta NO se reabre ni cambia de versión (la lectura del supervisor sigue)');
select pg_temp.fx_ok((select m.momento from mot_visor_orden m where m.documento_id = (select (r->>'id')::uuid from c1))
                     = (select m.momento from mot_visor_orden m where m.documento_id = (select (r->>'id')::uuid from r1)),
                     '1h: la corrección hereda el orden del original');
-- 2) corregir el visor inicial 90 → 80: ajuste neto −10 → 90; la alerta cambia de versión y vuelve a salir para el supervisor
create temp table c2 as select pg_temp.fx_enviar('motor_registro_diario', pg_temp.fx_registro((select hoy from fx), 1010, 1015, 80, 75,
    jsonb_build_object('corrige_id', (select (r->>'id')::uuid from c1), 'motivo', 'Corrección: el visor inicial era 80'))) as r;
select pg_temp.fx_ok(pg_temp.fx_saldo() = 90 and public._mot_ajuste_neto((select (r->>'id')::uuid from c2), (select tanque from fx)) = -10,
                     '2a: corregir el visor → 90, ajuste neto −10', pg_temp.fx_saldo()::text);
select pg_temp.fx_ok((select version = (select version from a1) + 1 and actualizada_at is not null from alertas where clave = (select clave from k))
                     and not exists (select 1 from alertas_lecturas l join alertas a on a.id = l.alerta_id where a.clave = (select clave from k)),
                     '2b: versión +1 y la lectura se borra (vuelve a salir como nueva)');
select pg_temp.fx_ok((select (datos->>'ajuste')::numeric = -10 and (datos->>'cambio')::numeric = -10 from alertas where clave = (select clave from k)),
                     '2c: la explicación usa el ajuste neto (−10)', (select datos::text from alertas where clave = (select clave from k)));

-- 3) el AUTOR no atiende su propia alerta; el supervisor sí
select pg_temp.fx_ok((select datos->>'autor_id' from alertas where clave = (select clave from k)) = (select noex::text from fx), '3a: la alerta guarda quién la causó');
do $$ begin
    perform public.fn_alertas_marcar(array(select id from alertas where clave = (select clave from k)), 'atendida', 'yo mismo');
    raise exception 'no se rechazó';
exception when others then
    if sqlerrm not like 'Este aviso es de tu propia operación%' then raise; end if;
end $$;
select pg_temp.fx_ok(true, '3b: el autor no puede atenderla');
select pg_temp.fx_como('sup');
create temp table m3 as select public.fn_alertas_marcar(array(select id from alertas where clave = (select clave from k)), 'atendida', 'revisado') as n;
select pg_temp.fx_ok((select n from m3) = 1 and (select estado from alertas where clave = (select clave from k)) = 'atendida', '3c: el supervisor sí la atiende');
select pg_temp.fx_como('noex');

-- 4) recepción ATRASADA (fecha de anteayer; ya hay registros de anteayer, ayer y hoy): dentro del visor de su día
create temp table r4 as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy - 2 from fx), 20)) as r;
select pg_temp.fx_ok((select tardia and momento = '-infinity' from mot_visor_orden where documento_id = (select (r->>'id')::uuid from r4)), '4a: marcada atrasada');
select pg_temp.fx_ok(pg_temp.fx_saldo() = 90 and pg_temp.fx_dif() = 0, '4b: no suma (ya estaba en el visor) → 90', pg_temp.fx_saldo()::text);
select pg_temp.fx_ok(not exists (select 1 from public._mot_senales(array[(select eq from fx)], null, null) s where s.codigo in ('VISOR_FALTA', 'VISOR_SOBRA')
                                 and s.registro_id = (select reg2 from fx)),
                     '4c: el registro de ayer NO marca hueco del visor (la atrasada estaba dentro del día anterior)');
-- 4d) corregirla SIN cambiar la fecha conserva «atrasada»; cambiarla al día del último registro (hoy) vuelve a decidir
create temp table c4 as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy - 2 from fx), 22,
    jsonb_build_object('corrige_id', (select (r->>'id')::uuid from r4), 'motivo', 'Corrección: eran 22 galones'))) as r;
select pg_temp.fx_ok((select tardia from mot_visor_orden where documento_id = (select (r->>'id')::uuid from c4)), '4d: corregir sin cambiar la fecha conserva atrasada');

-- 5) la hora del registro diario nunca queda en el futuro
create temp table r5 as select pg_temp.fx_enviar('motor_registro_diario', pg_temp.fx_registro((select hoy from fx), 1015, 1018, 75, 70,
    jsonb_build_object('fecha_hora', (now() + interval '5 hours')::text, 'corrige_id', (select (r->>'id')::uuid from c2), 'motivo', 'Corrección: el visor final era 70'))) as r;
select pg_temp.fx_ok((select fecha_hora <= now() from mot_registros where id = (select (r->>'id')::uuid from r5)), '5: fecha_hora limitada a ahora',
                     (select r::text from r5));

-- 6) el push no le llega al autor (sí al supervisor)
delete from alertas where clave = (select clave from k);
insert into push_suscripciones (perfil_id, endpoint, p256dh, auth, activa)
select x, 'https://qa.invalid/' || x, 'p', 'a', true from unnest(array[(select noex from fx), (select sup from fx)]) x;
select pg_temp.fx_descuadrar(-7);
create temp table r6 as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy - 3 from fx), 5)) as r;
create temp table p6 as select public.fn_alertas_plan_despacho(5, (select id from alertas where clave = (select clave from k))) as p;
select pg_temp.fx_ok((select count(*) from p6, jsonb_array_elements(p->0->'envios') e where e->>'perfil_id' = (select sup::text from fx)) = 1
                     and (select count(*) from p6, jsonb_array_elements(coalesce(p->0->'envios', '[]')) e where e->>'perfil_id' = (select noex::text from fx)) = 0,
                     '6: el push va al supervisor y no al autor', (select p::text from p6));

-- 7) una sola frase para la diferencia (signo único)
select pg_temp.fx_ok(public._mot_frase_dif(100, 90) = 'faltan 10 gal' and public._mot_frase_dif(61, 90) = 'sobran 29 gal', '7: faltan/sobran según el visor');
-- 8) el estado manda el orden y el cuadre de cada tanque
select pg_temp.fx_ok((select t ? 'cuadre' from jsonb_array_elements(public.fn_mot_estado_campo(null)->'tanques') t where t->>'id' = (select tanque::text from fx))
                     and (select r ? 'orden_visor' from jsonb_array_elements(public.fn_mot_estado_campo(null)->'registros') r where r->>'id' = (select reg1::text from fx)),
                     '8: el estado trae orden_visor y cuadre');
rollback;
