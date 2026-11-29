-- =====================================================================
-- 169 · Permisos de Campo: PESTAÑAS con acceso sí/no y MODO DE ACCESO por módulo (pedido 2026-11-29)
--
-- A · Pestañas. Cada pestaña de Fertirriego, Motores e Inyección es una acción de la matriz (`acciones.pestana`,
--     nivel 1, de lectura). La pantalla esconde las pestañas sin permiso.
--     · Se conceden a todo rol que HOY tiene «Ver» del módulo, con el mismo alcance: nadie pierde lo que ve.
--     · Cascada (fn_guardar_permiso): apagar «Ver» apaga las pestañas; encender una pestaña enciende «Ver»;
--       dar «Ver» a un rol que no veía el módulo le da TODAS las pestañas (por omisión «sí»).
--     · Motores › General ya tiene su permiso propio («Vista general»/«Auditar»): no lleva pestaña nueva.
--     · AgroMétricas ya tiene sus dos puertas: «Ver» (Parámetros de riego) y «Ver registros» (Registros).
--
-- B · Modo de acceso por módulo (`pantallas.modo_acceso`): «estacionero» = para registrar hay que tener la estación
--     a cargo (custodia; o «Registrar por otro»); «zona» = basta el permiso de la acción y que la estación o el lote
--     sea del alcance de la persona (sus zonas / sus estaciones / todas). Lo cambia quien tiene «Permisos · Editar».
--     Valores de arranque = lo que hay hoy: Fertirriego y Motores «estacionero»; Inyección (166) y AgroMétricas «zona».
--     · Fertirriego: _fert_autorizar ya no pide custodia en modo zona (sigue pidiendo el permiso y el alcance).
--     · Motores: _mot_autorizar en modo zona pide el permiso de Motores con SU alcance (no el «Aplicar» de Fertirriego).
--     · Inyección: modo estacionero = el registro por zona (166) exige tener a cargo una estación de la zona del lote
--       (disparador; no se toca _iny_op_aplicacion_lote). Los envíos viejos por estación siguen igual.
--     · AgroMétricas: modo estacionero = «Registrar parámetros» solo en zonas donde tiene a cargo una estación.
--
-- Redefine (sin parches posteriores conocidos): fn_guardar_permiso (159), _fert_autorizar (91), _mot_autorizar (130),
-- fn_agm_puede_zona (109). Si se vuelve a correr la 91, 109, 130 o 159 → CORRER LA 169 OTRA VEZ.
-- Idempotente. UPDATE/DELETE con WHERE.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

do $$
begin
    if to_regprocedure('public._fert_autorizar(uuid,text,timestamptz,boolean,uuid)') is null
       or to_regprocedure('public._mot_autorizar(uuid,text,timestamptz,boolean,uuid)') is null
       or to_regprocedure('public.fn_agm_puede_zona(uuid,text)') is null
       or to_regclass('public.iny_aplicaciones') is null then
        raise exception '169: faltan migraciones anteriores (91, 109, 130, 129).';
    end if;
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'acciones' and column_name = 'abre_sola') then
        raise exception '169: falta correr antes la 159.';
    end if;
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'iny_aplicaciones' and column_name = 'zona_id') then
        raise exception '169: falta correr antes la 166.';
    end if;
end $$;


-- =====================================================================
-- A · PESTAÑAS
-- =====================================================================
alter table public.acciones add column if not exists pestana boolean not null default false;
comment on column public.acciones.pestana is
'169: la acción es una PESTAÑA de la pantalla (acceso sí/no). Se da sola al dar «Ver» a un rol que no veía la pantalla.';

insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel, pestana) values
    ('pestana_bodega',    'Pestaña Bodega',     'Campo: ve la pestaña «Bodega» (Fertirriego e Inyección).',           901, false, 1, true),
    ('pestana_general',   'Pestaña General',    'Fertirriego: ve la pestaña «General» (capacidad de las estaciones).', 902, false, 1, true),
    ('pestana_turnos',    'Pestaña Por turno',  'Fertirriego: ve la pestaña «Por turno».',                             903, false, 1, true),
    ('pestana_bitacora',  'Pestaña Bitácora',   'Fertirriego: ve la pestaña «Bitácora».',                              904, false, 1, true),
    ('pestana_relevos',   'Pestaña Relevos',    'Fertirriego: ve la pestaña «Relevos».',                               905, false, 1, true),
    ('pestana_traslados', 'Pestaña Traslados',  'Fertirriego: ve la pestaña «Traslados».',                             906, false, 1, true),
    ('pestana_hoy',       'Pestaña Hoy',        'Motores: ve la pestaña «Hoy».',                                       907, false, 1, true),
    ('pestana_motores',   'Pestaña Motores',    'Motores: ve la pestaña «Motores».',                                   908, false, 1, true),
    ('pestana_historial', 'Pestaña Historial',  'Campo: ve la pestaña «Historial» (Motores e Inyección).',             909, false, 1, true),
    ('pestana_tanques',   'Pestaña Tanques',    'Motores: ve la pestaña «Tanques».',                                   910, false, 1, true),
    ('pestana_plan',      'Pestaña Plan',       'Inyección: ve la pestaña «Plan».',                                    911, false, 1, true),
    ('pestana_lote',      'Pestaña Por lote',   'Inyección: ve la pestaña «Por lote».',                                912, false, 1, true)
on conflict (codigo) do update
set nombre = excluded.nombre, descripcion = excluded.descripcion, escribe = false, nivel = 1, pestana = true;

-- Pestañas de cada pantalla (se agregan al final, sin repetir)
do $$
declare
    r record;
    a text;
begin
    for r in select * from (values
        ('fertirriego', array['pestana_bodega','pestana_general','pestana_turnos','pestana_bitacora','pestana_relevos','pestana_traslados']),
        ('motores',     array['pestana_hoy','pestana_motores','pestana_historial','pestana_tanques']),
        ('inyeccion',   array['pestana_historial','pestana_plan','pestana_lote','pestana_bodega'])
    ) as t(pantalla, pestanas) loop
        foreach a in array r.pestanas loop
            update public.pantallas set acciones = acciones || a
             where codigo = r.pantalla and not (a = any(acciones));
        end loop;
    end loop;
end $$;

-- Se conceden a quien HOY tiene «Ver» del módulo (mismo alcance). No pisa lo que ya se haya decidido.
insert into public.permisos (rol_id, recurso, accion, permitido, alcance, condicion)
select pm.rol_id, pm.recurso, x.accion, true, pm.alcance, 'sin_restriccion'
  from public.permisos pm
  join public.pantallas pa on pa.codigo = pm.recurso
  cross join lateral unnest(pa.acciones) as x(accion)
  join public.acciones ac on ac.codigo = x.accion and ac.pestana
 where pm.recurso in ('fertirriego', 'motores', 'inyeccion')
   and pm.accion = 'ver' and pm.permitido
on conflict (rol_id, recurso, accion) do nothing;


