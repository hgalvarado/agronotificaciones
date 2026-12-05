-- 192: pruebas con rollback. Correr: psql -v ON_ERROR_STOP=1 -q -f pruebas/sql/192_perfiles_con_registros.sql
begin;
do $t$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  v_mov bigint; v_msg text; v_ok int := 0; v_pract uuid; v_reg uuid; v_n int;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'q192a@x.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'q192b@x.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (c, 'q192c@x.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into public.perfiles (id, nombre, rol_id, activo) select x, 'Q192 ' || x, (select min(id) from roles), true from unnest(array[a,b,c]) x;

  -- 1. columnas nuevas sin registrar: debe haber 0
  select count(*) into v_n from seguridad.fn_perfil_columnas_sin_registrar();
  assert v_n = 0, '1 columnas sin registrar: ' || v_n; v_ok := v_ok + 1;

  -- 2. perfil con movimiento real de diésel NO se borra (mensaje claro, también vía auth.users)
  -- (en desarrollo todo el diésel es de práctica: se «convierte» una estación en real DENTRO de la transacción)
  select m.id into v_mov from mot_movimientos m join mot_tanques tq on tq.id = m.tanque_id
    join estaciones_riego e on e.id = tq.estacion_id where e.prueba_de is not null limit 1;
  if v_mov is not null then
    update estaciones_riego set prueba_de = null where id = (select tq.estacion_id from mot_movimientos m join mot_tanques tq on tq.id = m.tanque_id where m.id = v_mov);
  else
    select id into v_mov from mot_movimientos limit 1;
  end if;
  if v_mov is null then
    raise notice '2/3 SIN PROBAR: no hay movimiento real en esta base'; 
  else
    perform set_config('fert.libro_permitir', 'on', true);
    update mot_movimientos set registrado_por = a where id = v_mov;
    begin
      delete from public.perfiles where id = a;
      assert false, '2 se borró con registros';
    exception when sqlstate '23001' then
      get stacked diagnostics v_msg = message_text;
      assert v_msg like '%desactívala en vez de borrarla%', '2 mensaje: ' || v_msg; v_ok := v_ok + 1;
    end;
    begin
      delete from auth.users where id = a;
      assert false, '3 auth.users se borró con registros';
    exception when sqlstate '23001' then v_ok := v_ok + 1; end;
    -- desactivar sí se puede y conserva el nombre
    update public.perfiles set activo = false where id = a;
    assert (select nombre from public.perfiles where id = a) like 'Q192%', '4 nombre'; v_ok := v_ok + 1;
  end if;

  -- 5. perfil sin registros sí se borra
  delete from auth.users where id = b;
  assert not exists (select 1 from public.perfiles where id = b), '5 no se borró perfil limpio'; v_ok := v_ok + 1;

  -- 6. perfil con solo registros de PRÁCTICA (mot_registros en estación PRUEBA) sí se borra
  select r.id into v_reg from mot_registros r join estaciones_riego e on e.id = r.estacion_id where e.prueba_de is not null limit 1;
  if v_reg is null then raise notice '6 SIN PROBAR: no hay mot_registros de práctica';
  else
    update mot_registros set registrado_por = c where id = v_reg;
    assert (select reales from seguridad.fn_perfil_referencias(c) where tabla = 'public.mot_registros') = 0, '6 reales';
    delete from public.perfiles where id = c;
    assert not exists (select 1 from public.perfiles where id = c), '6 práctica no se borró'; v_ok := v_ok + 1;
  end if;
  raise notice 'OK % comprobaciones', v_ok;
end $t$;

-- 7. consulta de login/permisos de la app sin ambigüedad (embed nombrado) y fn_mis_permisos sigue existiendo
select p.id, r.nombre from perfiles p join roles r on r.id = p.rol_id limit 1;
select count(*) from pg_proc where proname = 'fn_mis_permisos';
rollback;
