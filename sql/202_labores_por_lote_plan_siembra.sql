-- =====================================================================
-- 202 · LABORES CULTURALES · POR LOTE desde el PLAN DE SIEMBRA (/RS01) y el TRASPLANTE REAL (/TP01), NO desde los turnos de riego
--
--   Pedido del usuario (2026-12-07): «las labores van por el lote; la información se toma del Plan de Siembra y, cuando un lote
--   está Terminado en Trasplante, de ese módulo (es el real del plan)». El turno es del riego: aquí ya no cuenta.
--
--   1. lab_lotes: lo publica AGL (fn_lab_publicar_lotes). Una fila por temporada + ciclo + lote (UT) + variedad:
--      área (real si el lote está Terminado en Trasplante, si no la del plan), fecha de siembra (real si Terminado, si no la
--      del plan), de dónde salió (origen plan|trasplante), lote padre (sublotes = UT con «Lote Padre»), zona.
--   2. lab_registros se identifica por temporada + ciclo + lote (+ variedad de la parte). turno_ciclo_id queda NULO (ya no se usa).
--   3. fn_lab_estado, fn_lab_guardar, fn_lab_corregir, fn_lab_anular, fn_lab_eliminar_completo, _lab_doc y fn_lab_purgar pasan a
--      lab_lotes / la zona del registro. Permisos por zona, motivos y silenciosa: igual que la 200 y la 201.
--
-- Requiere la 199, 200 y 201. Idempotente. Todo UPDATE/DELETE con WHERE.
-- RE-CORRIDAS: si se vuelve a correr la 199, 200 o 201 → CORRER LA 202 OTRA VEZ.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

do $$
begin
    if to_regprocedure('public.fn_lab_estado()') is null or to_regprocedure('public.fn_lab_corregir(jsonb)') is null
       or not exists (select 1 from pg_proc where proname = 'fn_lab_estado' and prosrc ~ '20[12]:estado') then
        raise exception '202: falta correr antes la 199, la 200 y la 201.';
    end if;
end $$;

-- ---------------------------------------------------------------- 1 · tablas
create table if not exists public.lab_lotes (
    temporada      text not null,
    ciclo          text not null,
    lote           text not null,                          -- UT (lote o sublote)
    variedad       text not null default '',
    nombre         text,                                   -- nomenclatura de la UT («Gasolina-2»)
    lote_padre     text,                                   -- UT del lote principal si esta es un sublote
    padre_nombre   text,
    zona           text,
    zona_id        uuid references public.zonas(id),
    finca          text,
    area_mz        numeric(12,4) not null default 0 check (area_mz >= 0),
    fecha_siembra  date,
    origen         text not null default 'plan' check (origen in ('plan', 'trasplante')),
    terminado      boolean not null default false,
    publicado_at   timestamptz not null default now(),
    primary key (temporada, ciclo, lote, variedad)
);
create index if not exists idx_lab_lotes_zona on public.lab_lotes (zona_id);
alter table public.lab_lotes enable row level security;
revoke all on public.lab_lotes from anon, authenticated;

alter table public.lab_registros add column if not exists temporada text;
alter table public.lab_registros add column if not exists ciclo     text;
alter table public.lab_registros add column if not exists variedad  text;
alter table public.lab_registros add column if not exists zona_id   uuid references public.zonas(id);
alter table public.lab_registros alter column turno_ciclo_id drop not null;

-- Lo que ya hubiera (de la versión por turnos) se completa desde su turno
update public.lab_registros r
   set temporada = tc.temporada, ciclo = tc.ciclo,
       zona_id = coalesce(e.zona_id, tc.zona_id),
       variedad = (select tl.variedad from public.turno_lotes tl where tl.turno_ciclo_id = tc.id and tl.lote = r.lote)
  from public.turnos_ciclo tc left join public.estaciones_riego e on e.id = tc.estacion_id
 where tc.id = r.turno_ciclo_id and r.temporada is null;
create index if not exists idx_lab_reg_lote_ciclo on public.lab_registros (temporada, ciclo, lote, labor_id, fecha);