-- ---------------------------------------------------------------- cascada (159 + 169)
create or replace function public.fn_guardar_permiso(
    p_rol_id    smallint,
    p_recurso   text,
    p_accion    text,
    p_permitido boolean,
    p_alcance   text default 'global',
    p_condicion text default 'sin_restriccion'
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_alcance   public.alcance_permiso   := p_alcance::public.alcance_permiso;
    v_condicion public.condicion_permiso := p_condicion::public.condicion_permiso;
    v_veia      boolean;   -- 169
begin
    if not public.fn_tiene_permiso('permisos', 'editar') then
        raise exception 'Tu rol no tiene «Editar» en la pantalla de Permisos.'
            using errcode = '42501';
    end if;

    -- Los roles de bandera no se configuran por casillas.
    if exists (
        select 1 from public.roles
        where id = p_rol_id and (acceso_total or solo_lectura)
    ) then
        raise exception
            'Ese rol se rige por su bandera (acceso total o sólo lectura), no por la matriz.'
            using errcode = '42501';
    end if;

    if not exists (
        select 1 from public.pantallas
        where codigo = p_recurso and acciones @> array[p_accion]
    ) then
        raise exception 'La pantalla «%» no ofrece la acción «%».', p_recurso, p_accion;
    end if;

    -- 169: ¿el rol ya veía la pantalla antes de este cambio?
    v_veia := exists (select 1 from public.permisos
                       where rol_id = p_rol_id and recurso = p_recurso and accion = 'ver' and permitido);

    insert into public.permisos (rol_id, recurso, accion, permitido, alcance, condicion)
    values (p_rol_id, p_recurso, p_accion, p_permitido, v_alcance, v_condicion)
    on conflict (rol_id, recurso, accion) do update
    set permitido = excluded.permitido,
        alcance   = excluded.alcance,
        condicion = excluded.condicion;

    -- ------------------------------ Cascada ------------------------------
    -- (159) las acciones que abren solas quedan fuera de la cascada
    if p_accion = 'ver' and not p_permitido then
        update public.permisos
        set permitido = false
        where rol_id = p_rol_id and recurso = p_recurso and accion <> 'ver'
          and accion not in (select a.codigo from public.acciones a where a.abre_sola);

    elsif p_accion <> 'ver' and p_permitido
      and not exists (select 1 from public.acciones a where a.codigo = p_accion and a.abre_sola)
      and exists (
        select 1 from public.pantallas
        where codigo = p_recurso and acciones @> array['ver']
    ) then
        insert into public.permisos (rol_id, recurso, accion, permitido, alcance, condicion)
        values (p_rol_id, p_recurso, 'ver', true, v_alcance, 'sin_restriccion')
        on conflict (rol_id, recurso, accion) do update
        set permitido = true
        where public.permisos.permitido is distinct from true;
    end if;

    -- (169) dar «Ver» a un rol que no veía la pantalla le da todas sus pestañas (por omisión «sí»)
    if p_accion = 'ver' and p_permitido and not v_veia then
        insert into public.permisos (rol_id, recurso, accion, permitido, alcance, condicion)
        select p_rol_id, p_recurso, x.accion, true, v_alcance, 'sin_restriccion'
          from public.pantallas pa
         cross join lateral unnest(pa.acciones) as x(accion)
          join public.acciones ac on ac.codigo = x.accion and ac.pestana
         where pa.codigo = p_recurso
        on conflict (rol_id, recurso, accion) do update
        set permitido = true, alcance = excluded.alcance
        where public.permisos.permitido is distinct from true;
    end if;
end;
$$;
grant execute on function public.fn_guardar_permiso(smallint, text, text, boolean, text, text) to authenticated;


-- =====================================================================
-- B · MODO DE ACCESO POR MÓDULO
-- =====================================================================
alter table public.pantallas add column if not exists modo_acceso text;
alter table public.pantallas add column if not exists modo_acceso_por uuid;
alter table public.pantallas add column if not exists modo_acceso_en timestamptz;
do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'pantallas_modo_acceso_chk') then
        alter table public.pantallas add constraint pantallas_modo_acceso_chk
            check (modo_acceso is null or modo_acceso in ('estacionero', 'zona'));
    end if;
end $$;
comment on column public.pantallas.modo_acceso is
'169: cómo se registra en un módulo de Campo. «estacionero» = hay que tener la estación a cargo (custodia); «zona» = basta el permiso de la acción y el alcance (sus zonas / sus estaciones / todas). null = no aplica.';

update public.pantallas set modo_acceso = 'estacionero' where codigo in ('fertirriego', 'motores') and modo_acceso is null;
update public.pantallas set modo_acceso = 'zona'        where codigo in ('inyeccion', 'agrometricas') and modo_acceso is null;

/** El modo de acceso de un módulo de Campo (sin valor: «estacionero», lo más cerrado). */
create or replace function public.fn_campo_modo(p_pantalla text)
returns text
language sql stable security definer set search_path = public, pg_temp as $$
    select coalesce((select p.modo_acceso from public.pantallas p where p.codigo = p_pantalla), 'estacionero')
$$;
revoke execute on function public.fn_campo_modo(text) from public, anon;
grant execute on function public.fn_campo_modo(text) to authenticated;

