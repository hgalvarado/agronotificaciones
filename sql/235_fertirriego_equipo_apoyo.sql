-- =====================================================================
-- 235 · FERTIRRIEGO · EQUIPO DE APOYO DE LA ESTACIÓN (2026-12-20)
-- =====================================================================
-- Pedido del usuario: en una estación trabajan a la vez 2 o más estacioneros; hay UN titular (el que recibió la estación con el conteo y
-- responde por el saldo) y los demás lo cubren cuando se ausenta: pueden hacer todo lo que hace el estacionero. Decisiones:
--   · Responde por el saldo: el TITULAR. La entrega y la recepción de la estación (relevo) son solo del titular.
--   · Suman apoyo: el titular de esa estación, quien tenga el permiso nuevo «Armar el equipo de la estación» (matriz de permisos) y el administrador.
--   · Al cambiar el titular (relevo o asignación) el equipo TERMINA solo; el nuevo titular arma el suyo.
--   · Auditoría: cada apoyo queda en `fert_apoyos` (quién lo sumó, desde cuándo, hasta cuándo y por qué terminó); cada registro ya guarda quién lo hizo.
-- Lo que se hace:
--   1) acción «equipo» (Armar el equipo de la estación) en Fertirriego (se marca por rol en Permisos; sin concesiones automáticas).
--   2) tabla `fert_apoyos` (sin acceso directo: solo por funciones) y disparador que cierra el equipo al cambiar el titular.
--   3) `_fert_apoyo_en(estación, momento, persona)` y parche de `_fert_autorizar` y `_mot_autorizar`: el apoyo cuenta como custodia (si la estación no está en entrega).
--   4) `fn_fert_apoyo_agregar` / `fn_fert_apoyo_quitar` (quitar: titular, quien arma equipos, o la propia persona «Salir del equipo»).
--   5) el estado de campo baja `apoyos` y el permiso `equipo` de cada estación (también el liviano de Motores/Inyección).
-- Correr DESPUÉS de 234. Idempotente (marca «235:»). Si se re-corren 194/228/230 (redefinen estas funciones) → re-correr la 235.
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
    if position(p_marca in v_def) > 0 then
        return;
    end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '235: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '235: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- ---------------------------------------------------------------- 1 · permiso «Armar el equipo de la estación»
insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel) values
    ('equipo', 'Armar el equipo de la estación',
     'Fertirriego: suma o quita estacioneros de apoyo en una estación (además del titular, que siempre puede armar el equipo de la suya). Se marca por rol.',
     138, true, 1)
on conflict (codigo) do update
set nombre = excluded.nombre, descripcion = excluded.descripcion, escribe = excluded.escribe, nivel = excluded.nivel;

update public.pantallas set acciones = acciones || 'equipo'::text
 where codigo = 'fertirriego' and not ('equipo' = any(acciones));

-- ---------------------------------------------------------------- 2 · tabla del equipo
create table if not exists public.fert_apoyos (
    id           uuid primary key default gen_random_uuid(),
    estacion_id  uuid not null references public.estaciones_riego (id),
    perfil_id    uuid not null references public.perfiles (id),
    desde        timestamptz not null default now(),
    hasta        timestamptz,
    agregado_por uuid references public.perfiles (id),
    quitado_por  uuid references public.perfiles (id),
    fin_motivo   text check (fin_motivo is null or fin_motivo in ('RELEVO', 'QUITADO', 'SALIO')),
    created_at   timestamptz not null default now()
);
create unique index if not exists uq_fert_apoyo_vigente on public.fert_apoyos (estacion_id, perfil_id) where hasta is null;
create index if not exists idx_fert_apoyo_estacion on public.fert_apoyos (estacion_id, desde);
alter table public.fert_apoyos enable row level security;   -- sin políticas: solo las funciones (security definer) la tocan
revoke all on public.fert_apoyos from anon, authenticated;

create or replace function public._fert_apoyos_fin_por_relevo()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    update public.fert_apoyos set hasta = now(), fin_motivo = 'RELEVO'
     where estacion_id = new.estacion_id and hasta is null;
    return new;
end $$;
revoke execute on function public._fert_apoyos_fin_por_relevo() from public, anon, authenticated;

drop trigger if exists trg_fert_apoyos_fin on public.fert_custodia;
create trigger trg_fert_apoyos_fin after update of custodio_id on public.fert_custodia
    for each row when (old.custodio_id is distinct from new.custodio_id)
    execute function public._fert_apoyos_fin_por_relevo();