-- ---------------------------------------------------------------- 2 · AGL publica los lotes
/**
 * p = {temporada, lotes: [{lote, ciclo, variedad?, nombre?, lote_padre?, padre_nombre?, zona?, finca?, area_mz, fecha_siembra?,
 *                          origen? ('plan'|'trasplante'), terminado?}]}
 * Reemplaza TODO lo de esa temporada. -> {publicados, sin_zona:[lote], omitidos:[{dato, error}]}
 */
create or replace function public.fn_lab_publicar_lotes(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_temp text;
    x      jsonb;
    v_lote text;
    v_ciclo text;
    v_zn   text;
    v_zid  uuid;
    v_area numeric;
    v_fec  date;
    v_org  text;
    v_n    integer := 0;
    v_inv  jsonb := '[]'::jsonb;
    v_sz   text[] := '{}';
begin
    perform public._agm_exigir_agl('publicar');
    p := coalesce(p, '{}'::jsonb);
    v_temp := nullif(btrim(coalesce(p ->> 'temporada', '')), '');
    if v_temp is null or jsonb_typeof(p -> 'lotes') is distinct from 'array' then
        raise exception 'Se esperaba {temporada, lotes: [...]}.' using errcode = '22023';
    end if;
    delete from public.lab_lotes where temporada = v_temp;
    for x in select e from jsonb_array_elements(p -> 'lotes') e loop
        begin
            v_lote := nullif(btrim(coalesce(x ->> 'lote', '')), '');
            v_ciclo := nullif(btrim(coalesce(x ->> 'ciclo', '')), '');
            if v_lote is null or v_ciclo is null then
                v_inv := v_inv || jsonb_build_object('dato', x, 'error', 'Falta el lote o el ciclo.');
                continue;
            end if;
            v_area := coalesce(public._agm_num(x, 'area_mz'), 0);
            if v_area < 0 or v_area >= 100000000 then
                v_inv := v_inv || jsonb_build_object('dato', v_lote, 'error', 'Área inválida.');
                continue;
            end if;
            v_fec := nullif(btrim(coalesce(x ->> 'fecha_siembra', '')), '')::date;
            v_org := case when x ->> 'origen' = 'trasplante' then 'trasplante' else 'plan' end;
            v_zn := nullif(btrim(coalesce(x ->> 'zona', '')), '');
            select z.id into v_zid from public.zonas z
             where v_zn is not null and (public._lab_k(z.nombre) = public._lab_k(v_zn) or public._lab_k(z.nombre) = public._lab_k('zona' || v_zn))
             order by z.nombre limit 1;
            if v_zid is null and not (v_lote = any (v_sz)) then v_sz := v_sz || v_lote; end if;
            insert into public.lab_lotes (temporada, ciclo, lote, variedad, nombre, lote_padre, padre_nombre, zona, zona_id, finca,
                                          area_mz, fecha_siembra, origen, terminado)
            values (v_temp, v_ciclo, v_lote, coalesce(nullif(btrim(coalesce(x ->> 'variedad', '')), ''), ''),
                    nullif(btrim(coalesce(x ->> 'nombre', '')), ''), nullif(btrim(coalesce(x ->> 'lote_padre', '')), ''),
                    nullif(btrim(coalesce(x ->> 'padre_nombre', '')), ''), v_zn, v_zid, nullif(btrim(coalesce(x ->> 'finca', '')), ''),
                    v_area, v_fec, v_org, coalesce((x ->> 'terminado')::boolean, false))
            on conflict (temporada, ciclo, lote, variedad) do update
               set area_mz = public.lab_lotes.area_mz + excluded.area_mz,
                   fecha_siembra = least(public.lab_lotes.fecha_siembra, excluded.fecha_siembra);
            v_n := v_n + 1;
        exception when others then
            v_inv := v_inv || jsonb_build_object('dato', v_lote, 'error', sqlerrm);
        end;
    end loop;
    return jsonb_build_object('publicados', v_n, 'sin_zona', to_jsonb(v_sz), 'omitidos', v_inv);
end $$;
revoke execute on function public.fn_lab_publicar_lotes(jsonb) from public, anon;
grant  execute on function public.fn_lab_publicar_lotes(jsonb) to authenticated;

-- ---------------------------------------------------------------- 3 · estado para la pantalla
/**
 * -> {hoy, temporada, temporada_inicio, temporada_fin, permisos, catalogo,
 *     lotes: [{lote, nombre, lote_padre, padre_nombre, variedad, zona, zona_id, area_mz, fecha_siembra, origen, terminado, ciclo, puede_registrar}],
 *     registros: [{id, ciclo, lote, variedad, labor_id, fecha, personas, area_mz, fuera_plan, nota, ..., puede_*}]}
 */
create or replace function public.fn_lab_estado()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
-- 202:estado
declare
    v_hoy   date := (now() at time zone 'America/Tegucigalpa')::date;
    v_uid   uuid := (select auth.uid());
    v_adm   boolean;
    v_z_reg uuid[];
    v_z_vis uuid[];
    v_z_anu uuid[];
    v_z_cor uuid[];
    v_z_eli uuid[];
    v_temp  text;
    v_ini   date;
    v_fin   date;
begin
    perform public._lab_exigir_sesion();
    v_adm   := public.fn_es_admin();
    v_z_reg := public._lab_zonas('registrar');
    v_z_vis := public._agm_an_union(public._lab_zonas('ver'), v_z_reg);
    if v_z_vis is not null and cardinality(v_z_vis) = 0 then
        raise exception 'No tienes acceso a Labores Culturales.' using errcode = '42501';
    end if;
    v_z_anu := public._lab_zonas('anular');
    v_z_cor := public._lab_zonas('corregir');
    v_z_eli := public._lab_zonas('eliminar_completo');
    select nombre, fecha_inicio, fecha_fin into v_temp, v_ini, v_fin from public.temporadas where activa order by fecha_inicio desc nulls last limit 1;
    return jsonb_build_object(
        'hoy', v_hoy, 'temporada', v_temp, 'temporada_inicio', v_ini, 'temporada_fin', v_fin,
        'permisos', jsonb_build_object(
            'anular',            v_z_anu is null or cardinality(v_z_anu) > 0,
            'corregir',          v_z_cor is null or cardinality(v_z_cor) > 0,
            'eliminar_completo', v_z_eli is null or cardinality(v_z_eli) > 0,
            'es_admin',          v_adm),
        'catalogo', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'ddt', c.ddt,
                                   'jornal_mz', c.jornal_mz, 'ciclos', to_jsonb(c.ciclos), 'variedades', to_jsonb(c.variedades),
                                   'zonas', to_jsonb(c.zonas), 'nota', c.nota) order by c.ddt, c.nombre)
                                from public.lab_catalogo c where c.activo), '[]'::jsonb),
        'lotes', coalesce((select jsonb_agg(jsonb_build_object(
                                   'lote', l.lote, 'nombre', l.nombre, 'lote_padre', l.lote_padre, 'padre_nombre', l.padre_nombre,
                                   'variedad', nullif(l.variedad, ''), 'zona', l.zona, 'zona_id', l.zona_id, 'area_mz', l.area_mz,
                                   'fecha_siembra', l.fecha_siembra, 'origen', l.origen, 'terminado', l.terminado, 'ciclo', l.ciclo,
                                   'puede_registrar', v_z_reg is null or l.zona_id = any (v_z_reg))
                                   order by l.ciclo, coalesce(l.lote_padre, l.lote), l.lote, l.variedad)
                             from public.lab_lotes l
                            where l.temporada = v_temp and (v_z_vis is null or l.zona_id = any (v_z_vis))), '[]'::jsonb),
        'registros', coalesce((select jsonb_agg(jsonb_build_object(
                                   'id', r.id, 'ciclo', r.ciclo, 'lote', r.lote, 'variedad', r.variedad, 'labor_id', r.labor_id,
                                   'fecha', r.fecha, 'personas', r.personas, 'area_mz', r.area_mz, 'fuera_plan', r.fuera_plan,
                                   'nota', r.nota, 'creado_por_nombre', pf.nombre, 'creado_en', r.creado_en,
                                   'corrige_id', r.corrige_id,
                                   'corregido', r.corrige_id is not null and not r.silenciosa,
                                   'motivo_correccion', case when r.corrige_id is not null and not r.silenciosa
                                                             then o.eliminado_motivo end,
                                   'puede_anular', coalesce(v_z_anu is null or r.zona_id = any (v_z_anu)
                                                            or (r.creado_por is not null and r.creado_por = v_uid
                                                                and (r.creado_en at time zone 'America/Tegucigalpa')::date = v_hoy
                                                                and (v_z_reg is null or r.zona_id = any (v_z_reg))), false),
                                   'puede_corregir', coalesce(v_z_cor is null or r.zona_id = any (v_z_cor)
                                                              or (r.creado_por is not null and r.creado_por = v_uid
                                                                  and (r.creado_en at time zone 'America/Tegucigalpa')::date = v_hoy
                                                                  and (v_z_reg is null or r.zona_id = any (v_z_reg))), false),
                                   'puede_eliminar', coalesce(v_z_eli is null or r.zona_id = any (v_z_eli), false))
                                   order by r.fecha desc, r.creado_en desc)
                                from public.lab_registros r
                                left join public.perfiles pf on pf.id = r.creado_por
                                left join public.lab_registros o on o.id = r.corrige_id
                               where r.temporada = v_temp and r.eliminado_at is null
                                 and (v_z_vis is null or r.zona_id = any (v_z_vis))), '[]'::jsonb));