/** Cambia el modo de acceso de un módulo de Campo. Lo hace quien tiene «Permisos · Editar». */
create or replace function public.fn_guardar_modo_acceso(p_pantalla text, p_modo text)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if not public.fn_tiene_permiso('permisos', 'editar') then
        raise exception 'Tu rol no tiene «Editar» en la pantalla de Permisos.' using errcode = '42501';
    end if;
    if p_modo is null or p_modo not in ('estacionero', 'zona') then
        raise exception 'Modo no válido: «%».', p_modo using errcode = '22023';
    end if;
    update public.pantallas
       set modo_acceso = p_modo, modo_acceso_por = (select auth.uid()), modo_acceso_en = now()
     where codigo = p_pantalla and modo_acceso is not null;
    if not found then
        raise exception 'La pantalla «%» no tiene modo de acceso.', p_pantalla using errcode = '22023';
    end if;
end
$$;
revoke execute on function public.fn_guardar_modo_acceso(text, text) from public, anon;
grant execute on function public.fn_guardar_modo_acceso(text, text) to authenticated;

/**
 * ¿La estación está dentro del alcance de la persona para una acción de un módulo? (modo «zona»)
 * global = todas · zonal = las de sus zonas (o «Todas las zonas») y sus estaciones asignadas · propietario = sus estaciones.
 * Estaciones de prueba: solo en modo de pruebas y si la ve en Fertirriego (las mismas reglas de la 98).
 */
