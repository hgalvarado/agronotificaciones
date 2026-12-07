-- =====================================================================
-- 200 · LABORES CULTURALES · CORREGIR y ELIMINAR POR COMPLETO (con copia de auditoría que baja a AGL)
--
--   1. Acciones nuevas en la pantalla `labores_culturales` (sin concesiones; la reparte el usuario en Permisos):
--        `corregir`           cualquier registro de la zona; el AUTOR corrige el suyo el mismo día (con «Registrar»).
--        `eliminar_completo`  borra del todo (queda solo la copia de auditoría hasta que AGL la baja).
--      `anular` ya existía (199). Administrador = fn_es_admin() (sin nombres de rol).
--   2. fn_lab_corregir: UNA transacción = anula el original + crea el nuevo (`corrige_id`). Idempotente por nuevo_id.
--      Regla «admin corrige sin huella en Campo» (178): si corrige el ADMINISTRADOR sin motivo → silenciosa (original y nuevo
--      llevan `silenciosa = true`; el nuevo no sale marcado). Cualquier otra persona: motivo ≥ 10 letras y el nuevo sale
--      `corregido = true`. Si el admin escribe motivo, queda visible como las demás. Recalcula fuera_plan.
--   3. fn_lab_eliminar_completo: copia (documento jsonb + huella sha256) en `lab_eliminaciones` y borra la fila real.
--      AGL la baja (fn_lab_eliminaciones_para_bajar), confirma con la huella (fn_lab_eliminaciones_confirmar) y la copia
--      confirmada se purga a los 30 días (fn_lab_eliminaciones_purgar, enganchada en fn_agm_purgar_bajadas).
--      Mientras la copia vive, un teléfono que reenvíe ese id no recrea el registro (disparador).
--   4. fn_lab_estado: cada registro trae puede_anular / puede_corregir / puede_eliminar (para quien consulta), corregido y
--      motivo_correccion; el estado trae permisos:{anular, corregir, eliminar_completo, es_admin}. Solo se AGREGAN campos.
--   5. _lab_doc (lo que baja AGL) agrega `corrige_id` y `silenciosa` SOLO cuando el registro es una corrección o fue
--      corregido en silencio (así las huellas de lo ya confirmado no cambian y nada vuelve a bajar sin motivo).
--
-- Requiere la 199. Idempotente. Todo UPDATE/DELETE con WHERE.
-- RE-CORRIDAS: si se vuelve a correr la 199 (redefine fn_lab_estado, _lab_doc y la envoltura de purga) o la 125/171
-- (envoltura de purga) → CORRER LA 200 OTRA VEZ.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

do $$
begin
    if to_regclass('public.lab_registros') is null
       or to_regprocedure('public.fn_lab_estado()') is null
       or to_regprocedure('public._lab_doc(public.lab_registros)') is null
       or to_regprocedure('public._lab_puede_zona(uuid,text)') is null
       or to_regprocedure('public._agm_exigir_agl(text)') is null
       or to_regprocedure('public._agm_purgar_bajadas_125(jsonb)') is null
       or to_regprocedure('public.fn_agm_analisis_purgar(jsonb)') is null then
        raise exception '200: falta correr antes la 199 (y la 125/171).';
    end if;
end $$;

-- ---------------------------------------------------------------- 1 · acciones
insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel) values
    ('corregir', 'Corregir',
     'Corrige un registro: anula el original y guarda el corregido con motivo. Lo del administrador sin motivo no deja huella visible.',
     134, true, 4),
    ('eliminar_completo', 'Eliminar por completo',
     'Labores Culturales: borra de verdad un registro. Solo queda una copia de auditoría que se baja a AGL. No se puede deshacer desde la app.',
     135, true, 4)
on conflict (codigo) do nothing;

update public.pantallas
   set acciones = acciones || (select array_agg(a) from unnest(array['corregir','eliminar_completo']) a
                                where not (a = any(public.pantallas.acciones)))
 where codigo = 'labores_culturales'
   and not (array['corregir','eliminar_completo'] <@ acciones);
-- Sin concesiones: el usuario las reparte en Permisos.

-- ---------------------------------------------------------------- 2 · columnas y tabla de copias
alter table public.lab_registros add column if not exists corrige_id uuid;      -- sin FK: el original puede borrarse del todo
alter table public.lab_registros add column if not exists silenciosa boolean not null default false;
create index if not exists idx_lab_reg_corrige on public.lab_registros (corrige_id) where corrige_id is not null;

