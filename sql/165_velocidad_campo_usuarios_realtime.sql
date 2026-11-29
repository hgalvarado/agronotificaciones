-- =====================================================================
-- 165 · Velocidad (informe 2026-11-29, puntos A2, A5, A6, A7)
--
--  A2 · fn_fert_estado_campo_liviano(p_modulo): Motores e Inyección ya no bajan TODO Fertirriego (plan, movimientos,
--       aplicaciones, recepciones…): solo estaciones (con custodia y permisos), su persona, choferes, vehículos,
--       sus envíos, saldos y, para Inyección, materiales. Fertirriego sigue con fn_fert_estado_campo (no se toca).
--  A5 · fn_auth_correos(): el correo y el bloqueo de cada cuenta salen de auth.users con una consulta, en vez de
--       listar toda la base de Auth por la API (1,6 s). Solo la llave de servicio puede llamarla.
--  A6 · fn_campana_conteos(): la campana pide avisos y alertas en UNA llamada (antes dos).
--  A7 · Realtime: fuera de la publicación las tablas que ninguna pantalla vigila (fert_saldos, fert_custodia,
--       fert_movimientos, fert_relevos; las agregó la 91). Si se vuelve a correr la 91 → volver a correr esta.
--
-- Idempotente. No borra datos. Funciones nuevas: no redefine ninguna parchada.
-- =====================================================================

-- ---------------------------------------------------------------------
-- A2 · Estado liviano de campo para Motores e Inyección
-- ---------------------------------------------------------------------
create or replace function public.fn_fert_estado_campo_liviano(p_modulo text default 'motores')
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_yo     uuid := (select auth.uid());
    v_est    uuid[];
    v_iny    boolean := coalesce(p_modulo, '') = 'inyeccion';
    v_res    jsonb;
begin
    if v_yo is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.';
    end if;
    -- Mismo portero que fn_fert_estado_campo (las estaciones de la persona salen de Fertirriego)
    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego', 'ver')) then
        raise exception 'Tu rol no tiene «Ver» en Fertirriego.' using errcode = '42501';
    end if;

    v_est := array(select e.id from public.estaciones_riego e where e.activo and public.fn_fert_puede(e.id, 'ver') order by e.nombre);

    select jsonb_build_object(
        'servidor_en', now(),
        'liviano', coalesce(p_modulo, 'motores'),
        'yo', (select jsonb_build_object('id', p.id, 'nombre', p.nombre) from public.perfiles p where p.id = v_yo),

        -- Igual que en _fert_estado_campo_base (mismas claves: el teléfono las mezcla con lo guardado)
        'estaciones', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', e.id, 'nombre', e.nombre, 'zona_id', e.zona_id,
                'zona', (select z.nombre from public.zonas z where z.id = e.zona_id),
                'custodio_id', c.custodio_id,
                'custodio', (select p.nombre from public.perfiles p where p.id = c.custodio_id),
                'custodia_estado', c.estado, 'custodia_desde', c.desde,
                'permisos', jsonb_build_object(
                    'recibir', public.fn_fert_puede(e.id, 'recibir'),
                    'aplicar', public.fn_fert_puede(e.id, 'aplicar'),
                    'contar', public.fn_fert_puede(e.id, 'contar'),
                    'relevo', public.fn_fert_puede(e.id, 'relevo'),
                    'trasladar', public.fn_fert_puede(e.id, 'trasladar'),
                    'autorizar_traslado', public.fn_fert_puede(e.id, 'autorizar_traslado'),
                    'anular', public.fn_fert_puede(e.id, 'anular'),
                    'en_nombre_de', public.fn_fert_puede(e.id, 'en_nombre_de'),
                    'administrar', public.fn_fert_puede(e.id, 'administrar_estaciones'),
                    'gestionar_choferes', public.fn_fert_puede(e.id, 'gestionar_choferes'),
                    'eliminar_definitivo', public.fn_fert_puede(e.id, 'eliminar_definitivo'),
                    'capacidad', public.fn_fert_puede(e.id, 'capacidad')),
                'personas', coalesce((
                    select jsonb_agg(jsonb_build_object('id', p.id, 'nombre', p.nombre) order by p.nombre)
                    from public.perfiles_estaciones pe join public.perfiles p on p.id = pe.perfil_id
                    where pe.estacion_id = e.id and p.activo), '[]'::jsonb),
                'autorizadores', coalesce((
                    select jsonb_agg(jsonb_build_object('id', a.id, 'nombre', a.nombre))
                    from public._fert_autorizadores(e.id) a where a.id <> v_yo), '[]'::jsonb)
            ) order by e.nombre)
            from public.estaciones_riego e
            left join public.fert_custodia c on c.estacion_id = e.id
            where e.id = any(v_est)), '[]'::jsonb),

        'choferes', coalesce((
            select jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'validado', c.validado) order by c.nombre)
            from public.fert_choferes c where c.activo), '[]'::jsonb),
        'vehiculos', coalesce((
            select jsonb_agg(jsonb_build_object('id', v.id, 'placa', v.placa, 'tipo', v.tipo, 'marca', v.marca,
                                                'color', v.color, 'validado', v.validado) order by v.placa)
            from public.fert_vehiculos v where v.activo), '[]'::jsonb),
        'choferes_vehiculos', coalesce((
            select jsonb_agg(jsonb_build_object('chofer_id', cv.chofer_id, 'vehiculo_id', cv.vehiculo_id,
                                                'ultima_vez', cv.ultima_vez))
            from public.fert_choferes_vehiculos cv), '[]'::jsonb),

        -- Saldo de cada estación: Motores (diésel) e Inyección lo mueven; así lo guardado en el teléfono queda al día
        'saldos', coalesce((
            select jsonb_agg(jsonb_build_object('estacion_id', s.estacion_id, 'material_id', s.material_id,
                                                'disponible', s.disponible, 'en_transito', s.en_transito))
            from public.fert_saldos s where s.estacion_id = any(v_est)), '[]'::jsonb),

        'mis_operaciones', coalesce((
            select jsonb_agg(jsonb_build_object('id', o.id, 'tipo', o.tipo, 'resultado', o.resultado,
                                                'mensaje', o.mensaje, 'observaciones', o.observaciones,
                                                'recibido_en', o.recibido_en) order by o.recibido_en desc)
            from (select * from public.fert_operaciones where perfil_id = v_yo order by recibido_en desc limit 100) o),
            '[]'::jsonb)
    ) into v_res;

    -- Inyección: nombres de productos (los de campo también; «Aplicar por lote» los ofrece)
    if v_iny then
        v_res := v_res || jsonb_build_object(
            'materiales', coalesce((
                select jsonb_agg(jsonb_build_object('id', m.id, 'codigo', m.codigo, 'descripcion', m.descripcion,
                                                    'unidad', m.unidad, 'grupo', m.grupo, 'origen', m.origen,
                                                    'validado', m.validado, 'analisis', m.fert_analisis)
                                 order by m.fert_analisis desc, m.grupo nulls last, m.descripcion)
                from public.materiales m where m.fertirriego and (m.activo or m.origen = 'CAMPO')), '[]'::jsonb));
    end if;

    return v_res;
