-- =====================================================================
-- 236 · MOTORES · UNA REPARACIÓN O FALLA NO REINICIA EL CONTADOR DE MANTENIMIENTO (2026-12-20)
-- =====================================================================
-- Pedido del usuario: el mantenimiento PROGRAMADO (cambio de aceite, filtros…) reinicia el contador de horas; en cambio lo que se hace
-- por una falla o reparación (arreglar una banda, una fuga…) se REGISTRA pero NO reinicia nada, porque no es el cambio de aceite.
--   · `mot_mantenimientos.tipo`: PREVENTIVO = mantenimiento programado (reinicia) · CORRECTIVO = reparación o falla (no reinicia). Sin cambiar columnas:
--     AGL y lo ya bajado siguen igual.
--   1) `_mot_recalcular_horas`: solo el último PREVENTIVO vigente es la referencia del contador (y de `ultimo_mant_at`).
--   2) `_mot_op_mantenimiento`: reportar una reparación o falla lo puede hacer quien REGISTRA en Motores (permiso «Registrar»); el
--      mantenimiento programado sigue pidiendo «Registrar mantenimiento» (motor_mantenimiento). Mensajes en el lenguaje de campo.
--   3) «¿Quién lo hizo?» opcional se agrega a la nota («· Lo hizo: Taller X»).
--   4) se recalculan los motores (idempotente): en producción afecta solo a motores con una reparación ya anotada (1 el 2026-12-20).
-- Correr DESPUÉS de 235. Idempotente (marca «236:»). Si se re-corren 130/147/150/155 (redefinen estas funciones) → re-correr la 236.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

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
        raise exception '236: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '236: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

select pg_temp.parchar('public._mot_recalcular_horas(uuid)',
$p$    select * into m from public.mot_mantenimientos where equipo_id = p_equipo and anulado_at is null order by fecha_hora desc limit 1;$p$,
$p$    select * into m from public.mot_mantenimientos where equipo_id = p_equipo and anulado_at is null
       and tipo = 'PREVENTIVO' /* 236:solo-programado */ order by fecha_hora desc limit 1;$p$,
$p$236:solo-programado$p$);
select pg_temp.parchar('public._mot_recalcular_horas(uuid)',
$p$ultimo_mant_at = (select max(x.fecha_hora) from public.mot_mantenimientos x where x.equipo_id = p_equipo and x.anulado_at is null)$p$,
$p$ultimo_mant_at = (select max(x.fecha_hora) from public.mot_mantenimientos x where x.equipo_id = p_equipo and x.anulado_at is null and x.tipo = 'PREVENTIVO') /* 236:ultimo */$p$,
$p$236:ultimo$p$);

select pg_temp.parchar('public._mot_op_mantenimiento(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$    perform public._mot_autorizar_accion(mo.estacion_id, 'motor_mantenimiento');
    if v_tipo not in ('PREVENTIVO', 'CORRECTIVO') then
        raise exception 'Indica si el mantenimiento fue preventivo o correctivo.';
    end if;$p$,
$p$    if v_tipo not in ('PREVENTIVO', 'CORRECTIVO') then
        raise exception 'Indica si fue mantenimiento programado o una reparación/falla.';
    end if;
    -- 236:reparacion · reportar una reparación o falla lo hace quien REGISTRA; el mantenimiento programado (reinicia el contador) pide su permiso
    perform public._mot_autorizar_accion(mo.estacion_id, case when v_tipo = 'CORRECTIVO' then 'registrar' else 'motor_mantenimiento' end);
    if v_tipo = 'CORRECTIVO' and nullif(btrim(coalesce(d->>'nota', '')), '') is null then
        raise exception 'Cuenta qué se reparó o qué falla había (por ejemplo: cambié la banda, había una fuga).';
    end if;$p$,
$p$236:reparacion$p$);

-- una reparación se autoriza con SU alcance de Motores (187: Motores depende de sus permisos), no con «Ver» de Fertirriego
select pg_temp.parchar('public._mot_op_mantenimiento(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$    perform public._mot_autorizar_accion(mo.estacion_id, case when v_tipo = 'CORRECTIVO' then 'registrar' else 'motor_mantenimiento' end);$p$,
$p$    if v_tipo = 'CORRECTIVO' then   -- 236:alcance
        perform public._mot_autorizar_accion(mo.estacion_id, 'registrar', false);
        if mo.estacion_id is not null and not (public.fn_fert_puede(mo.estacion_id, 'ver') or public._campo_estacion_en_alcance('motores', 'registrar', mo.estacion_id)) then
            raise exception 'No tienes acceso a esa estación.' using errcode = '42501';
        end if;
    else
        perform public._mot_autorizar_accion(mo.estacion_id, 'motor_mantenimiento');
    end if;$p$,
$p$236:alcance$p$);

-- «¿Quién lo hizo?» (mecánico, taller…) opcional: se anota al final de la nota, sin columna nueva (AGL y lo ya bajado no cambian)
select pg_temp.parchar('public._mot_op_mantenimiento(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$nullif(btrim(coalesce(d->>'nota', '')), ''), mo.horas_desde_mant, (select auth.uid()));$p$,
$p$nullif(ltrim(btrim(coalesce(d->>'nota', '')) || case when nullif(btrim(coalesce(d->>'hecho_por', '')), '') is not null
           then ' · Lo hizo: ' || left(btrim(d->>'hecho_por'), 80) else '' end, ' ·'), ''), mo.horas_desde_mant, (select auth.uid())); /* 236:hecho-por */$p$,
$p$236:hecho-por$p$);

select public._mot_recalcular_horas(m.equipo_id) from public.mot_motores m;
