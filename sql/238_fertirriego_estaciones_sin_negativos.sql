-- =====================================================================
-- 238 · FERTIRRIEGO · ESTACIONES «SIN NEGATIVOS» + REVISIÓN DE SALDOS (2026-12-20)
-- =====================================================================
-- Decisión del usuario (auditoría de controles de campo): los saldos negativos se corrigen ESTACIÓN POR ESTACIÓN. Cuando una estación está
-- revisada (con sus estacioneros y la bitácora física) el ADMINISTRADOR la marca «sin negativos» y desde ese momento la BASE (no el teléfono)
-- rechaza toda operación que deje un producto por debajo de 0. Sin margen. Quien tenga el permiso nuevo «Autorizar saldo» puede
-- registrar el caso real, pero con causa obligatoria (queda en la operación y en las observaciones). El administrador queda exento.
-- Lo que se hace:
--   1) acciones «autorizar_saldo» (Autorizar saldo) y «revisar_saldos» (Revisar saldos de la estación) en Fertirriego; se marcan por rol.
--   2) tablas `fert_estacion_control` (la marca), `fert_estacion_control_hist` (quién y cuándo la cambió) y `fert_revision_saldo` (notas de
--      la revisión). Sin acceso directo: solo por funciones.
--   3) `fn_fert_sin_negativos`: SOLO el administrador la enciende, y solo si la estación no tiene ningún producto en negativo.
--   4) Parche de `_fert_mover` (único punto por donde pasa todo movimiento de bodega: aplicar, devolver, trasladar, anular, Inyección…):
--      en una estación marcada ignora lo que diga el teléfono (`inmediato`). Solo mira los movimientos que RESTAN. La causa se lee de la
--      propia operación (`datos.causa_negativo`).
--   5) Funciones de revisión SOLO LECTURA: `fn_fert_saldos_estacion` (qué productos están en negativo) y `fn_fert_linea_tiempo` (cada
--      movimiento del producto con el saldo corriendo y dónde pasó a negativo) + `fn_fert_revision_nota`.
--   6) El estado de campo baja `sin_negativos` por estación y los permisos `autorizar_saldo` / `revisar_saldos`.
-- Ninguna estación queda marcada al aplicar esta migración: nada cambia en el campo hasta que el administrador marque una.
-- Idempotente (marca «238:»). Si se re-corren 91/130/143/165/166/194/228/230/235 (redefinen estas funciones) → re-correr la 238.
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
        raise exception '238: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '238: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- ---------------------------------------------------------------- 1 · permisos
insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel) values
    ('autorizar_saldo', 'Autorizar saldo',
     'Fertirriego: registrar una operación que deje un producto en negativo en una estación marcada «sin negativos» (la causa es obligatoria y queda registrada). Se marca por rol.',
     139, true, 1),
    ('revisar_saldos', 'Revisar saldos de la estación',
     'Fertirriego: ver la línea de tiempo de cada producto (qué movimientos lo dejaron en negativo) y dejar notas de revisión. Solo lectura de movimientos.',
     140, false, 1)
on conflict (codigo) do update
set nombre = excluded.nombre, descripcion = excluded.descripcion, escribe = excluded.escribe, nivel = excluded.nivel;

update public.pantallas set acciones = acciones || 'autorizar_saldo'::text
 where codigo = 'fertirriego' and not ('autorizar_saldo' = any(acciones));
update public.pantallas set acciones = acciones || 'revisar_saldos'::text
 where codigo = 'fertirriego' and not ('revisar_saldos' = any(acciones));

