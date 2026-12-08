-- Prueba de la 213 con datos propios; todo se deshace al final.
\set ON_ERROR_STOP 1
begin;
do $$
declare v_temp uuid; v_zona uuid; v_lote uuid; v_lt uuid; v_p jsonb; v jsonb; v_admin uuid;
begin
    for v_admin in select p.id from public.perfiles p loop
        perform set_config('request.jwt.claim.sub', v_admin::text, true);
        if public.fn_es_admin() then exit; end if;
        v_admin := null;
    end loop;
    assert v_admin is not null, 'hay un administrador en desarrollo';
    insert into public.temporadas (nombre, fecha_inicio, fecha_fin, agl_id) values ('QA213', '2031-08-01', '2032-07-31', 'qa213-t') returning id into v_temp;
    insert into public.zonas (nombre, agl_id) values ('QA213 Zona', 'qa213-z') returning id into v_zona;
    insert into public.lotes (nomenclatura, nombre, tipo) values ('QA213-001', 'Viejo nombre', 'AGRICOLA') returning id into v_lote;
    insert into public.lotes_temporada (lote_id, temporada_id, area_neta, area_bruta, ciclo) values (v_lote, v_temp, 5, 6, 1) returning id into v_lt;
    v_p := jsonb_build_object('temporada_agl_id', 'qa213-t', 'lotes', jsonb_build_array(
        jsonb_build_object('agl_id', 'a1', 'ut', 'qa213 001', 'nombre', 'Nombre AGL', 'tipo', 'ADMINISTRATIVO', 'zona_agl_id', 'qa213-z'),
        jsonb_build_object('agl_id', 'a2', 'ut', 'QA213-SRV', 'nombre', 'Taller', 'tipo', 'ADMINISTRATIVO', 'area_neta', 9),
        jsonb_build_object('agl_id', 'a3', 'ut', 'QA213-001B', 'nombre', 'Sublote', 'padre_ut', 'QA213-001', 'area_neta', 2.0049)));
    v := public.fn_agl_publicar_lotes(v_p || '{"simular": true}');
    assert (v->'resumen'->>'creados')::int = 2 and (v->'resumen'->>'actualizados')::int = 1, 'vista previa: ' || (v->'resumen')::text;
    assert not exists (select 1 from public.lotes where nomenclatura = 'QA213-SRV'), 'la vista previa no escribe';
    v := public.fn_agl_publicar_lotes(v_p || jsonb_build_object('simular', false, 'huella', v->>'huella'));
    assert exists (select 1 from public.lotes_temporada lt join public.lotes l on l.id = lt.lote_id where lt.id = v_lt and lt.agl_id = 'a1'
                     and l.nombre = 'Nombre AGL' and l.tipo = 'AGRICOLA' and lt.area_neta = 5 and lt.area_bruta = 6 and lt.zona_id = v_zona), 'el existente conserva id, tipo y áreas';
    assert exists (select 1 from public.lotes l join public.lotes_temporada lt on lt.lote_id = l.id where l.nomenclatura = 'QA213-SRV' and l.tipo = 'ADMINISTRATIVO' and lt.area_neta = 0), 'servicio sin área';
    assert exists (select 1 from public.lotes where nomenclatura = 'QA213-001B' and lote_padre_id = v_lote), 'sublote con su padre';
    v := public.fn_agl_publicar_lotes(v_p || '{"simular": true}');
    assert (v->'resumen'->>'creados')::int = 0 and (v->'resumen'->>'actualizados')::int = 0, 'repetir no cambia nada: ' || (v->'resumen')::text;
    raise notice '213 OK';
end $$;
rollback;