end;
$$;

revoke all on function public.fn_fert_estado_campo_liviano(text) from public, anon;
grant execute on function public.fn_fert_estado_campo_liviano(text) to authenticated, service_role;

comment on function public.fn_fert_estado_campo_liviano(text) is
    '165: estado de campo reducido para Motores (p_modulo=motores) e Inyección (p_modulo=inyeccion). Mismas claves que fn_fert_estado_campo para las partes que trae.';

-- ---------------------------------------------------------------------
-- A5 · Correo y bloqueo de las cuentas (para /api/usuarios con la llave de servicio)
-- ---------------------------------------------------------------------
create or replace function public.fn_auth_correos()
returns table (id uuid, email text, banned_until timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select u.id, u.email::text, u.banned_until from auth.users u
$$;

revoke all on function public.fn_auth_correos() from public, anon, authenticated;
grant execute on function public.fn_auth_correos() to service_role;

comment on function public.fn_auth_correos() is
    '165: correo y bloqueo de cada cuenta (auth.users). Solo service_role: lo usa /api/usuarios en vez de listUsers.';

-- ---------------------------------------------------------------------
-- A6 · Campana: avisos y alertas en una sola llamada
-- ---------------------------------------------------------------------
create or replace function public.fn_campana_conteos()
returns jsonb
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
    select jsonb_build_object(
        'notificaciones', public.fn_notificaciones_pendientes(),
        'alertas', public.fn_alertas_no_leidas())
$$;

revoke all on function public.fn_campana_conteos() from public, anon;
grant execute on function public.fn_campana_conteos() to authenticated, service_role;

-- ---------------------------------------------------------------------
-- A7 · Realtime solo en las tablas que alguna pantalla vigila
--   Se quedan: tickets, horometros, registros, registro_detalle (Tickets, Horómetros, Labores)
--   y mot_registros, mot_recepciones, mot_motores, mot_custodias (Motores › General).
-- ---------------------------------------------------------------------
do $$
declare
    t text;
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        foreach t in array array['fert_saldos', 'fert_custodia', 'fert_movimientos', 'fert_relevos'] loop
            if exists (select 1 from pg_publication_tables
                       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
                execute format('alter publication supabase_realtime drop table public.%I', t);
            end if;
        end loop;
    end if;
end $$;
