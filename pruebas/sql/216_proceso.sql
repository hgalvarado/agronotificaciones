\set ON_ERROR_STOP 1
begin;
do $$
declare v_admin uuid; v jsonb; v_p jsonb; v_ap uuid; v_t uuid;
begin
    for v_admin in select p.id from public.perfiles p loop
        perform set_config('request.jwt.claim.sub', v_admin::text, true);
        exit when public.fn_es_admin();
    end loop;
    select id into v_ap from public.procesos_sap where codigo = 'AP';
    assert v_ap is not null and not exists (select 1 from public.procesos_sap where codigo = 'APS'), 'APS quedó como AP';
    v_p := '{"catalogo":"procesos_sap","filas":[{"agl_id":"qa-ap","v":{"codigo":"AP","orden":1}}]}';
    v := public.fn_agl_publicar_mq(v_p || '{"simular":true}');
    perform public.fn_agl_publicar_mq(v_p || jsonb_build_object('simular', false, 'huella', v->>'huella'));
    insert into public.tareas_sap (codigo, nombre) values ('QA216', 'x') returning id into v_t;
    v_p := '{"catalogo":"tareas_sap","filas":[{"agl_id":"qa-t","v":{"codigo":"QA216","nombre":"x","proceso_id":"qa-ap","activo":true}}]}';
    v := public.fn_agl_publicar_mq(v_p || '{"simular":true}');
    perform public.fn_agl_publicar_mq(v_p || jsonb_build_object('simular', false, 'huella', v->>'huella'));
    assert exists (select 1 from public.tareas_sap where id = v_t and proceso_id = v_ap), 'la tarea recibe su proceso';
    assert pg_get_functiondef('public.fn_plan_publicar'::regproc) like '%216:AP%', 'el plan acepta APS';
    raise notice '216 OK';
end $$;
rollback;
