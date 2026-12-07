-- =====================================================================
-- 201 · LABORES CULTURALES · el administrador anula sin motivo + ventana de la temporada en el estado
--
--   1. fn_lab_anular: el ADMINISTRADOR (fn_es_admin) puede anular sin escribir motivo (queda «Anulado por el administrador»);
--      cualquier otra persona sigue necesitando 10 letras.
--   2. fn_lab_estado: agrega temporada_inicio y temporada_fin. La app descarta una fecha de siembra fuera de esa ventana
--      (error de digitación del turno, p. ej. 2026-01-05 en la temporada 2026-27) en vez de marcar todo como atrasado.
--      Solo se AGREGAN claves; el resto es igual a la 200.
--
-- Requiere la 199 y la 200. Idempotente.
-- RE-CORRIDAS: si se vuelve a correr la 199 o la 200 (redefinen fn_lab_estado / fn_lab_anular) → CORRER LA 201 OTRA VEZ.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

do $$
begin
    if to_regprocedure('public.fn_lab_estado()') is null or to_regprocedure('public.fn_lab_anular(jsonb)') is null
       or to_regprocedure('public.fn_lab_corregir(jsonb)') is null then
        raise exception '201: falta correr antes la 199 y la 200.';
    end if;
end $$;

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
    select coalesce(e.zona_id, tc.zona_id) into v_zona
      from public.turnos_ciclo tc left join public.estaciones_riego e on e.id = tc.estacion_id where tc.id = v_r.turno_ciclo_id;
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

create or replace function public.fn_lab_estado()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
-- 201:estado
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