end $$;
revoke execute on function public.fn_lab_estado() from public, anon;
grant  execute on function public.fn_lab_estado() to authenticated;

-- ---------------------------------------------------------------- 4 · guardar
/**
 * p = {id (uuid de la pantalla), ciclo, lote (UT), variedad? (la parte del lote), labor_id, fecha, personas, area_mz, nota?}
 * «Registrar» en la zona del lote. Idempotente por id. fuera_plan lo calcula la base.
 */
create or replace function public.fn_lab_guardar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_id    uuid := nullif(p ->> 'id', '')::uuid;
    v_fecha date := nullif(p ->> 'fecha', '')::date;
    v_lote  text := nullif(btrim(coalesce(p ->> 'lote', '')), '');
    v_ciclo text := nullif(btrim(coalesce(p ->> 'ciclo', '')), '');
    v_vp    text := btrim(coalesce(p ->> 'variedad', ''));
    v_labor text := nullif(btrim(coalesce(p ->> 'labor_id', '')), '');
    v_hoy   date := (now() at time zone 'America/Tegucigalpa')::date;
    v_temp  text;
    v_l     public.lab_lotes%rowtype;
    v_prev  public.lab_registros%rowtype;
    v_fila  public.lab_registros%rowtype;
    v_pers  numeric;
    v_area  numeric;
