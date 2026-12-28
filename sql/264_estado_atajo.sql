-- 264 · Atajo «no cambió nada» (saturación del 2026-12-28): 58 % de las cargas armaban todo el resumen solo para decir «sigue igual».
-- Cada cambio en una tabla que leen los resúmenes anota la transacción; la huella del teléfono lleva esa marca y, si coincide,
-- se responde sin armar (y sin ocupar cupo de la 263). Caduca a los 30 minutos y al cambiar el día.
-- NACE APAGADO (modo sombra: arma igual y deja «264: el atajo habría fallado» en los logs si se equivocaría).
--   encender: update seguridad.estado_atajo set activo = true where id;     apagar: ... set activo = false where id;
-- Redefine fn_estado_si_cambio completa (incluye el cupo 263). Si se re-corre 249 o 263 → re-correr 264.
set local lock_timeout = '4s';

create table if not exists seguridad.estado_cambios (txid xid8 not null, tabla text not null, en timestamptz not null default now(), primary key (txid, tabla));
create table if not exists seguridad.estado_atajo (id boolean primary key default true check (id), activo boolean not null default false);
insert into seguridad.estado_atajo (id) values (true) on conflict do nothing;
revoke all on seguridad.estado_cambios, seguridad.estado_atajo from public, anon, authenticated;

create or replace function seguridad._estado_anotar() returns trigger language plpgsql security definer set search_path = pg_temp as $$
begin
    if tg_op <> 'TRUNCATE' then
        if not exists (select 1 from filas) then return null; end if;
    end if;
    insert into seguridad.estado_cambios (txid, tabla) values (pg_current_xact_id(), tg_table_schema || '.' || tg_table_name) on conflict do nothing;
    return null;
end $$;

-- Solo cuenta lo ya confirmado: una transacción que confirma tarde cambia la versión cuando confirma
create or replace function public._estado_version() returns text language sql stable security definer set search_path = pg_temp as $$
    select count(*)::text || '-' || coalesce(sum(txid::text::numeric), 0)::text from seguridad.estado_cambios
$$;
create or replace function public._estado_atajo_activo() returns boolean language sql stable security definer set search_path = pg_temp as $$
    select coalesce((select activo from seguridad.estado_atajo where id), false)
$$;
revoke all on function public._estado_version(), public._estado_atajo_activo() from public, anon;
grant execute on function public._estado_version(), public._estado_atajo_activo() to authenticated;

do $mig$
declare t text;
begin
    foreach t in array array[
        'public.acciones',
        'public.categorias_equipo',
        'public.equipos',
        'public.estaciones_riego',
        'public.fert_aplicaciones',
        'public.fert_aplicaciones_detalle',
        'public.fert_apoyos',
        'public.fert_bitacora_riego',
        'public.fert_capacidad_estacion',
        'public.fert_capacidad_estandar',
        'public.fert_capacidad_prestamos',
        'public.fert_choferes',
        'public.fert_choferes_vehiculos',
        'public.fert_conteos',
        'public.fert_conteos_detalle',
        'public.fert_correcciones',
        'public.fert_custodia',
        'public.fert_devoluciones_bodega',
        'public.fert_devoluciones_bodega_detalle',
        'public.fert_envases_movimientos',
        'public.fert_envases_tipos',
        'public.fert_estacion_control',
        'public.fert_historico_permisos',
        'public.fert_movimientos',
        'public.fert_operaciones',
        'public.fert_plan',
        'public.fert_recepciones',
        'public.fert_recepciones_detalle',
        'public.fert_relevos',
        'public.fert_relevos_diferencias',
        'public.fert_saldos',
        'public.fert_traslados',
        'public.fert_traslados_detalle',
        'public.fert_vehiculos',
        'public.iny_aplicaciones',
        'public.iny_aplicaciones_detalle',
        'public.iny_categorias',
        'public.iny_correcciones',
        'public.iny_objetivos',
        'public.iny_plan',
        'public.lotes',
        'public.lotes_temporada',
        'public.materiales',
        'public.mot_asignaciones',
        'public.mot_avisos_descartados',
        'public.mot_bajada_config',
        'public.mot_custodias',
        'public.mot_devoluciones',
        'public.mot_doc_motor',
        'public.mot_mantenimientos',
        'public.mot_motores',
        'public.mot_movimientos',
        'public.mot_recepciones',
        'public.mot_reemplazos',
        'public.mot_registros',
        'public.mot_saldos',
        'public.mot_tanques',
        'public.mot_visor_orden',
        'public.pantallas',
        'public.perfiles',
        'public.perfiles_estaciones',
        'public.perfiles_zonas',
        'public.permisos',
        'public.roles',
        'public.temporadas',
        'public.turnos',
        'public.turnos_ciclo',
        'public.zonas',
        'seguridad.fert_pruebas',
        'seguridad.fert_pruebas_participantes',
        'seguridad.perfiles_roles'
    ] loop
        if to_regclass(t) is null then raise notice '264: no existe %', t; continue; end if;
        execute format('drop trigger if exists estado_ins on %s', t);
        execute format('drop trigger if exists estado_upd on %s', t);
        execute format('drop trigger if exists estado_del on %s', t);
        execute format('drop trigger if exists estado_tru on %s', t);
        execute format('create trigger estado_ins after insert on %s referencing new table as filas for each statement execute function seguridad._estado_anotar()', t);
        execute format('create trigger estado_upd after update on %s referencing new table as filas for each statement execute function seguridad._estado_anotar()', t);
        execute format('create trigger estado_del after delete on %s referencing old table as filas for each statement execute function seguridad._estado_anotar()', t);
        execute format('create trigger estado_tru after truncate on %s for each statement execute function seguridad._estado_anotar()', t);
    end loop;
    if exists (select 1 from pg_extension where extname = 'pg_cron') then
        perform cron.schedule('estado-cambios-purga', '17 8 * * *', 'delete from seguridad.estado_cambios where en < now() - interval ''2 days''');
    end if;