-- ---------------------------------------------------------------- 3 · el apoyo cuenta como custodia
create or replace function public._fert_apoyo_en(p_estacion uuid, p_momento timestamptz, p_perfil uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select p_perfil is not null
       and exists (select 1 from public.fert_apoyos a
                    where a.estacion_id = p_estacion and a.perfil_id = p_perfil
                      and a.desde <= p_momento and (a.hasta is null or p_momento < a.hasta))
       -- con la estación en entrega (el titular la está entregando) nadie registra hasta que se reciba
       and coalesce((select c.estado from public.fert_custodia c where c.estacion_id = p_estacion), 'ACTIVA') = 'ACTIVA'
$$;
revoke execute on function public._fert_apoyo_en(uuid, timestamptz, uuid) from public, anon, authenticated;

select pg_temp.parchar('public._fert_autorizar(uuid, text, timestamp with time zone, boolean, uuid)',
$p$    if public._fert_custodio_en(p_estacion, p_momento) is distinct from (select auth.uid()) then$p$,
$p$    if public._fert_custodio_en(p_estacion, p_momento) is distinct from (select auth.uid())
       and not public._fert_apoyo_en(p_estacion, p_momento, (select auth.uid())) /* 235:apoyo */ then$p$,
$p$235:apoyo$p$);

select pg_temp.parchar('public._mot_autorizar(uuid, text, timestamp with time zone, boolean, uuid)',
$p$    if public._fert_custodio_en(p_estacion, p_momento) is distinct from (select auth.uid()) then$p$,
$p$    if public._fert_custodio_en(p_estacion, p_momento) is distinct from (select auth.uid())
       and not public._fert_apoyo_en(p_estacion, p_momento, (select auth.uid())) /* 235:apoyo */ then$p$,
$p$235:apoyo$p$);

-- ---------------------------------------------------------------- 4 · sumar y quitar apoyo
/** ¿La persona (cualquiera, no solo quien llama) puede REGISTRAR en la estación? Por sus roles: acceso total, «Aplicar» de Fertirriego o «Registrar» de Motores. */
create or replace function public._fert_perfil_puede(p_perfil uuid, p_accion text default 'aplicar')
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select exists (
        select 1
          from (select pf.rol_id from public.perfiles pf where pf.id = p_perfil
                union select pr.rol_id from seguridad.perfiles_roles pr where pr.perfil_id = p_perfil) x
          join public.roles r on r.id = x.rol_id
         where r.acceso_total
            or exists (select 1 from public.permisos pe
                        where pe.rol_id = r.id and pe.permitido
                          and ((pe.recurso = 'fertirriego' and pe.accion = p_accion) or (pe.recurso = 'motores' and pe.accion = 'registrar'))))
$$;
revoke execute on function public._fert_perfil_puede(uuid, text) from public, anon, authenticated;

create or replace function public._fert_puede_armar_equipo(p_estacion uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select exists (select 1 from public.fert_custodia c
                    where c.estacion_id = p_estacion and c.custodio_id = (select auth.uid()) and c.estado = 'ACTIVA')
        or public.fn_fert_puede(p_estacion, 'equipo')
$$;
revoke execute on function public._fert_puede_armar_equipo(uuid) from public, anon, authenticated;

create or replace function public.fn_fert_apoyo_agregar(p_estacion uuid, p_perfil uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_titular uuid;
    v_id      uuid;
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.';
    end if;
    if not exists (select 1 from public.estaciones_riego where id = p_estacion) then
        raise exception 'La estación no existe.';
    end if;
    if not public._fert_puede_armar_equipo(p_estacion) then
        raise exception 'Solo el titular de la estación, o quien tenga «Armar el equipo de la estación», puede sumar apoyo.' using errcode = '42501';
    end if;
    select c.custodio_id into v_titular from public.fert_custodia c where c.estacion_id = p_estacion;
    if v_titular is null then
        raise exception 'La estación todavía no tiene titular: primero se recibe o se asigna.';
    end if;
    if p_perfil = v_titular then
        raise exception 'Esa persona ya es la titular de la estación.';
    end if;
    if not exists (select 1 from public.perfiles_estaciones pe join public.perfiles p on p.id = pe.perfil_id
                    where pe.estacion_id = p_estacion and pe.perfil_id = p_perfil and p.activo) then
        raise exception 'Esa persona no está asignada a la estación. Pídele al jefe que la asigne en Usuarios.';
    end if;
    if not public._fert_perfil_puede(p_perfil, 'aplicar') then
        raise exception 'El rol de esa persona no puede registrar (necesita «Aplicar» en Fertirriego o «Registrar» en Motores). Pídele al administrador que se lo dé.';
    end if;
    select a.id into v_id from public.fert_apoyos a where a.estacion_id = p_estacion and a.perfil_id = p_perfil and a.hasta is null;
    if v_id is null then
        insert into public.fert_apoyos (estacion_id, perfil_id, agregado_por) values (p_estacion, p_perfil, (select auth.uid()))
        returning id into v_id;
    end if;
    return v_id;
end $$;
revoke execute on function public.fn_fert_apoyo_agregar(uuid, uuid) from public, anon;
grant  execute on function public.fn_fert_apoyo_agregar(uuid, uuid) to authenticated;

create or replace function public.fn_fert_apoyo_quitar(p_estacion uuid, p_perfil uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_yo uuid := (select auth.uid());
    v_n  integer;
begin
    if v_yo is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.';
    end if;
    if p_perfil is distinct from v_yo and not public._fert_puede_armar_equipo(p_estacion) then
        raise exception 'Solo el titular de la estación, o quien tenga «Armar el equipo de la estación», puede quitar apoyo.' using errcode = '42501';
    end if;
    update public.fert_apoyos
       set hasta = now(), quitado_por = v_yo, fin_motivo = case when p_perfil = v_yo then 'SALIO' else 'QUITADO' end
     where estacion_id = p_estacion and perfil_id = p_perfil and hasta is null;
    get diagnostics v_n = row_count;
    return v_n > 0;
end $$;
revoke execute on function public.fn_fert_apoyo_quitar(uuid, uuid) from public, anon;
grant  execute on function public.fn_fert_apoyo_quitar(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- 5 · el estado de campo baja el equipo
-- (`apoyables` = a quién se puede sumar: asignados a la estación, activos, que pueden registrar en Fertirriego; solo se baja a quien arma el equipo)
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$p$                'custodio', (select p.nombre from public.perfiles p where p.id = c.custodio_id),$p$,
$p$                'custodio', (select p.nombre from public.perfiles p where p.id = c.custodio_id),
                'apoyos', coalesce((select jsonb_agg(jsonb_build_object('id', a.perfil_id, 'nombre', pf.nombre) order by a.desde)
                                      from public.fert_apoyos a join public.perfiles pf on pf.id = a.perfil_id
                                     where a.estacion_id = e.id and a.hasta is null), '[]'::jsonb) /* 235:apoyos */,$p$,
$p$235:apoyos$p$);
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$p$                    'capacidad', public.fn_fert_puede(e.id, 'capacidad')),$p$,
$p$                    'capacidad', public.fn_fert_puede(e.id, 'capacidad'),
                    'equipo', public._fert_puede_armar_equipo(e.id) /* 235:equipo */),$p$,
$p$235:equipo$p$);

select pg_temp.parchar('public._fert_estado_campo_base(date)',
$p$                                     where a.estacion_id = e.id and a.hasta is null), '[]'::jsonb) /* 235:apoyos */,$p$,
$p$                                     where a.estacion_id = e.id and a.hasta is null), '[]'::jsonb) /* 235:apoyos */,
                'apoyables', case when public._fert_puede_armar_equipo(e.id) then coalesce((
                        select jsonb_agg(jsonb_build_object('id', pf.id, 'nombre', pf.nombre) order by pf.nombre)
                          from public.perfiles_estaciones pe join public.perfiles pf on pf.id = pe.perfil_id
                         where pe.estacion_id = e.id and pf.activo and pf.id is distinct from c.custodio_id
                           and public._fert_perfil_puede(pf.id, 'aplicar')), '[]'::jsonb) else '[]'::jsonb end /* 235:apoyables */,$p$,
$p$235:apoyables$p$);

select pg_temp.parchar('public.fn_fert_estado_campo_liviano(text)',
$p$                'custodio', (select p.nombre from public.perfiles p where p.id = c.custodio_id),$p$,
$p$                'custodio', (select p.nombre from public.perfiles p where p.id = c.custodio_id),
                'apoyos', coalesce((select jsonb_agg(jsonb_build_object('id', a.perfil_id, 'nombre', pf.nombre) order by a.desde)
                                      from public.fert_apoyos a join public.perfiles pf on pf.id = a.perfil_id
                                     where a.estacion_id = e.id and a.hasta is null), '[]'::jsonb) /* 235:apoyos */,$p$,
$p$235:apoyos$p$);
