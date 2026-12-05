-- =====================================================================
-- Fixture PROPIO de Motores (2026-12-04). NO usa datos DEMO compartidos: cada prueba crea lo suyo.
-- Pruebas SQL (con rollback):   begin;  \ir _fixture_motores.sql   ...pruebas...   rollback;
-- QA con clics: lo usa pruebas/qa/fixture_motores.ps1 (crea los usuarios con contraseña en fx_in, define fx.prefijo y hace commit).
-- Crea 5 personas con roles PROPIOS:
--   noex   : Motores ver/registrar/anular + Alertas ver + Campo ver (NO exento). Custodio de la estación A.
--   sup    : supervisor: Motores ver/configurar/anular + Alertas ver.
--   solo   : SOLO Motores (ver/registrar), nada de Fertirriego. Custodio de la estación B (si se crea).
--   adm    : administrador (rol de acceso total).
--   exento : Motores ver/registrar + «Registrar sin alertas de cuadre». Custodio de la estación C (si se crea).
-- Estación A (siempre): REAL (no práctica), motor real INSTALADO hace 30 días, tanque de 300 gal, custodia de `noex`, y por el
-- camino real (fn_fert_sincronizar como su custodio) dos registros diarios: anteayer visor 100 → 90 (SALDO_INICIAL) y ayer 90 → 80.
-- Saldo = 80, visor = 80, diferencia 0.  Con `set fx.estaciones = 'ABC'` crea también B (de `solo`) y C (de `exento`) iguales.
-- Deja: tabla `fx` (ids de A y personas), tabla `fx_est` (todas las estaciones) y funciones pg_temp.fx_* (ver abajo).
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create temp table if not exists fx_in (clave text primary key, perfil_id uuid not null);

create temp table fx (
    prefijo text, zona uuid, est uuid, eq uuid, tanque uuid, mat uuid, hoy date,
    noex uuid, sup uuid, solo uuid, adm uuid, exento uuid,
    rol_noex smallint, rol_sup smallint, rol_solo smallint, rol_exento smallint,
    reg1 uuid, reg2 uuid
);
create temp table fx_est (letra text primary key, custodio text, est uuid, eq uuid, tanque uuid, reg1 uuid, reg2 uuid);

-- ---------------------------------------------------------------- utilidades
-- cambiar de persona: perform pg_temp.fx_como('noex');
create or replace function pg_temp.fx_como(p_clave text)
returns uuid language plpgsql as $$
declare v uuid;
begin
    execute format('select %I from fx', p_clave) into v;
    perform set_config('request.jwt.claim.sub', v::text, false);
    return v;
end $$;

-- enviar UNA operación por el camino real; devuelve el resultado {id, estado, mensaje, observaciones}
create or replace function pg_temp.fx_enviar(p_tipo text, p_datos jsonb, p_id uuid default gen_random_uuid(), p_en_nombre uuid default null)
returns jsonb language sql as $$
    select public.fn_fert_sincronizar(jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'id', p_id, 'tipo', p_tipo, 'creado_en', now(), 'enviado_en', now(), 'inmediato', true, 'en_nombre_de', p_en_nombre,
        'ubicacion', jsonb_build_object('lat', 13.3, 'lon', -87.2), 'datos', p_datos))))->0
$$;

-- datos de un registro diario (estación A salvo que se indique la letra)
create or replace function pg_temp.fx_registro(p_fecha date, p_hi numeric, p_hf numeric, p_vi numeric, p_vf numeric,
                                               p_extra jsonb default '{}'::jsonb, p_letra text default 'A')
returns jsonb language sql as $$
    select jsonb_build_object('equipo_id', e.eq, 'estacion_id', e.est, 'tanque_id', e.tanque, 'fecha', p_fecha::text,
                              'fecha_hora', ((p_fecha::timestamp + interval '17 hours') at time zone 'America/Tegucigalpa')::text,
                              'horo_ini', p_hi, 'horo_fin', p_hf, 'visor_ini', p_vi, 'visor_fin', p_vf,
                              'horo_cambiado', false, 'visor_cambiado', false, 'comentario', '') || p_extra
      from fx_est e where e.letra = p_letra
