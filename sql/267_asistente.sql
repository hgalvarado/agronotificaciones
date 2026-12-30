-- =====================================================================
-- 267 · ASISTENTE DE AYUDA: lo que no supo contestar (2026-12-29)
-- =====================================================================
-- Las respuestas fijas viven en el código (funcionan sin señal). Aquí solo llega lo que el asistente NO supo (o «no me sirvió»):
--   · una duda por pregunta (las repetidas suben el contador), con quién la hizo y desde qué pantalla;
--   · UNA alerta por duda nueva, solo para administradores (`datos.solo_admin`, marca «267:» en las 4 funciones de alertas);
--   · el administrador escribe la respuesta y desde ese momento el asistente la contesta a todos.
-- Idempotente. Si se re-corre la 243 o cualquier fn_alertas_* → re-correr la 267.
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
        raise exception '267: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    execute replace(v_def, v_viejo, v_nuevo);
end $$;

-- ---------------------------------------------------------------- tablas (sin acceso directo: solo por funciones)
create table if not exists public.asistente_dudas (
    id           uuid primary key default gen_random_uuid(),
    clave        text not null unique check (btrim(clave) <> ''),
    pregunta     text not null,
    estado       text not null default 'pendiente' check (estado in ('pendiente', 'respondida', 'descartada')),
    respuesta    text,
    veces        integer not null default 0,
    creada_en    timestamptz not null default now(),
    respondida_por uuid,
    respondida_en  timestamptz,
    actualizada_en timestamptz not null default now()
);
create table if not exists public.asistente_dudas_quien (
    id        uuid primary key,                -- id que pone el teléfono: un reintento no cuenta dos veces
    duda_id   uuid not null references public.asistente_dudas(id) on delete cascade,
    perfil_id uuid not null,
    pantalla  text,
    motivo    text not null default 'sin_respuesta' check (motivo in ('sin_respuesta', 'no_sirvio')),
    texto     text not null,
    creada_en timestamptz not null default now()
);
create index if not exists asistente_quien_duda on public.asistente_dudas_quien (duda_id);
create index if not exists asistente_quien_perfil on public.asistente_dudas_quien (perfil_id, creada_en);
alter table public.asistente_dudas enable row level security;
alter table public.asistente_dudas_quien enable row level security;
revoke all on public.asistente_dudas, public.asistente_dudas_quien from anon, authenticated;

-- ---------------------------------------------------------------- alertas solo para administradores
select pg_temp.parchar('public.fn_alertas_no_leidas()',
$p$/* 243:solo_perfil */$p$,
$p$/* 243:solo_perfil */
            and (a.datos->>'solo_admin' is null or public._alerta_perfil_es_admin((select auth.uid()))) /* 267:solo_admin */$p$,
$p$267:solo_admin$p$);
select pg_temp.parchar('public.fn_alertas_marcar(uuid[],text,text)',
$p$/* 243:solo_perfil */$p$,
$p$/* 243:solo_perfil */
                      and (a.datos->>'solo_admin' is null or public._alerta_perfil_es_admin(v_yo)) /* 267:solo_admin */$p$,
$p$267:solo_admin$p$);
select pg_temp.parchar('public.fn_alertas_plan_despacho(integer,uuid)',
$p$/* 243:solo_perfil */$p$,
$p$/* 243:solo_perfil */
                    and (a.datos->>'solo_admin' is null or public._alerta_perfil_es_admin(pf.id)) /* 267:solo_admin */$p$,
$p$267:solo_admin$p$);
select pg_temp.parchar('public.fn_alertas_listar(jsonb)',
$p$/* 243:solo_perfil */$p$,
$p$/* 243:solo_perfil */
           and (a.datos->>'solo_admin' is null or public._alerta_perfil_es_admin(v_yo)) /* 267:solo_admin */$p$,
$p$267:solo_admin$p$);

-- ---------------------------------------------------------------- preguntar (cualquier usuario activo)
create or replace function public.fn_asistente_preguntar(p_id uuid, p_clave text, p_pregunta text, p_pantalla text default null, p_motivo text default 'sin_respuesta')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_yo    uuid := (select auth.uid());
    v_texto text := left(btrim(coalesce(p_pregunta, '')), 300);
    v_clave text := left(btrim(coalesce(p_clave, '')), 200);
    v_motivo text := case when p_motivo = 'no_sirvio' then 'no_sirvio' else 'sin_respuesta' end;
    v_duda  public.asistente_dudas;
    v_nueva boolean := false;
