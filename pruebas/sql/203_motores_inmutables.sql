-- 203: un registro de motores no se reescribe. Todo en rollback.
begin;
do $$
declare v_id uuid; v_ok boolean;
begin
  select id into v_id from public.mot_registros where anulado_at is null limit 1;
  if v_id is null then raise notice 'sin registros en desarrollo: solo se prueba el disparador sobre recepciones'; end if;
  if v_id is not null then
    begin
      update public.mot_registros set gastado_gal = gastado_gal + 1 where id = v_id;
      raise exception 'debía rechazar el cambio de gastado';
    exception when sqlstate 'P0001' then null; end;
    begin
      update public.mot_registros set recibido_gal = recibido_gal + 1 where id = v_id;
      raise exception 'debía rechazar el cambio de recibido';
    exception when sqlstate 'P0001' then null; end;
    update public.mot_registros set bajado_a_agl_en = now() where id = v_id;               -- permitido
    update public.mot_registros set anulado_at = now(), motivo_anulacion = 'prueba 203' where id = v_id;  -- anular permitido
    begin
      update public.mot_registros set anulado_at = null where id = v_id;
      raise exception 'debía rechazar reactivar';
    exception when sqlstate 'P0001' then null; end;
  end if;
  select id into v_id from public.mot_recepciones limit 1;
  if v_id is not null then
    begin
      update public.mot_recepciones set galones = galones + 1 where id = v_id;
      raise exception 'debía rechazar el cambio de galones';
    exception when sqlstate 'P0001' then null; end;
  end if;
  perform public._mot_recalcular_recibido(gen_random_uuid(), current_date, gen_random_uuid());
  raise notice '203 OK';
end $$;
rollback;
