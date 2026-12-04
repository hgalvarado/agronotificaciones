-- =====================================================================
-- 179 · MOTORES · CAMBIAR EL TANQUE DE UN MOTOR A OTRO (MISMA ESTACIÓN), SIN TRASLADOS
-- =====================================================================
-- Pedido (2026-12-04): un tanque se puede cambiar de un motor a otro sin hacer traslados. Nunca dos motores en un tanque.
--   · Operación `motor_asignar` con tipo `CAMBIO_TANQUE` (sin tocar el despachador): el tanque T pasa al motor B (que ya está en la
--     MISMA estación). El motor A que lo tenía queda en la estación SIN TANQUE; el tanque anterior de B (si tenía) queda libre.
--     El diésel se queda en el tanque (sin movimientos ni ajustes): saldo y visor siguen igual. Cada motor abre un tramo de custodia nuevo.
--   · Permiso nuevo `motor_cambiar_tanque` en la pantalla `motores` (SIN concesiones: el administrador y «Configurar» siempre pueden).
--   · Se guarda en `mot_asignaciones` (id de la operación, equipo = B) con `antes` completo (incluye al motor A); «Anular» lo deshace
--     (restaura a los dos motores, los tanques y las custodias por el disparador existente) si ninguno tiene movimientos posteriores.
--   · El estado del teléfono trae `permisos.motor_cambiar_tanque`.
-- Correr DESPUÉS de la 130, 138, 147, 153, 160, 178. Idempotente (marcas «179:»).
-- ORDEN: si se re-corre 130/147/150/153/160/178 → re-correr la 179.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- ---------------------------------------------------------------- (a) permiso y tipo de movimiento
insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel) values
    ('motor_cambiar_tanque', 'Cambiar tanque de motor', 'Motores: pasar el tanque de un motor a otro de la misma estación (sin traslado; el diésel se queda en el tanque).', 128, true, 2)
on conflict (codigo) do update
set nombre = excluded.nombre, descripcion = excluded.descripcion, escribe = excluded.escribe;

update public.pantallas
   set acciones = array_append(acciones, 'motor_cambiar_tanque')
 where codigo = 'motores' and not ('motor_cambiar_tanque' = any(acciones));

alter table public.mot_asignaciones drop constraint if exists mot_asignaciones_tipo_check;
alter table public.mot_asignaciones add constraint mot_asignaciones_tipo_check
    check (tipo = any (array['INSTALADO', 'TRASLADADO', 'RETIRADO', 'AL_TALLER', 'DE_VUELTA', 'CAMBIO_TANQUE']));

-- ---------------------------------------------------------------- (b) la operación
create or replace function public._mot_cambio_tanque(p_id uuid, d jsonb, p_creado timestamptz)
returns text[]
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_b      uuid := public._fert_uuid(d->>'equipo_id');          -- el motor que recibe el tanque
    v_t      uuid := public._fert_uuid(d->>'tanque_id');
    v_fecha  timestamptz := coalesce(nullif(btrim(coalesce(d->>'fecha_hora', '')), '')::timestamptz, p_creado);
    v_motivo text := coalesce(nullif(btrim(coalesce(d->>'motivo', '')), ''), 'Cambio de tanque');
    mb       public.mot_motores%rowtype;
    ma       public.mot_motores%rowtype;
    t        public.mot_tanques%rowtype;
    v_a      uuid;
    v_viejo  uuid;                                                -- el tanque que B tenía antes
    v_tanques jsonb := '[]'::jsonb;
    v_antes  jsonb;