begin
    perform public._lab_exigir_sesion();
    if v_id is null or v_fecha is null or v_lote is null or v_ciclo is null or v_labor is null then
        raise exception 'Faltan el identificador, el lote, el ciclo, la labor o la fecha.' using errcode = '22023';
    end if;
    select * into v_prev from public.lab_registros where id = v_id;
    if found then
        if v_prev.eliminado_at is not null then
            raise exception 'Este registro fue anulado y no se vuelve a guardar.' using errcode = '22023';
        end if;
        return jsonb_build_object('ya_existia', true, 'registro', jsonb_build_object(
            'id', v_prev.id, 'ciclo', v_prev.ciclo, 'lote', v_prev.lote, 'variedad', v_prev.variedad, 'labor_id', v_prev.labor_id,
            'fecha', v_prev.fecha, 'personas', v_prev.personas, 'area_mz', v_prev.area_mz, 'fuera_plan', v_prev.fuera_plan,
            'nota', v_prev.nota, 'creado_en', v_prev.creado_en));
    end if;
    select nombre into v_temp from public.temporadas where activa order by fecha_inicio desc nulls last limit 1;
    select * into v_l from public.lab_lotes l
     where l.temporada = v_temp and l.ciclo = v_ciclo and l.lote = v_lote
     order by (l.variedad = v_vp) desc, l.variedad limit 1;
    if not found then
        raise exception 'El lote % (%) no está en el Plan de Siembra publicado por AGL.', v_lote, v_ciclo using errcode = '22023';
    end if;
    if not public._lab_puede_zona(v_l.zona_id, 'registrar') then
        raise exception 'No tienes «Registrar» de Labores en la zona de este lote.' using errcode = '42501';
    end if;
    if not exists (select 1 from public.lab_catalogo where id = v_labor and activo) then
        raise exception 'La labor no existe en el catálogo o está inactiva.' using errcode = '22023';
    end if;
    if v_fecha > v_hoy then
        raise exception 'No se registran labores de días futuros.' using errcode = '22023';
    end if;
    if coalesce(p ->> 'personas', '') = '' or coalesce(p ->> 'area_mz', '') = '' then
        raise exception 'Escribe las personas y las manzanas avanzadas.' using errcode = '22023';
    end if;
    v_pers := public._agm_num(p, 'personas');
    v_area := public._agm_num(p, 'area_mz');
    if v_pers is null or v_area is null then
        raise exception 'Las personas y las manzanas deben ser números.' using errcode = '22023';
    end if;
    if v_pers < 0 or v_area < 0 or v_pers >= 1000000 or v_area >= 1000000 then
        raise exception 'Las personas y las manzanas están fuera de lo posible.' using errcode = '22003';
    end if;
    insert into public.lab_registros (id, temporada, ciclo, lote, variedad, zona_id, labor_id, fecha, personas, area_mz, fuera_plan, nota, creado_por)
    values (v_id, v_temp, v_ciclo, v_lote, v_l.variedad, v_l.zona_id, v_labor, v_fecha, v_pers, v_area,
            not public._lab_aplica(v_labor, v_ciclo, v_l.variedad, v_l.zona, v_l.zona_id),
            nullif(btrim(coalesce(p ->> 'nota', '')), ''), (select auth.uid()))
    returning * into v_fila;
    return jsonb_build_object('ya_existia', false, 'registro', jsonb_build_object(
        'id', v_fila.id, 'ciclo', v_fila.ciclo, 'lote', v_fila.lote, 'variedad', v_fila.variedad, 'labor_id', v_fila.labor_id,
        'fecha', v_fila.fecha, 'personas', v_fila.personas, 'area_mz', v_fila.area_mz, 'fuera_plan', v_fila.fuera_plan,
        'nota', v_fila.nota, 'creado_en', v_fila.creado_en));