$$;

-- datos de una recepción (14:00 hora de Honduras del día)
create or replace function pg_temp.fx_recepcion(p_fecha date, p_gal numeric, p_extra jsonb default '{}'::jsonb, p_letra text default 'A')
returns jsonb language sql as $$
    select jsonb_build_object('tanque_id', e.tanque, 'estacion_id', e.est, 'galones', p_gal,
                              'fecha_hora', ((p_fecha::timestamp + interval '14 hours') at time zone 'America/Tegucigalpa')::text) || p_extra
      from fx_est e where e.letra = p_letra
$$;

-- dentro de UNA transacción todos los now() son iguales: para simular «se guardó antes» se atrasa lo ya guardado
create or replace function pg_temp.fx_atrasar(p_minutos integer)
returns void language sql as $$
    update public.mot_movimientos set creado_en = creado_en - make_interval(mins => p_minutos)
     where tanque_id in (select tanque from fx_est) and creado_en > now() - interval '1 second';
    update public.fert_operaciones set recibido_en = recibido_en - make_interval(mins => p_minutos), creado_en = creado_en - make_interval(mins => p_minutos)
     where estacion_id in (select est from fx_est) and recibido_en > now() - interval '1 second';
$$;

create or replace function pg_temp.fx_saldo(p_letra text default 'A') returns numeric language sql as $$
    select round(public._mot_saldo_actual((select tanque from fx_est where letra = p_letra)), 2)
$$;
create or replace function pg_temp.fx_dif(p_letra text default 'A') returns numeric language sql as $$
    select round((select diferencia from public._mot_cuadre_tanque((select tanque from fx_est where letra = p_letra))), 2)
$$;
-- crear un descuadre (deriva del libro, como si algo se hubiera registrado mal): mueve el saldo sin tocar el visor
create or replace function pg_temp.fx_descuadrar(p_gal numeric, p_letra text default 'A') returns void language sql as $$
    select public._mot_mover(public._mot_op_realineo('Fixture: descuadre de prueba'), e.tanque, (select mat from fx), 'AJUSTE_VISOR', p_gal, now() - interval '3 days', 'fixture', null)
      from fx_est e where e.letra = p_letra
$$;

-- resultado de una comprobación
create or replace function pg_temp.fx_ok(p_cond boolean, p_que text, p_detalle text default null) returns text language sql as $$
    select case when coalesce(p_cond, false) then 'OK ' || p_que else 'FALLA ' || p_que || coalesce(': ' || p_detalle, '') end
$$;

-- una estación propia con motor, tanque, custodia de `p_custodio` y dos registros diarios hechos por él
create or replace function pg_temp.fx_crear_estacion(p_letra text, p_custodio text)
returns void language plpgsql as $$
declare
    f     record;
    v_est uuid := gen_random_uuid();
    v_eq  uuid := gen_random_uuid();
    v_tq  uuid := gen_random_uuid();
    v_asg uuid := gen_random_uuid();
    v_cus uuid;
    r     jsonb;
    v_sub text := current_setting('request.jwt.claim.sub', true);
