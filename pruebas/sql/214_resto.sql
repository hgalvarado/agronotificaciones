-- Prueba de la 214 con datos propios; todo se deshace al final.
\set ON_ERROR_STOP 1
begin;
do $$
declare v_admin uuid; v jsonb; v_p jsonb; v_cat uuid; v_lab uuid; v_op uuid; v_t1 uuid; v_t2 uuid;
begin
    for v_admin in select p.id from public.perfiles p loop
        perform set_config('request.jwt.claim.sub', v_admin::text, true);
        exit when public.fn_es_admin();
    end loop;

    insert into public.categorias_labor (nombre) values ('QA214 Categoria') returning id into v_cat;
    insert into public.labores (nombre) values ('QA214 Labor') returning id into v_lab;
    insert into public.operadores (codigo, nombre, tipo_perfil, es_jornal) values ('QA214-01', 'Pepe', '{OPERADOR}', false) returning id into v_op;
    insert into public.tareas_sap (codigo, nombre) values ('QA214T1', 'Uno') returning id into v_t1;
    insert into public.tareas_sap (codigo, nombre) values ('QA214T2', 'Dos') returning id into v_t2;
    insert into public.labores_tareas (labor_id, tarea_id) values (v_lab, v_t1);

    -- operadores: cruza por código, conserva lo que AGL no define y repetir no cambia
    v_p := '{"catalogo":"operadores","filas":[{"agl_id":"o1","v":{"codigo":"qa214-01","nombre":"Pepe Pérez","tipo_perfil":["OPERADOR","JORNAL"],"es_jornal":null,"activo":true}},
                                             {"agl_id":"o2","v":{"nombre":"QA214 Nuevo","tipo_perfil":["ADMINISTRATIVO"],"es_jornal":false,"activo":true}}]}';
    v := public.fn_agl_publicar_mq(v_p || '{"simular":true}');
    assert (v->'resumen'->>'creados')::int = 1 and (v->'resumen'->>'actualizados')::int = 1, 'previa operadores ' || (v->'resumen')::text;
    perform public.fn_agl_publicar_mq(v_p || jsonb_build_object('simular', false, 'huella', v->>'huella'));
    assert exists (select 1 from public.operadores where id = v_op and agl_id = 'o1' and nombre = 'Pepe Pérez' and es_jornal and tipo_perfil::text = '{OPERADOR,JORNAL}'), 'operador actualizado con su id';
    v := public.fn_agl_publicar_mq(v_p || '{"simular":true}');
    assert (v->'resumen'->>'creados')::int = 0 and (v->'resumen'->>'actualizados')::int = 0, 'repetir operadores ' || (v->'resumen')::text;

    -- categorías y labores con referencia
    v_p := '{"catalogo":"categorias_labor","filas":[{"agl_id":"c1","v":{"nombre":"QA214 Categoria","activo":true}}]}';
    v := public.fn_agl_publicar_mq(v_p || '{"simular":true}');
    perform public.fn_agl_publicar_mq(v_p || jsonb_build_object('simular', false, 'huella', v->>'huella'));
    v_p := '{"catalogo":"labores","filas":[{"agl_id":"l1","v":{"nombre":"QA214 Labor","categoria_labor_id":"c1","activo":true}}]}';
    v := public.fn_agl_publicar_mq(v_p || '{"simular":true}');
    perform public.fn_agl_publicar_mq(v_p || jsonb_build_object('simular', false, 'huella', v->>'huella'));
    assert exists (select 1 from public.labores where id = v_lab and agl_id = 'l1' and categoria_labor_id = v_cat), 'labor con su categoría';

    -- tareas y vínculos: campo queda igual que AGL para esa labor
    v_p := '{"catalogo":"tareas_sap","filas":[{"agl_id":"t2","v":{"codigo":"QA214T2","nombre":"Dos","activo":true}}]}';
    v := public.fn_agl_publicar_mq(v_p || '{"simular":true}');
    perform public.fn_agl_publicar_mq(v_p || jsonb_build_object('simular', false, 'huella', v->>'huella'));
    v_p := '{"tareas":[{"labor":"l1","otro":"t2"}]}';
    v := public.fn_agl_publicar_vinculos(v_p || '{"simular":true}');
    assert (v->'resumen'->>'creados')::int = 1 and (v->'resumen'->>'desactivados')::int = 1, 'previa vínculos ' || (v->'resumen')::text;
    perform public.fn_agl_publicar_vinculos(v_p || jsonb_build_object('simular', false, 'huella', v->>'huella'));
    assert (select array_agg(tarea_id) from public.labores_tareas where labor_id = v_lab) = array[v_t2], 'solo queda la tarea de AGL';
    raise notice '214 OK';
end $$;
rollback;