create table if not exists public.lab_eliminaciones (
    id               uuid primary key default gen_random_uuid(),
    registro_id      uuid not null,
    documento        jsonb not null,                 -- _lab_doc del registro al borrarlo (incluye turno_ciclo_id = agl_id)
    huella           text not null,                  -- sha256 hex de documento::text
    motivo           text,
    eliminado_por    uuid,
    eliminado_en     timestamptz not null default now(),
    bajada_a_agl_en  timestamptz
);
create unique index if not exists uq_lab_elim_registro on public.lab_eliminaciones (registro_id);
alter table public.lab_eliminaciones enable row level security;
revoke all on public.lab_eliminaciones from anon, authenticated;

-- un id eliminado por completo no se recrea mientras viva su copia (reenvío desde un teléfono sin señal)
create or replace function public._lab_no_resucitar()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if exists (select 1 from public.lab_eliminaciones e where e.registro_id = new.id) then
        raise exception 'Este registro fue eliminado por completo y no se vuelve a guardar.' using errcode = '22023';
    end if;
    return new;
end $$;
revoke execute on function public._lab_no_resucitar() from public, anon, authenticated;
drop trigger if exists trg_lab_no_resucitar on public.lab_registros;
create trigger trg_lab_no_resucitar before insert on public.lab_registros
    for each row execute function public._lab_no_resucitar();

-- ---------------------------------------------------------------- 3 · documento para AGL (agrega corrige_id / silenciosa)
create or replace function public._lab_doc(r public.lab_registros)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
    select jsonb_build_object(
        'id', r.id, 'turno_ciclo_id', tc.agl_id, 'lote', r.lote, 'labor_id', r.labor_id, 'labor', c.nombre, 'ddt', c.ddt,
        'fecha', r.fecha, 'personas', r.personas, 'area_mz', r.area_mz, 'fuera_plan', r.fuera_plan, 'nota', r.nota,
        'creado_por', r.creado_por, 'creado_por_email', (select lower(u.email) from auth.users u where u.id = r.creado_por),
        'creado_en', r.creado_en,
        'eliminado_at', r.eliminado_at, 'eliminado_por', r.eliminado_por,
        'eliminado_por_email', (select lower(u.email) from auth.users u where u.id = r.eliminado_por),
        'motivo_eliminacion', r.eliminado_motivo,
        'turno', tu.codigo, 'ciclo', tc.ciclo, 'temporada', tc.temporada, 'zona', z.nombre,
        'variedad', (select tl.variedad from public.turno_lotes tl where tl.turno_ciclo_id = tc.id and tl.lote = r.lote))
        || case when r.corrige_id is not null or r.silenciosa
                then jsonb_build_object('corrige_id', r.corrige_id, 'silenciosa', r.silenciosa)   -- 200:doc
                else '{}'::jsonb end
      from public.turnos_ciclo tc
      join public.turnos tu on tu.id = tc.turno_id
      left join public.estaciones_riego e on e.id = tc.estacion_id
      left join public.zonas z on z.id = coalesce(e.zona_id, tc.zona_id)
      left join public.lab_catalogo c on c.id = r.labor_id
     where tc.id = r.turno_ciclo_id
$$;
revoke execute on function public._lab_doc(public.lab_registros) from public, anon, authenticated;

-- ---------------------------------------------------------------- 4 · estado (forma de la 199 + banderas)
/**
 * Igual que la 199 más: registros[].{puede_anular, puede_corregir, puede_eliminar, corregido, motivo_correccion, corrige_id}
 * y permisos:{anular, corregir, eliminar_completo, es_admin}.
 */