-- ---------------------------------------------------------------- 2 · tablas
create table if not exists public.fert_estacion_control (
    estacion_id   uuid primary key references public.estaciones_riego (id) on delete cascade,
    sin_negativos boolean not null default false,
    activado_por  uuid references public.perfiles (id),
    activado_en   timestamptz,
    nota          text,
    actualizado   timestamptz not null default now()
);
create table if not exists public.fert_estacion_control_hist (
    id            uuid primary key default gen_random_uuid(),
    estacion_id   uuid not null references public.estaciones_riego (id) on delete cascade,
    sin_negativos boolean not null,
    por           uuid references public.perfiles (id),
    cuando        timestamptz not null default now(),
    nota          text
);
create index if not exists idx_fert_ctrl_hist_est on public.fert_estacion_control_hist (estacion_id, cuando desc);
create table if not exists public.fert_revision_saldo (
    id          uuid primary key default gen_random_uuid(),
    estacion_id uuid not null references public.estaciones_riego (id) on delete cascade,
    material_id uuid not null references public.materiales (id),
    nota        text not null check (length(btrim(nota)) >= 5),
    por         uuid references public.perfiles (id),
    created_at  timestamptz not null default now()
);
create index if not exists idx_fert_rev_saldo on public.fert_revision_saldo (estacion_id, material_id, created_at desc);
alter table public.fert_estacion_control      enable row level security;   -- sin políticas: solo las funciones (security definer)
alter table public.fert_estacion_control_hist enable row level security;
alter table public.fert_revision_saldo         enable row level security;
revoke all on public.fert_estacion_control, public.fert_estacion_control_hist, public.fert_revision_saldo from anon, authenticated;

-- ---------------------------------------------------------------- 3 · ¿esta estación está marcada?
create or replace function public._fert_sin_negativos(p_estacion uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select coalesce((select c.sin_negativos from public.fert_estacion_control c where c.estacion_id = p_estacion), false)
$$;
revoke execute on function public._fert_sin_negativos(uuid) from public, anon;
grant  execute on function public._fert_sin_negativos(uuid) to authenticated;

create or replace function public._fert_exigir_revision(p_estacion uuid)
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.';
    end if;
    if not (public.fn_es_admin() or public.fn_fert_puede(p_estacion, 'revisar_saldos')) then
        raise exception 'Tu rol no tiene permiso para revisar saldos de esta estación.' using errcode = '42501';
    end if;
end $$;
revoke execute on function public._fert_exigir_revision(uuid) from public, anon, authenticated;

-- Solo el ADMINISTRADOR marca o desmarca. Marcar exige que no haya ningún producto en negativo.
create or replace function public.fn_fert_sin_negativos(p_estacion uuid, p_activar boolean, p_nota text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_n integer;
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.';
    end if;
    if not public.fn_es_admin() then
        raise exception 'Solo el administrador marca una estación como «sin negativos».' using errcode = '42501';
    end if;
    if not exists (select 1 from public.estaciones_riego e where e.id = p_estacion) then
        raise exception 'La estación no existe.';
    end if;
    if p_activar then
        select count(*) into v_n from public.fert_saldos s where s.estacion_id = p_estacion and s.disponible < -0.0001;
        if v_n > 0 then
            raise exception 'La estación todavía tiene % producto(s) en negativo. Revísalos primero; solo se marca cuando todo está en 0 o más.', v_n;
        end if;
    elsif coalesce(btrim(p_nota), '') = '' then
        raise exception 'Para quitar la marca escribe el motivo.';
    end if;
    insert into public.fert_estacion_control as c (estacion_id, sin_negativos, activado_por, activado_en, nota, actualizado)
    values (p_estacion, p_activar, (select auth.uid()), case when p_activar then now() end, nullif(btrim(p_nota), ''), now())
    on conflict (estacion_id) do update
       set sin_negativos = excluded.sin_negativos,
           activado_por  = excluded.activado_por,
           activado_en   = case when excluded.sin_negativos then now() else c.activado_en end,
           nota          = excluded.nota,
           actualizado   = now();
    insert into public.fert_estacion_control_hist (estacion_id, sin_negativos, por, nota)
    values (p_estacion, p_activar, (select auth.uid()), nullif(btrim(p_nota), ''));
    return jsonb_build_object('estacion_id', p_estacion, 'sin_negativos', p_activar);
end $$;
revoke execute on function public.fn_fert_sin_negativos(uuid, boolean, text) from public, anon;
grant  execute on function public.fn_fert_sin_negativos(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------- 4 · la regla, en el único punto por donde pasa todo movimiento de bodega
select pg_temp.parchar('public._fert_mover(uuid,uuid,uuid,text,numeric,timestamp with time zone,uuid,text,uuid,boolean,uuid)',
$p$    if v_saldo < 0 then
        if p_inmediato then$p$,
$p$    if v_saldo < 0 then
        -- 238:sin-negativos · estación marcada: manda la base, no el teléfono (se ignora `inmediato`). Sin margen.
        if p_cantidad < 0 and public._fert_sin_negativos(p_estacion) and not public.fn_es_admin() then
            if public.fn_fert_puede(p_estacion, 'autorizar_saldo')
               and coalesce(btrim((select o.datos->>'causa_negativo' from public.fert_operaciones o where o.id = p_operacion)), '') <> '' then
                return array['SALDO_NEGATIVO_AUTORIZADO'];
            end if;
            raise exception 'No alcanza el saldo de % en la bodega: hay % y se pidió %. Esta estación no acepta saldos negativos: registra primero lo que falta o pide autorización.',
                (select coalesce(descripcion, codigo) from public.materiales where id = p_material),
                round(v_saldo - p_cantidad, 2), round(-p_cantidad, 2);
        end if;
        if p_inmediato then$p$,
$p$238:sin-negativos$p$);

-- ---------------------------------------------------------------- 5 · revisión (solo lectura)
create or replace function public.fn_fert_saldos_estacion(p_estacion uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_ctrl record;
begin
    perform public._fert_exigir_revision(p_estacion);
    select c.sin_negativos, c.activado_en, (select p.nombre from public.perfiles p where p.id = c.activado_por) as quien
      into v_ctrl from public.fert_estacion_control c where c.estacion_id = p_estacion;
    return jsonb_build_object(
        'sin_negativos', coalesce(v_ctrl.sin_negativos, false),
        'puede_marcar', public.fn_es_admin(),   -- marcar/quitar la marca es SOLO del administrador: la pantalla no ofrece el botón a nadie más
        'activado_en', v_ctrl.activado_en,
        'activado_por', v_ctrl.quien,
        'productos', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'material_id', s.material_id,
                       'nombre', coalesce(m.descripcion, m.codigo),
                       'codigo', m.codigo, 'unidad', m.unidad,
                       'saldo', s.disponible,
                       'ultimo_movimiento', (select max(x.fecha_hora) from public.fert_movimientos x where x.estacion_id = s.estacion_id and x.material_id = s.material_id),
                       'notas', (select count(*) from public.fert_revision_saldo r where r.estacion_id = s.estacion_id and r.material_id = s.material_id))
                   order by (s.disponible < -0.0001) desc, s.disponible, m.descripcion)
              from public.fert_saldos s join public.materiales m on m.id = s.material_id
             where s.estacion_id = p_estacion), '[]'::jsonb));
