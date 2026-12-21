-- 247: el nombre que manda AGL gana; vacío conserva. Corre en rollback, como administrador de desarrollo.
begin;
select set_config('request.jwt.claims','{"sub":"242d3401-cbc6-47b6-8272-91ce3533f24d","role":"authenticated"}',true);
set local role authenticated;
create temp table t0 as select codigo from public.materiales where origen='MARA' and fertirriego and activo limit 1;
select public.fn_fert_publicar(jsonb_build_object('materiales', jsonb_build_array(jsonb_build_object('codigo',(select codigo from t0),'descripcion','NOMBRE 247','unidad','L','grupo',null,'analisis',true)))) is not null as publica;
select case when descripcion='NOMBRE 247' then 'OK 1 nombre de AGL gana' else 'FALLA 1' end from public.materiales where codigo=(select codigo from t0);
select public.fn_fert_publicar(jsonb_build_object('materiales', jsonb_build_array(jsonb_build_object('codigo',(select codigo from t0),'descripcion','','unidad','L','grupo',null,'analisis',true)))) is not null;
select case when descripcion='NOMBRE 247' then 'OK 2 vacio conserva' else 'FALLA 2' end from public.materiales where codigo=(select codigo from t0);
rollback;
