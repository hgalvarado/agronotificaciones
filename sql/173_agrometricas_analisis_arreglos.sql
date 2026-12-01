-- =====================================================================
-- 173 · AgroMétricas · Análisis de extractor y savia · ARREGLOS DE PRODUCCIÓN (2026-11-30)
--
-- Lo que se vio en producción y se arregla aquí:
--   A. DDT plan: el plan general («*») quedó en (0) porque AGL guardó una casilla vacía como 0. Desde ahora:
--      DDT de 1 a 200 (ni vacío ni 0); el plan «*» nunca queda vacío: si se borra vuelve al estándar 24,29,35,41,45,49,55.
--      Reparación: se borran las filas con DDT < 1 y, si «*» quedó sin DDT, se repone el estándar.
--   C. Responsable del TURNO (no quien registró): columna nullable `turnos_ciclo.responsable` (la tabla de turnos que ya
--      existe; nada de tablas paralelas). AGL la manda en fn_agm_publicar_turno_lotes (p.turnos[].responsable =
--      cabecera.responsable del turno en /TR02). La huella de «Terminar ciclo» (sql/102) NO usa turnos_ciclo (solo las
--      tablas fert_*), así que la columna no la cambia. Se expone en turnos, listar y seguimiento.
--   F. Variedades excluidas (p. ej. Honeymoon: no se le hacen análisis): tabla de configuración
--      `agm_analisis_variedades_excluidas` (variedad por NOMBRE del catálogo, como agm_analisis_ddt_plan). Se edita en
--      AgroNoti (con bitácora, objeto 'variedad_excluida') y en AGL (que manda y la publica). Un turno cuya PRIMERA
--      variedad (turno_lotes por orden) está excluida no sale en Seguimiento, en el selector de turnos ni en
--      Resultados/informe/listar.
--   E. fn_agm_analisis_listar: sin temporada pedida usa la temporada ACTIVA (el módulo ya no tiene selector propio;
--      el histórico vive solo en AGL). p.todas_las_temporadas = true para no filtrar.
--   H. publicar_config (AGL manda): solo se vuelven a aplicar los cambios de campo con cambiado_en > leido_at (la lectura
--      de AGL justo antes de publicar). Sin leido_at no se repone nada. Incluye las variedades excluidas.
--
-- Funciones que se REDEFINEN (con los parches que ya traían): _agm_an_actual, _agm_an_normalizar, _agm_an_aplicar,
-- fn_agm_analisis_config, fn_agm_analisis_config_guardar, fn_agm_analisis_publicar_config, fn_agm_analisis_turnos,
-- fn_agm_analisis_listar (171), fn_agm_analisis_seguimiento(jsonb) (172) y fn_agm_publicar_turno_lotes (125).
--
-- Idempotente. Todo UPDATE/DELETE con WHERE. Security definer con search_path. Sin función por fila (la lista de
-- turnos excluidos se calcula UNA vez por llamada).
-- RE-CORRIDAS: si se vuelve a correr la 125, la 171 o la 172 → CORRER LA 173 OTRA VEZ (en ese orden: 125 > 171 > 172 > 173).
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

do $$
begin
    if to_regclass('public.agm_analisis_ddt_plan') is null
       or to_regprocedure('public.fn_agm_analisis_seguimiento(jsonb)') is null
       or to_regprocedure('public.fn_agm_publicar_turno_lotes(jsonb)') is null
       or to_regclass('public.variedades') is null then
        raise exception '173: faltan migraciones anteriores (125, 171 y 172).';
    end if;
end $$;

-- ---------------------------------------------------------------- 1 · responsable del turno (en la tabla de turnos)
alter table public.turnos_ciclo add column if not exists responsable text;
comment on column public.turnos_ciclo.responsable is
    '173: responsable del turno (cabecera.responsable de /TR02 en AGL); lo publica AGL con fn_agm_publicar_turno_lotes.';

-- ---------------------------------------------------------------- 2 · variedades excluidas (configuración)
create table if not exists public.agm_analisis_variedades_excluidas (
    variedad text primary key          -- nombre del catálogo de variedades (como agm_analisis_ddt_plan)
);
create unique index if not exists agm_an_var_excl_llave on public.agm_analisis_variedades_excluidas (lower(btrim(variedad)));
alter table public.agm_analisis_variedades_excluidas enable row level security;
revoke all on public.agm_analisis_variedades_excluidas from anon, authenticated;

-- bitácora: objeto nuevo 'variedad_excluida'
alter table public.agm_analisis_config_cambios drop constraint if exists agm_analisis_config_cambios_objeto_check;
alter table public.agm_analisis_config_cambios add constraint agm_analisis_config_cambios_objeto_check
    check (objeto in ('tipo','ddt_plan','rangos','variedad_excluida'));

-- ---------------------------------------------------------------- 3 · DDT plan 1–200 y «*» nunca vacío (reparación)
delete from public.agm_analisis_ddt_plan where ddt < 1;
alter table public.agm_analisis_ddt_plan drop constraint if exists agm_analisis_ddt_plan_ddt_check;
alter table public.agm_analisis_ddt_plan add constraint agm_analisis_ddt_plan_ddt_check check (ddt between 1 and 200);
insert into public.agm_analisis_ddt_plan (variedad, ddt)
select '*', d from unnest(array[24, 29, 35, 41, 45, 49, 55]) d
 where not exists (select 1 from public.agm_analisis_ddt_plan where variedad = '*')
on conflict do nothing;

/** DDT del plan estándar (arranque y reposición del plan «*»). */
create or replace function public._agm_an_plan_estandar()
returns jsonb language sql immutable set search_path = public, pg_temp as $$
    select '[24, 29, 35, 41, 45, 49, 55]'::jsonb
$$;
revoke execute on function public._agm_an_plan_estandar() from public, anon, authenticated;

/** Nombre del catálogo de variedades (sin distinguir mayúsculas). null = no existe. Catálogo = variedades (activas) +
 *  las que AGL publicó en turno_lotes + las que ya tienen plan propio. */
create or replace function public._agm_an_variedad_catalogo(p_nombre text)
returns text language sql stable security definer set search_path = public, pg_temp as $$
    select coalesce(
        (select v.nombre from public.variedades v where v.activo and lower(btrim(v.nombre)) = lower(btrim(p_nombre)) limit 1),
        (select tl.variedad from public.turno_lotes tl where tl.variedad is not null and lower(btrim(tl.variedad)) = lower(btrim(p_nombre)) limit 1),
        (select d.variedad from public.agm_analisis_ddt_plan d where d.variedad <> '*' and lower(btrim(d.variedad)) = lower(btrim(p_nombre)) limit 1),
        (select x.variedad from public.agm_analisis_variedades_excluidas x where lower(btrim(x.variedad)) = lower(btrim(p_nombre)) limit 1))
     where nullif(btrim(coalesce(p_nombre, '')), '') is not null
$$;
revoke execute on function public._agm_an_variedad_catalogo(text) from public, anon, authenticated;