end $$;
revoke execute on function public.fn_lab_guardar(jsonb) from public, anon;
grant  execute on function public.fn_lab_guardar(jsonb) to authenticated;

-- ---------------------------------------------------------------- 5 · anular, corregir, eliminar por completo, doc y purga
/** Anular: igual que la 201 (administrador sin motivo) con la zona del registro. */
create or replace function public.fn_lab_anular(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_id     uuid := nullif(p ->> 'id', '')::uuid;
    v_motivo text := btrim(coalesce(p ->> 'motivo', ''));
    v_r      public.lab_registros%rowtype;
    v_zona   uuid;
    v_hoy    date := (now() at time zone 'America/Tegucigalpa')::date;
    v_cuando timestamptz := now();
begin
    perform public._lab_exigir_sesion();
    if v_id is null then
        raise exception 'Indica el registro a anular.' using errcode = '22023';
    end if;
    select * into v_r from public.lab_registros where id = v_id for update;
    if not found then
        raise exception 'El registro no existe.' using errcode = '22023';
    end if;
    if v_r.eliminado_at is not null then
        return jsonb_build_object('id', v_id, 'eliminado_at', v_r.eliminado_at, 'ya_anulado', true);
    end if;
    v_zona := v_r.zona_id;
    if not (public.fn_es_admin()
            or public._lab_puede_zona(v_zona, 'anular')
            or (v_r.creado_por is not null and v_r.creado_por = (select auth.uid())
                and (v_r.creado_en at time zone 'America/Tegucigalpa')::date = v_hoy
                and public._lab_puede_zona(v_zona, 'registrar'))) then
        raise exception 'No puedes anular este registro (solo con «Anular» en la zona, o su autor el mismo día).'
            using errcode = '42501';
    end if;
    if v_motivo = '' and public.fn_es_admin() then
        v_motivo := 'Anulado por el administrador';   -- 201: el administrador anula sin escribir motivo
    elsif char_length(v_motivo) < 10 then
        raise exception 'Explica por qué se anula (mínimo 10 letras).' using errcode = '22023';
    end if;
    update public.lab_registros set eliminado_at = v_cuando, eliminado_por = (select auth.uid()), eliminado_motivo = v_motivo
     where id = v_id;
    return jsonb_build_object('id', v_id, 'eliminado_at', v_cuando);
end $$;
revoke execute on function public.fn_lab_anular(jsonb) from public, anon;
grant  execute on function public.fn_lab_anular(jsonb) to authenticated;

/** Corregir: igual que la 200 con la zona y la parte (variedad) del registro. */
create or replace function public.fn_lab_corregir(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_id     uuid := nullif(p ->> 'id', '')::uuid;
    v_nuevo  uuid := nullif(p ->> 'nuevo_id', '')::uuid;
    v_motivo text := nullif(btrim(coalesce(p ->> 'motivo', '')), '');
    v_hoy    date := (now() at time zone 'America/Tegucigalpa')::date;
    v_adm    boolean;
    v_sil    boolean;
    v_r      public.lab_registros%rowtype;
    v_prev   public.lab_registros%rowtype;
    v_zona   uuid;
    v_znom   text;
    v_var    text;
    v_labor  text;
    v_fecha  date;
    v_pers   numeric;
    v_area   numeric;
    v_nota   text;
    v_fila   public.lab_registros%rowtype;
    v_cuando timestamptz := now();
begin
    perform public._lab_exigir_sesion();
    if v_id is null or v_nuevo is null then
        raise exception 'Faltan el registro a corregir o el identificador nuevo.' using errcode = '22023';
    end if;
    -- reenvío: el corregido ya existe
    select * into v_prev from public.lab_registros where id = v_nuevo;
    if found then
        if v_prev.corrige_id is distinct from v_id then
            raise exception 'Ese identificador ya está en uso.' using errcode = '22023';
        end if;
        return jsonb_build_object('ya_existia', true, 'silenciosa', v_prev.silenciosa, 'original_id', v_id,
            'registro', jsonb_build_object(
                'id', v_prev.id, 'ciclo', v_prev.ciclo, 'variedad', v_prev.variedad, 'lote', v_prev.lote, 'labor_id', v_prev.labor_id,
                'fecha', v_prev.fecha, 'personas', v_prev.personas, 'area_mz', v_prev.area_mz, 'fuera_plan', v_prev.fuera_plan,
                'nota', v_prev.nota, 'creado_en', v_prev.creado_en, 'corrige_id', v_prev.corrige_id,
                'corregido', not v_prev.silenciosa));
    end if;
    select * into v_r from public.lab_registros where id = v_id for update;
    if not found then
        raise exception 'El registro no existe.' using errcode = '22023';
    end if;
    if v_r.eliminado_at is not null then
        raise exception 'Ese registro ya fue anulado y no se corrige.' using errcode = '22023';
    end if;
    v_zona := v_r.zona_id;
    select z.nombre into v_znom from public.zonas z where z.id = v_zona;
    v_adm := public.fn_es_admin();
    if not (v_adm
            or public._lab_puede_zona(v_zona, 'corregir')
            or (v_r.creado_por is not null and v_r.creado_por = (select auth.uid())
                and (v_r.creado_en at time zone 'America/Tegucigalpa')::date = v_hoy
                and public._lab_puede_zona(v_zona, 'registrar'))) then
        raise exception 'No puedes corregir este registro (solo con «Corregir» en la zona, o su autor el mismo día).'
            using errcode = '42501';
    end if;
    if v_adm then
        if v_motivo is not null and char_length(v_motivo) < 3 then
            raise exception 'El motivo es muy corto.' using errcode = '22023';
        end if;
    elsif v_motivo is null or char_length(v_motivo) < 10 then
        raise exception 'Explica por qué se corrige (mínimo 10 letras).' using errcode = '22023';
    end if;
    if char_length(coalesce(v_motivo, '')) > 500 then
        raise exception 'El motivo es muy largo (máximo 500 letras).' using errcode = '22023';
    end if;
    v_sil := v_adm and v_motivo is null;     -- regla de la 178: el administrador sin motivo no deja huella

    v_labor := coalesce(nullif(btrim(coalesce(p ->> 'labor_id', '')), ''), v_r.labor_id);
    if not exists (select 1 from public.lab_catalogo where id = v_labor and activo) then
        raise exception 'La labor no existe en el catálogo o está inactiva.' using errcode = '22023';
    end if;
    v_fecha := coalesce(nullif(p ->> 'fecha', '')::date, v_r.fecha);
    if v_fecha > v_hoy then
        raise exception 'No se registran labores de días futuros.' using errcode = '22023';
    end if;
    v_pers := case when coalesce(p ->> 'personas', '') = '' then v_r.personas else public._agm_num(p, 'personas') end;
    v_area := case when coalesce(p ->> 'area_mz', '') = '' then v_r.area_mz else public._agm_num(p, 'area_mz') end;
    if v_pers is null or v_area is null then
        raise exception 'Las personas y las manzanas deben ser números.' using errcode = '22023';
    end if;
    if v_pers < 0 or v_area < 0 or v_pers >= 1000000 or v_area >= 1000000 then
        raise exception 'Las personas y las manzanas están fuera de lo posible.' using errcode = '22003';
    end if;
    v_nota := case when p ? 'nota' then nullif(btrim(coalesce(p ->> 'nota', '')), '') else v_r.nota end;
    v_var := v_r.variedad;

    insert into public.lab_registros (id, temporada, ciclo, variedad, zona_id, lote, labor_id, fecha, personas, area_mz, fuera_plan, nota,
                                      creado_por, creado_en, corrige_id, silenciosa)
    values (v_nuevo, v_r.temporada, v_r.ciclo, v_r.variedad, v_r.zona_id, v_r.lote, v_labor, v_fecha, v_pers, v_area,
            not public._lab_aplica(v_labor, v_r.ciclo, v_var, v_znom, v_zona), v_nota,
            case when v_sil then v_r.creado_por else (select auth.uid()) end,
            case when v_sil then v_r.creado_en else v_cuando end,
            v_id, v_sil)
    returning * into v_fila;
    update public.lab_registros
       set eliminado_at = v_cuando, eliminado_por = (select auth.uid()), silenciosa = v_sil,
           eliminado_motivo = case when v_motivo is null then 'Corrección del administrador' else 'Corrección: ' || v_motivo end
     where id = v_id;
    return jsonb_build_object('ya_existia', false, 'silenciosa', v_sil, 'original_id', v_id,
        'registro', jsonb_build_object(
            'id', v_fila.id, 'ciclo', v_fila.ciclo, 'variedad', v_fila.variedad, 'lote', v_fila.lote, 'labor_id', v_fila.labor_id,
            'fecha', v_fila.fecha, 'personas', v_fila.personas, 'area_mz', v_fila.area_mz, 'fuera_plan', v_fila.fuera_plan,
            'nota', v_fila.nota, 'creado_en', v_fila.creado_en, 'corrige_id', v_fila.corrige_id, 'corregido', not v_sil));
end $$;
revoke execute on function public.fn_lab_corregir(jsonb) from public, anon;
grant  execute on function public.fn_lab_corregir(jsonb) to authenticated;

/** Eliminar por completo: igual que la 200 con la zona del registro. */
create or replace function public.fn_lab_eliminar_completo(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_id     uuid := nullif(p ->> 'id', '')::uuid;
    v_motivo text := nullif(btrim(coalesce(p ->> 'motivo', '')), '');
    v_adm    boolean;
    v_r      public.lab_registros%rowtype;
    v_zona   uuid;
    v_doc    jsonb;
    v_prev   public.lab_eliminaciones%rowtype;
    v_eid    uuid;
    v_cuando timestamptz := now();
begin
    perform public._lab_exigir_sesion();
    if v_id is null then
        raise exception 'Indica el registro a eliminar.' using errcode = '22023';
    end if;
    select * into v_r from public.lab_registros where id = v_id for update;
    if not found then
        select * into v_prev from public.lab_eliminaciones where registro_id = v_id;
        if found then
            return jsonb_build_object('id', v_id, 'eliminacion_id', v_prev.id, 'eliminado_en', v_prev.eliminado_en, 'ya_eliminado', true);
        end if;
        raise exception 'El registro no existe.' using errcode = '22023';
    end if;
    v_zona := v_r.zona_id;
    v_adm := public.fn_es_admin();
    if not (v_adm or public._lab_puede_zona(v_zona, 'eliminar_completo')) then
        raise exception 'No puedes eliminar por completo este registro (necesitas «Eliminar por completo» en la zona).'
            using errcode = '42501';
    end if;
    if v_motivo is null and v_adm then
        v_motivo := 'Eliminado por el administrador';
    end if;
    if v_motivo is null or char_length(v_motivo) < 10 then
        raise exception 'Explica por qué se elimina (mínimo 10 letras).' using errcode = '22023';
    end if;
    v_doc := public._lab_doc(v_r);
    insert into public.lab_eliminaciones (registro_id, documento, huella, motivo, eliminado_por, eliminado_en)
    values (v_id, v_doc, encode(sha256(convert_to(v_doc::text, 'UTF8')), 'hex'), v_motivo, (select auth.uid()), v_cuando)
    returning id into v_eid;
    delete from public.lab_registros where id = v_id;
    return jsonb_build_object('id', v_id, 'eliminacion_id', v_eid, 'eliminado_en', v_cuando);
end $$;
revoke execute on function public.fn_lab_eliminar_completo(jsonb) from public, anon;
grant  execute on function public.fn_lab_eliminar_completo(jsonb) to authenticated;

/** Documento que baja AGL: ya no lleva turno; lleva temporada, ciclo, variedad y zona. */
create or replace function public._lab_doc(r public.lab_registros)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
    select jsonb_build_object(
        'id', r.id, 'lote', r.lote, 'labor_id', r.labor_id, 'labor', c.nombre, 'ddt', c.ddt,
        'fecha', r.fecha, 'personas', r.personas, 'area_mz', r.area_mz, 'fuera_plan', r.fuera_plan, 'nota', r.nota,
        'creado_por', r.creado_por, 'creado_por_email', (select lower(u.email) from auth.users u where u.id = r.creado_por),
        'creado_en', r.creado_en,
        'eliminado_at', r.eliminado_at, 'eliminado_por', r.eliminado_por,
        'eliminado_por_email', (select lower(u.email) from auth.users u where u.id = r.eliminado_por),
        'motivo_eliminacion', r.eliminado_motivo,
        'temporada', r.temporada, 'ciclo', r.ciclo, 'variedad', nullif(r.variedad, ''), 'zona', z.nombre,
        'lote_nombre', (select l.nombre from public.lab_lotes l where l.temporada = r.temporada and l.ciclo = r.ciclo and l.lote = r.lote limit 1))
        || case when r.corrige_id is not null or r.silenciosa
                then jsonb_build_object('corrige_id', r.corrige_id, 'silenciosa', r.silenciosa)
                else '{}'::jsonb end
      from (select 1) x
      left join public.lab_catalogo c on c.id = r.labor_id
      left join public.zonas z on z.id = r.zona_id
$$;
revoke execute on function public._lab_doc(public.lab_registros) from public, anon, authenticated;

/** Purga: lo confirmado y ya bajado, solo si es tumba o la temporada ya no está activa. */
create or replace function public.fn_lab_purgar(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_p   jsonb := coalesce(p, '{}'::jsonb);
    v_lim integer := least(greatest(coalesce(nullif(v_p ->> 'limite', '')::integer, 500), 1), 5000);
    v_ret integer;
    v_n   integer;
    v_mas boolean;
begin
    perform public._agm_exigir_agl('publicar');
    select retencion_dias into v_ret from public.agm_bajada_config where id;
    v_ret := greatest(coalesce(v_ret, 7), coalesce(nullif(v_p ->> 'retencion_dias', '')::integer, 0));
    with c as (
        select r.id from public.lab_registros r
         where r.bajado_a_agl_en is not null and r.huella is not null
           and r.bajado_a_agl_en < now() - make_interval(days => v_ret)
           and (r.eliminado_at is not null or not exists (select 1 from public.temporadas t where t.activa and t.nombre = r.temporada))
           and public._lab_huella(r) = r.huella
         order by r.id
         limit v_lim + 1
    ), d as (
        delete from public.lab_registros r
         where r.id in (select id from c order by id limit v_lim)
        returning r.id
    )
    select (select count(*) from d), (select count(*) > v_lim from c) into v_n, v_mas;
    return jsonb_build_object('labores', v_n, 'hay_mas', coalesce(v_mas, false) and v_n > 0, 'retencion_dias', v_ret);
end $$;
revoke execute on function public.fn_lab_purgar(jsonb) from public, anon;
grant  execute on function public.fn_lab_purgar(jsonb) to authenticated;

notify pgrst, 'reload schema';
