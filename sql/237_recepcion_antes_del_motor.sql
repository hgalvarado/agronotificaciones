-- 237 · Combustible recibido ANTES de asignar el motor (caso MD914-A14, producción 2026-11-25: recepción 07:30, motor asignado 11:08).
-- Si en el momento de la recepción el tanque no tenía motor, queda del PRIMER motor que se asigne a ese tanque después
-- (si van a meter combustible es porque se va a asignar uno). Solo cambia a quién se atribuye el documento (mot_doc_motor):
-- los saldos del tanque, el cuadre y el visor no cambian. Idempotente. Si se re-corre la 198 → re-correr esta.
create or replace function public._mot_doc_motor_tanque(p_tanque uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n integer;
begin
    -- 237:doc-motor-siguiente
    if p_tanque is null then return 0; end if;
    with docs as (
        select r.id, 'recepcion'::text as tipo, r.tanque_id, r.fecha_hora from public.mot_recepciones r where r.tanque_id = p_tanque
        union all
        select d.id, 'devolucion', d.tanque_id, d.fecha_hora from public.mot_devoluciones d where d.tanque_id = p_tanque
    ), calc as (
        select x.id, x.tipo, x.tanque_id, x.fecha_hora,
               coalesce(
                 (select c.equipo_id from public.mot_custodias c
                   where c.tanque_id = x.tanque_id and c.ubicacion = 'ESTACION'
                     and c.desde <= x.fecha_hora and (c.hasta is null or c.hasta > x.fecha_hora)
                   order by c.desde desc, c.creado_en desc limit 1),
                 case when x.tipo = 'recepcion' then
                   (select c.equipo_id from public.mot_custodias c
                     where c.tanque_id = x.tanque_id and c.ubicacion = 'ESTACION' and c.desde > x.fecha_hora
                     order by c.desde asc, c.creado_en asc limit 1)
                 end
               ) as motor
          from docs x
    )
    insert into public.mot_doc_motor (documento_id, tipo, tanque_id, instante, motor_equipo_id)
    select id, tipo, tanque_id, fecha_hora, motor from calc
    on conflict (documento_id) do update
       set motor_equipo_id = excluded.motor_equipo_id, instante = excluded.instante, tanque_id = excluded.tanque_id, calculado_en = now()
     where mot_doc_motor.motor_equipo_id is distinct from excluded.motor_equipo_id
        or mot_doc_motor.instante is distinct from excluded.instante
        or mot_doc_motor.tanque_id is distinct from excluded.tanque_id;
    get diagnostics v_n = row_count;
    return v_n;
end $$;
revoke execute on function public._mot_doc_motor_tanque(uuid) from public, anon, authenticated;

-- Recalcula todos los tanques (pocos documentos por tanque; solo escribe lo que cambia).
do $$
declare t record;
begin
    for t in select id from public.mot_tanques loop
        perform public._mot_doc_motor_tanque(t.id);
    end loop;
end $$;