/** Turnos cuya PRIMERA variedad (turno_lotes por orden, luego lote) está excluida. Se llama UNA vez por consulta. */
create or replace function public._agm_an_turnos_excluidos()
returns uuid[] language sql stable security definer set search_path = public, pg_temp as $$
    select case when not exists (select 1 from public.agm_analisis_variedades_excluidas) then '{}'::uuid[]
           else coalesce((
               select array_agg(p.turno_ciclo_id)
                 from (select distinct on (tl.turno_ciclo_id) tl.turno_ciclo_id, tl.variedad
                         from public.turno_lotes tl where tl.variedad is not null
                        order by tl.turno_ciclo_id, tl.orden nulls last, tl.lote) p
                 join public.agm_analisis_variedades_excluidas x on lower(btrim(x.variedad)) = lower(btrim(p.variedad))), '{}'::uuid[])
           end
$$;
revoke execute on function public._agm_an_turnos_excluidos() from public, anon, authenticated;

-- ---------------------------------------------------------------- 4 · configuración (171, redefinida)
create or replace function public._agm_an_actual(p_objeto text, p_clave text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
    select case p_objeto
        when 'tipo' then (select jsonb_build_object('codigo', t.codigo, 'nombre', t.nombre, 'activo', t.activo, 'orden', t.orden)
                            from public.agm_analisis_tipos t where t.codigo = p_clave)
        when 'ddt_plan' then coalesce((select jsonb_agg(d.ddt order by d.ddt) from public.agm_analisis_ddt_plan d
                                        where d.variedad = p_clave), '[]'::jsonb)
        when 'rangos' then coalesce((select jsonb_agg(jsonb_build_object('ddt_desde', r.ddt_desde, 'ddt_hasta', r.ddt_hasta,
                                                                         'minimo', r.minimo, 'maximo', r.maximo)
                                                      order by r.ddt_desde, r.ddt_hasta)
                                       from public.agm_analisis_rangos r
                                      where r.tipo = split_part(p_clave, '|', 1) and r.elemento = split_part(p_clave, '|', 2)), '[]'::jsonb)
        when 'variedad_excluida' then to_jsonb(exists (select 1 from public.agm_analisis_variedades_excluidas x
                                                        where lower(btrim(x.variedad)) = lower(btrim(p_clave))))
    end
$$;
revoke execute on function public._agm_an_actual(text, text) from public, anon, authenticated;

create or replace function public._agm_an_normalizar(p_objeto text, p_clave text, p_valor jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_res jsonb;
    x     jsonb;
    v_d   integer;
    v_h   integer;
    v_mi  numeric;
    v_ma  numeric;
begin
    if p_objeto = 'tipo' then
        if nullif(btrim(coalesce(p_valor ->> 'nombre', '')), '') is null then
            raise exception 'El tipo de muestra necesita un nombre.' using errcode = '22023';
        end if;
        return jsonb_build_object('codigo', p_clave, 'nombre', btrim(p_valor ->> 'nombre'),
                                  'activo', coalesce((p_valor ->> 'activo')::boolean, true),
                                  'orden', coalesce(nullif(p_valor ->> 'orden', '')::integer, 0));
    elsif p_objeto = 'ddt_plan' then
        if jsonb_typeof(p_valor) is distinct from 'array' then
            raise exception 'Los DDT del plan van en una lista.' using errcode = '22023';
        end if;
        for x in select e from jsonb_array_elements(p_valor) e loop
            -- 173: DDT de 1 a 200 (ni vacío ni 0)
            if not ((x #>> '{}') ~ '^[0-9]+$') or (x #>> '{}')::integer < 1 or (x #>> '{}')::integer > 200 then
                raise exception 'DDT inválido: «%» (de 1 a 200).', coalesce(x #>> '{}', '') using errcode = '22023';
            end if;
        end loop;
        select coalesce(jsonb_agg(d order by d), '[]'::jsonb) into v_res
          from (select distinct (e #>> '{}')::integer as d from jsonb_array_elements(p_valor) e) q;
        if p_clave = '*' and jsonb_array_length(v_res) = 0 then
            v_res := public._agm_an_plan_estandar();   -- 173: el plan general nunca queda vacío
        end if;
        return v_res;
    elsif p_objeto = 'rangos' then
        if jsonb_typeof(p_valor) is distinct from 'array' then
            raise exception 'Los tramos van en una lista.' using errcode = '22023';
        end if;
        if not exists (select 1 from public.agm_analisis_tipos where codigo = split_part(p_clave, '|', 1))
           or not exists (select 1 from public.agm_analisis_elementos where codigo = split_part(p_clave, '|', 2)) then
            raise exception 'Tipo o elemento desconocido: %.', p_clave using errcode = '22023';
        end if;
        for x in select e from jsonb_array_elements(p_valor) e loop
            v_d := nullif(x ->> 'ddt_desde', '')::integer;
            v_h := nullif(x ->> 'ddt_hasta', '')::integer;
            v_mi := public._agm_num(x, 'minimo');
            v_ma := public._agm_num(x, 'maximo');
            if v_d is null or v_h is null or v_h < v_d then
                raise exception 'Cada tramo necesita DDT desde y hasta (hasta ≥ desde).' using errcode = '22023';
            end if;
            if v_mi is null and v_ma is null then
                raise exception 'Cada tramo necesita un mínimo o un máximo.' using errcode = '22023';
            end if;
            if v_mi is not null and v_ma is not null and v_ma < v_mi then
                raise exception 'El máximo no puede ser menor que el mínimo (DDT %–%).', v_d, v_h using errcode = '22023';
            end if;
        end loop;
        select coalesce(jsonb_agg(jsonb_build_object('ddt_desde', d, 'ddt_hasta', h, 'minimo', mi, 'maximo', ma)
                                  order by d, h), '[]'::jsonb) into v_res
          from (select distinct (e ->> 'ddt_desde')::integer as d, (e ->> 'ddt_hasta')::integer as h,
                       public._agm_num(e, 'minimo')::numeric(12,3) as mi, public._agm_num(e, 'maximo')::numeric(12,3) as ma
                  from jsonb_array_elements(p_valor) e) q;
        return v_res;
    elsif p_objeto = 'variedad_excluida' then
        return to_jsonb(coalesce(case when jsonb_typeof(p_valor) = 'boolean' then (p_valor #>> '{}')::boolean
                                      else (p_valor ->> 'excluida')::boolean end, false));
    end if;
    raise exception 'Objeto de configuración desconocido: %.', p_objeto using errcode = '22023';
end $$;
revoke execute on function public._agm_an_normalizar(text, text, jsonb) from public, anon, authenticated;

create or replace function public._agm_an_aplicar(p_objeto text, p_clave text, p_valor jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if p_objeto = 'tipo' then
        insert into public.agm_analisis_tipos (codigo, nombre, activo, orden, actualizado_en)
        values (p_clave, p_valor ->> 'nombre', (p_valor ->> 'activo')::boolean, (p_valor ->> 'orden')::integer, now())
        on conflict (codigo) do update set nombre = excluded.nombre, activo = excluded.activo, orden = excluded.orden,
                                          actualizado_en = now();
    elsif p_objeto = 'ddt_plan' then
        delete from public.agm_analisis_ddt_plan where variedad = p_clave;
        insert into public.agm_analisis_ddt_plan (variedad, ddt)
        select p_clave, (e #>> '{}')::integer from jsonb_array_elements(p_valor) e
         where (e #>> '{}') ~ '^[0-9]+$' and (e #>> '{}')::integer between 1 and 200   -- 173
        on conflict do nothing;
        if p_clave = '*' and not exists (select 1 from public.agm_analisis_ddt_plan where variedad = '*') then
            insert into public.agm_analisis_ddt_plan (variedad, ddt)
            select '*', (e #>> '{}')::integer from jsonb_array_elements(public._agm_an_plan_estandar()) e
            on conflict do nothing;
        end if;
    elsif p_objeto = 'rangos' then
        delete from public.agm_analisis_rangos where tipo = split_part(p_clave, '|', 1) and elemento = split_part(p_clave, '|', 2);
        insert into public.agm_analisis_rangos (tipo, elemento, ddt_desde, ddt_hasta, minimo, maximo)
        select split_part(p_clave, '|', 1), split_part(p_clave, '|', 2), (e ->> 'ddt_desde')::integer, (e ->> 'ddt_hasta')::integer,
               public._agm_num(e, 'minimo'), public._agm_num(e, 'maximo')
          from jsonb_array_elements(p_valor) e;
    elsif p_objeto = 'variedad_excluida' then
        if coalesce(case when jsonb_typeof(p_valor) = 'boolean' then (p_valor #>> '{}')::boolean
                         else (p_valor ->> 'excluida')::boolean end, false) then
            insert into public.agm_analisis_variedades_excluidas (variedad)
            select btrim(p_clave)
             where not exists (select 1 from public.agm_analisis_variedades_excluidas x where lower(btrim(x.variedad)) = lower(btrim(p_clave)));
        else
            delete from public.agm_analisis_variedades_excluidas where lower(btrim(variedad)) = lower(btrim(p_clave));
        end if;
    end if;
end $$;
revoke execute on function public._agm_an_aplicar(text, text, jsonb) from public, anon, authenticated;

/**
 * Configuración vigente. p = {cambios_desde?: timestamptz}.
 * -> {tipos, elementos, ddt_plan:[{variedad,ddt}], rangos, variedades_excluidas:[nombre], variedades_catalogo:[nombre],
 *     leido_at, puede_configurar, cambios? (solo administrador, «Configurar» o Conexión AGL):
 *       [{id, objeto ('tipo'|'ddt_plan'|'rango'|'variedad_excluida'), clave, antes, despues, cambiado_por, cambiado_por_id, cambiado_en}]}
 *   variedad_excluida: antes/despues = {variedad, excluida: bool}.
 */
create or replace function public.fn_agm_analisis_config(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_admin boolean;
    v_conf  boolean;
    v_agl   boolean;
    v_desde timestamptz := coalesce(nullif(coalesce(p, '{}'::jsonb) ->> 'cambios_desde', '')::timestamptz, now() - interval '90 days');
    v_res   jsonb;
begin
    perform public._agm_an_exigir_sesion();
    v_admin := public.fn_es_admin();
    v_conf  := v_admin or public.fn_tiene_permiso('agrometricas_analisis', 'configurar');
    v_agl   := public.fn_tiene_permiso('fertirriego_agl', 'ver');
    if not (v_conf or v_agl
            or public.fn_tiene_permiso('agrometricas_analisis', 'ver')
            or public.fn_tiene_permiso('agrometricas_analisis', 'registrar')
            or public.fn_tiene_permiso('agrometricas_analisis', 'ver_resultados')) then
        raise exception 'No tienes acceso a Análisis de extractor y savia.' using errcode = '42501';
    end if;
    v_res := jsonb_build_object(
        'tipos', coalesce((select jsonb_agg(jsonb_build_object('codigo', codigo, 'nombre', nombre, 'activo', activo, 'orden', orden)
                                            order by orden, codigo) from public.agm_analisis_tipos), '[]'::jsonb),
        'elementos', coalesce((select jsonb_agg(jsonb_build_object('codigo', codigo, 'nombre', nombre, 'unidad', unidad,
                                                                   'orden', orden, 'columna', columna) order by orden, codigo)
                                 from public.agm_analisis_elementos), '[]'::jsonb),
        'ddt_plan', coalesce((select jsonb_agg(jsonb_build_object('variedad', variedad, 'ddt', ddt) order by variedad, ddt)
                                from public.agm_analisis_ddt_plan), '[]'::jsonb),
        'rangos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'tipo', tipo, 'elemento', elemento,
                                                                'ddt_desde', ddt_desde, 'ddt_hasta', ddt_hasta,
                                                                'minimo', minimo, 'maximo', maximo)
                                             order by tipo, elemento, ddt_desde, ddt_hasta)
                              from public.agm_analisis_rangos), '[]'::jsonb),
        'variedades_excluidas', coalesce((select jsonb_agg(variedad order by lower(variedad))
                                            from public.agm_analisis_variedades_excluidas), '[]'::jsonb),
        'variedades_catalogo', coalesce((select jsonb_agg(q.n order by lower(q.n)) from (
                                            select distinct on (lower(btrim(n))) btrim(n) as n from (
                                                select v.nombre as n from public.variedades v where v.activo
                                                union all select tl.variedad from public.turno_lotes tl where tl.variedad is not null
                                                union all select x.variedad from public.agm_analisis_variedades_excluidas x) s
                                             where nullif(btrim(n), '') is not null
                                             order by lower(btrim(n)), n) q), '[]'::jsonb),
        'leido_at', now(),
        'puede_configurar', v_conf);
    if v_conf or v_agl then
        v_res := v_res || jsonb_build_object('cambios', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'id', c.id,
                       'objeto', case c.objeto when 'rangos' then 'rango' else c.objeto end,
                       'clave', c.clave,
                       'antes', case c.objeto
                                    when 'tipo' then c.antes
                                    when 'ddt_plan' then jsonb_build_object('variedad', c.clave, 'ddts', coalesce(c.antes, '[]'::jsonb))
                                    when 'variedad_excluida' then jsonb_build_object('variedad', c.clave, 'excluida', coalesce(c.antes, 'false'::jsonb))
                                    else jsonb_build_object('tipo', split_part(c.clave, '|', 1), 'elemento', split_part(c.clave, '|', 2),
                                                            'tramos', coalesce(c.antes, '[]'::jsonb)) end,
                       'despues', case c.objeto
                                    when 'tipo' then c.despues
                                    when 'ddt_plan' then jsonb_build_object('variedad', c.clave, 'ddts', coalesce(c.despues, '[]'::jsonb))
                                    when 'variedad_excluida' then jsonb_build_object('variedad', c.clave, 'excluida', coalesce(c.despues, 'false'::jsonb))
                                    else jsonb_build_object('tipo', split_part(c.clave, '|', 1), 'elemento', split_part(c.clave, '|', 2),
                                                            'tramos', coalesce(c.despues, '[]'::jsonb)) end,
                       'cambiado_por', coalesce(pf.nombre, 'Sin nombre'), 'cambiado_por_id', c.cambiado_por,
                       'cambiado_en', c.cambiado_en) order by c.cambiado_en)
              from public.agm_analisis_config_cambios c
              left join public.perfiles pf on pf.id = c.cambiado_por
             where c.cambiado_en > v_desde), '[]'::jsonb));
    end if;
    return v_res;
end $$;
revoke execute on function public.fn_agm_analisis_config(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_config(jsonb) to authenticated;

/**
 * Cambia la configuración desde campo («Configurar» o administrador). Solo cambia lo que viene:
 *   p = {tipos?: [...], ddt_plan?: [{variedad ('*' = todas), ddts: [1..200]}] (lista vacía = quitar el plan propio; en '*'
 *        vuelve al estándar), rangos?: [{tipo, elemento, tramos}],
 *        variedades_excluidas?: [nombre del catálogo]  (LISTA COMPLETA: la que no viene deja de estar excluida)}
 * -> {cambios: n, config: fn_agm_analisis_config()}
 */
create or replace function public.fn_agm_analisis_config_guardar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    x       jsonb;
    v_obj   text;
    v_clave text;
    v_antes jsonb;
    v_desp  jsonb;
    v_n     integer := 0;
    v_nom   text;
    v_lista text[];
begin
    perform public._agm_an_exigir_sesion();
    if not (public.fn_es_admin() or public.fn_tiene_permiso('agrometricas_analisis', 'configurar')) then
        raise exception 'Tu rol no tiene «Configurar» en Análisis de extractor y savia.' using errcode = '42501';
    end if;
    p := coalesce(p, '{}'::jsonb);

    for x in select e from jsonb_array_elements(case when jsonb_typeof(p -> 'tipos') = 'array' then p -> 'tipos' else '[]' end) e loop
        v_obj := 'tipo';
        v_clave := coalesce(nullif(btrim(upper(x ->> 'codigo')), ''), public._agm_an_codigo(x ->> 'nombre'));
        if v_clave is null then
            raise exception 'El tipo de muestra necesita un nombre.' using errcode = '22023';
        end if;
        v_antes := public._agm_an_actual(v_obj, v_clave);
        if v_antes is not null and not (x ? 'orden') then
            x := x || jsonb_build_object('orden', v_antes -> 'orden');
        elsif v_antes is null and not (x ? 'orden') then
            x := x || jsonb_build_object('orden', coalesce((select max(orden) + 1 from public.agm_analisis_tipos), 1));
        end if;
        v_desp := public._agm_an_normalizar(v_obj, v_clave, x);
        if v_antes is distinct from v_desp then
            perform public._agm_an_aplicar(v_obj, v_clave, v_desp);
            insert into public.agm_analisis_config_cambios (objeto, clave, antes, despues, cambiado_por)
            values (v_obj, v_clave, v_antes, v_desp, (select auth.uid()));
            v_n := v_n + 1;
        end if;
    end loop;

    for x in select e from jsonb_array_elements(case when jsonb_typeof(p -> 'ddt_plan') = 'array' then p -> 'ddt_plan' else '[]' end) e loop
        v_obj := 'ddt_plan';
        v_clave := coalesce(nullif(btrim(x ->> 'variedad'), ''), '*');
        v_antes := public._agm_an_actual(v_obj, v_clave);
        v_desp := public._agm_an_normalizar(v_obj, v_clave, coalesce(x -> 'ddts', '[]'::jsonb));
        if v_antes is distinct from v_desp then
            perform public._agm_an_aplicar(v_obj, v_clave, v_desp);
            insert into public.agm_analisis_config_cambios (objeto, clave, antes, despues, cambiado_por)
            values (v_obj, v_clave, v_antes, v_desp, (select auth.uid()));
            v_n := v_n + 1;
        end if;
    end loop;

    for x in select e from jsonb_array_elements(case when jsonb_typeof(p -> 'rangos') = 'array' then p -> 'rangos' else '[]' end) e loop
        v_obj := 'rangos';
        v_clave := upper(btrim(coalesce(x ->> 'tipo', ''))) || '|' || upper(btrim(coalesce(x ->> 'elemento', '')));
        v_antes := public._agm_an_actual(v_obj, v_clave);
        v_desp := public._agm_an_normalizar(v_obj, v_clave, coalesce(x -> 'tramos', '[]'::jsonb));
        if v_antes is distinct from v_desp then
            perform public._agm_an_aplicar(v_obj, v_clave, v_desp);
            insert into public.agm_analisis_config_cambios (objeto, clave, antes, despues, cambiado_por)
            values (v_obj, v_clave, v_antes, v_desp, (select auth.uid()));
            v_n := v_n + 1;
        end if;
    end loop;

    -- 173 · variedades excluidas: lista completa, solo nombres del catálogo (nada de texto libre)
    if jsonb_typeof(p -> 'variedades_excluidas') = 'array' then
        v_obj := 'variedad_excluida';
        v_lista := '{}';
        for x in select e from jsonb_array_elements(p -> 'variedades_excluidas') e loop
            v_nom := public._agm_an_variedad_catalogo(x #>> '{}');
            if v_nom is null then
                raise exception 'La variedad «%» no está en el catálogo de variedades.', coalesce(x #>> '{}', '') using errcode = '22023';
            end if;
            if not (lower(btrim(v_nom)) = any (v_lista)) then
                v_lista := v_lista || lower(btrim(v_nom));
                if not (public._agm_an_actual(v_obj, v_nom))::text::boolean then
                    perform public._agm_an_aplicar(v_obj, v_nom, 'true'::jsonb);
                    insert into public.agm_analisis_config_cambios (objeto, clave, antes, despues, cambiado_por)
                    values (v_obj, v_nom, 'false'::jsonb, 'true'::jsonb, (select auth.uid()));
                    v_n := v_n + 1;
                end if;
            end if;
        end loop;
        for v_nom in select x.variedad from public.agm_analisis_variedades_excluidas x
                      where not (lower(btrim(x.variedad)) = any (v_lista)) loop
            perform public._agm_an_aplicar(v_obj, v_nom, 'false'::jsonb);
            insert into public.agm_analisis_config_cambios (objeto, clave, antes, despues, cambiado_por)
            values (v_obj, v_nom, 'true'::jsonb, 'false'::jsonb, (select auth.uid()));
            v_n := v_n + 1;
        end loop;
    end if;

    return jsonb_build_object('cambios', v_n, 'config', public.fn_agm_analisis_config('{}'::jsonb));
end $$;
revoke execute on function public.fn_agm_analisis_config_guardar(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_config_guardar(jsonb) to authenticated;

/**
 * AGL publica su configuración (Conexión AGL · publicar). Cada clave que viene REEMPLAZA esa parte completa:
 *   p = {tipos?, elementos?, ddt_plan?: [{variedad, ddt (1..200)}], rangos?, variedades_excluidas?: [nombre],
 *        leido_at?: el `leido_at` de la lectura de AGL (fn_agm_analisis_config) hecha justo antes de publicar}
 * AGL manda: solo se vuelven a aplicar los cambios de campo con cambiado_en > leido_at (hechos entre la lectura y la
 * publicación; el resto AGL ya los vio y decidió). Sin leido_at no se repone nada. El plan «*» nunca queda vacío.
 * -> {tipos, elementos, ddt_plan, rangos, variedades_excluidas (cuántos), cambios_campo_respetados, omitidos:[{parte, dato, error}]}
 */
create or replace function public.fn_agm_analisis_publicar_config(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    x      jsonb;
    c      record;
    v_inv  jsonb := '[]'::jsonb;
    v_nt   integer := 0;
    v_ne   integer := 0;
    v_nd   integer := 0;
    v_nr   integer := 0;
    v_nx   integer := 0;
    v_nc   integer := 0;
    v_cod  text;
    v_col  text;
    v_mi   numeric;
    v_ma   numeric;
    v_lei  timestamptz := nullif(coalesce(p, '{}'::jsonb) ->> 'leido_at', '')::timestamptz;
begin
    perform public._agm_exigir_agl('publicar');
    p := coalesce(p, '{}'::jsonb);

    if jsonb_typeof(p -> 'tipos') = 'array' then
        for x in select e from jsonb_array_elements(p -> 'tipos') e loop
            v_cod := coalesce(nullif(btrim(upper(x ->> 'codigo')), ''), public._agm_an_codigo(x ->> 'nombre'));
            if v_cod is null or nullif(btrim(coalesce(x ->> 'nombre', '')), '') is null then
                v_inv := v_inv || jsonb_build_object('parte', 'tipos', 'dato', x, 'error', 'Falta código o nombre.');
                continue;
            end if;
            insert into public.agm_analisis_tipos (codigo, nombre, activo, orden, actualizado_en)
            values (v_cod, btrim(x ->> 'nombre'), coalesce((x ->> 'activo')::boolean, true),
                    coalesce(nullif(x ->> 'orden', '')::integer, 0), now())
            on conflict (codigo) do update set nombre = excluded.nombre, activo = excluded.activo, orden = excluded.orden,
                                              actualizado_en = now();
            v_nt := v_nt + 1;
        end loop;
        update public.agm_analisis_tipos set activo = false, actualizado_en = now()
         where activo and codigo not in (select coalesce(nullif(btrim(upper(e ->> 'codigo')), ''), public._agm_an_codigo(e ->> 'nombre'))
                                           from jsonb_array_elements(p -> 'tipos') e
                                          where coalesce(nullif(btrim(upper(e ->> 'codigo')), ''), public._agm_an_codigo(e ->> 'nombre')) is not null);
    end if;

    if jsonb_typeof(p -> 'elementos') = 'array' then
        for x in select e from jsonb_array_elements(p -> 'elementos') e loop
            v_cod := nullif(btrim(upper(x ->> 'codigo')), '');
            v_col := case v_cod when 'CA' then 'ca' when 'K' then 'k' when 'NA' then 'na' when 'NO3' then 'no3'
                                when 'PH' then 'ph' when 'CE' then 'ce' when 'P' then 'p' end;
            if v_col is null then
                v_inv := v_inv || jsonb_build_object('parte', 'elementos', 'dato', x, 'error', 'Elemento desconocido (solo Ca, K, Na, NO3, pH, CE, P).');
                continue;
            end if;
            insert into public.agm_analisis_elementos (codigo, nombre, unidad, orden, columna)
            values (v_cod, coalesce(nullif(btrim(x ->> 'nombre'), ''), v_cod), nullif(btrim(x ->> 'unidad'), ''),
                    coalesce(nullif(x ->> 'orden', '')::integer, 0), v_col)
            on conflict (codigo) do update set nombre = excluded.nombre, unidad = excluded.unidad, orden = excluded.orden;
            v_ne := v_ne + 1;
        end loop;
    end if;

    if jsonb_typeof(p -> 'ddt_plan') = 'array' then
        delete from public.agm_analisis_ddt_plan where variedad is not null;
        for x in select e from jsonb_array_elements(p -> 'ddt_plan') e loop
            if not (coalesce(x ->> 'ddt', '') ~ '^[0-9]+$') or (x ->> 'ddt')::integer < 1 or (x ->> 'ddt')::integer > 200 then
                v_inv := v_inv || jsonb_build_object('parte', 'ddt_plan', 'dato', x, 'error', 'DDT inválido (1 a 200).');
                continue;
            end if;
            insert into public.agm_analisis_ddt_plan (variedad, ddt)
            values (coalesce(nullif(btrim(x ->> 'variedad'), ''), '*'), (x ->> 'ddt')::integer)
            on conflict do nothing;
            v_nd := v_nd + 1;
        end loop;
        insert into public.agm_analisis_ddt_plan (variedad, ddt)   -- 173: «*» nunca vacío
        select '*', (e #>> '{}')::integer from jsonb_array_elements(public._agm_an_plan_estandar()) e
         where not exists (select 1 from public.agm_analisis_ddt_plan where variedad = '*')
        on conflict do nothing;
    end if;

    if jsonb_typeof(p -> 'rangos') = 'array' then
        delete from public.agm_analisis_rangos where id is not null;
        for x in select e from jsonb_array_elements(p -> 'rangos') e loop
            v_mi := public._agm_num(x, 'minimo');
            v_ma := public._agm_num(x, 'maximo');
            if not exists (select 1 from public.agm_analisis_tipos where codigo = upper(btrim(coalesce(x ->> 'tipo', ''))))
               or not exists (select 1 from public.agm_analisis_elementos where codigo = upper(btrim(coalesce(x ->> 'elemento', ''))))
               or nullif(x ->> 'ddt_desde', '') is null or nullif(x ->> 'ddt_hasta', '') is null
               or (x ->> 'ddt_hasta')::integer < (x ->> 'ddt_desde')::integer
               or (v_mi is null and v_ma is null) or (v_mi is not null and v_ma is not null and v_ma < v_mi) then
                v_inv := v_inv || jsonb_build_object('parte', 'rangos', 'dato', x, 'error', 'Tramo inválido.');
                continue;
            end if;
            insert into public.agm_analisis_rangos (tipo, elemento, ddt_desde, ddt_hasta, minimo, maximo)
            values (upper(btrim(x ->> 'tipo')), upper(btrim(x ->> 'elemento')), (x ->> 'ddt_desde')::integer,
                    (x ->> 'ddt_hasta')::integer, v_mi, v_ma);
            v_nr := v_nr + 1;
        end loop;
    end if;

    -- 173 · variedades excluidas (AGL manda la lista completa; sus nombres son los del catálogo de AGL)
    if jsonb_typeof(p -> 'variedades_excluidas') = 'array' then
        delete from public.agm_analisis_variedades_excluidas where variedad is not null;
        insert into public.agm_analisis_variedades_excluidas (variedad)
        select distinct on (lower(btrim(e #>> '{}'))) btrim(e #>> '{}')
          from jsonb_array_elements(p -> 'variedades_excluidas') e
         where nullif(btrim(coalesce(e #>> '{}', '')), '') is not null
         order by lower(btrim(e #>> '{}')), btrim(e #>> '{}')
        on conflict do nothing;
        get diagnostics v_nx = row_count;
    end if;

    -- lo cambiado en campo DESPUÉS de la lectura de AGL se vuelve a aplicar (el último de cada parte). Lo anterior a
    -- leido_at ya lo vio AGL: lo que AGL quitó no vuelve.
    if v_lei is not null then
        for c in select distinct on (x.objeto, lower(x.clave)) x.objeto, x.clave, x.despues
                   from public.agm_analisis_config_cambios x
                  where x.cambiado_en > v_lei
                  order by x.objeto, lower(x.clave), x.cambiado_en desc loop
            begin
                if c.objeto = 'rangos' and not exists (select 1 from public.agm_analisis_tipos where codigo = split_part(c.clave, '|', 1)) then
                    continue;
                end if;
                perform public._agm_an_aplicar(c.objeto, c.clave, c.despues);
                v_nc := v_nc + 1;
            exception when others then
                v_inv := v_inv || jsonb_build_object('parte', 'cambio_campo', 'dato', c.clave, 'error', sqlerrm);
            end;
        end loop;
    end if;

    return jsonb_build_object('tipos', v_nt, 'elementos', v_ne, 'ddt_plan', v_nd, 'rangos', v_nr, 'variedades_excluidas', v_nx,
                              'cambios_campo_respetados', v_nc, 'omitidos', v_inv);
end $$;
revoke execute on function public.fn_agm_analisis_publicar_config(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_publicar_config(jsonb) to authenticated;

-- ---------------------------------------------------------------- 5 · AGL publica lotes (variedad, orden) y responsable (125, redefinida)
/**
 * Solo el usuario técnico de AGL (Conexión AGL · publicar). p = {turnos: [{turno_ciclo_id (= turnos_ciclo.agl_id),
 * responsable?, lotes: [{lote, nombre?, area_mz?, variedad?, orden?}]}]}. REEMPLAZA los lotes de cada turno (idempotente).
 * 173: si viene la clave `responsable`, se guarda en turnos_ciclo.responsable (vacío = null). Un turno que no existe se informa.
 * -> {turnos, lotes, responsables, sin_turno: [agl_id…], invalidos: [{turno_ciclo_id, error}]}
 */
create or replace function public.fn_agm_publicar_turno_lotes(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    t     jsonb;
    v_agl text;
    v_tc  uuid;
    v_nt  integer := 0;
    v_nl  integer := 0;
    v_nr  integer := 0;
    v_n   integer;
    v_sin jsonb := '[]'::jsonb;
    v_inv jsonb := '[]'::jsonb;
begin
    perform public._agm_exigir_agl('publicar');
    if p is null or jsonb_typeof(p -> 'turnos') is distinct from 'array' then
        raise exception 'Se esperaba {turnos: [{turno_ciclo_id, lotes: [...]}]}.' using errcode = '22023';
    end if;
    for t in select x from jsonb_array_elements(p -> 'turnos') x loop
        v_agl := nullif(btrim(t ->> 'turno_ciclo_id'), '');
        begin
            v_tc := null;
            select id into v_tc from public.turnos_ciclo where agl_id = v_agl;
            if v_agl is null or v_tc is null then
                v_sin := v_sin || to_jsonb(v_agl);
                continue;
            end if;
            v_n := public._agm_poner_lotes(v_tc, coalesce(t -> 'lotes', '[]'::jsonb), true);
            v_nt := v_nt + 1;
            v_nl := v_nl + v_n;
            if t ? 'responsable' then   -- 173
                update public.turnos_ciclo set responsable = nullif(btrim(t ->> 'responsable'), '')
                 where id = v_tc and responsable is distinct from nullif(btrim(t ->> 'responsable'), '');
                if found then v_nr := v_nr + 1; end if;
            end if;
        exception when others then
            v_inv := v_inv || jsonb_build_object('turno_ciclo_id', v_agl, 'error', sqlerrm);
        end;
    end loop;
    return jsonb_build_object('turnos', v_nt, 'lotes', v_nl, 'responsables', v_nr, 'sin_turno', v_sin, 'invalidos', v_inv);
end $$;
revoke execute on function public.fn_agm_publicar_turno_lotes(jsonb) from public, anon;
grant  execute on function public.fn_agm_publicar_turno_lotes(jsonb) to authenticated;

-- ---------------------------------------------------------------- 6 · turnos para los selectores (171, redefinida)
/**
 * Turnos activos de la temporada activa (si no hay temporada activa, todos los activos) que la persona ve en Análisis,
 * SIN los de primera variedad excluida (173).
 * -> {temporada, turnos: [{id, turno, temporada, ciclo, fecha_siembra, area_mz, zona_id, zona, responsable, variedad (primera),
 *     variedades:[…], lotes:[{lote,nombre,variedad,area_mz}], puede_registrar}]}
 */
create or replace function public.fn_agm_analisis_turnos()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_z_reg uuid[];
    v_z_vis uuid[];
    v_temp  text;
    v_excl  uuid[];
begin
    perform public._agm_an_exigir_sesion();
    v_z_reg := public._agm_an_zonas('registrar');
    v_z_vis := public._agm_an_union(public._agm_an_union(public._agm_an_zonas('ver'), v_z_reg), public._agm_an_zonas('ver_resultados'));
    v_excl := public._agm_an_turnos_excluidos();
    select nombre into v_temp from public.temporadas where activa order by fecha_inicio desc nulls last limit 1;
    return jsonb_build_object('temporada', v_temp, 'turnos', coalesce((
        select jsonb_agg(jsonb_build_object(
                   'id', tc.id, 'turno', tu.codigo, 'temporada', tc.temporada, 'ciclo', tc.ciclo,
                   'fecha_siembra', tc.fecha_siembra, 'area_mz', tc.area_mz, 'zona_id', z.id, 'zona', z.nombre,
                   'responsable', tc.responsable,
                   'variedad', l.variedades -> 0, 'variedades', coalesce(l.variedades, '[]'::jsonb),
                   'lotes', coalesce(l.lotes, '[]'::jsonb),
                   'puede_registrar', v_z_reg is null or z.id = any (v_z_reg))
               order by z.nombre, tu.codigo)
          from public.turnos_ciclo tc
          join public.turnos tu on tu.id = tc.turno_id
          left join public.estaciones_riego e on e.id = tc.estacion_id
          left join public.zonas z on z.id = coalesce(e.zona_id, tc.zona_id)
          left join lateral (
              select jsonb_agg(jsonb_build_object('lote', tl.lote, 'nombre', tl.nombre, 'variedad', tl.variedad, 'area_mz', tl.area_mz)
                               order by tl.orden nulls last, tl.lote) as lotes,
                     (select jsonb_agg(v.variedad order by v.o, v.variedad) from (
                          select tl2.variedad, min(coalesce(tl2.orden, 2147483647)) as o
                            from public.turno_lotes tl2 where tl2.turno_ciclo_id = tc.id and tl2.variedad is not null
                           group by tl2.variedad) v) as variedades
                from public.turno_lotes tl where tl.turno_ciclo_id = tc.id) l on true
         where tc.activo
           and (v_temp is null or tc.temporada = v_temp)
           and (v_z_vis is null or z.id = any (v_z_vis))
           and not (tc.id = any (v_excl))), '[]'::jsonb));
end $$;
revoke execute on function public.fn_agm_analisis_turnos() from public, anon;
grant  execute on function public.fn_agm_analisis_turnos() to authenticated;

-- ---------------------------------------------------------------- 7 · listar (171, redefinida)
/**
 * Lista paginada de muestras visibles: zonas con «Ver resultados» o «Registrar» (o «Configurar»), o administrador.
 * p = {temporada? (173: sin ella = la ACTIVA), todas_las_temporadas? (bool), zonas?, turnos?, tipos?, ddts?, variedades?,
 *      desde?, hasta?, solo_activos?, limite? (1..1000, 100), pagina?, orden? 'desc' | 'asc'}
 * 173: sin los turnos de primera variedad excluida; cada fila trae `responsable` (del turno).
 */
create or replace function public.fn_agm_analisis_listar(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_p      jsonb := coalesce(p, '{}'::jsonb);
    v_lim    integer := least(greatest(coalesce(nullif(v_p ->> 'limite', '')::integer, 100), 1), 1000);
    v_pag    integer := greatest(coalesce(nullif(v_p ->> 'pagina', '')::integer, 0), 0);
    v_asc    boolean := lower(coalesce(v_p ->> 'orden', 'desc')) = 'asc';
    v_temp   text := nullif(btrim(v_p ->> 'temporada'), '');
    v_todas  boolean := coalesce((v_p ->> 'todas_las_temporadas')::boolean, false);
    v_desde  date := nullif(v_p ->> 'desde', '')::date;
    v_hasta  date := nullif(v_p ->> 'hasta', '')::date;
    v_act    boolean := coalesce((v_p ->> 'solo_activos')::boolean, false);
    v_zonas  uuid[];
    v_turnos uuid[];
    v_tipos  text[];
    v_ddts   integer[];
    v_vars   text[];
    v_z_vis  uuid[];
    v_z_reg  uuid[];
    v_z_conf uuid[];
    v_excl   uuid[];
    v_admin  boolean;
    v_yo     uuid := (select auth.uid());
    v_total  integer;
    v_filas  jsonb;
begin
    perform public._agm_an_exigir_sesion();
    v_admin  := public.fn_es_admin();
    v_z_reg  := public._agm_an_zonas('registrar');
    v_z_conf := public._agm_an_zonas('configurar');
    v_z_vis  := public._agm_an_union(public._agm_an_union(public._agm_an_zonas('ver_resultados'), v_z_reg), v_z_conf);
    if v_z_vis is not null and cardinality(v_z_vis) = 0 then
        return jsonb_build_object('total', 0, 'limite', v_lim, 'pagina', v_pag, 'filas', '[]'::jsonb);
    end if;
    if v_temp is null and not v_todas then   -- 173: siempre la temporada activa
        select nombre into v_temp from public.temporadas where activa order by fecha_inicio desc nulls last limit 1;
    end if;
    v_excl := public._agm_an_turnos_excluidos();
    select array_agg(x::uuid) into v_zonas from jsonb_array_elements_text(case when jsonb_typeof(v_p -> 'zonas') = 'array' then v_p -> 'zonas' else '[]' end) x where x <> '';
    select array_agg(x::uuid) into v_turnos from jsonb_array_elements_text(case when jsonb_typeof(v_p -> 'turnos') = 'array' then v_p -> 'turnos' else '[]' end) x where x <> '';
    select array_agg(upper(x)) into v_tipos from jsonb_array_elements_text(case when jsonb_typeof(v_p -> 'tipos') = 'array' then v_p -> 'tipos' else '[]' end) x where x <> '';
    select array_agg(x::integer) into v_ddts from jsonb_array_elements_text(case when jsonb_typeof(v_p -> 'ddts') = 'array' then v_p -> 'ddts' else '[]' end) x where x ~ '^-?[0-9]+$';
    select array_agg(lower(btrim(x))) into v_vars from jsonb_array_elements_text(case when jsonb_typeof(v_p -> 'variedades') = 'array' then v_p -> 'variedades' else '[]' end) x where btrim(x) <> '';

    with base as (
        select a.id, a.fecha, a.ddt, tu.codigo as turno, coalesce(e.zona_id, tc.zona_id) as zona_id
          from public.agm_analisis a
          join public.turnos_ciclo tc on tc.id = a.turno_ciclo_id
          join public.turnos tu on tu.id = tc.turno_id
          left join public.estaciones_riego e on e.id = tc.estacion_id
         where a.eliminado_en is null
           and not (a.turno_ciclo_id = any (v_excl))
           and (v_z_vis is null or coalesce(e.zona_id, tc.zona_id) = any (v_z_vis))
           and (v_zonas is null or coalesce(e.zona_id, tc.zona_id) = any (v_zonas))
           and (v_turnos is null or a.turno_ciclo_id = any (v_turnos))
           and (v_tipos is null or a.tipo = any (v_tipos))
           and (v_ddts is null or a.ddt = any (v_ddts))
           and (v_temp is null or tc.temporada = v_temp)
           and (not v_act or tc.activo)
           and (v_desde is null or a.fecha >= v_desde)
           and (v_hasta is null or a.fecha <= v_hasta)
           and (v_vars is null or exists (select 1 from public.turno_lotes tl
                                           where tl.turno_ciclo_id = a.turno_ciclo_id and lower(btrim(tl.variedad)) = any (v_vars)))
    ), pg as (
        select b.id from base b
         order by case when v_asc then b.fecha end asc, case when not v_asc then b.fecha end desc, b.turno, b.id
         limit v_lim offset v_pag * v_lim
    )
    select (select count(*) from base),
           coalesce(jsonb_agg(jsonb_build_object(
               'id', a.id, 'tipo', a.tipo, 'tipo_nombre', ty.nombre, 'turno_ciclo_id', a.turno_ciclo_id, 'turno', tu.codigo,
               'temporada', tc.temporada, 'ciclo', tc.ciclo, 'fecha_siembra', tc.fecha_siembra, 'area_mz', tc.area_mz,
               'zona_id', z.id, 'zona', z.nombre, 'responsable', tc.responsable, 'fecha', a.fecha, 'ddt', a.ddt,
               'ca', a.ca, 'k', a.k, 'na', a.na, 'no3', a.no3, 'ph', a.ph, 'ce', a.ce, 'p', a.p,
               'observacion', a.observacion, 'origen', a.origen, 'creado_en', a.creado_en,
               'creado_por_nombre', coalesce(pf.nombre, a.usuario_appsheet), 'editado_en', a.editado_en, 'editado_por_nombre', pe.nombre,
               'variedad', l.variedades -> 0, 'variedades', coalesce(l.variedades, '[]'::jsonb), 'lotes', coalesce(l.lotes, '[]'::jsonb),
               'puede_editar', v_admin
                               or (a.creado_por = v_yo and (v_z_reg is null or z.id = any (v_z_reg)))
                               or v_z_conf is null or z.id = any (v_z_conf))
               order by case when v_asc then a.fecha end asc, case when not v_asc then a.fecha end desc, tu.codigo, a.id), '[]'::jsonb)
      into v_total, v_filas
      from pg
      join public.agm_analisis a on a.id = pg.id
      join public.agm_analisis_tipos ty on ty.codigo = a.tipo
      join public.turnos_ciclo tc on tc.id = a.turno_ciclo_id
      join public.turnos tu on tu.id = tc.turno_id
      left join public.estaciones_riego e on e.id = tc.estacion_id
      left join public.zonas z on z.id = coalesce(e.zona_id, tc.zona_id)
      left join public.perfiles pf on pf.id = a.creado_por
      left join public.perfiles pe on pe.id = a.editado_por
      left join lateral (
          select jsonb_agg(jsonb_build_object('lote', tl.lote, 'nombre', tl.nombre, 'variedad', tl.variedad)
                           order by tl.orden nulls last, tl.lote) as lotes,
                 (select jsonb_agg(v.variedad order by v.o, v.variedad) from (
                      select tl2.variedad, min(coalesce(tl2.orden, 2147483647)) as o
                        from public.turno_lotes tl2 where tl2.turno_ciclo_id = a.turno_ciclo_id and tl2.variedad is not null
                       group by tl2.variedad) v) as variedades
            from public.turno_lotes tl where tl.turno_ciclo_id = a.turno_ciclo_id) l on true;
    return jsonb_build_object('total', coalesce(v_total, 0), 'limite', v_lim, 'pagina', v_pag, 'temporada', v_temp, 'filas', v_filas);
end $$;
revoke execute on function public.fn_agm_analisis_listar(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_listar(jsonb) to authenticated;

-- ---------------------------------------------------------------- 8 · seguimiento (172, redefinida)
/**
 * Igual que la 172 (matriz turno × DDT plan de la primera variedad, un tipo) y además (173): sin los turnos de primera
 * variedad excluida; cada fila trae `responsable` (del turno).
 */
create or replace function public.fn_agm_analisis_seguimiento(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_hoy    date := (now() at time zone 'America/Tegucigalpa')::date;
    v_z_reg  uuid[];
    v_z_vis  uuid[];
    v_zonas  uuid[];
    v_excl   uuid[];
    v_temp   text;
    v_pedido text;
    v_tipo   text;
    v_nombre text;
    v_tipos  jsonb;
    v_filas  jsonb;
begin
    perform public._agm_an_exigir_sesion();
    p := coalesce(p, '{}'::jsonb);
    v_z_reg := public._agm_an_zonas('registrar');
    v_z_vis := public._agm_an_union(public._agm_an_zonas('ver'), v_z_reg);

    select coalesce(jsonb_agg(jsonb_build_object('codigo', ty.codigo, 'nombre', ty.nombre) order by ty.orden, ty.codigo), '[]'::jsonb)
      into v_tipos from public.agm_analisis_tipos ty where ty.activo;
    v_pedido := upper(nullif(btrim(p->>'tipo'), ''));
    select ty.codigo, ty.nombre into v_tipo, v_nombre
      from public.agm_analisis_tipos ty
     where ty.activo
     order by (upper(ty.codigo) = v_pedido) desc nulls last, ty.orden, ty.codigo
     limit 1;
    select nombre into v_temp from public.temporadas where activa order by fecha_inicio desc nulls last limit 1;

    if v_tipo is null or (v_z_vis is not null and cardinality(v_z_vis) = 0) then
        return jsonb_build_object('hoy', v_hoy, 'temporada', v_temp, 'tipo', v_tipo, 'tipo_nombre', v_nombre,
                                  'tipos', v_tipos, 'filas', '[]'::jsonb);
    end if;

    if jsonb_typeof(p->'zonas') = 'array' and jsonb_array_length(p->'zonas') > 0 then
        select array_agg(x::uuid) into v_zonas from jsonb_array_elements_text(p->'zonas') x where nullif(btrim(x), '') is not null;
    end if;
    v_excl := public._agm_an_turnos_excluidos();

    with t as (
        select tc.id, tc.agl_id, tu.codigo as turno, tc.ciclo, z.id as zona_id, z.nombre as zona, tc.fecha_siembra,
               tc.responsable, coalesce(l.lotes, '[]'::jsonb) as lotes, l.variedad
          from public.turnos_ciclo tc
          join public.turnos tu on tu.id = tc.turno_id
          left join public.estaciones_riego e on e.id = tc.estacion_id
          left join public.zonas z on z.id = coalesce(e.zona_id, tc.zona_id)
          left join lateral (
              select jsonb_agg(coalesce(nullif(btrim(tl.nombre), ''), tl.lote) order by tl.orden nulls last, tl.lote) as lotes,
                     (array_agg(tl.variedad order by tl.orden nulls last, tl.lote) filter (where tl.variedad is not null))[1] as variedad
                from public.turno_lotes tl where tl.turno_ciclo_id = tc.id) l on true
         where tc.activo
           and (v_temp is null or tc.temporada = v_temp)
           and (v_z_vis is null or z.id = any (v_z_vis))
           and (v_zonas is null or z.id = any (v_zonas))
           and not (tc.id = any (v_excl))
    ), pv as (   -- variedades con plan propio (sin distinguir mayúsculas)
        select lower(btrim(d.variedad)) as llave, min(d.variedad) as variedad
          from public.agm_analisis_ddt_plan d where d.variedad <> '*'
         group by lower(btrim(d.variedad))
    ), tp as (
        select t.*, coalesce(pv.variedad, '*') as plan_variedad
          from t left join pv on pv.llave = lower(btrim(t.variedad))
    ), c as (
        select tp.id, d.ddt, tp.fecha_siembra + d.ddt as fecha_plan, m.id as muestra_id, m.fecha as fecha_muestra, m.ddt as ddt_muestra,
               case when m.id is not null then jsonb_strip_nulls(jsonb_build_object(
                        'ca', m.ca, 'k', m.k, 'na', m.na, 'no3', m.no3, 'ph', m.ph, 'ce', m.ce, 'p', m.p)) end as valores,
               case when m.id is not null then 'hecho'
                    when tp.fecha_siembra is null then 'futuro'
                    when tp.fecha_siembra + d.ddt + 3 < v_hoy then 'pendiente'
                    when tp.fecha_siembra + d.ddt - 3 <= v_hoy then 'toca'
                    else 'futuro' end as estado
          from tp
          join public.agm_analisis_ddt_plan d on d.variedad = tp.plan_variedad
          left join lateral (
              select a.id, a.fecha, a.ddt, a.ca, a.k, a.na, a.no3, a.ph, a.ce, a.p
                from public.agm_analisis a
               where a.turno_ciclo_id = tp.id and a.tipo = v_tipo and a.eliminado_en is null
                 and a.ddt is not null and abs(a.ddt - d.ddt) <= 3
               order by abs(a.ddt - d.ddt), a.fecha
               limit 1) m on true
    ), cg as (
        select c.id, jsonb_agg(jsonb_build_object(
                   'ddt', c.ddt, 'fecha_plan', c.fecha_plan, 'estado', c.estado, 'muestra_id', c.muestra_id,
                   'fecha_muestra', c.fecha_muestra, 'ddt_muestra', c.ddt_muestra, 'valores', c.valores) order by c.ddt) as celdas
          from c group by c.id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
               'turno_ciclo_id', tp.id, 'agl_id', tp.agl_id, 'turno', tp.turno, 'ciclo', tp.ciclo,
               'zona_id', tp.zona_id, 'zona', tp.zona, 'fecha_siembra', tp.fecha_siembra, 'lotes', tp.lotes,
               'variedad', tp.variedad, 'responsable', tp.responsable, 'ddt_actual', v_hoy - tp.fecha_siembra,
               'puede_registrar', v_z_reg is null or tp.zona_id = any (v_z_reg),
               'celdas', coalesce(cg.celdas, '[]'::jsonb))
               order by tp.ciclo nulls last, tp.zona nulls last, tp.fecha_siembra nulls last, tp.turno), '[]'::jsonb)
      into v_filas
      from tp left join cg on cg.id = tp.id;

    return jsonb_build_object('hoy', v_hoy, 'temporada', v_temp, 'tipo', v_tipo, 'tipo_nombre', v_nombre,
                              'tipos', v_tipos, 'filas', v_filas);
end $$;
revoke execute on function public.fn_agm_analisis_seguimiento(jsonb) from public, anon;
grant  execute on function public.fn_agm_analisis_seguimiento(jsonb) to authenticated;
comment on function public.fn_agm_analisis_seguimiento(jsonb) is
    '172/173 · Seguimiento en matriz: turnos activos de la temporada activa (sin variedad excluida) × DDT plan de su primera variedad, para un tipo.';

notify pgrst, 'reload schema';