begin
    select * into f from fx;
    execute format('select %I from fx', p_custodio) into v_cus;
    insert into public.estaciones_riego (id, nombre, zona_id, activo) values (v_est, f.prefijo || ' Estación ' || p_letra, f.zona, true);
    insert into public.equipos (id, codigo, nombre) values (v_eq, f.prefijo || '-M' || p_letra, f.prefijo || ' Motor ' || p_letra);
    insert into public.mot_tanques (id, estacion_id, motor_equipo_id, nombre, capacidad_gal, material_id, zona_id, asignado_at, asignado_por)
    values (v_tq, v_est, v_eq, f.prefijo || ' Tanque ' || p_letra, 300, f.mat, f.zona, now() - interval '30 days', f.adm);
    insert into public.mot_motores (equipo_id, modelo, intervalo_horas, aviso_horas, capacidad_tanque_gal, estado, estacion_id, tanque_id, activo, publicado_at)
    values (v_eq, 'QA', 500, 50, 300, 'EN_ESTACION', v_est, v_tq, true, now());
    insert into public.mot_custodias (equipo_id, ubicacion, estacion_id, tanque_id, desde, horo_entrada)
    values (v_eq, 'ESTACION', v_est, v_tq, now() - interval '30 days', 1000);
    -- el motor quedó INSTALADO hace 30 días (lo que mira _mot_estado_en)
    insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, creado_en, recibido_en, inmediato, datos, resultado)
    values (v_asg, 'motor_asignar', v_est, f.adm, now() - interval '30 days', now() - interval '30 days', true, '{}'::jsonb, 'ACEPTADO');
    insert into public.mot_asignaciones (id, equipo_id, tipo, estacion_destino, tanque_id, fecha_hora, motivo, registrado_por, creado_en, horometro)
    values (v_asg, v_eq, 'INSTALADO', v_est, v_tq, now() - interval '30 days', 'Fixture QA', f.adm, now() - interval '30 days', 1000);
    -- la estación a cargo del custodio (asignada por el administrador hace 30 días)
    insert into public.fert_relevos (id, estacion_id, metodo, estado, entrega_id, recibe_id, entregado_at, recibido_at, registrado_por)
    values (gen_random_uuid(), v_est, 'ASIGNACION', 'ASIGNADO', null, v_cus, now() - interval '30 days', now() - interval '30 days', f.adm);
    insert into public.fert_custodia (estacion_id, custodio_id, estado, desde)
    values (v_est, v_cus, 'ACTIVA', now() - interval '30 days')
    on conflict (estacion_id) do update set custodio_id = excluded.custodio_id, estado = 'ACTIVA', desde = excluded.desde;
    insert into public.perfiles_estaciones (perfil_id, estacion_id)
    select x, v_est from unnest(array[f.noex, f.sup, f.solo, f.exento]) x on conflict do nothing;
    insert into fx_est (letra, custodio, est, eq, tanque) values (p_letra, p_custodio, v_est, v_eq, v_tq);

    -- punto de partida por el camino real, como el custodio
    perform set_config('request.jwt.claim.sub', v_cus::text, false);
    r := pg_temp.fx_enviar('motor_registro_diario', pg_temp.fx_registro(f.hoy - 2, 1000, 1005, 100, 90, '{}'::jsonb, p_letra));
    if r->>'estado' not like 'ACEPTADO%' then raise exception 'fixture %: registro 1 rechazado: %', p_letra, r; end if;
    update fx_est set reg1 = (r->>'id')::uuid where letra = p_letra;
    perform pg_temp.fx_atrasar(600);
    r := pg_temp.fx_enviar('motor_registro_diario', pg_temp.fx_registro(f.hoy - 1, 1005, 1010, 90, 80, '{}'::jsonb, p_letra));
    if r->>'estado' not like 'ACEPTADO%' then raise exception 'fixture %: registro 2 rechazado: %', p_letra, r; end if;
    update fx_est set reg2 = (r->>'id')::uuid where letra = p_letra;
    perform pg_temp.fx_atrasar(300);
    if abs(pg_temp.fx_saldo(p_letra) - 80) > 0.005 or pg_temp.fx_dif(p_letra) <> 0 then
        raise exception 'fixture %: saldo % / diferencia % (debían ser 80 / 0)', p_letra, pg_temp.fx_saldo(p_letra), pg_temp.fx_dif(p_letra);
    end if;
    perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), false);
end $$;

-- ---------------------------------------------------------------- personas
do $fx$
declare
    v_pref text := coalesce(nullif(current_setting('fx.prefijo', true), ''), 'QAT' || to_char(clock_timestamp(), 'HH24MISSUS'));
    v_zona uuid := (select z.id from public.zonas z order by z.nombre limit 1);
    v_mat  uuid := (select c.material_diesel_id from public.mot_bajada_config c where c.id);
    v_rol  smallint;
    v_ids  jsonb := '{}'::jsonb;
    k      text;
    v_id   uuid;
    v_roles jsonb := '{}'::jsonb;
    v_adm_rol smallint := (select r.id from public.roles r where r.acceso_total order by r.id limit 1);
    v_pest text := '["motores","pestana_hoy"],["motores","pestana_tanques"],["motores","pestana_historial"],["motores","pestana_motores"],["campo","ver"]';
    v_perm jsonb;
    p jsonb;
