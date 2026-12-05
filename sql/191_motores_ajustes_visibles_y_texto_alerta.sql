-- =====================================================================
-- 191 · MOTORES · LOS AJUSTES DEL VISOR SE VEN + TEXTO CLARO DE LA ALERTA (2026-12-04)
-- =====================================================================
--   1) El estado de Motores trae `ajustes`: cada asiento AJUSTE_VISOR vigente (realineo automático, «Alinear con el visor», ajuste del
--      registro diario o del cambio de tanque) con fecha, cantidad con signo, quién (null = Sistema) y de dónde vino. Antes solo
--      estaban en `mot_movimientos` y nadie los veía. (`fn_fert_estado_campo_liviano` no trae movimientos de Motores: no aplica.)
--   2) El cuerpo de la alerta «descuadre_combustible» (sql/188) se explica en palabras simples y separa lo que el tanque YA traía
--      de diferencia de lo que se registró en esta operación (`_mot_esperado_tanque(tanque, sin_op)`). Números sin «.00».
--   3) Anular un registro, recepción, mantenimiento, asignación o devolución de Motores exige un motivo de 10 LETRAS (no administrador).
--   4) Las estaciones del estado traen `es_prueba` (columna prueba_de): la app ya no adivina el MODO PRUEBA por el nombre.
-- Correr DESPUÉS de la 188–190. Idempotente (marcas «191:»). Si se re-corre la 188 → re-correr la 191 (cuerpo); si se re-corre la 155/160/165/178/179/181/187/189
-- (redefinen `fn_mot_estado_campo`) → re-correr la 191 (ajustes); si se re-corre la 144/147/150/153/178 → re-correr la 191 (motivo de anular); si se re-corre la 94/98/165/187 → re-correr la 191 (es_prueba).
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
        raise exception '191: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '191: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- ---------------------------------------------------------------- 1 · ajustes en el estado
/** Números para textos: 3 -> «3», 3.5 -> «3.5» (sin «.00»). */
create or replace function public._mot_num_txt(p numeric)
returns text language sql immutable as $$
    select trim(trailing '.' from to_char(round(p, 2), 'FM999999990.99'))
$$;

/** AJUSTE_VISOR vigentes (no anulados) de los tanques de las estaciones, desde `p_desde`; máximo 60 por tanque. `quien` null = Sistema. */
create or replace function public._mot_ajustes_json(p_ests uuid[], p_desde date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'id', x.id, 'tanque_id', x.tanque_id, 'estacion_id', x.estacion_id, 'cantidad', x.cantidad, 'fecha_hora', x.fecha_hora,
               'origen', x.origen, 'quien', x.quien, 'registrado_por', x.registrado_por)) order by x.fecha_hora desc, x.id desc), '[]'::jsonb)
      from (select m.id, m.tanque_id, t.estacion_id, m.cantidad, m.fecha_hora, m.registrado_por,
                   case when m.documento_tipo = 'motor_realineo' and o.datos->>'motivo' = 'Alinear con el visor' then 'MANUAL'
                        when m.documento_tipo = 'motor_realineo' then 'AUTO'
                        when m.documento_tipo = 'motor_registro' then 'REGISTRO'
                        when m.documento_tipo = 'motor_asignacion' then 'CAMBIO_TANQUE'
                        else 'OTRO' end as origen,
                   case when m.documento_tipo = 'motor_realineo' and coalesce(o.datos->>'motivo', '') <> 'Alinear con el visor' then null
                        else pf.nombre end as quien,
                   row_number() over (partition by m.tanque_id order by m.fecha_hora desc, m.id desc) as n
              from public.mot_movimientos m
              join public.mot_tanques t on t.id = m.tanque_id
              left join public.fert_operaciones o on o.id = m.operacion_id
              left join public.perfiles pf on pf.id = m.registrado_por
             where t.estacion_id = any(p_ests)
               and m.tipo = 'AJUSTE_VISOR' and m.anula_id is null
               and m.fecha_hora >= p_desde::timestamptz
               and not exists (select 1 from public.mot_movimientos a where a.anula_id = m.id)) x
     where x.n <= 60
$$;
revoke execute on function public._mot_ajustes_json(uuid[], date) from public, anon, authenticated;

select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$'devoluciones', public._mot_devoluciones_json(v_ests, v_desde),   -- 155:devoluciones$p$,
$p$'devoluciones', public._mot_devoluciones_json(v_ests, v_desde),   -- 155:devoluciones
        'ajustes', public._mot_ajustes_json(v_ests, v_desde),   -- 191:ajustes$p$,
$p$191:ajustes$p$);

-- ---------------------------------------------------------------- 2 · esperado «sin esta operación» + cuerpo claro de la alerta
/** Igual que `_mot_esperado_tanque(tanque)` pero SIN contar las entradas (recepción, suministro, devolución) de la operación `p_sin_op`. */
create or replace function public._mot_esperado_tanque(p_tanque uuid, p_sin_op uuid)
returns numeric language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    r     record;
    v_esp numeric;
begin
    select x.id, x.fecha, x.visor_fin into r
      from public.mot_registros x
      left join public.fert_operaciones o on o.id = x.id
     where x.tanque_id = p_tanque and x.anulado_at is null
       and not coalesce('REGISTRO_HISTORICO' = any(o.observaciones), false)
     order by x.fecha desc, x.fecha_hora desc, x.id desc
     limit 1;
    if not found then
        return null;
    end if;
    -- MISMA regla que `_mot_esperado_tanque(uuid)` (188): si cambia allá, cambiar aquí
    select r.visor_fin + coalesce(sum(m.cantidad + coalesce((select sum(a.cantidad) from public.mot_movimientos a where a.anula_id = m.id), 0)), 0)
      into v_esp
      from public.mot_movimientos m
     where m.tanque_id = p_tanque and m.anula_id is null
       and m.operacion_id is distinct from p_sin_op
       and m.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO', 'DEVOLUCION_TANQUE')
       and (public._mot_dia(m.fecha_hora) > r.fecha
            or (m.tipo = 'DEVOLUCION_TANQUE' and public._mot_dia(m.fecha_hora) = r.fecha)
            or (m.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO') and public._mot_dia(m.fecha_hora) = r.fecha
                and m.creado_en > coalesce((select min(z.creado_en) from public.mot_movimientos z where z.documento_id = r.id), '-infinity'::timestamptz)));
    return v_esp;