end $$;
revoke execute on function public.fn_fert_saldos_estacion(uuid) from public, anon;
grant  execute on function public.fn_fert_saldos_estacion(uuid) to authenticated;

create or replace function public.fn_fert_linea_tiempo(p_estacion uuid, p_material uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    perform public._fert_exigir_revision(p_estacion);
    return jsonb_build_object(
        'material', (select jsonb_build_object('id', m.id, 'nombre', coalesce(m.descripcion, m.codigo), 'codigo', m.codigo, 'unidad', m.unidad)
                       from public.materiales m where m.id = p_material),
        'saldo_actual', coalesce((select s.disponible from public.fert_saldos s where s.estacion_id = p_estacion and s.material_id = p_material), 0),
        'movimientos', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'id', t.id, 'fecha_hora', t.fecha_hora, 'registrado_el', t.created_at, 'tipo', t.tipo,
                       'cantidad', t.cantidad, 'saldo', t.saldo, 'documento_tipo', t.documento_tipo,
                       'quien', t.quien, 'en_nombre_de', t.en_nombre, 'anula', t.anula_id is not null,
                       'con_casilla', t.con_casilla, 'observaciones', to_jsonb(t.observaciones),
                       'causa_negativo', t.causa, 'comentario', t.comentario) order by t.fecha_hora, t.cursor)
              from (
                select m.*, sum(m.cantidad) over (order by m.fecha_hora, m.cursor rows between unbounded preceding and current row) as saldo,
                       (select p.nombre from public.perfiles p where p.id = m.registrado_por) as quien,
                       (select p.nombre from public.perfiles p where p.id = o.en_nombre_de) as en_nombre,
                       coalesce((o.datos->>'acepta_negativo')::boolean, false) as con_casilla,
                       o.observaciones, o.datos->>'causa_negativo' as causa, o.datos->>'comentario' as comentario
                  from public.fert_movimientos m
                  left join public.fert_operaciones o on o.id = m.operacion_id
                 where m.estacion_id = p_estacion and m.material_id = p_material) t), '[]'::jsonb),
        'notas', coalesce((
            select jsonb_agg(jsonb_build_object('id', r.id, 'nota', r.nota, 'cuando', r.created_at,
                                                'quien', (select p.nombre from public.perfiles p where p.id = r.por)) order by r.created_at desc)
              from public.fert_revision_saldo r where r.estacion_id = p_estacion and r.material_id = p_material), '[]'::jsonb));
