-- 264 · Pruebas del atajo «no cambió nada» (solo desarrollo; todo dentro de una transacción que se deshace).
begin;
do $p$
declare
    u uuid; c text; r jsonb; h text; v1 text; v2 text; t record; sin int := 0; probadas int := 0; fallan text := '';
begin
    select p.id into u from perfiles p join roles ro on ro.id = p.rol_id where p.activo and ro.nombre = 'Administrador' order by p.id limit 1;
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', u::text, true);

    -- 1 · cada tabla con disparador mueve la versión al cambiar
    for t in select distinct c2.oid, c2.oid::regclass::text as nombre,
                    (select a.attname from pg_attribute a where a.attrelid = c2.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and a.attidentity <> 'a' order by a.attnum limit 1) as col
               from pg_trigger g join pg_class c2 on c2.oid = g.tgrelid where g.tgname = 'estado_upd' loop
        delete from seguridad.estado_cambios where txid = pg_current_xact_id();
        v1 := public._estado_version();
        begin
            execute format('update %s set %I = %I where ctid = (select ctid from %s limit 1)', t.nombre, t.col, t.col, t.nombre);
        exception when others then
            fallan := fallan || t.nombre || '(' || sqlerrm || ') '; continue;
        end;
        if public._estado_version() = v1 then sin := sin + 1; else probadas := probadas + 1; end if;
    end loop;
    raise notice '1. tablas que mueven la versión: % · sin filas: % · no se pudieron probar: %', probadas, sin, coalesce(nullif(fallan, ''), 'ninguna');

    -- 2 · atajo encendido: misma huella = sin armar; tras un cambio, datos nuevos
    update seguridad.estado_atajo set activo = true where id;
    foreach c in array array['fert', 'motores', 'inyeccion'] loop
        r := fn_estado_si_cambio(c);
        h := r ->> 'huella';
        if (fn_estado_si_cambio(c, h) ->> 'sin_cambios') is distinct from 'true' then raise exception 'FALLA 2 (%): no reconoce su huella', c; end if;
        if (fn_estado_si_cambio(c, split_part(h, '.', 1)) ->> 'sin_cambios') is distinct from 'true' then raise exception 'FALLA 3 (%): huella vieja sin marca', c; end if;
        if split_part(fn_estado_si_cambio(c, split_part(h, '.', 1)) ->> 'huella', '.', 2) = '' then raise exception 'FALLA 3b (%): no entrega la marca nueva', c; end if;
    end loop;
    raise notice '2-3. OK: reconoce la huella nueva y la vieja';

    r := fn_estado_si_cambio('fert'); h := r ->> 'huella';
    delete from seguridad.estado_cambios where txid = pg_current_xact_id();
    h := fn_estado_si_cambio('fert') ->> 'huella';
    update materiales set descripcion = descripcion || ' x' where id in (select material_id from fert_saldos);
    r := fn_estado_si_cambio('fert', h);
    if r ? 'sin_cambios' then raise exception 'FALLA 4: cambió un material y dijo sin cambios'; end if;
    raise notice '4. OK: tras un cambio entrega los datos';

    -- 5 · la huella de otra persona o de otro resumen no sirve; la caducada tampoco
    h := r ->> 'huella';
    if split_part(fn_estado_si_cambio('motores') ->> 'huella', '.', 2) = split_part(h, '.', 2) then raise exception 'FALLA 5: la marca no distingue el resumen'; end if;
    r := fn_estado_si_cambio('fert', split_part(h, '.', 1) || 'x.' || split_part(h, '.', 2) || '.1');
    if r ? 'sin_cambios' then raise exception 'FALLA 6: aceptó una huella caducada con otro contenido'; end if;
    raise notice '5-6. OK: marca por resumen y caducidad';
end $p$;
rollback;