create or replace function public.fn_lab_estado()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
-- 200:estado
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
    select nombre into v_temp from public.temporadas where activa order by fecha_inicio desc nulls last limit 1;
    return (
        with t as (
            select tc.id, tu.codigo as turno, tc.ciclo, tc.fecha_siembra, z.id as zona_id, z.nombre as zona
              from public.turnos_ciclo tc
              join public.turnos tu on tu.id = tc.turno_id
              left join public.estaciones_riego e on e.id = tc.estacion_id
              left join public.zonas z on z.id = coalesce(e.zona_id, tc.zona_id)
             where tc.activo and tc.archivado_at is null
               and (v_temp is null or tc.temporada = v_temp)
               and (v_z_vis is null or z.id = any (v_z_vis))
        )
        select jsonb_build_object(
            'hoy', v_hoy, 'temporada', v_temp,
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
                                       'turno_ciclo_id', t.id, 'turno', t.turno, 'lote', tl.lote, 'nombre', tl.nombre,
                                       'variedad', tl.variedad, 'orden', tl.orden, 'zona', t.zona, 'zona_id', t.zona_id,
                                       'area_mz', tl.area_mz, 'fecha_siembra', t.fecha_siembra, 'ciclo', t.ciclo,
                                       'puede_registrar', v_z_reg is null or t.zona_id = any (v_z_reg))
                                       order by t.turno, tl.orden nulls last, tl.lote)
                                 from t join public.turno_lotes tl on tl.turno_ciclo_id = t.id), '[]'::jsonb),
            'registros', coalesce((select jsonb_agg(jsonb_build_object(
                                       'id', r.id, 'turno_ciclo_id', r.turno_ciclo_id, 'lote', r.lote, 'labor_id', r.labor_id,
                                       'fecha', r.fecha, 'personas', r.personas, 'area_mz', r.area_mz, 'fuera_plan', r.fuera_plan,
                                       'nota', r.nota, 'creado_por_nombre', pf.nombre, 'creado_en', r.creado_en,
                                       'corrige_id', r.corrige_id,
                                       'corregido', r.corrige_id is not null and not r.silenciosa,
                                       'motivo_correccion', case when r.corrige_id is not null and not r.silenciosa
                                                                 then o.eliminado_motivo end,
                                       'puede_anular', coalesce(v_z_anu is null or t.zona_id = any (v_z_anu)
                                                                or (r.creado_por is not null and r.creado_por = v_uid
                                                                    and (r.creado_en at time zone 'America/Tegucigalpa')::date = v_hoy
                                                                    and (v_z_reg is null or t.zona_id = any (v_z_reg))), false),
                                       'puede_corregir', coalesce(v_z_cor is null or t.zona_id = any (v_z_cor)
                                                                  or (r.creado_por is not null and r.creado_por = v_uid
                                                                      and (r.creado_en at time zone 'America/Tegucigalpa')::date = v_hoy
                                                                      and (v_z_reg is null or t.zona_id = any (v_z_reg))), false),
                                       'puede_eliminar', coalesce(v_z_eli is null or t.zona_id = any (v_z_eli), false))
                                       order by r.fecha desc, r.creado_en desc)
                                    from t
                                    join public.lab_registros r on r.turno_ciclo_id = t.id and r.eliminado_at is null
                                    left join public.perfiles pf on pf.id = r.creado_por
                                    left join public.lab_registros o on o.id = r.corrige_id), '[]'::jsonb))
    );
end $$;
revoke execute on function public.fn_lab_estado() from public, anon;
grant  execute on function public.fn_lab_estado() to authenticated;

-- ---------------------------------------------------------------- 5 · corregir
/**
 * p = {id (original), nuevo_id (uuid del cliente), fecha?, personas?, area_mz?, labor_id?, nota?, motivo?}
 * Lo que no viene se queda como estaba en el original (nota: si la clave viene, manda, aun vacía).
 * Permiso: «Corregir» en la zona del turno, o el autor el mismo día con «Registrar», o administrador.
 * -> {ya_existia, silenciosa, original_id, registro:{id, turno_ciclo_id, lote, labor_id, fecha, personas, area_mz,
 *     fuera_plan, nota, creado_en, corrige_id, corregido}}
 */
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
    v_tc     public.turnos_ciclo%rowtype;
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
                'id', v_prev.id, 'turno_ciclo_id', v_prev.turno_ciclo_id, 'lote', v_prev.lote, 'labor_id', v_prev.labor_id,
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
    select * into v_tc from public.turnos_ciclo where id = v_r.turno_ciclo_id;
    select z.id, z.nombre into v_zona, v_znom
      from (select 1) x left join public.estaciones_riego e on e.id = v_tc.estacion_id
      left join public.zonas z on z.id = coalesce(e.zona_id, v_tc.zona_id);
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

    if not v_tc.activo or v_tc.archivado_at is not null then
        raise exception 'El turno ya fue terminado en AGL.' using errcode = '22023';
    end if;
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
    select tl.variedad into v_var from public.turno_lotes tl where tl.turno_ciclo_id = v_tc.id and tl.lote = v_r.lote;

    insert into public.lab_registros (id, turno_ciclo_id, lote, labor_id, fecha, personas, area_mz, fuera_plan, nota,
                                      creado_por, creado_en, corrige_id, silenciosa)
    values (v_nuevo, v_r.turno_ciclo_id, v_r.lote, v_labor, v_fecha, v_pers, v_area,
            not public._lab_aplica(v_labor, v_tc.ciclo, v_var, v_znom, v_zona), v_nota,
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
            'id', v_fila.id, 'turno_ciclo_id', v_fila.turno_ciclo_id, 'lote', v_fila.lote, 'labor_id', v_fila.labor_id,
            'fecha', v_fila.fecha, 'personas', v_fila.personas, 'area_mz', v_fila.area_mz, 'fuera_plan', v_fila.fuera_plan,
            'nota', v_fila.nota, 'creado_en', v_fila.creado_en, 'corrige_id', v_fila.corrige_id, 'corregido', not v_sil));
