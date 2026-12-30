\set ON_ERROR_STOP 1
begin;
create temp table r (n serial, prueba text, ok boolean);
grant all on r to authenticated; grant usage on sequence r_n_seq to authenticated;
select set_config('request.jwt.claims', json_build_object('sub', (select p.id from perfiles p join roles x on x.id = p.rol_id where p.activo and x.nombre ilike 'admin%' limit 1), 'role', 'authenticated')::text, true);
select public.fn_campo_listas_guardar('[
 {"lista":"choferes","id":"26800000-0000-4000-8000-000000000001","campos":{"nombre":"QA 268 uno","telefono":"9999-0000"}},
 {"lista":"choferes","id":"26800000-0000-4000-8000-000000000002","campos":{"nombre":"QA 268 dos"}},
 {"lista":"vehiculos","id":"26800000-0000-4000-8000-000000000003","campos":{"placa":"qa 268","color":"azul"}},
 {"lista":"envases","id":"26800000-0000-4000-8000-000000000004","campos":{"nombre":"QA envase"}},
 {"lista":"productos","id":"26800000-0000-4000-8000-000000000005","campos":{"descripcion":"no existe"}}
]'::jsonb) as res \gset
insert into r(prueba, ok) values
 ('alta chofer, placa y envase', (select count(*) from fert_choferes where nombre like 'QA 268%') = 2
   and exists (select 1 from fert_vehiculos where placa = 'QA268' and validado) and exists (select 1 from fert_envases_tipos where nombre = 'QA envase')),
 ('producto inexistente se rechaza sin frenar lo demás', jsonb_array_length((:'res')::jsonb -> 'rechazos') = 1);
select public.fn_campo_listas_guardar('[{"lista":"choferes","id":"26800000-0000-4000-8000-000000000001","campos":{"telefono":""}},
 {"lista":"vehiculos","id":"26800000-0000-4000-8000-000000000003","campos":{"activo":false}}]');
insert into r(prueba, ok) values
 ('se puede vaciar el teléfono sin tocar el nombre', exists (select 1 from fert_choferes where nombre = 'QA 268 uno' and telefono is null)),
 ('quitar solo desactiva', exists (select 1 from fert_vehiculos where placa = 'QA268' and not activo and color = 'azul'));
-- la unión arrastra las devoluciones (se toma una fila existente de cada tabla)
update fert_devoluciones_bodega set chofer_id = '26800000-0000-4000-8000-000000000002' where id = (select id from fert_devoluciones_bodega limit 1);
update mot_devoluciones set chofer_id = '26800000-0000-4000-8000-000000000002' where id = (select id from mot_devoluciones limit 1);
select set_config('agl.uniendo', 'si', true);
update mot_recepciones set chofer_id = '26800000-0000-4000-8000-000000000002' where id = (select id from mot_recepciones limit 1);
select set_config('agl.uniendo', '', true);
do $$ begin
    update mot_recepciones set chofer_id = null where id = (select id from mot_recepciones where chofer_id is not null limit 1);
    insert into r(prueba, ok) values ('el diésel sigue bloqueado fuera de la unión', false);
exception when others then insert into r(prueba, ok) values ('el diésel sigue bloqueado fuera de la unión', true);
end $$;
select 'filas de prueba en devoluciones: ' || (select count(*) from fert_devoluciones_bodega where chofer_id = '26800000-0000-4000-8000-000000000002')
    || ' + ' || (select count(*) from mot_devoluciones where chofer_id = '26800000-0000-4000-8000-000000000002');
select public.fn_campo_listas_guardar('[{"lista":"choferes","id":"26800000-0000-4000-8000-0000000000ff","campos":{"activo":false}}]') as res2 \gset
insert into r(prueba, ok) values ('un id inexistente se rechaza', jsonb_array_length((:'res2')::jsonb -> 'rechazos') = 1);
select public.fn_fert_unir_chofer('26800000-0000-4000-8000-000000000002', '26800000-0000-4000-8000-000000000001');
insert into r(prueba, ok) values ('las devoluciones pasan al que se queda',
   not exists (select 1 from fert_devoluciones_bodega where chofer_id = '26800000-0000-4000-8000-000000000002')
   and not exists (select 1 from mot_devoluciones where chofer_id = '26800000-0000-4000-8000-000000000002'));
insert into r(prueba, ok) values ('las recepciones de diésel pasan al que se queda',
   not exists (select 1 from mot_recepciones where chofer_id = '26800000-0000-4000-8000-000000000002')
   and exists (select 1 from mot_recepciones where chofer_id = '26800000-0000-4000-8000-000000000001'));
insert into r(prueba, ok) values ('unir', exists (select 1 from fert_choferes where id = '26800000-0000-4000-8000-000000000002' and not activo)),
 ('lista para AGL', jsonb_array_length(public.fn_fert_catalogos_campo() -> 'choferes') >= 2);
insert into r(prueba, ok) values ('las devoluciones toman el nombre del que se queda',
   not exists (select 1 from fert_devoluciones_bodega where chofer_id = '26800000-0000-4000-8000-000000000001' and chofer_nombre <> 'QA 268 uno')
   and not exists (select 1 from mot_devoluciones where chofer_id = '26800000-0000-4000-8000-000000000001' and chofer_nombre <> 'QA 268 uno'));
select public.fn_campo_listas_guardar('[{"lista":"vehiculos","id":"26800000-0000-4000-8000-000000000006","campos":{"placa":"QA268B","tipo":"camion"}},
 {"lista":"vehiculos","id":"26800000-0000-4000-8000-000000000007","campos":{"placa":"QA268C"}}]');
update mot_devoluciones set vehiculo_id = '26800000-0000-4000-8000-000000000006', vehiculo_placa = 'QA268B', vehiculo_tipo = 'camion' where id = (select id from mot_devoluciones limit 1);
select set_config('agl.uniendo', 'si', true);
update mot_recepciones set vehiculo_id = '26800000-0000-4000-8000-000000000006' where id = (select id from mot_recepciones limit 1);
select set_config('agl.uniendo', '', true);
select public.fn_fert_unir_vehiculo('26800000-0000-4000-8000-000000000006', '26800000-0000-4000-8000-000000000007');
insert into r(prueba, ok) values ('unir vehículos pasa el diésel, la devolución y la placa; no vacía el tipo',
   not exists (select 1 from mot_recepciones where vehiculo_id = '26800000-0000-4000-8000-000000000006')
   and exists (select 1 from mot_devoluciones where vehiculo_id = '26800000-0000-4000-8000-000000000007' and vehiculo_placa = 'QA268C' and vehiculo_tipo = 'camion'));
-- un usuario sin permiso no entra
select set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
do $$ begin
    perform public.fn_campo_listas_guardar('[]');
    insert into r(prueba, ok) values ('sin permiso se rechaza', false);
exception when insufficient_privilege then insert into r(prueba, ok) values ('sin permiso se rechaza', true);
end $$;
insert into r(prueba, ok) values ('anon no puede', not has_function_privilege('anon', 'public.fn_campo_listas_guardar(jsonb)', 'execute'));
select case when ok then 'OK    ' else 'FALLA ' end || prueba from r order by n;
rollback;
