-- 251 · «Mi agenda» de análisis de extractor y savia: bitácora personal de la laboratorista y su aviso diario.
--   · Un análisis = un turno en un DDT (extractor y savia juntos). La fecha que toca es siembra + DDT.
--   · Cada persona marca lo suyo; nada se marca solo y no toca las muestras (agm_analisis).
--   · Permiso propio `mi_agenda` (alcance por zona, igual que el resto del módulo). Sin concesiones: se reparte en Permisos.
--   · Aviso: UNA notificación corta a las horas que elija la persona, aparte de la campana de alertas.
--     pg_cron revisa cada 15 min y solo llama a la app cuando a alguien le toca.
-- Idempotente. Requiere 154 (push), 171 y 173.

do $$ begin
    if to_regprocedure('public._agm_an_zonas(text)') is null or to_regclass('public.push_suscripciones') is null then
        raise exception '251: faltan la 154 y la 171/173.';
    end if;
end $$;

-- ---------------------------------------------------------------- 1 · permiso
insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel) values
    ('mi_agenda', 'Mi agenda de análisis',
     'AgroMétricas · Análisis: llevar su propia bitácora de análisis de extractor y savia (qué toca cada día, marcar lo hecho) y recibir el aviso diario.',
     135, false, 1)
on conflict (codigo) do update set nombre = excluded.nombre, descripcion = excluded.descripcion;
update public.acciones set abre_sola = true where codigo = 'mi_agenda' and not abre_sola;
update public.pantallas set acciones = acciones || array['mi_agenda']
 where codigo = 'agrometricas_analisis' and not ('mi_agenda' = any(acciones));

-- ---------------------------------------------------------------- 2 · tablas (solo se entra por las funciones)
create table if not exists public.agm_agenda_marcas (
    perfil_id      uuid not null,
    turno_ciclo_id uuid not null,
    ddt            integer not null check (ddt between 0 and 200),
    hecho_el       date,
    nota           text check (nota is null or char_length(nota) <= 300),
    actualizado_en timestamptz not null default now(),
    primary key (perfil_id, turno_ciclo_id, ddt)
);
create table if not exists public.agm_agenda_ajustes (
    perfil_id      uuid primary key,
    desde          date not null,
    horas          text[] not null default array['08:00'],
    ultimo_aviso   text,             -- 'AAAA-MM-DD HH:MM' (hora de Honduras) del último hueco atendido
    actualizado_en timestamptz not null default now()
);
alter table public.agm_agenda_marcas enable row level security;
alter table public.agm_agenda_ajustes enable row level security;
revoke all on public.agm_agenda_marcas, public.agm_agenda_ajustes from public, anon, authenticated;

-- ---------------------------------------------------------------- 3 · turnos y sus fechas
/** Turnos activos de la temporada activa (sin variedad excluida) que ve la persona, con los DDT del plan de su primera variedad. */
create or replace function public._agm_agenda_turnos()
returns table (id uuid, turno text, ciclo text, zona text, responsable text, siembra date, variedad text, lotes jsonb, ddts integer[])
language sql stable security definer set search_path = public, pg_temp as $$
    with z as (select public._agm_an_zonas('mi_agenda') as zonas),
         temp as (select nombre from public.temporadas where activa order by fecha_inicio desc nulls last limit 1),
         excl as (select public._agm_an_turnos_excluidos() as ids),
         pv as (select lower(btrim(d.variedad)) as llave, min(d.variedad) as variedad
                  from public.agm_analisis_ddt_plan d where d.variedad <> '*' group by 1),
         t as (
            select tc.id, tu.codigo as turno, tc.ciclo::text as ciclo, zo.nombre as zona,
                   coalesce(nullif(btrim(tc.responsable), ''), nullif(btrim(zo.responsable), '')) as responsable,
                   tc.fecha_siembra as siembra, l.variedad, coalesce(l.lotes, '[]'::jsonb) as lotes
              from public.turnos_ciclo tc
              join public.turnos tu on tu.id = tc.turno_id
              left join public.estaciones_riego e on e.id = tc.estacion_id
              left join public.zonas zo on zo.id = coalesce(e.zona_id, tc.zona_id)
              left join lateral (
                  select jsonb_agg(coalesce(nullif(btrim(tl.nombre), ''), tl.lote) order by tl.orden nulls last, tl.lote) as lotes,
                         (array_agg(tl.variedad order by tl.orden nulls last, tl.lote) filter (where tl.variedad is not null))[1] as variedad
                    from public.turno_lotes tl where tl.turno_ciclo_id = tc.id) l on true
             cross join z
             cross join excl
             where tc.activo and tc.fecha_siembra is not null
               and ((select nombre from temp) is null or tc.temporada = (select nombre from temp))
               and (z.zonas is null or zo.id = any (z.zonas))
               and not (tc.id = any (excl.ids))
         )
    select t.id, t.turno, t.ciclo, t.zona, t.responsable, t.siembra, t.variedad, t.lotes,
           array(select d.ddt::integer from public.agm_analisis_ddt_plan d
                  where d.variedad = coalesce((select pv.variedad from pv where pv.llave = lower(btrim(t.variedad))), '*')
                  order by d.ddt)
      from t