end $mig$;

CREATE OR REPLACE FUNCTION public.fn_estado_si_cambio(p_cual text, p_huella text DEFAULT NULL::text, p_arg text DEFAULT NULL::text, p_secciones jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_res    jsonb;
    v_huella text;
    v_campos jsonb;        -- sección -> campo (fecha) por el que se parte en días
    v_k      text;
    v_v      jsonb;
    v_campo  text;
    v_ant    jsonb;
    v_h      text;
    v_bm     jsonb;
    v_cam    text[];
    v_mapa   jsonb := '{}'::jsonb;
    v_planas jsonb := '{}'::jsonb;
    v_mapas  jsonb := '{}'::jsonb;
    v_bk     jsonb := '{}'::jsonb;
    v_datos  jsonb;
    v_orden  jsonb;
    v_marca  text;         -- 264: versión de los datos + quién + qué + día
    v_activo boolean;
    v_vigente boolean := false;  -- 264: la huella del teléfono es de esta misma marca y tiene menos de 30 min
begin
    if auth.uid() is null then
        raise exception 'Sesión requerida' using errcode = '28000';
    end if;

    if p_cual not in ('fert', 'liviano', 'bodega', 'motores', 'inyeccion') then
        raise exception 'Estado desconocido: %', p_cual using errcode = '22023';
    end if;

    -- 264:atajo · si desde que el teléfono bajó no cambió NINGÚN dato de los que se leen, se responde sin armar nada
    v_marca := substr(md5(public._estado_version() || '|' || auth.uid()::text || '|' || p_cual || '|' || coalesce(p_arg, '') || '|'
                          || (now() at time zone 'America/Tegucigalpa')::date::text), 1, 16);
    v_activo := public._estado_atajo_activo();
    if split_part(coalesce(p_huella, ''), '.', 2) = v_marca and split_part(p_huella, '.', 3) ~ '^[0-9]{1,12}$' then
        v_vigente := extract(epoch from now()) - split_part(p_huella, '.', 3)::bigint < 1800;
    end if;
    if v_vigente and v_activo then
        return jsonb_build_object('sin_cambios', true, 'huella', p_huella);
    end if;

    -- 263:cupo
    if p_cual <> 'bodega' and (not pg_try_advisory_xact_lock(hashtext('estado:' || auth.uid()::text || ':' || coalesce(p_cual, '') || ':' || coalesce(p_arg, '')))
       or not (pg_try_advisory_xact_lock(263, 1) or pg_try_advisory_xact_lock(263, 2) or pg_try_advisory_xact_lock(263, 3))) then
        raise exception 'Hay mucha gente conectada: se actualiza en un momento.' using errcode = 'PT429';
    end if;

    v_res := case p_cual
        when 'fert'      then public.fn_fert_estado_campo()
        when 'liviano'   then public.fn_fert_estado_campo_liviano(coalesce(nullif(p_arg, ''), 'motores'))
        when 'bodega'    then public.fn_fert_bodega_general()
        when 'motores'   then public.fn_mot_estado_campo()
        when 'inyeccion' then public.fn_iny_estado_campo()
        else null
    end;
    if p_cual not in ('fert', 'liviano', 'bodega', 'motores', 'inyeccion') then
        raise exception 'Estado desconocido: %', p_cual using errcode = '22023';
    end if;

    -- jsonb se guarda con sus llaves ordenadas: el mismo contenido da siempre el mismo texto
    v_huella := md5(case when jsonb_typeof(v_res) = 'object' then (v_res - 'servidor_en')::text else coalesce(v_res::text, '') end);

    -- 264: en sombra (atajo apagado) se arma igual y se deja constancia si el atajo se habría equivocado
    if v_vigente and split_part(p_huella, '.', 1) <> v_huella then
        raise log '264: el atajo habría fallado (cual=% usuario=%)', p_cual, auth.uid();
    end if;
    if p_huella is not null and split_part(p_huella, '.', 1) = v_huella then
        return jsonb_build_object('sin_cambios', true, 'huella', v_huella || '.' || v_marca || '.' || floor(extract(epoch from now()))::bigint);
    end if;
    v_huella := v_huella || '.' || v_marca || '.' || floor(extract(epoch from now()))::bigint;

    -- Teléfono sin mapa (versión vieja) o estado que no es un objeto (la bodega es una lista chica): como la 239
    if p_secciones is null or jsonb_typeof(p_secciones) <> 'object' or jsonb_typeof(v_res) <> 'object' then
        if jsonb_typeof(v_res) = 'object' then
            return v_res || jsonb_build_object('huella', v_huella);
        end if;
        return jsonb_build_object('datos', coalesce(v_res, 'null'::jsonb), 'huella', v_huella);
    end if;

    -- Qué listas se parten en días y por qué campo (el teléfono recibe esta tabla y la guarda: no hay otra copia que mantener)
    v_campos := case p_cual
        when 'fert' then '{"movimientos":"fecha_hora","envases_movimientos":"fecha_hora","recepciones":"fecha_hora","devoluciones_bodega":"fecha_hora","aplicaciones":"fecha","bitacora_riego":"fecha","plan":"fecha"}'::jsonb
        when 'liviano' then '{}'::jsonb
        when 'motores' then '{"registros":"fecha","recepciones":"fecha_hora","ajustes":"fecha_hora","asignaciones":"fecha_hora","senales":"fecha"}'::jsonb
        when 'inyeccion' then '{"plan":"fecha_plan","aplicaciones":"fecha"}'::jsonb
        else '{}'::jsonb
    end;

    for v_k, v_v in select key, value from jsonb_each(v_res) where key <> 'servidor_en' order by key loop
        v_campo := v_campos ->> v_k;
        v_ant := p_secciones -> v_k;
        if v_campo is not null and jsonb_typeof(v_v) = 'array' then
            -- lista partida en días: una huella por día (las filas de cada día en su orden original)
            select coalesce(jsonb_object_agg(x.b, x.h), '{}'::jsonb) into v_bm
              from (select left(coalesce(t.e ->> v_campo, ''), 10) as b, md5((jsonb_agg(t.e order by t.ord))::text) as h
                      from jsonb_array_elements(v_v) with ordinality as t(e, ord) group by 1) x;
            -- orden de las filas = tramos seguidos de un mismo día (sirve aunque las filas de un día no vayan juntas)
            select coalesce(jsonb_agg(jsonb_build_array(d.b, d.n) order by d.mn), '[]'::jsonb) into v_orden
              from (select c.b, count(*) as n, min(c.ord) as mn
                      from (select a.b, a.ord, a.ord - row_number() over (partition by a.b order by a.ord) as g
                              from (select left(coalesce(t.e ->> v_campo, ''), 10) as b, t.ord
                                      from jsonb_array_elements(v_v) with ordinality as t(e, ord)) a) c
                     group by c.b, c.g) d;
            -- el orden TAMBIÉN cuenta para la huella: las filas de un día pueden quedar igual y el orden entre días cambiar
            -- (las aplicaciones van por hora de registro, no por su fecha). La llave «~o» no choca con ningún día.
            v_bm := v_bm || jsonb_build_object('~o', md5(v_orden::text));
            v_mapa := v_mapa || jsonb_build_object(v_k, v_bm);
            if v_ant is distinct from v_bm then
                select coalesce(array_agg(k.b), '{}') into v_cam
                  from jsonb_object_keys(v_bm) as k(b)
                 where k.b <> '~o' and (jsonb_typeof(v_ant) <> 'object' or (v_ant ->> k.b) is distinct from (v_bm ->> k.b));
                select coalesce(jsonb_object_agg(z.b, z.arr), '{}'::jsonb) into v_datos
                  from (select y.b, jsonb_agg(y.e order by y.ord) as arr
                          from (select left(coalesce(t.e ->> v_campo, ''), 10) as b, t.e, t.ord
                                  from jsonb_array_elements(v_v) with ordinality as t(e, ord)) y
                         where y.b = any (v_cam) group by y.b) z;
                v_bk := v_bk || jsonb_build_object(v_k, jsonb_build_object('orden', v_orden, 'datos', v_datos, 'mapa', v_bm, 'n', jsonb_array_length(v_v)));
            end if;
        else
            v_h := md5(v_v::text);
            v_mapa := v_mapa || jsonb_build_object(v_k, v_h);
            if v_ant is distinct from to_jsonb(v_h) then
                v_planas := v_planas || jsonb_build_object(v_k, v_v);
                v_mapas := v_mapas || jsonb_build_object(v_k, v_h);
            end if;
        end if;
    end loop;

    -- Primera vez (mapa vacío): el estado completo + el mapa para guardar
    if p_secciones = '{}'::jsonb then
        return v_res || jsonb_build_object('huella', v_huella, 'secciones', v_mapa, 'campos', v_campos);
    end if;

    return jsonb_build_object('parcial', true, 'huella', v_huella, 'servidor_en', v_res -> 'servidor_en',
                              'claves', (select coalesce(jsonb_agg(key), '[]'::jsonb) from jsonb_object_keys(v_res) as key where key <> 'servidor_en'),
                              'campos', v_campos, 'planas', v_planas, 'mapas', v_mapas, 'listas', v_bk);
end $function$;