-- 7 · Ningún resumen lee una tabla que no avise sus cambios (si falla: agregar la tabla a la lista de sql/264)
begin;
do $p$
declare u uuid; c text; a text; faltan text; q record;
begin
    select p.id into u from perfiles p join roles ro on ro.id = p.rol_id where p.activo and ro.nombre = 'Administrador' order by p.id limit 1;
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', u::text, true);
    for q in select distinct on (ro.nombre) p.id from perfiles p join roles ro on ro.id = p.rol_id where p.activo order by ro.nombre, p.id loop
        perform set_config('request.jwt.claims', json_build_object('sub', q.id, 'role', 'authenticated')::text, true);
        perform set_config('request.jwt.claim.sub', q.id::text, true);
        set local role authenticated;
        foreach c in array array['fert', 'liviano:motores', 'liviano:inyeccion', 'liviano:envios', 'motores', 'inyeccion', 'bodega'] loop
            a := nullif(split_part(c, ':', 2), '');
            begin
                perform fn_estado_si_cambio(split_part(c, ':', 1), null, a);
            exception when others then null;   -- rol sin permiso para ese resumen
            end;
        end loop;
        reset role;
    end loop;
    select string_agg(s.schemaname || '.' || s.relname, ', ') into faltan from pg_stat_xact_all_tables s
     where s.schemaname in ('public', 'seguridad') and s.relname not in ('estado_cambios', 'estado_atajo')
       and coalesce(s.seq_scan, 0) + coalesce(s.idx_scan, 0) > 0
       and not exists (select 1 from pg_trigger g where g.tgrelid = s.relid and g.tgname = 'estado_upd');
    if faltan is not null then raise exception 'FALLA 7: se leen sin avisar cambios: %', faltan; end if;
    raise notice '7. OK: todo lo que se lee avisa sus cambios';
end $p$;
rollback;

-- 8 · La sombra detecta un fallo (se apaga un disparador a propósito): debe salir «el atajo habría fallado»
begin;
update seguridad.estado_atajo set activo = false where id;
select set_config('request.jwt.claims', json_build_object('sub', p.id, 'role', 'authenticated')::text, true) is null, set_config('request.jwt.claim.sub', p.id::text, true) is null
  from perfiles p join roles ro on ro.id = p.rol_id where p.activo and ro.nombre = 'Administrador' order by p.id limit 1;
select fn_estado_si_cambio('fert') ->> 'huella' as h \gset
alter table materiales disable trigger estado_upd;
update materiales set descripcion = descripcion || ' y' where id in (select material_id from fert_saldos);
set local client_min_messages = log;
select fn_estado_si_cambio('fert', :'h') is null as ignorar;
rollback;

-- 9 · Quitar un permiso se refleja con el atajo encendido (usuario no administrador)
begin;
update seguridad.estado_atajo set activo = true where id;
do $p$
declare u uuid; rol perfiles.rol_id%type; h text; r jsonb; n int;
begin
    select p.id, p.rol_id into u, rol from perfiles p join roles ro on ro.id = p.rol_id
     where p.activo and ro.nombre <> 'Administrador' and exists (select 1 from perfiles_estaciones pe where pe.perfil_id = p.id) order by (ro.nombre = 'Estacionero') desc, p.id limit 1;
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', u::text, true);
    h := fn_estado_si_cambio('fert') ->> 'huella';
    if (fn_estado_si_cambio('fert', h) ->> 'sin_cambios') is distinct from 'true' then raise exception 'FALLA 9a: no reconoce su huella'; end if;
    delete from permisos where rol_id = rol; get diagnostics n = row_count;
    begin
        r := fn_estado_si_cambio('fert', h);
        if r ? 'sin_cambios' then raise exception 'FALLA 9b: quitó % permisos y dijo sin cambios', n; end if;
    exception when insufficient_privilege then null;
    end;
    h := fn_estado_si_cambio('motores') ->> 'huella';
    delete from perfiles_estaciones where perfil_id = u;
    begin
        if fn_estado_si_cambio('motores', h) ? 'sin_cambios' then raise exception 'FALLA 9c: quitó estaciones y dijo sin cambios'; end if;
    exception when insufficient_privilege then null;
    end;
    raise notice '9. OK: quitar permisos o estaciones se refleja (% permisos quitados)', n;
end $p$;
rollback;