$$;
revoke execute on function public._agm_agenda_turnos() from public, anon, authenticated;

create or replace function public._agm_agenda_exigir()
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    perform public._agm_an_exigir_sesion();
    if not (public.fn_es_admin() or public.fn_tiene_permiso('agrometricas_analisis', 'mi_agenda')) then
        raise exception 'No tienes permiso para «Mi agenda de análisis».' using errcode = '42501';
    end if;
    return (select auth.uid());
end $$;
revoke execute on function public._agm_agenda_exigir() from public, anon, authenticated;

/** Texto del aviso (el mismo que se ve en la app). null = no hay nada que avisar. */
create or replace function public._agm_agenda_resumen(p_perfil uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
    with h as (select (now() at time zone 'America/Tegucigalpa')::date as hoy),
         a as (select desde from public.agm_agenda_ajustes where perfil_id = p_perfil),
         pend as (
            select t.zona, t.siembra + d.ddt as fecha
              from public._agm_agenda_turnos() t
             cross join lateral unnest(t.ddts) as d(ddt)
             where not exists (select 1 from public.agm_agenda_marcas m
                                where m.perfil_id = p_perfil and m.turno_ciclo_id = t.id and m.ddt = d.ddt and m.hecho_el is not null)
         ),
         n as (
            select count(*) filter (where p.fecha = h.hoy) as hoy,
                   count(*) filter (where p.fecha = h.hoy + 1) as manana,
                   count(*) filter (where p.fecha = h.hoy + 2) as pasado,
                   count(*) filter (where p.fecha < h.hoy and p.fecha >= (select desde from a)) as atrasados
              from pend p cross join h
         ),
         zonas as (
            select string_agg(x.zona || ': ' || x.n, '  ·  ' order by x.zona) as texto
              from (select coalesce(p.zona, 'Sin zona') as zona, count(*) as n from pend p cross join h where p.fecha = h.hoy group by 1) x
         )
    select case when n.hoy + n.manana + n.pasado + n.atrasados = 0 then null else jsonb_build_object(
               'titulo', case when n.hoy = 0 then 'Hoy sin análisis' else 'Hoy ' || n.hoy || ' análisis' end
                         || case when n.atrasados > 0 then ' · ' || n.atrasados || ' atrasados' else '' end,
               'cuerpo', concat_ws(E'\n', (select texto from zonas), 'Mañana ' || n.manana || '  ·  Pasado mañana ' || n.pasado)) end
      from n
$$;
revoke execute on function public._agm_agenda_resumen(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 4 · lo que usa la pantalla
-- Se manda la huella de lo que el teléfono ya tiene: si nada cambió no se vuelve a bajar (consumo de Supabase).
drop function if exists public.fn_agm_agenda_estado();
create or replace function public.fn_agm_agenda_estado(p_huella text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_yo   uuid := public._agm_agenda_exigir();
    v_hoy  date := (now() at time zone 'America/Tegucigalpa')::date;
    v_a    public.agm_agenda_ajustes;
    v_res  jsonb;
    v_huella text;
begin
    -- La primera vez: la bitácora empieza hoy y no dispara avisos de horas que ya pasaron.
    insert into public.agm_agenda_ajustes (perfil_id, desde, ultimo_aviso)
    values (v_yo, v_hoy, to_char(now() at time zone 'America/Tegucigalpa', 'YYYY-MM-DD HH24:MI'))
    on conflict (perfil_id) do nothing;
    select * into v_a from public.agm_agenda_ajustes where perfil_id = v_yo;

    v_res := jsonb_build_object(
        'hoy', v_hoy, 'desde', v_a.desde, 'horas', to_jsonb(v_a.horas),
        'turnos', coalesce((select jsonb_agg(jsonb_build_object(
                        'id', t.id, 'turno', t.turno, 'ciclo', t.ciclo, 'zona', coalesce(t.zona, 'Sin zona'), 'responsable', t.responsable,
                        'siembra', t.siembra, 'variedad', t.variedad, 'lotes', t.lotes, 'ddts', to_jsonb(t.ddts))
                        order by t.zona, t.turno) from public._agm_agenda_turnos() t), '[]'::jsonb),
        'marcas', coalesce((select jsonb_object_agg(m.turno_ciclo_id || ':' || m.ddt, jsonb_build_object('fecha', m.hecho_el, 'nota', m.nota))
                              from public.agm_agenda_marcas m
                             where m.perfil_id = v_yo
                               and exists (select 1 from public.turnos_ciclo tc where tc.id = m.turno_ciclo_id and tc.activo)), '{}'::jsonb));
    v_huella := md5(v_res::text);
    if p_huella = v_huella then return jsonb_build_object('sin_cambios', true, 'huella', v_huella); end if;
    return v_res || jsonb_build_object('huella', v_huella);
end $$;
revoke execute on function public.fn_agm_agenda_estado(text) from public, anon;
grant  execute on function public.fn_agm_agenda_estado(text) to authenticated;

/** Guarda lo que la persona anotó de un análisis: fecha hecha (null = sin hacer) y su recordatorio. Repetirlo no cambia nada. */
create or replace function public.fn_agm_agenda_marcar(p_turno uuid, p_ddt integer, p_hecho date, p_nota text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_yo   uuid := public._agm_agenda_exigir();
    v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
begin
    if p_hecho is not null and p_hecho > (now() at time zone 'America/Tegucigalpa')::date then
        raise exception 'La fecha no puede ser posterior a hoy.' using errcode = '22023';
    end if;
    if not exists (select 1 from public._agm_agenda_turnos() t where t.id = p_turno and p_ddt = any (t.ddts)) then
        raise exception 'Ese análisis ya no está en tu agenda.' using errcode = '22023';
    end if;
    if p_hecho is null and v_nota is null then
        delete from public.agm_agenda_marcas where perfil_id = v_yo and turno_ciclo_id = p_turno and ddt = p_ddt;
    else
        insert into public.agm_agenda_marcas (perfil_id, turno_ciclo_id, ddt, hecho_el, nota)
        values (v_yo, p_turno, p_ddt, p_hecho, left(v_nota, 300))
        on conflict (perfil_id, turno_ciclo_id, ddt)
        do update set hecho_el = excluded.hecho_el, nota = excluded.nota, actualizado_en = now();
    end if;
end $$;
revoke execute on function public.fn_agm_agenda_marcar(uuid, integer, date, text) from public, anon;
grant  execute on function public.fn_agm_agenda_marcar(uuid, integer, date, text) to authenticated;

/** Desde cuándo cuenta la bitácora y a qué horas avisa (máximo 4, en cuartos de hora). */
create or replace function public.fn_agm_agenda_ajustes(p_desde date, p_horas text[])
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_yo    uuid := public._agm_agenda_exigir();
    v_horas text[];
begin
    if p_desde is null or p_desde > (now() at time zone 'America/Tegucigalpa')::date then
        raise exception 'Elige una fecha de hoy o anterior.' using errcode = '22023';
    end if;
    if exists (select 1 from unnest(coalesce(p_horas, '{}')) h where h is null or h !~ '^([01][0-9]|2[0-3]):(00|15|30|45)$') then
        raise exception 'Las horas van en cuartos de hora (por ejemplo 08:00 u 08:15).' using errcode = '22023';
    end if;
    v_horas := array(select distinct h from unnest(coalesce(p_horas, '{}')) h order by 1);
    if cardinality(v_horas) > 4 then
        raise exception 'Máximo 4 recordatorios al día.' using errcode = '22023';
    end if;
    insert into public.agm_agenda_ajustes as a (perfil_id, desde, horas, ultimo_aviso)
    values (v_yo, p_desde, v_horas, to_char(now() at time zone 'America/Tegucigalpa', 'YYYY-MM-DD HH24:MI'))
    on conflict (perfil_id) do update
       set desde = excluded.desde, horas = excluded.horas, actualizado_en = now(),
           -- al cambiar las horas no se avisa lo que ya pasó hoy
           ultimo_aviso = case when a.horas is distinct from excluded.horas then excluded.ultimo_aviso else a.ultimo_aviso end;
end $$;
revoke execute on function public.fn_agm_agenda_ajustes(date, text[]) from public, anon;
grant  execute on function public.fn_agm_agenda_ajustes(date, text[]) to authenticated;

-- ---------------------------------------------------------------- 5 · aviso diario
/** A quién le toca ahora: una hora suya cumplida en la última hora (por si el reloj se atrasó) y aún sin atender. */
create or replace function public._agm_agenda_debidos()
returns table (perfil_id uuid, hora text) language sql stable security definer set search_path = public, pg_temp as $$
    with n as (select now() at time zone 'America/Tegucigalpa' as ahora)
    select a.perfil_id, max(h.hora)
      from public.agm_agenda_ajustes a
      join public.perfiles p on p.id = a.perfil_id and p.activo
     cross join n
     cross join lateral unnest(a.horas) as h(hora)
     where (n.ahora::date + h.hora::time) <= n.ahora
       and (n.ahora::date + h.hora::time) > n.ahora - interval '1 hour'
       and coalesce(a.ultimo_aviso, '') < to_char(n.ahora, 'YYYY-MM-DD') || ' ' || h.hora
     group by a.perfil_id
$$;
revoke execute on function public._agm_agenda_debidos() from public, anon, authenticated;

/**
 * Para la ruta que envía (solo service_role). Marca cada hueco como atendido ANTES de enviar: nunca se repite ni entra en bucle.
 * Para aplicar el permiso y las zonas de cada persona se pone su identidad durante el cálculo y se restaura al final.
 */
create or replace function public.fn_agm_agenda_plan_avisos()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    d       record;
    v_hoy   text := to_char(now() at time zone 'America/Tegucigalpa', 'YYYY-MM-DD');
    v_sub   text := current_setting('request.jwt.claim.sub', true);
    v_claim text := current_setting('request.jwt.claims', true);
    v_res   jsonb;
    v_env   jsonb;
    v_sal   jsonb := '[]'::jsonb;
begin
    for d in select * from public._agm_agenda_debidos() limit 20 loop
        update public.agm_agenda_ajustes set ultimo_aviso = v_hoy || ' ' || d.hora where perfil_id = d.perfil_id;
        perform set_config('request.jwt.claim.sub', d.perfil_id::text, true);
        perform set_config('request.jwt.claims', jsonb_build_object('sub', d.perfil_id, 'role', 'authenticated')::text, true);
        if not (public.fn_es_admin() or public.fn_tiene_permiso('agrometricas_analisis', 'mi_agenda')) then continue; end if;
        v_res := public._agm_agenda_resumen(d.perfil_id);
        if v_res is null then continue; end if;
        select coalesce(jsonb_agg(jsonb_build_object('suscripcion_id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
          into v_env from public.push_suscripciones s where s.perfil_id = d.perfil_id and s.activa;
        if jsonb_array_length(v_env) = 0 then continue; end if;
        v_sal := v_sal || (v_res || jsonb_build_object('envios', v_env));
    end loop;
    perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
    perform set_config('request.jwt.claims', coalesce(v_claim, ''), true);
    return v_sal;
end $$;
revoke execute on function public.fn_agm_agenda_plan_avisos() from public, anon, authenticated;
grant  execute on function public.fn_agm_agenda_plan_avisos() to service_role;

/** Lo llama pg_cron. Solo sale a la red si a alguien le toca; usa la misma dirección y secreto que las alertas. */
create or replace function public._agm_agenda_despertar()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    c     record;
    v_url text;
begin
    if not exists (select 1 from public._agm_agenda_debidos()) then return; end if;
    select despacho_url, despacho_secreto into c from public.alertas_config where id;
    if c.despacho_url is null or c.despacho_url !~ '/api/push/despachar/?$' then return; end if;
    v_url := regexp_replace(c.despacho_url, '/api/push/despachar/?$', '/api/agenda/avisar');
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
        using v_url, '{}'::jsonb,
              jsonb_build_object('Content-Type', 'application/json', 'x-despacho-secreto', coalesce(c.despacho_secreto, ''));
end $$;
revoke execute on function public._agm_agenda_despertar() from public, anon, authenticated;

do $$ begin
    if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
        create extension if not exists pg_cron;
        perform cron.schedule('agenda-analisis', '*/15 * * * *', 'select public._agm_agenda_despertar()');
    end if;
end $$;

notify pgrst, 'reload schema';
