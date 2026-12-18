-- 233 · prueba (rollback, solo desarrollo): el plan de Inyección sale IGUAL que con la regla fila por fila, para el administrador y para otros usuarios.
-- Uso: psql -X -At -q -f pruebas/sql/233_inyeccion_plan_rapido.sql → solo líneas «OK» (o «FALLA …»).
begin;
create function pg_temp.ok(c boolean, t text, d text default '') returns void language plpgsql as $$
begin raise notice '%', case when c then 'OK ' || t else 'FALLA ' || t || ' ' || d end; end $$;

select pg_temp.ok(position('233:plan-estaciones' in pg_get_functiondef('public.fn_iny_estado_campo(date)'::regprocedure)) > 0, '1 la función trae el parche 233');

-- Ids del plan que ve la persona actual con la regla ORIGINAL (función por fila), con el mismo resto de filtros
create function pg_temp.ids_regla_vieja() returns text language sql as $$
    select coalesce(string_agg(p.id::text, ',' order by p.id), '')
      from public.iny_plan p
      join public.iny_categorias c on c.clave = p.categoria_clave and c.activo
     where (p.estacion_id is null or public.fn_fert_puede(p.estacion_id, 'ver') or public._iny_plan_de_prueba(p.estacion_id))
       and p.fecha_plan between (now() at time zone 'America/Tegucigalpa')::date - 90 and (now() at time zone 'America/Tegucigalpa')::date + 60
       and p.id in (select public._iny_plan_ids_visibles())
$$;
create function pg_temp.ids_nueva() returns text language sql as $$
    select coalesce(string_agg(x->>'id', ',' order by x->>'id'), '') from jsonb_array_elements(public.fn_iny_estado_campo()->'plan') x
$$;

-- administrador
select set_config('request.jwt.claims', json_build_object('sub', (select pr.perfil_id::text from seguridad.perfiles_roles pr where pr.rol_id = 1 limit 1), 'role', 'authenticated')::text, true);
select pg_temp.ok(pg_temp.ids_regla_vieja() = pg_temp.ids_nueva(), '2 administrador: mismo plan que con la regla fila por fila');
select pg_temp.ok((select count(*) from jsonb_array_elements(public.fn_iny_estado_campo()->'plan')) > 0, '3 el administrador ve plan (la prueba no es vacía)');

-- otros usuarios con permiso de ver Inyección (hasta 8): cada uno ve lo mismo que antes
do $$
declare
    r record; v_n integer := 0; v_mal integer := 0; v_a text; v_b text;
begin
    for r in select distinct pr.perfil_id from seguridad.perfiles_roles pr where pr.rol_id <> 1 loop
        perform set_config('request.jwt.claims', json_build_object('sub', r.perfil_id::text, 'role', 'authenticated')::text, true);
        begin
            perform public._iny_exigir_permiso('ver');
        exception when others then
            continue;   -- no ve Inyección: no aplica
        end;
        v_n := v_n + 1;
        v_a := pg_temp.ids_regla_vieja();
        v_b := pg_temp.ids_nueva();
        if v_a is distinct from v_b then v_mal := v_mal + 1; end if;
        exit when v_n >= 8;
    end loop;
    raise notice '%', case when v_mal = 0 then 'OK 4 ' || v_n || ' usuario(s) no administradores ven el mismo plan que antes' else 'FALLA 4 ' || v_mal || ' de ' || v_n || ' usuarios ven un plan distinto' end;
end $$;
rollback;
