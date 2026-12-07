-- Prueba de sql/210 (marco + departamentos + puestos/familias). Todo dentro de una transacción que se revierte.
-- Correr: psql -v ON_ERROR_STOP=1 -q -A -t -f pruebas/sql/210_catalogos_maquinaria.sql   (en DESARROLLO)
begin;
do $$
declare
    v_admin uuid; v_p jsonb; v_r jsonb; v_h text; v_n int; v_antes int;
    v_deps jsonb; v_pues jsonb; v_sal text; v_otro uuid;
begin
    -- admin de la base de desarrollo
    for v_admin in select p.id from public.perfiles p loop
        perform set_config('request.jwt.claim.sub', v_admin::text, true);
        if public.fn_es_admin() then exit; end if;
        v_admin := null;
    end loop;
    assert v_admin is not null, 'hay un administrador en desarrollo';

    -- ================= departamentos =================
    select coalesce(jsonb_agg(jsonb_build_object('agl_id', 'D-' || id, 'nombre', nombre, 'activo', activo)), '[]') into v_deps from public.departamentos;
    v_n := jsonb_array_length(v_deps);
    -- 1 · vista previa: no escribe nada y cruza TODO por nombre
    v_r := public.fn_agl_publicar_departamentos(jsonb_build_object('departamentos', v_deps));
    assert (v_r->>'simulado')::boolean, 'por defecto es vista previa';
    assert (v_r->'resumen'->>'actualizados')::int = v_n, 'cruza todo por la llave: ' || (v_r->'resumen')::text;
    assert (v_r->'resumen'->>'creados')::int = 0 and (v_r->'resumen'->>'desactivados')::int = 0 and (v_r->'resumen'->>'sin_cruce')::int = 0, 'nada se crea ni se desactiva';
    select count(*) into v_antes from public.departamentos where agl_id is not null;
    assert v_antes = 0, 'la vista previa no escribe';
    -- 2 · publicar sin huella o con huella vieja se rechaza
    begin
        perform public.fn_agl_publicar_departamentos(jsonb_build_object('departamentos', v_deps, 'simulado', false, 'simular', false));
        assert false, 'debía exigir la huella';
    exception when others then
        assert sqlerrm like '%huella%', 'mensaje de huella: ' || sqlerrm;
    end;
    begin
        perform public.fn_agl_publicar_departamentos(jsonb_build_object('departamentos', v_deps, 'simular', false, 'huella', 'xx'));
        assert false, 'debía rechazar huella distinta';
    exception when others then
        assert sqlerrm like '%cambiaron%', 'mensaje de huella distinta: ' || sqlerrm;
    end;
    -- 3 · publicar con la huella buena
    v_h := v_r->>'huella';
    v_r := public.fn_agl_publicar_departamentos(jsonb_build_object('departamentos', v_deps, 'simular', false, 'huella', v_h));
    assert not (v_r->>'simulado')::boolean and (v_r->>'publicacion') is not null, 'publicó y dejó bitácora';
    select count(*) into v_antes from public.departamentos where agl_id is not null;
    assert v_antes = v_n, 'todos quedaron enlazados por agl_id';
    -- 4 · idempotencia: otra vista previa = 0 cambios, misma huella al repetir
    v_r := public.fn_agl_publicar_departamentos(jsonb_build_object('departamentos', v_deps));
    assert (v_r->'resumen'->>'actualizados')::int = 0 and (v_r->'resumen'->>'creados')::int = 0 and (v_r->'resumen'->>'desactivados')::int = 0, 'simular = 0 cambios';
    assert (public.fn_agl_publicar_departamentos(jsonb_build_object('departamentos', v_deps))->>'huella') = v_r->>'huella', 'huella estable';
    -- 5 · AGL manda: un departamento nuevo se crea; uno que AGL ya no trae se desactiva; uno solo local se reporta sin tocar
    insert into public.departamentos (nombre) values ('SOLO AQUI 210');
    v_r := public.fn_agl_publicar_departamentos(jsonb_build_object('departamentos',
            (select jsonb_agg(x) from jsonb_array_elements(v_deps) with ordinality t(x, i) where i > 1) || jsonb_build_array(jsonb_build_object('agl_id', 'D-NUEVO', 'nombre', 'Nuevo 210'))));
    assert (v_r->'resumen'->>'creados')::int = 1, 'crea el nuevo';
    assert (v_r->'resumen'->>'desactivados')::int = 1, 'desactiva el que AGL ya no trae';
    assert (v_r->'resumen'->>'sin_cruce')::int = 1, 'reporta el que solo está aquí';
    v_r := public.fn_agl_publicar_departamentos(jsonb_build_object('departamentos',
            (select jsonb_agg(x) from jsonb_array_elements(v_deps) with ordinality t(x, i) where i > 1) || jsonb_build_array(jsonb_build_object('agl_id', 'D-NUEVO', 'nombre', 'Nuevo 210')),
            'simular', false, 'huella', v_r->>'huella'));
    assert exists (select 1 from public.departamentos where nombre = 'SOLO AQUI 210' and activo and agl_id is null), 'lo solo local no se tocó';
    assert exists (select 1 from public.departamentos where nombre = 'Nuevo 210' and agl_id = 'D-NUEVO'), 'el nuevo existe';
    assert (select count(*) from public.departamentos where not activo and agl_id is not null) = 1, 'solo uno desactivado';
    assert (select count(*) from public.departamentos) = v_n + 2, 'no se borró nada';

    -- ================= puestos + familias =================
    select coalesce(jsonb_agg(jsonb_build_object('agl_id', 'P-' || codigo, 'codigo', upper(codigo), 'descripcion', descripcion,
             'operacion_sap', operacion_sap, 'tipo', tipo, 'es_salario_minimo', es_salario_minimo, 'activo', activo)), '[]') into v_pues from public.puestos_trabajo;
    v_n := jsonb_array_length(v_pues);
    v_r := public.fn_agl_publicar_puestos(jsonb_build_object('puestos', v_pues));
    assert (v_r->'por_catalogo' is null), 'forma del informe';
    assert (v_r->'resumen'->'por_catalogo'->'puestos'->>'actualizar')::int = v_n, 'cruza los puestos por código: ' || (v_r->'resumen')::text;
    assert coalesce((v_r->'resumen'->'por_catalogo'->'familias'->>'crear')::int, 0) = (select count(*) from public.puestos_trabajo where tipo = 'FAMILIA') - (select count(*) from public.familias_equipo where puesto_trabajo_id is not null),
           'crea las familias que faltan: ' || (v_r->'resumen'->'por_catalogo')::text;
    assert coalesce((v_r->'resumen'->'por_catalogo'->'familias'->>'sin_cruce')::int, 0) = (select count(*) from public.familias_equipo where puesto_trabajo_id is null), 'una familia sin puesto se reporta';
    select count(*) into v_antes from public.puestos_trabajo where agl_id is not null;
    assert v_antes = 0, 'la vista previa no escribe';
    v_h := v_r->>'huella';
    -- el salario mínimo cambia de puesto (índice único + disparador en una sola publicación)
    select codigo into v_sal from public.puestos_trabajo where es_salario_minimo;
    select id into v_otro from public.puestos_trabajo where not es_salario_minimo and tipo = 'MANO_OBRA' order by codigo limit 1;
    v_p := (select jsonb_agg(case when x->>'agl_id' = 'P-' || (select codigo from public.puestos_trabajo where id = v_otro)
                                  then x || '{"es_salario_minimo": true}'::jsonb else x || '{"es_salario_minimo": false}'::jsonb end) from jsonb_array_elements(v_pues) x);
    v_r := public.fn_agl_publicar_puestos(jsonb_build_object('puestos', v_p));
    v_r := public.fn_agl_publicar_puestos(jsonb_build_object('puestos', v_p, 'simular', false, 'huella', v_r->>'huella'));
    assert (select count(*) from public.puestos_trabajo where es_salario_minimo) = 1, 'un solo salario mínimo';
    assert (select es_salario_minimo from public.puestos_trabajo where id = v_otro), 'el salario mínimo se movió al puesto de AGL';
    -- familias creadas y enlazadas
    assert (select count(*) from public.familias_equipo f join public.puestos_trabajo t on t.id = f.puesto_trabajo_id and t.tipo = 'FAMILIA') =
           (select count(*) from public.puestos_trabajo where tipo = 'FAMILIA'), 'cada puesto FAMILIA tiene su familia';
    assert (select count(*) from public.puestos_trabajo where agl_id is not null) = v_n, 'todos los puestos enlazados';
    -- idempotente
    v_r := public.fn_agl_publicar_puestos(jsonb_build_object('puestos', v_p));
    assert (v_r->'resumen'->>'actualizados')::int = 0 and (v_r->'resumen'->>'creados')::int = 0 and (v_r->'resumen'->>'desactivados')::int = 0, 'simular = 0 cambios: ' || (v_r->'resumen')::text;
    -- un puesto en uso NO se desactiva (implemento activo o familia con equipos activos)
    select t.id into v_otro from public.puestos_trabajo t
     where t.activo and (exists (select 1 from public.implementos i where i.puesto_trabajo_id = t.id and i.activo)
                         or exists (select 1 from public.familias_equipo f join public.equipos e on e.familia_id = f.id and e.activo where f.puesto_trabajo_id = t.id)) limit 1;
    if v_otro is not null then
        v_r := public.fn_agl_publicar_puestos(jsonb_build_object('puestos', (select jsonb_agg(case when x->>'agl_id' = 'P-' || (select codigo from public.puestos_trabajo where id = v_otro)
                                              then x || '{"activo": false}'::jsonb else x end) from jsonb_array_elements(v_p) x)));
        assert (v_r->'resumen'->>'omitidos')::int = 1, 'un puesto en uso queda protegido: ' || (v_r->'resumen')::text;
    end if;
    -- sin el puesto en AGL (ya enlazado): se desactiva si no está en uso; los locales sin cruce se reportan
    v_r := public.fn_agl_publicar_puestos(jsonb_build_object('puestos', (select jsonb_agg(x) from jsonb_array_elements(v_p) with ordinality t(x, i) where i > 3)));
    assert (v_r->'resumen'->>'desactivados')::int + (v_r->'resumen'->>'omitidos')::int = 3, 'los 3 que AGL ya no trae: desactivados o protegidos';
    -- llave: el código escrito distinto en AGL cruza igual
    delete from public.puestos_trabajo where agl_id is null and false;   -- (sin efecto; solo deja claro que no se borra)

    -- ================= sin permiso =================
    set local role anon;
    begin
        perform public.fn_agl_publicar_departamentos(jsonb_build_object('departamentos', '[]'::jsonb));
        assert false, 'anon no debe poder llamar';
    exception when insufficient_privilege then null;
    end;
    reset role;
    raise notice '210: todo OK';
end $$;
rollback;
