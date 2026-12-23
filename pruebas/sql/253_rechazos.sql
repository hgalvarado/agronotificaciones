-- Prueba de sql/253 (solo desarrollo; todo con rollback). Imprime «OK n» o «FALLA n».
\set ON_ERROR_STOP 1
set client_min_messages = notice;
begin;

create temp table ctx as
select (select p.id from public.perfiles p where p.activo and not public._alerta_perfil_es_admin(p.id) limit 1) as yo,
       (select p.id from public.perfiles p where p.activo and public._alerta_perfil_es_admin(p.id) limit 1) as admin,
       (select e.id from public.estaciones_riego e where e.prueba_de is null and e.nombre not like 'PRUEBA%' limit 1) as est,
       gen_random_uuid() as op, gen_random_uuid() as op2, gen_random_uuid() as ok_op;

create or replace function pg_temp.ver(n text, b boolean) returns void language plpgsql as $$
begin
    raise notice '% %', case when coalesce(b, false) then 'OK' else 'FALLA' end, n;
end $$;

do $$
declare
    c record;
    v_clave text;
    d jsonb := '{"fecha_hora":"2026-12-23T10:00:00-06:00","lineas":[{"material_id":"00000000-0000-0000-0000-000000000001","cantidad":7}]}';
begin
    select * into c from ctx;
    insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, creado_en, recibido_en, datos, resultado, mensaje)
    values (c.op, 'recepcion', c.est, c.yo, now(), now(), d, 'RECHAZADO', 'No alcanza');
    v_clave := (select public._alerta_clave_rechazo(o) from public.fert_operaciones o where o.id = c.op);
    perform pg_temp.ver('1 rechazo crea alerta abierta sin estación',
        exists (select 1 from public.alertas where clave = v_clave and estado = 'abierta' and estacion_id is null and tipo = 'envio_rechazado' and url = '/admin/fertirriego-problemas'));

    insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, creado_en, recibido_en, datos, resultado, mensaje)
    values (c.op2, 'recepcion', c.est, c.yo, now(), now(), d, 'RECHAZADO', 'No alcanza');
    perform pg_temp.ver('2 dos intentos iguales = una sola alerta', (select count(*) from public.alertas where clave = v_clave) = 1);

    update public.fert_operaciones set revision_estado = 'AYUDA' where id = c.op;
    perform pg_temp.ver('3 pedir ayuda crea su alerta', exists (select 1 from public.alertas where clave = 'ayuda|' || c.op and estado = 'abierta'));

    update public.fert_operaciones set revision_estado = 'RESUELTO', revision_accion = 'DESCARTADO_POR_USUARIO', revision_por = c.yo where id = c.op;
    perform pg_temp.ver('4 descartar en el teléfono no lo quita al administrador',
        (select revision_estado is null and revision_accion = 'DESCARTADO_POR_USUARIO' from public.fert_operaciones where id = c.op));

    update public.fert_operaciones set revision_estado = 'RESUELTO', revision_accion = 'DESCARTADO', revision_por = c.admin where id = c.op;
    perform pg_temp.ver('5 el administrador sí lo cierra', (select revision_estado = 'RESUELTO' from public.fert_operaciones where id = c.op));
    perform pg_temp.ver('6 con otro pendiente la alerta sigue abierta', exists (select 1 from public.alertas where clave = v_clave and estado = 'abierta'));
    perform pg_temp.ver('7 la alerta de ayuda se cerró', not exists (select 1 from public.alertas where clave = 'ayuda|' || c.op and estado = 'abierta'));

    insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, creado_en, recibido_en, datos, resultado)
    values (c.ok_op, 'recepcion', c.est, c.yo, now(), now(), d, 'ACEPTADO');
    perform pg_temp.ver('8 si entra lo mismo, el rechazado se cierra solo',
        (select revision_estado = 'RESUELTO' and revision_accion = 'REENVIADO' from public.fert_operaciones where id = c.op2));
    perform pg_temp.ver('9 y su alerta también', not exists (select 1 from public.alertas where clave = v_clave and estado = 'abierta'));
    perform pg_temp.ver('10 ya guardado', public._fert_ya_guardado('recepcion', c.est, d));
    perform pg_temp.ver('11 detalle legible', public._fert_problema_detalle('motor_registro_diario',
        '{"fecha":"2026-12-19","horo_ini":1,"horo_fin":2,"rpm":1.2}') = 'horómetro 1 a 2 · RPM 1.2 · del 19/12');

    perform set_config('request.jwt.claim.sub', c.yo::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', c.yo, 'role', 'authenticated')::text, true);
    d := jsonb_build_object('p_id', gen_random_uuid(), 'p_tipo', 'recepcion', 'p_documento', gen_random_uuid(), 'p_datos', d);
    perform public.fn_fert_corregir_rechazada(d, c.est, 'No alcanza');
    perform public.fn_fert_corregir_rechazada(d, c.est, 'No alcanza otra vez');
    perform pg_temp.ver('12 la corrección rechazada queda una vez',
        (select count(*) = 1 and max(mensaje) = 'No alcanza otra vez' from public.fert_operaciones where tipo = 'correccion' and datos->>'p_id' = d->>'p_id'));
    perform pg_temp.ver('13 revoluciones en miles', position('253:rpm-miles' in pg_get_functiondef('public._mot_op_registro_diario(uuid,jsonb,timestamptz,boolean,uuid)'::regprocedure)) > 0);
end $$;

-- camino real: el teléfono envía, la base rechaza, el administrador acepta
do $$
declare
    c record;
    b public.fert_operaciones;
    v_id uuid := gen_random_uuid();
    v_clave text;
    r jsonb;
begin
    select * into c from ctx;
    select * into b from public.fert_operaciones o where o.tipo = 'aplicacion_lote' and o.resultado like 'ACEPTADO%' order by o.recibido_en desc limit 1;
    if b.id is null then raise notice 'SIN PROBAR camino real: no hay inyecciones en esta base'; return; end if;
    perform set_config('request.jwt.claim.sub', b.perfil_id::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', b.perfil_id, 'role', 'authenticated')::text, true);
    r := public.fn_fert_sincronizar(jsonb_build_array(jsonb_build_object('id', v_id, 'tipo', 'aplicacion_lote', 'creado_en', now(), 'enviado_en', now(),
        'inmediato', true, 'datos', b.datos || jsonb_build_object('area_mz', 9999, 'fecha_hora', now()))));
    perform pg_temp.ver('14 la base rechaza el envío real: ' || r::text, (select resultado = 'RECHAZADO' from public.fert_operaciones where id = v_id));
    v_clave := (select public._alerta_clave_rechazo(o) from public.fert_operaciones o where o.id = v_id);
    perform pg_temp.ver('15 deja alerta', exists (select 1 from public.alertas where clave = v_clave and estado = 'abierta'));
    perform pg_temp.ver('16 el administrador la puede ver', public._alerta_ve(c.admin, null, null) = 'global');
    perform pg_temp.ver('17 entra en el plan de avisos al teléfono',
        exists (select 1 from public.alertas where clave = v_clave) and public.fn_alertas_plan_despacho(1, (select id from public.alertas where clave = v_clave)) is not null);
    -- como si fuera de ayer: la alerta lleva la fecha de ayer y «Aceptar» reinserta con la de hoy
    update public.fert_operaciones set recibido_en = recibido_en - interval '1 day' where id = v_id;
    update public.alertas set clave = (select public._alerta_clave_rechazo(o) from public.fert_operaciones o where o.id = v_id) where clave = v_clave;
    v_clave := (select public._alerta_clave_rechazo(o) from public.fert_operaciones o where o.id = v_id);
    perform set_config('request.jwt.claim.sub', c.admin::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', c.admin, 'role', 'authenticated')::text, true);
    r := public.fn_fert_problema_aceptar(v_id, 'prueba 253');
    perform pg_temp.ver('18 el administrador lo acepta: ' || r::text, (r->>'ok')::boolean);
    perform pg_temp.ver('19 y la alerta se cierra', not exists (select 1 from public.alertas where clave = v_clave and estado = 'abierta'));
end $$;

-- «Enviar otra vez» que se vuelve a rechazar: queda uno solo y la alerta sigue
do $$
declare
    c record;
    v1 uuid := gen_random_uuid();
    v2 uuid := gen_random_uuid();
    d jsonb := '{"fecha_hora":"2026-12-22T10:00:00-06:00","lineas":[{"material_id":"00000000-0000-0000-0000-000000000002","cantidad":3}]}';
begin
    select * into c from ctx;
    insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, creado_en, recibido_en, datos, resultado, mensaje)
    values (v1, 'devolucion_bodega', c.est, c.yo, now(), now(), d, 'RECHAZADO', 'x');
    insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, creado_en, recibido_en, datos, resultado, mensaje)
    values (v2, 'devolucion_bodega', c.est, c.yo, now(), now(), d || jsonb_build_object('reemplaza', v1), 'RECHAZADO', 'x');
    perform pg_temp.ver('20 el reenvío reemplaza al anterior', (select revision_accion = 'REENVIADO' from public.fert_operaciones where id = v1));
    perform pg_temp.ver('21 la alerta sigue abierta y es una', (select count(*) filter (where estado = 'abierta') = 1 from public.alertas
        where clave = (select public._alerta_clave_rechazo(o) from public.fert_operaciones o where o.id = v2)));
    perform pg_temp.ver('22 otro turno no es el mismo registro',
        not public._fert_mismo('recepcion', d || '{"turno_ciclo_id":"a"}', d || '{"turno_ciclo_id":"b"}'));
end $$;
rollback;