begin
    if v_mat is null then
        raise exception 'fixture: falta el producto diésel (mot_bajada_config)';
    end if;
    v_perm := jsonb_build_object(
        'noex',   ('[["motores","ver"],["motores","registrar"],["motores","anular"],["alertas","ver"],' || v_pest || ']')::jsonb,
        'sup',    ('[["motores","ver"],["motores","configurar"],["motores","anular"],["alertas","ver"],' || v_pest || ']')::jsonb,
        'solo',   ('[["motores","ver"],["motores","registrar"],' || v_pest || ']')::jsonb,
        'exento', ('[["motores","ver"],["motores","registrar"],["motores","motor_sin_alerta_cuadre"],' || v_pest || ']')::jsonb);
    foreach k in array array['noex', 'sup', 'solo', 'adm', 'exento'] loop
        v_id := (select f.perfil_id from fx_in f where f.clave = k);
        if v_id is null then
            v_id := gen_random_uuid();
            insert into auth.users (id, email, instance_id, aud, role)
            values (v_id, lower(v_pref) || '.' || k || '@qa.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
        end if;
        if k = 'adm' then
            v_rol := v_adm_rol;
        else
            v_rol := (select greatest(coalesce(max(r.id), 0), 900) + 1 from public.roles r where r.id < 32000);
            insert into public.roles (id, codigo, nombre, descripcion)
            values (v_rol, upper(v_pref) || '_' || upper(k), v_pref || ' ' || k, 'Rol de QA (fixture de Motores); se borra con el fixture');
            for p in select * from jsonb_array_elements(v_perm->k) loop
                insert into public.permisos (rol_id, recurso, accion, permitido, alcance)
                values (v_rol, p->>0, p->>1, true, 'global');
            end loop;
            v_roles := v_roles || jsonb_build_object(k, v_rol);
        end if;
        insert into public.perfiles (id, nombre, rol_id, activo)
        values (v_id, v_pref || ' ' || initcap(k), v_rol, true)
        on conflict (id) do update set nombre = excluded.nombre, rol_id = excluded.rol_id, activo = true;
        insert into seguridad.perfiles_roles (perfil_id, rol_id) values (v_id, v_rol) on conflict do nothing;
        v_ids := v_ids || jsonb_build_object(k, v_id);
    end loop;
    insert into fx (prefijo, zona, mat, hoy, noex, sup, solo, adm, exento, rol_noex, rol_sup, rol_solo, rol_exento)
    values (v_pref, v_zona, v_mat, public._mot_dia(now()), (v_ids->>'noex')::uuid, (v_ids->>'sup')::uuid, (v_ids->>'solo')::uuid,
            (v_ids->>'adm')::uuid, (v_ids->>'exento')::uuid,
            (v_roles->>'noex')::smallint, (v_roles->>'sup')::smallint, (v_roles->>'solo')::smallint, (v_roles->>'exento')::smallint);
end $fx$;

-- ---------------------------------------------------------------- estaciones
do $$
declare v text := coalesce(nullif(current_setting('fx.estaciones', true), ''), 'A');
begin
    perform pg_temp.fx_crear_estacion('A', 'noex');
    if position('B' in v) > 0 then perform pg_temp.fx_crear_estacion('B', 'solo'); end if;
    if position('C' in v) > 0 then perform pg_temp.fx_crear_estacion('C', 'exento'); end if;
    update fx set est = e.est, eq = e.eq, tanque = e.tanque, reg1 = e.reg1, reg2 = e.reg2 from fx_est e where e.letra = 'A';
    perform pg_temp.fx_como('noex');
end $$;