begin
    if v_b is null or v_t is null then
        raise exception 'Elige el tanque y el motor que lo va a usar.';
    end if;
    if v_fecha > now() + interval '5 minutes' then
        raise exception 'El cambio no puede ser en el futuro.';
    end if;
    select * into t from public.mot_tanques where id = v_t and activo for update;
    if not found then
        raise exception 'Ese tanque no existe o ya no está activo.';
    end if;
    perform public._mot_autorizar_accion(t.estacion_id, 'motor_cambiar_tanque');
    select * into mb from public.mot_motores where equipo_id = v_b for update;
    if not found then
        raise exception 'El motor no está en el catálogo de motores (AGL). Actualiza la aplicación.';
    end if;
    if mb.estado <> 'EN_ESTACION' or mb.estacion_id is distinct from t.estacion_id then
        raise exception 'El motor tiene que estar instalado en la misma estación del tanque.';
    end if;
    v_a := t.motor_equipo_id;
    if v_a = v_b then
        raise exception 'Ese tanque ya es el de este motor.';
    end if;
    if v_a is not null then
        select * into ma from public.mot_motores where equipo_id = v_a for update;
    end if;

    -- lo que había antes (para poder anular): el tanque de destino va PRIMERO
    v_tanques := jsonb_build_array(jsonb_build_object('id', t.id, 'estacion_id', t.estacion_id, 'motor_equipo_id', t.motor_equipo_id, 'activo', t.activo));
    select x.id into v_viejo from public.mot_tanques x where x.motor_equipo_id = v_b and x.activo and x.id <> v_t for update;
    if v_viejo is not null then
        v_tanques := v_tanques || (select jsonb_build_object('id', x.id, 'estacion_id', x.estacion_id, 'motor_equipo_id', x.motor_equipo_id, 'activo', x.activo)
                                     from public.mot_tanques x where x.id = v_viejo);
    end if;
    v_antes := jsonb_build_object(
        'motor', jsonb_build_object('estado', mb.estado, 'estacion_id', mb.estacion_id, 'tanque_id', mb.tanque_id, 'horas_desde_mant', mb.horas_desde_mant),
        'otro_motor', case when v_a is null then null
                           else jsonb_build_object('equipo_id', v_a, 'estado', ma.estado, 'estacion_id', ma.estacion_id, 'tanque_id', ma.tanque_id) end,
        'tanques', v_tanques, 'tanque_creado', null);

    -- el tanque anterior de B queda libre; T pasa a B; A queda sin tanque (el diésel no se toca)
    if v_viejo is not null then
        update public.mot_tanques set motor_equipo_id = null where id = v_viejo;
    end if;
    update public.mot_tanques set motor_equipo_id = v_b where id = v_t;
    if v_a is not null then
        update public.mot_motores set tanque_id = null where equipo_id = v_a;
    end if;
    update public.mot_motores set tanque_id = v_t where equipo_id = v_b;

    -- tramos de custodia: se cierra el abierto de cada motor y se abre el nuevo (A sin tanque, B con T)
    update public.mot_custodias
       set hasta = v_fecha, horo_salida = coalesce(case equipo_id when v_b then mb.horo_ultimo else ma.horo_ultimo end, horo_salida), asignacion_salida = p_id
     where hasta is null and equipo_id in (v_b, coalesce(v_a, v_b));
    insert into public.mot_custodias (equipo_id, ubicacion, estacion_id, tanque_id, desde, horo_entrada, asignacion_entrada)
    values (v_b, 'ESTACION', t.estacion_id, v_t, v_fecha, mb.horo_ultimo, p_id);
    if v_a is not null then
        insert into public.mot_custodias (equipo_id, ubicacion, estacion_id, tanque_id, desde, horo_entrada, asignacion_entrada)
        values (v_a, 'ESTACION', t.estacion_id, null, v_fecha, ma.horo_ultimo, p_id);
    end if;

    insert into public.mot_asignaciones
        (id, equipo_id, tipo, estacion_origen, estacion_destino, tanque_id, fecha_hora, motivo, antes, registrado_por, observacion)
    values
        (p_id, v_b, 'CAMBIO_TANQUE', t.estacion_id, t.estacion_id, v_t, v_fecha, v_motivo, v_antes, (select auth.uid()),
         nullif(btrim(coalesce(d->>'observacion', '')), ''));
    update public.fert_operaciones set estacion_id = t.estacion_id where id = p_id;
    return '{}'::text[];
