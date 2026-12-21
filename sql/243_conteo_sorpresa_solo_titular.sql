-- =====================================================================
-- 243 · CONTEO SORPRESA: SOLO LO RECIBE EL TITULAR DE LA ESTACIÓN (2026-12-20)
-- =====================================================================
-- Decisión del usuario: el conteo pedido no le aparece a cualquiera de la estación, solo al TITULAR que está a cargo (custodia vigente).
--   · fn_fert_conteo_pendientes / fn_fert_conteo_responder: solo el titular (ni el administrador responde por él);
--   · fn_fert_conteo_pedir: la estación debe tener titular y la alerta se dirige a ese perfil (`alertas.datos.solo_perfil`);
--   · las 4 funciones de alertas (listar, no leídas, marcar, plan de despacho del push) respetan `datos.solo_perfil` (marca «243:»).
-- Idempotente. Si se re-corre cualquier definición de fn_alertas_* → re-correr la 243.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
    v_nuevo text := replace(p_nuevo, E'\r\n', E'\n');
    v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n   integer;
begin
    if position(p_marca in v_def) > 0 then return; end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '243: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '243: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- ---------------------------------------------------------------- alertas dirigidas a un solo perfil
select pg_temp.parchar('public.fn_alertas_no_leidas()',
$p$            and public._alerta_ve((select auth.uid()), a.zona_id, a.estacion_id) is not null$p$,
$p$            and public._alerta_ve((select auth.uid()), a.zona_id, a.estacion_id) is not null
            and (a.datos->>'solo_perfil' is null or a.datos->>'solo_perfil' = (select auth.uid())::text) /* 243:solo_perfil */$p$,
$p$243:solo_perfil$p$);
select pg_temp.parchar('public.fn_alertas_marcar(uuid[],text,text)',
$p$                      and public._alerta_ve(v_yo, a.zona_id, a.estacion_id) is not null);$p$,
$p$                      and public._alerta_ve(v_yo, a.zona_id, a.estacion_id) is not null
                      and (a.datos->>'solo_perfil' is null or a.datos->>'solo_perfil' = v_yo::text) /* 243:solo_perfil */);$p$,
$p$243:solo_perfil$p$);
select pg_temp.parchar('public.fn_alertas_plan_despacho(integer,uuid)',
$p$public._alerta_ve(pf.id, a.zona_id, a.estacion_id) is not null$p$,
$p$public._alerta_ve(pf.id, a.zona_id, a.estacion_id) is not null
                    and (a.datos->>'solo_perfil' is null or a.datos->>'solo_perfil' = pf.id::text) /* 243:solo_perfil */$p$,
$p$243:solo_perfil$p$);
select pg_temp.parchar('public.fn_alertas_listar(jsonb)',
$p$         where public._alerta_ve(v_yo, a.zona_id, a.estacion_id) is not null$p$,
$p$         where public._alerta_ve(v_yo, a.zona_id, a.estacion_id) is not null
           and (a.datos->>'solo_perfil' is null or a.datos->>'solo_perfil' = v_yo::text) /* 243:solo_perfil */$p$,
$p$243:solo_perfil$p$);

-- ---------------------------------------------------------------- conteo: solo el titular
create or replace function public.fn_fert_conteo_pedir(p_estacion uuid, p_materiales uuid[] default null, p_nota text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_id uuid := gen_random_uuid();
    v_nombre text;
    v_n integer;
    v_titular uuid;
begin
    if not (public.fn_es_admin() or public.fn_fert_puede(p_estacion, 'pedir_conteo')) then
        raise exception 'No tienes permiso para pedir un conteo.';
    end if;
    select e.nombre into v_nombre from public.estaciones_riego e where e.id = p_estacion;
    if v_nombre is null then raise exception 'La estación no existe.'; end if;
    v_titular := public._fert_custodio_en(p_estacion, now());
    if v_titular is null then raise exception 'La estación no tiene un titular a cargo. Asígnalo primero: el conteo se le pide al titular.'; end if;
    if p_materiales is not null and coalesce(array_length(p_materiales, 1), 0) = 0 then p_materiales := null; end if;
    select count(*) into v_n from public._fert_conteo_productos(p_estacion, p_materiales);
    if v_n = 0 then raise exception 'La estación no tiene productos para contar.'; end if;
    if exists (select 1 from public.fert_conteo_pedidos where estacion_id = p_estacion and estado = 'PENDIENTE') then
        raise exception 'Ya hay un conteo pedido a esta estación que no se ha enviado.';
    end if;
    insert into public.fert_conteo_pedidos (id, estacion_id, materiales, nota, pedido_por)
    values (v_id, p_estacion, p_materiales, nullif(left(btrim(coalesce(p_nota, '')), 200), ''), (select auth.uid()));
    perform public._alerta_emitir(jsonb_build_object(
        'clave', 'conteo|' || v_id, 'tipo', 'otro', 'gravedad', 'media',
        'titulo', 'Cuenta tus productos', 'cuerpo', left(coalesce(nullif(btrim(p_nota), ''), 'Te pidieron un conteo en ' || v_nombre || '. Cuenta lo que hay y envíalo.'), 140),
        'destino', jsonb_build_object('pantalla', 'fertirriego', 'estacion_id', p_estacion::text)));
    update public.alertas set datos = coalesce(datos, '{}'::jsonb) || jsonb_build_object('solo_perfil', v_titular::text)
     where clave = 'conteo|' || v_id;
    return v_id;
end $$;

create or replace function public.fn_fert_conteo_pendientes(p_estacion uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    if public._fert_custodio_en(p_estacion, now()) is distinct from (select auth.uid()) then
        return '[]'::jsonb;
    end if;
    return coalesce((
        select jsonb_agg(jsonb_build_object(
                   'id', p.id, 'nota', p.nota, 'pedido_en', p.pedido_en,
                   'productos', (select coalesce(jsonb_agg(jsonb_build_object('material_id', x.material_id, 'nombre', x.nombre, 'codigo', x.codigo, 'unidad', x.unidad)
                                                           order by x.nombre), '[]'::jsonb)
                                   from public._fert_conteo_productos(p.estacion_id, p.materiales) x))
                   order by p.pedido_en)
          from public.fert_conteo_pedidos p
         where p.estacion_id = p_estacion and p.estado = 'PENDIENTE'), '[]'::jsonb);
end $$;

select pg_temp.parchar('public.fn_fert_conteo_responder(uuid,jsonb,text)',
$p$    if not (public.fn_es_admin() or public.fn_fert_puede(v_p.estacion_id, 'ver')) then
        raise exception 'No tienes permiso en esta estación.';
    end if;$p$,
$p$    if public._fert_custodio_en(v_p.estacion_id, now()) is distinct from (select auth.uid()) then   -- 243:titular
        raise exception 'El conteo lo envía el titular que está a cargo de la estación.';
    end if;$p$,
$p$243:titular$p$);

revoke all on function public.fn_fert_conteo_pedir(uuid, uuid[], text), public.fn_fert_conteo_pendientes(uuid) from public, anon;
grant execute on function public.fn_fert_conteo_pedir(uuid, uuid[], text), public.fn_fert_conteo_pendientes(uuid) to authenticated;
notify pgrst, 'reload schema';