end $$;
revoke execute on function public.fn_lab_corregir(jsonb) from public, anon;
grant  execute on function public.fn_lab_corregir(jsonb) to authenticated;

-- ---------------------------------------------------------------- 6 · eliminar por completo
/**
 * p = {id, motivo}. «Eliminar por completo» en la zona del turno, o administrador. Motivo ≥ 10 letras (el administrador
 * puede omitirlo). Guarda la copia en lab_eliminaciones y borra la fila real. Repetir sobre lo ya eliminado: ya_eliminado.
 * -> {id, eliminacion_id, eliminado_en, ya_eliminado?}
 */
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
    select coalesce(e.zona_id, tc.zona_id) into v_zona
      from public.turnos_ciclo tc left join public.estaciones_riego e on e.id = tc.estacion_id where tc.id = v_r.turno_ciclo_id;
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
    if v_doc is null then
        raise exception 'El turno del registro ya no existe; no se puede guardar la copia.' using errcode = '22023';
    end if;
    insert into public.lab_eliminaciones (registro_id, documento, huella, motivo, eliminado_por, eliminado_en)
    values (v_id, v_doc, encode(sha256(convert_to(v_doc::text, 'UTF8')), 'hex'), v_motivo, (select auth.uid()), v_cuando)
    returning id into v_eid;
    delete from public.lab_registros where id = v_id;
    return jsonb_build_object('id', v_id, 'eliminacion_id', v_eid, 'eliminado_en', v_cuando);
end $$;
revoke execute on function public.fn_lab_eliminar_completo(jsonb) from public, anon;
grant  execute on function public.fn_lab_eliminar_completo(jsonb) to authenticated;

-- ---------------------------------------------------------------- 7 · AGL baja, confirma y se purga la copia
/**
 * Copias pendientes de bajar (bajada_a_agl_en nulo). Conexión AGL · ver. p = {limite? (1..1000, 200)}
 * -> {generado, hay_mas, cuantos, eliminaciones:[{id, registro_id, turno_ciclo_id, huella, texto, motivo,
 *     eliminado_por, eliminado_por_email, eliminado_en}]}
 *    huella = sha256 hex de texto (= documento::text). AGL debe quitar de su copia el registro_id (turno_ciclo_id = agl_id).
 */