end $$;
revoke execute on function public._mot_cambio_tanque(uuid, jsonb, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------- (c) parches
create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
    v_nuevo text := replace(p_nuevo, E'\r\n', E'\n');
    v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n   integer;
begin
    if position(p_marca in v_def) > 0 then
        return;
    end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '179: en % se esperaba 1 aparición de «%» y hay % (¿faltan la 130, 147, 160 o 178?)', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '179: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- el despachador de asignaciones conoce el tipo nuevo
select pg_temp.parchar('public._mot_op_asignar(uuid, jsonb, timestamptz, boolean, uuid)',
$p$    if v_tipo in ('REEMPLAZO', 'REEMPLAZO_FIN') then$p$,
$p$    if v_tipo = 'CAMBIO_TANQUE' then   -- 179:cambio
        return public._mot_cambio_tanque(p_id, d, p_creado);
    end if;
    if v_tipo in ('REEMPLAZO', 'REEMPLAZO_FIN') then$p$,
$p$179:cambio$p$);

-- anular: el otro motor no puede tener movimientos posteriores, y se restaura junto con el primero
select pg_temp.parchar('public._mot_op_anulacion(uuid, jsonb, timestamptz, boolean)',
$p$    -- revertir el libro del tanque
$p$,
$p$    if v_tipo = 'motor_asignacion' and a.tipo = 'CAMBIO_TANQUE' and nullif(a.antes->'otro_motor'->>'equipo_id', '') is not null then   -- 179:previo
        if exists (select 1 from public.mot_asignaciones z where z.equipo_id = (a.antes->'otro_motor'->>'equipo_id')::uuid and z.anulado_at is null and z.id <> a.id
                      and (z.fecha_hora, z.creado_en) > (a.fecha_hora, a.creado_en))
           or exists (select 1 from public.mot_registros r where r.equipo_id = (a.antes->'otro_motor'->>'equipo_id')::uuid and r.anulado_at is null
                         and r.fecha > public._mot_dia(a.fecha_hora)) then
            raise exception 'El motor que tenía el tanque ya tiene movimientos o registros posteriores: anúlalos primero.';
        end if;
    end if;
    -- revertir el libro del tanque
$p$,
$p$179:previo$p$);

select pg_temp.parchar('public._mot_op_anulacion(uuid, jsonb, timestamptz, boolean)',
$p$        update public.mot_asignaciones set anulado_at = now(), anulado_por = (select auth.uid()), motivo_anulacion = v_motivo where id = v_doc;
        perform public._mot_recalcular_horas(a.equipo_id);$p$,
$p$        if a.tipo = 'CAMBIO_TANQUE' and nullif(a.antes->'otro_motor'->>'equipo_id', '') is not null then   -- 179:restaurar
            update public.mot_motores
               set estado = coalesce(a.antes->'otro_motor'->>'estado', 'EN_ESTACION'),
                   estacion_id = nullif(a.antes->'otro_motor'->>'estacion_id', '')::uuid,
                   tanque_id = nullif(a.antes->'otro_motor'->>'tanque_id', '')::uuid
             where equipo_id = (a.antes->'otro_motor'->>'equipo_id')::uuid;
        end if;
        update public.mot_asignaciones set anulado_at = now(), anulado_por = (select auth.uid()), motivo_anulacion = v_motivo where id = v_doc;
        perform public._mot_recalcular_horas(a.equipo_id);$p$,
$p$179:restaurar$p$);

-- estado del teléfono: el permiso nuevo
select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$            'motor_recibir', v_rec,$p$,
$p$            'motor_cambiar_tanque', public.fn_es_admin() or public.fn_tiene_permiso('motores', 'configurar') or public.fn_tiene_permiso('motores', 'motor_cambiar_tanque'),   /* 179:permiso */
            'motor_recibir', v_rec,$p$,
$p$179:permiso$p$);