begin
    if v_yo is null or not exists (select 1 from public.perfiles p where p.id = v_yo and p.activo) then
        raise exception 'Sesión no válida.';
    end if;
    if p_id is null or length(v_texto) < 3 or v_clave = '' then raise exception 'Escribe tu pregunta.'; end if;
    if exists (select 1 from public.asistente_dudas_quien q where q.id = p_id) then return jsonb_build_object('ok', true); end if;
    if (select count(*) from public.asistente_dudas_quien q where q.perfil_id = v_yo and q.creada_en > now() - interval '1 day') >= 30 then
        return jsonb_build_object('ok', true, 'tope', true);
    end if;

    insert into public.asistente_dudas (clave, pregunta) values (v_clave, v_texto) on conflict (clave) do nothing;
    v_nueva := found;
    select * into v_duda from public.asistente_dudas where clave = v_clave for update;
    insert into public.asistente_dudas_quien (id, duda_id, perfil_id, pantalla, motivo, texto)
    values (p_id, v_duda.id, v_yo, left(p_pantalla, 80), v_motivo, v_texto);
    -- «No me sirvió» sobre una respondida la devuelve a pendientes
    if v_duda.estado = 'respondida' and v_motivo = 'no_sirvio' then v_nueva := true; end if;
    update public.asistente_dudas
       set veces = veces + 1, actualizada_en = now(),
           estado = case when v_nueva then 'pendiente' else estado end
     where id = v_duda.id;

    if v_nueva then
        perform public._alerta_emitir(jsonb_build_object(
            'clave', 'asistente|' || v_duda.id, 'tipo', 'otro', 'gravedad', 'baja',
            'titulo', 'Pregunta sin respuesta', 'cuerpo', left('Contéstala en AGL › AgroNotificaciones: ' || v_texto, 180), 'url', '/alertas'));
        update public.alertas set datos = coalesce(datos, '{}'::jsonb) || jsonb_build_object('solo_admin', true)
         where clave = 'asistente|' || v_duda.id;
    end if;
    return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- lo aprendido (y mis preguntas); con huella para no bajar dos veces
create or replace function public.fn_asistente_bajar(p_huella text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_yo uuid := (select auth.uid());
    v jsonb;
    h text;
begin
    if v_yo is null then raise exception 'Sesión no válida.'; end if;
    select jsonb_build_object(
        'aprendidas', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'pregunta', d.pregunta, 'respuesta', d.respuesta) order by d.respondida_en desc)
                                  from (select * from public.asistente_dudas where estado = 'respondida' order by respondida_en desc limit 300) d), '[]'::jsonb),
        'mias', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'pregunta', d.pregunta, 'estado', d.estado, 'respuesta', d.respuesta) order by d.actualizada_en desc)
                            from (select * from public.asistente_dudas d0
                                   where exists (select 1 from public.asistente_dudas_quien q where q.duda_id = d0.id and q.perfil_id = v_yo)
                                   order by d0.actualizada_en desc limit 10) d), '[]'::jsonb)) into v;
    h := md5(v::text);
    if h = p_huella then return jsonb_build_object('sin_cambios', true); end if;
    return v || jsonb_build_object('huella', h);
end $$;

-- ---------------------------------------------------------------- administrador
create or replace function public.fn_asistente_admin_lista()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    -- se contesta desde AGL (su usuario técnico); el administrador también puede
    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego_agl', 'publicar')) then
        raise exception 'Solo el administrador o AGL.' using errcode = '42501';
    end if;
    return coalesce((select jsonb_agg(x.j order by x.pendiente desc, x.cuando desc) from (
        select (d.estado = 'pendiente') as pendiente, d.actualizada_en as cuando,
               jsonb_build_object('id', d.id, 'pregunta', d.pregunta, 'estado', d.estado, 'respuesta', d.respuesta, 'veces', d.veces,
                   'quienes', (select coalesce(jsonb_agg(jsonb_build_object('nombre', p.nombre, 'pantalla', q.pantalla, 'motivo', q.motivo, 'texto', q.texto, 'fecha', q.creada_en) order by q.creada_en desc), '[]'::jsonb)
                                 from (select * from public.asistente_dudas_quien where duda_id = d.id order by creada_en desc limit 5) q
                                 left join public.perfiles p on p.id = q.perfil_id)) as j
          from public.asistente_dudas d
         order by (d.estado = 'pendiente') desc, d.actualizada_en desc
         limit 100) x), '[]'::jsonb);
end $$;

create or replace function public.fn_asistente_responder(p_id uuid, p_respuesta text default null, p_descartar boolean default false)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_texto text := left(btrim(coalesce(p_respuesta, '')), 1000);
begin
    -- se contesta desde AGL (su usuario técnico); el administrador también puede
    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego_agl', 'publicar')) then
        raise exception 'Solo el administrador o AGL.' using errcode = '42501';
    end if;
    if not p_descartar and length(v_texto) < 3 then raise exception 'Escribe la respuesta.'; end if;
    update public.asistente_dudas
       set estado = case when p_descartar then 'descartada' else 'respondida' end,
           respuesta = case when p_descartar then respuesta else v_texto end,
           respondida_por = (select auth.uid()), respondida_en = now(), actualizada_en = now()
     where id = p_id;
    if not found then raise exception 'La pregunta no existe.'; end if;
    update public.alertas set estado = 'resuelta', resuelta_at = now() where clave = 'asistente|' || p_id and estado = 'abierta';
end $$;

revoke all on function public.fn_asistente_preguntar(uuid, text, text, text, text), public.fn_asistente_bajar(text),
    public.fn_asistente_admin_lista(), public.fn_asistente_responder(uuid, text, boolean) from public, anon;
grant execute on function public.fn_asistente_preguntar(uuid, text, text, text, text), public.fn_asistente_bajar(text),
    public.fn_asistente_admin_lista(), public.fn_asistente_responder(uuid, text, boolean) to authenticated;
notify pgrst, 'reload schema';