create or replace function public._campo_estacion_en_alcance(p_pantalla text, p_accion text, p_estacion uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
    select case
        when public.fn_es_admin() then true
        when public._fert_es_prueba(p_estacion)
            then public.fn_fert_en_pruebas() and public.fn_fert_puede(p_estacion, 'ver')
        when public.fn_fert_en_pruebas() then false
        when not public.fn_tiene_permiso(p_pantalla, p_accion) then false
        else case public.fn_mi_alcance(p_pantalla, p_accion)
            when 'global' then true
            when 'zonal' then
                exists (select 1 from public.estaciones_riego e
                         where e.id = p_estacion and e.zona_id is not null
                           and (public.fn_ve_zona_estricta(e.zona_id)
                                or coalesce((select p.todas_las_zonas from public.perfiles p
                                              where p.id = (select auth.uid())), false)))
                or exists (select 1 from public.perfiles_estaciones pe
                            where pe.estacion_id = p_estacion and pe.perfil_id = (select auth.uid()))
            else
                exists (select 1 from public.perfiles_estaciones pe
                         where pe.estacion_id = p_estacion and pe.perfil_id = (select auth.uid()))
        end
    end
$$;
revoke execute on function public._campo_estacion_en_alcance(text, text, uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------- Fertirriego (91 + 169:modo)
create or replace function public._fert_autorizar(
    p_estacion uuid, p_accion text, p_momento timestamptz, p_inmediato boolean, p_en_nombre uuid
) returns text[]
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    if p_estacion is null or not exists (select 1 from public.estaciones_riego where id = p_estacion) then
        raise exception 'La estación no existe. Actualiza la aplicación.';
    end if;

    if not public.fn_fert_puede(p_estacion, p_accion) then
        raise exception 'Tu rol no tiene «%» en Fertirriego para esta estación. Se configura en Permisos.',
            (select nombre from public.acciones where codigo = p_accion)
            using errcode = '42501';
    end if;

    if p_en_nombre is not null then
        if not public.fn_fert_puede(p_estacion, 'en_nombre_de') then
            raise exception 'Tu rol no tiene «Registrar por otro» en esta estación.' using errcode = '42501';
        end if;
        if not exists (select 1 from public.perfiles where id = p_en_nombre) then
            raise exception 'La persona por la que registras no existe.';
        end if;
        return '{}';
    end if;

    -- 169:modo · por zona del rol: basta el permiso y el alcance (sin custodia)
    if public.fn_campo_modo('fertirriego') = 'zona' then
        return '{}';
    end if;

    if public._fert_custodio_en(p_estacion, p_momento) is distinct from (select auth.uid()) then
        if p_inmediato then
            raise exception 'La estación no está a tu cargo. Recíbela primero (relevo) o pide al jefe que te la asigne.'
                using errcode = '42501';
        end if;
        return array['FUERA_DE_CUSTODIA'];
    end if;
    return '{}';
end;
$$;
revoke execute on function public._fert_autorizar(uuid, text, timestamptz, boolean, uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------- Motores (130 + 169:modo)
create or replace function public._mot_autorizar(
    p_estacion uuid, p_accion text, p_momento timestamptz, p_inmediato boolean, p_en_nombre uuid
) returns text[]
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    perform public._mot_exigir_permiso(p_accion);
    -- 169:modo · por zona del rol: el permiso de Motores con SU alcance, sin custodia ni «Aplicar» de Fertirriego
    if public.fn_campo_modo('motores') = 'zona' then
        if p_estacion is null or not exists (select 1 from public.estaciones_riego where id = p_estacion) then
            raise exception 'La estación no existe. Actualiza la aplicación.';
        end if;
        if not public._campo_estacion_en_alcance('motores', p_accion, p_estacion) then
            raise exception 'Esa estación no está en tus zonas para Motores y combustible. Se configura en Permisos y Usuarios.'
                using errcode = '42501';
        end if;
        return '{}';
    end if;
    return public._fert_autorizar(p_estacion, 'aplicar', p_momento, p_inmediato, p_en_nombre);
end $$;
revoke execute on function public._mot_autorizar(uuid, text, timestamptz, boolean, uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------- Inyección (disparador; no toca _iny_op_aplicacion_lote)
/** ¿La persona tiene a cargo (custodia activa) alguna estación real de esa zona? */
create or replace function public._campo_custodio_en_zona(p_zona uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
    select exists (
        select 1
          from public.fert_custodia c
          join public.estaciones_riego e on e.id = c.estacion_id
          left join public.estaciones_riego r on r.id = e.prueba_de
         where c.custodio_id = (select auth.uid())
           and c.estado = 'ACTIVA'
           and coalesce(r.zona_id, e.zona_id) = p_zona)
$$;
revoke execute on function public._campo_custodio_en_zona(uuid) from public, anon, authenticated;

create or replace function public._iny_modo_estacionero()
returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
    -- Solo el registro por zona (166) hecho por una persona. Lo de AGL (sin sesión), el administrador, los envíos viejos
    -- y el histórico (traen estación) siguen sus propias reglas.
    if new.estacion_id is not null or (select auth.uid()) is null or public.fn_es_admin() then
        return new;
    end if;
    if public.fn_campo_modo('inyeccion') = 'estacionero' and not public._campo_custodio_en_zona(new.zona_id) then
        raise exception 'Inyección se registra por estacionero: necesitas tener a cargo una estación de esta zona.'
            using errcode = '42501';
    end if;
    return new;
end
$$;
revoke execute on function public._iny_modo_estacionero() from public, anon, authenticated;

drop trigger if exists iny_aplicaciones_modo_estacionero on public.iny_aplicaciones;
create trigger iny_aplicaciones_modo_estacionero
before insert on public.iny_aplicaciones
for each row execute function public._iny_modo_estacionero();


-- ---------------------------------------------------------------- AgroMétricas (109 + 169:modo)
create or replace function public.fn_agm_puede_zona(p_zona uuid, p_accion text default 'ver')
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
    select case
        when public.fn_es_admin() then true
        when not public.fn_tiene_permiso('agrometricas', p_accion) then false
        -- 169:modo · por estacionero: registrar solo en zonas donde tiene a cargo una estación
        when p_accion = 'registrar_parametros' and public.fn_campo_modo('agrometricas') = 'estacionero'
             and not public._campo_custodio_en_zona(p_zona) then false
        else case public.fn_mi_alcance('agrometricas', p_accion)
            when 'global' then true
            when 'zonal' then public.fn_ve_zona_estricta(p_zona)
                or exists (select 1 from public.perfiles_estaciones pe join public.estaciones_riego e on e.id = pe.estacion_id
                           where e.zona_id = p_zona and pe.perfil_id = (select auth.uid()))
            else exists (select 1 from public.perfiles_estaciones pe join public.estaciones_riego e on e.id = pe.estacion_id
                         where e.zona_id = p_zona and pe.perfil_id = (select auth.uid()))
        end
    end
$$;