end $$;
revoke execute on function public.fn_fert_linea_tiempo(uuid, uuid) from public, anon;
grant  execute on function public.fn_fert_linea_tiempo(uuid, uuid) to authenticated;

create or replace function public.fn_fert_revision_nota(p_estacion uuid, p_material uuid, p_nota text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_id uuid := gen_random_uuid();
begin
    perform public._fert_exigir_revision(p_estacion);
    if length(btrim(coalesce(p_nota, ''))) < 5 then
        raise exception 'Escribe la nota de la revisión (mínimo 5 letras).';
    end if;
    insert into public.fert_revision_saldo (id, estacion_id, material_id, nota, por)
    values (v_id, p_estacion, p_material, btrim(p_nota), (select auth.uid()));
    return v_id;
end $$;
revoke execute on function public.fn_fert_revision_nota(uuid, uuid, text) from public, anon;
grant  execute on function public.fn_fert_revision_nota(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------- 6 · el estado de campo baja la marca y los permisos
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$p$                                     where a.estacion_id = e.id and a.hasta is null), '[]'::jsonb) /* 235:apoyos */,$p$,
$p$                                     where a.estacion_id = e.id and a.hasta is null), '[]'::jsonb) /* 235:apoyos */,
                'sin_negativos', public._fert_sin_negativos(e.id) /* 238:sin_neg */,$p$,
$p$238:sin_neg$p$);
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$p$                    'equipo', public._fert_puede_armar_equipo(e.id) /* 235:equipo */),$p$,
$p$                    'equipo', public._fert_puede_armar_equipo(e.id) /* 235:equipo */,
                    'autorizar_saldo', public.fn_fert_puede(e.id, 'autorizar_saldo') /* 238:autorizar */,
                    'revisar_saldos', (public.fn_es_admin() or public.fn_fert_puede(e.id, 'revisar_saldos')) /* 238:revisar */),$p$,
$p$238:autorizar$p$);
select pg_temp.parchar('public.fn_fert_estado_campo_liviano(text)',
$p$                                     where a.estacion_id = e.id and a.hasta is null), '[]'::jsonb) /* 235:apoyos */,$p$,
$p$                                     where a.estacion_id = e.id and a.hasta is null), '[]'::jsonb) /* 235:apoyos */,
                'sin_negativos', public._fert_sin_negativos(e.id) /* 238:sin_neg */,$p$,
$p$238:sin_neg$p$);

-- ---------------------------------------------------------------- 7 · Inyección: sus estaciones (bodegas) traen la marca y el permiso
-- (Inyección consume de la MISMA bodega: en una estación marcada tampoco acepta negativos; su pantalla deja de ofrecer la casilla.)
select pg_temp.parchar('public._iny_estaciones_campo()',
$p$'id', est.id, 'nombre', est.nombre, 'zona_id', est.zona_id, 'zona', z.nombre, 'prueba', est.prueba,$p$,
$p$'id', est.id, 'nombre', est.nombre, 'zona_id', est.zona_id, 'zona', z.nombre, 'prueba', est.prueba,
               'sin_negativos', public._fert_sin_negativos(est.id), 'autorizar_saldo', public.fn_fert_puede(est.id, 'autorizar_saldo') /* 238:iny */,$p$,
$p$238:iny$p$);
