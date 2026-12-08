-- Un usuario SIN ser administrador pero con permiso de catálogo puede dar de alta un equipo (alta rápida del horómetro).
\set ON_ERROR_STOP 1
begin;
do $$
declare v_u uuid; v_n int := 0;
begin
    for v_u in select p.id from public.perfiles p loop
        perform set_config('request.jwt.claim.sub', v_u::text, true);
        perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
        exit when not public.fn_es_admin() and public.fn_tiene_permiso('catalogo_equipos', 'crear');
        v_u := null;
    end loop;
    if v_u is null then raise notice '215 SIN USUARIO de prueba con permiso (no admin)'; return; end if;
    set local role authenticated;
    insert into public.equipos (codigo, nombre) values ('QA215-A1', 'QA215');
    get diagnostics v_n = row_count;
    assert v_n = 1;
    raise notice '215 OK';
end $$;
rollback;
