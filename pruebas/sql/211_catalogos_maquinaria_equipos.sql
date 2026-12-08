-- Prueba de sql/211 (equipos). Se revierte. Correr en DESARROLLO.
begin;
do $$
declare v_admin uuid; v_pues jsonb; v_eq jsonb; v_r jsonb; v_n int; v_fam text;
begin
    for v_admin in select p.id from public.perfiles p loop
        perform set_config('request.jwt.claim.sub', v_admin::text, true);
        if public.fn_es_admin() then exit; end if;
        v_admin := null;
    end loop;
    -- puestos publicados primero (crea las familias)
    select jsonb_agg(jsonb_build_object('agl_id','P-'||codigo,'codigo',codigo,'descripcion',descripcion,'operacion_sap',operacion_sap,'tipo',tipo,'es_salario_minimo',es_salario_minimo,'activo',activo)) into v_pues from public.puestos_trabajo;
    v_r := public.fn_agl_publicar_puestos(jsonb_build_object('puestos',v_pues));
    perform public.fn_agl_publicar_puestos(jsonb_build_object('puestos',v_pues,'simular',false,'huella',v_r->>'huella'));
    -- AGL trae el equipo igual que campo (sin familia/distrito: no se cambian) + uno solo-AGL
    select jsonb_agg(jsonb_build_object('agl_id','E-'||codigo,'codigo',codigo,'nombre','NOMBRE AGL '||codigo)) into v_eq from public.equipos where codigo not like 'PRUEBA-M-%';
    select count(*) into v_n from public.equipos where familia_id is not null;
    v_eq := v_eq || jsonb_build_array(jsonb_build_object('agl_id','E-SOLOAGL','codigo','T6410-A39X'));
    v_r := public.fn_agl_publicar_equipos(jsonb_build_object('equipos',v_eq));
    assert (v_r->'resumen'->>'creados')::int = 0, 'no crea sin crear_nuevos';
    assert (v_r->'resumen'->>'sin_cruce')::int >= 1, 'reporta el solo-AGL';
    assert (v_r->'resumen'->>'desactivados')::int = 0, 'no desactiva';
    perform public.fn_agl_publicar_equipos(jsonb_build_object('equipos',v_eq,'simular',false,'huella',v_r->>'huella'));
    assert (select count(*) from public.equipos where familia_id is not null) = v_n, 'familia no se borra si AGL no la trae';
    assert not exists (select 1 from public.equipos where codigo='T6410-A39X'), 'no creó el solo-AGL';
    v_r := public.fn_agl_publicar_equipos(jsonb_build_object('equipos',v_eq));
    assert (v_r->'resumen'->>'actualizados')::int = 0, 'idempotente';
    -- crear_nuevos
    v_r := public.fn_agl_publicar_equipos(jsonb_build_object('equipos',v_eq,'crear_nuevos',true));
    assert (v_r->'resumen'->>'creados')::int = 1, 'crea con crear_nuevos';
    -- AGL deja de traer un equipo con horómetros: protegido
    v_r := public.fn_agl_publicar_equipos(jsonb_build_object('equipos',(select jsonb_agg(x) from jsonb_array_elements(v_eq) with ordinality t(x,i) where i>5)));
    raise notice 'sin primeros 5: %', v_r->'resumen';
    assert (v_r->'resumen'->>'desactivados')::int + (v_r->'resumen'->>'omitidos')::int = 5, 'desactiva o protege los 5';
    set local role anon;
    begin perform public.fn_agl_publicar_equipos('{"equipos":[]}'); assert false;
    exception when insufficient_privilege then null; end;
    reset role;
    raise notice '211: todo OK';
end $$;
rollback;