end $$;
revoke execute on function public._mot_esperado_tanque(uuid, uuid) from public, anon, authenticated;

select pg_temp.parchar('public._mot_verificar_cuadre(uuid, uuid)',
$p$    v_cuerpo text;
begin$p$,
$p$    v_cuerpo text;
    v_entra  numeric := 0;   -- 191:vars
    v_previo numeric := 0;
    v_s2     text;
    v_s3     text := '';
begin$p$,
$p$191:vars$p$);

select pg_temp.parchar('public._mot_verificar_cuadre(uuid, uuid)',
$p$    v_cuerpo := format('%s%s gal · saldo %s, visor %s · %s. %s',
                       case when v_dif > 0 then '+' else '' end, trim(to_char(v_dif, 'FM999990.00')),
                       trim(to_char(c.saldo - v_ajuste, 'FM999990.00')), trim(to_char(c.esperado, 'FM999990.00')), v_quien,
                       case when v_ajuste <> 0 then 'Se alineó con el visor.' else 'Sin alinear.' end);$p$,
$p$    -- 191:cuerpo · en palabras simples: lo que el tanque YA traía de diferencia, lo que se registró y lo que hizo el sistema
    if p_op is not null then
        select coalesce(sum(m.cantidad), 0) into v_entra
          from public.mot_movimientos m
         where m.operacion_id = p_op and m.tanque_id = p_tanque and m.anula_id is null
           and m.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO', 'DEVOLUCION_TANQUE');
    end if;
    v_previo := (c.saldo - v_ajuste - v_entra) - coalesce(public._mot_esperado_tanque(p_tanque, p_op), c.esperado);
    if abs(v_previo) <= 0.005 then
        v_previo := 0;
    end if;
    if v_entra <> 0 and v_ajuste <> 0 and sign(v_ajuste) = -sign(v_entra) then
        v_s3 := format(' Lo que registró (%s gal) no se sumó: el visor ya lo incluía.', public._mot_num_txt(abs(v_entra)));
    end if;
    if v_previo <> 0 then
        v_s2 := format('Antes ya tenía %s gal %s frente al visor.', public._mot_num_txt(abs(v_previo)), case when v_previo > 0 then 'de más' else 'de menos' end);
    else
        v_s2 := format('Diferencia con el visor: %s gal %s.', public._mot_num_txt(abs(v_dif)), case when v_dif > 0 then 'de más' else 'de menos' end);
    end if;
    v_cuerpo := format('%s guardó un registro y el tanque no cuadra con el visor. %s%s %s', v_quien, v_s2, v_s3,
                       case when v_ajuste <> 0
                            then format('El sistema igualó el tanque al visor (ajuste de %s%s gal).', case when v_ajuste > 0 then '+' else '-' end, public._mot_num_txt(abs(v_ajuste)))
                            else 'El tanque sigue sin igualar al visor: revísalo.' end);$p$,
$p$191:cuerpo$p$);

-- ---------------------------------------------------------------- 3 · anular exige 10 LETRAS (igual que corregir, sql/189); el administrador sigue sin mínimo
select pg_temp.parchar('public._mot_op_anulacion(uuid, jsonb, timestamp with time zone, boolean)',
$p$    if v_motivo is null then
        raise exception 'Indica el motivo de la anulación.';
    end if;$p$,
$p$    if v_motivo is null then
        raise exception 'Indica el motivo de la anulación.';
    end if;
    if public._letras(v_motivo) < 10 and not public.fn_es_admin() then   -- 191:motivo
        raise exception 'Escribe el motivo de la anulación (mínimo 10 letras).';
    end if;$p$,
$p$191:motivo$p$);

select pg_temp.parchar('public._mot_op_anulacion_devolucion(uuid, jsonb, timestamp with time zone, boolean)',
$p$    if v_motivo is null then
        raise exception 'Indica el motivo de la anulación.';
    end if;$p$,
$p$    if v_motivo is null then
        raise exception 'Indica el motivo de la anulación.';
    end if;
    if public._letras(v_motivo) < 10 and not public.fn_es_admin() then   -- 191:motivo
        raise exception 'Escribe el motivo de la anulación (mínimo 10 letras).';
    end if;$p$,
$p$191:motivo$p$);

-- ---------------------------------------------------------------- 4 · la app decide «MODO PRUEBA» con la MISMA fuente que la base (estaciones_riego.prueba_de)
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$p$'custodia_estado', c.estado, 'custodia_desde', c.desde,$p$,
$p$'custodia_estado', c.estado, 'custodia_desde', c.desde, 'es_prueba', (e.prueba_de is not null),   -- 191:es_prueba$p$,
$p$191:es_prueba$p$);

select pg_temp.parchar('public.fn_fert_estado_campo_liviano(text)',
$p$'custodia_estado', c.estado, 'custodia_desde', c.desde,$p$,
$p$'custodia_estado', c.estado, 'custodia_desde', c.desde, 'es_prueba', (e.prueba_de is not null),   -- 191:es_prueba$p$,
$p$191:es_prueba$p$);