create or replace function public.fn_lab_eliminaciones_para_bajar(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_lim integer := least(greatest(coalesce(nullif(coalesce(p, '{}'::jsonb) ->> 'limite', '')::integer, 200), 1), 1000);
    v_res jsonb;
    v_mas boolean;
    v_n   integer;
begin
    perform public._agm_exigir_agl('ver');
    with f as (
        select e.* from public.lab_eliminaciones e where e.bajada_a_agl_en is null
         order by e.eliminado_en, e.id limit v_lim + 1
    ), lim as (
        select * from f order by eliminado_en, id limit v_lim
    )
    select (select count(*) > v_lim from f),
           coalesce(jsonb_agg(jsonb_build_object(
               'id', l.id, 'registro_id', l.registro_id, 'turno_ciclo_id', l.documento ->> 'turno_ciclo_id',
               'huella', l.huella, 'texto', l.documento::text, 'motivo', l.motivo,
               'eliminado_por', l.eliminado_por,
               'eliminado_por_email', (select lower(u.email) from auth.users u where u.id = l.eliminado_por),
               'eliminado_en', l.eliminado_en) order by l.eliminado_en, l.id), '[]'::jsonb),
           count(*)
      into v_mas, v_res, v_n
      from lim l;
    return jsonb_build_object('generado', now(), 'hay_mas', coalesce(v_mas, false), 'cuantos', v_n, 'eliminaciones', v_res);
end $$;
revoke execute on function public.fn_lab_eliminaciones_para_bajar(jsonb) from public, anon;
grant  execute on function public.fn_lab_eliminaciones_para_bajar(jsonb) to authenticated;

/**
 * AGL confirma lo que guardó. p = {lote: [{id, huella}]} (también acepta el arreglo solo). Conexión AGL · publicar.
 * Solo se confirma si la huella enviada es la guardada Y coincide con el documento. Repetir una confirmación buena es ok.
 * -> {confirmadas:[id], rechazadas:[id]}
 */
create or replace function public.fn_lab_eliminaciones_confirmar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_lote jsonb := case when jsonb_typeof(p) = 'array' then p else p -> 'lote' end;
    v_ok   jsonb;
    v_mal  jsonb;
begin
    perform public._agm_exigir_agl('publicar');
    if jsonb_typeof(v_lote) is distinct from 'array' then
        raise exception 'Se esperaba {lote: [{id, huella}]}.' using errcode = '22023';
    end if;
    update public.lab_eliminaciones e set bajada_a_agl_en = now()
      from (select nullif(x ->> 'id', '')::uuid as id, x ->> 'huella' as h from jsonb_array_elements(v_lote) x) c
     where e.id = c.id and e.bajada_a_agl_en is null and c.h is not null and e.huella = c.h
       and encode(sha256(convert_to(e.documento::text, 'UTF8')), 'hex') = c.h;
    -- (sentencias aparte: ven el efecto de la anterior)
    select coalesce(jsonb_agg(c.id), '[]'::jsonb) into v_ok
      from (select nullif(x ->> 'id', '')::uuid as id, x ->> 'huella' as h from jsonb_array_elements(v_lote) x) c
     where exists (select 1 from public.lab_eliminaciones e where e.id = c.id and e.bajada_a_agl_en is not null and e.huella = c.h);
    select coalesce(jsonb_agg(c.id), '[]'::jsonb) into v_mal
      from (select nullif(x ->> 'id', '')::uuid as id, x ->> 'huella' as h from jsonb_array_elements(v_lote) x) c
     where not exists (select 1 from public.lab_eliminaciones e where e.id = c.id and e.bajada_a_agl_en is not null and e.huella = c.h);
    return jsonb_build_object('confirmadas', v_ok, 'rechazadas', v_mal);
end $$;
revoke execute on function public.fn_lab_eliminaciones_confirmar(jsonb) from public, anon;
grant  execute on function public.fn_lab_eliminaciones_confirmar(jsonb) to authenticated;

/**
 * Borra las copias ya confirmadas que pasaron la retención (mínimo 30 días). Conexión AGL · publicar.
 * p = {limite? (1..5000, 500), retencion_dias?} -> {eliminaciones, hay_mas, retencion_dias}
 * TRADE-OFF (como la 121): pasada la retención, un teléfono sin señal que reenvíe ese id podría recrear el registro.
 */
create or replace function public.fn_lab_eliminaciones_purgar(p jsonb default '{}'::jsonb)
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
    v_ret := greatest(30, coalesce(v_ret, 0), coalesce(nullif(v_p ->> 'retencion_dias', '')::integer, 0));
    with c as (
        select e.id from public.lab_eliminaciones e
         where e.bajada_a_agl_en is not null and e.bajada_a_agl_en < now() - make_interval(days => v_ret)
         order by e.id limit v_lim + 1
    ), d as (
        delete from public.lab_eliminaciones e where e.id in (select id from c order by id limit v_lim) returning e.id
    )
    select (select count(*) from d), (select count(*) > v_lim from c) into v_n, v_mas;
    return jsonb_build_object('eliminaciones', v_n, 'hay_mas', coalesce(v_mas, false) and v_n > 0, 'retencion_dias', v_ret);
end $$;
revoke execute on function public.fn_lab_eliminaciones_purgar(jsonb) from public, anon;
grant  execute on function public.fn_lab_eliminaciones_purgar(jsonb) to authenticated;

-- envoltura de purga (125 → 171 → 199 → 200): conserva las tres marcas anteriores
create or replace function public.fn_agm_purgar_bajadas(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
-- 171:envoltura
-- 199:labores
-- 200:labores-eliminadas
declare
    v_base jsonb;
    v_an   jsonb;
    v_lab  jsonb;
    v_el   jsonb;
begin
    v_base := public._agm_purgar_bajadas_125(p);
    v_an := public.fn_agm_analisis_purgar(p);
    v_lab := public.fn_lab_purgar(p);
    v_el := public.fn_lab_eliminaciones_purgar(p);
    return v_base || jsonb_build_object('analisis', v_an -> 'analisis', 'labores', v_lab -> 'labores',
                                        'labores_eliminadas', v_el -> 'eliminaciones',
                                        'hay_mas', coalesce((v_base ->> 'hay_mas')::boolean, false)
                                                   or coalesce((v_an ->> 'hay_mas')::boolean, false)
                                                   or coalesce((v_lab ->> 'hay_mas')::boolean, false)
                                                   or coalesce((v_el ->> 'hay_mas')::boolean, false));
end $$;
revoke execute on function public.fn_agm_purgar_bajadas(jsonb) from public, anon;
grant  execute on function public.fn_agm_purgar_bajadas(jsonb) to authenticated;

notify pgrst, 'reload schema';
