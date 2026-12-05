-- =====================================================================
-- 193 · MOTORES · UNA SOLA EXPLICACIÓN DEL CUADRE + LA CORRECCIÓN CONSERVA EL ORDEN + REGISTRO DE PERSONAS DERIVADO (2026-12-04)
-- =====================================================================
-- Causas raíz que arregla (QA 2.ª pasada, F1–F7):
--   B) DINERO (F4). Corregir un registro diario (o una recepción) re-guardaba el documento con hora de guardado NUEVA. La regla 186
--      («una recepción del MISMO día suma si se guardó DESPUÉS del registro») comparaba esa hora nueva: una recepción guardada después
--      del registro original pasaba a «ya dentro del visor» y el saldo bajaba (100 → 80 con el fixture propio). Ahora:
--        · `_mot_momento_doc(doc)`: el momento de un documento es el de su ORIGINAL (sigue la cadena `corrige_id`).
--        · `_mot_entradas_tras(tanque, fecha, momento, sin_op)`: la ÚNICA regla «qué entradas van después del visor» (antes estaba
--          copiada en 3 funciones). La usan `_mot_realinear_tanque`, `_mot_esperado_tanque` (las dos firmas) y el registro diario.
--        · El registro diario compara su visor inicial contra el saldo SIN las entradas posteriores (antes metía un ajuste −N que
--          el realineo devolvía +N, y marcaba VISOR_MENOR_QUE_SALDO en falso).
--        · El estado de Motores manda como `recibido_en` ese mismo momento (el teléfono aplica la misma regla).
--   A) UNA explicación del cuadre (F1, F3, F5): `_mot_cuadre_explicacion(tanque, op)` devuelve campos (saldo antes/después, cambio
--      del tanque, recibido, dentro del visor, ajuste contable, visor y su fecha, autor, tipo de operación y verbo). Se guarda en la
--      alerta (`alertas.datos`), arma el cuerpo corto (cabe en 140: nunca se corta) y el aviso ámbar al autor (CUADRE_AJUSTADO con
--      los mismos números). La cifra titular es cuánto cambió el tanque; el ajuste queda en el detalle.
--      Los ajustes del Historial traen `por` y `por_tipo` (quién originó el ajuste automático): «Sistema (por recepción de X)».
--   E) (F7) El caso del QA NO era un hueco: `fert_relevos.registrado_por` ya estaba registrado; el admin borrado solo tenía relevos de
--      estaciones de PRÁCTICA (regla de la 192: borrable). Igual, `seguridad.fn_perfil_columnas_sin_registrar()` ahora se deriva de los
--      DATOS: toda columna uuid de public/seguridad cuyos valores coinciden con ids de personas (o con nombre de persona), sin FK a
--      perfiles/auth y fuera del registro, se informa. Además se registran las que faltaban.
-- Correr DESPUÉS de 154 y 186–192. Idempotente (marcas «193:»). Orden completo: 154 → … → 186 → 187 → 188 → 189 → 190 → 191 → 192 → 193.
-- Re-correr la 193 si se re-corre: 154 (fn_alertas_listar, 193:listar), 155/186/188/191 (redefinen realineo, esperado, verificar cuadre o ajustes), 190 (aviso), 130/140/144/
-- 147/150/153/178/184/189 (redefinen el registro diario), 155/160/165/178/179/181/187/189/191 (redefinen fn_mot_estado_campo), 192.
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
        raise exception '193: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '193: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- ---------------------------------------------------------------- B1 · momento de un documento (el de su original)
/** Momento en que se guardó el documento ORIGINAL (sigue `corrige_id`): primer movimiento del libro, o cuando llegó a la base. */
create or replace function public._mot_momento_doc(p_doc uuid)
returns timestamptz language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v   uuid := p_doc;
    c   uuid;
    n   integer := 0;
begin
    if p_doc is null then
        return '-infinity'::timestamptz;
    end if;
    loop
        select public._fert_uuid(coalesce(o.datos->>'corrige_id', '')) into c from public.fert_operaciones o where o.id = v;
        exit when c is null or c = v or n >= 20;
        v := c;
        n := n + 1;
    end loop;
    return coalesce((select min(z.creado_en) from public.mot_movimientos z where z.documento_id = v),
                    (select o.recibido_en from public.fert_operaciones o where o.id = v),
                    (select min(z.creado_en) from public.mot_movimientos z where z.documento_id = p_doc),
                    '-infinity'::timestamptz);
end $$;
revoke execute on function public._mot_momento_doc(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- B2 · la ÚNICA regla «entradas después del visor»
/**
 * Entradas al tanque (recepción, suministro, devolución; netas de anulaciones) que van DESPUÉS del visor de un registro del día
 * `p_fecha` guardado en `p_momento`: las de días posteriores; las devoluciones del mismo día (se hacen tras la lectura); y las
 * recepciones/suministros del mismo día guardados después del registro (regla 186). Sin contar la operación `p_sin_op`.
 */
create or replace function public._mot_entradas_tras(p_tanque uuid, p_fecha date, p_momento timestamptz, p_sin_op uuid default null)
returns numeric language sql stable security definer set search_path = public, pg_temp as $$
    select coalesce(sum(m.cantidad + coalesce((select sum(a.cantidad) from public.mot_movimientos a where a.anula_id = m.id), 0)), 0)
      from public.mot_movimientos m
     where m.tanque_id = p_tanque and m.anula_id is null
       and m.operacion_id is distinct from p_sin_op
       and m.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO', 'DEVOLUCION_TANQUE')
       and case
             when public._mot_dia(m.fecha_hora) > p_fecha then true
             when public._mot_dia(m.fecha_hora) < p_fecha then false
             when m.tipo = 'DEVOLUCION_TANQUE' then true                                    -- 155:realinear
             else (case when m.documento_id is null then m.creado_en
                        else public._mot_momento_doc(m.documento_id) end) > p_momento        -- 186:mismo-dia · 193:orden
           end
$$;
revoke execute on function public._mot_entradas_tras(uuid, date, timestamptz, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- B3 · realineo y esperado usan la regla única
create or replace function public._mot_realinear_tanque(p_tanque uuid, p_op uuid default null)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
-- 193:regla-unica · (incluye 155:realinear y 186:mismo-dia a través de _mot_entradas_tras)
declare
    r      record;
    v_esp  numeric;
    v_dif  numeric;
    v_mat  uuid;
    v_op   uuid := p_op;
begin
    if p_tanque is null then
        return 0;
    end if;
    if coalesce(current_setting('mot.sin_recalculo', true), '') = 'on' then
        return 0;
    end if;
    select x.id, x.fecha, x.visor_fin into r
      from public.mot_registros x
      left join public.fert_operaciones o on o.id = x.id
     where x.tanque_id = p_tanque and x.anulado_at is null
       and not coalesce('REGISTRO_HISTORICO' = any(o.observaciones), false)
     order by x.fecha desc, x.fecha_hora desc, x.id desc
     limit 1;
    if not found then
        return 0;   -- sin registro vigente no hay visor contra el cual alinear
    end if;
    v_esp := r.visor_fin + public._mot_entradas_tras(p_tanque, r.fecha, public._mot_momento_doc(r.id));
    v_dif := public._mot_saldo_actual(p_tanque) - v_esp;
    if abs(v_dif) <= 0.005 then
        return 0;
    end if;
    v_mat := coalesce((select t.material_id from public.mot_tanques t where t.id = p_tanque),
                      (select c.material_diesel_id from public.mot_bajada_config c where c.id));
    if v_mat is null then
        return 0;
    end if;
    if v_op is null then
        v_op := public._mot_op_realineo('Realineo del tanque con el visor');
    end if;
    perform public._mot_mover(v_op, p_tanque, v_mat, 'AJUSTE_VISOR', -v_dif, now(), 'motor_realineo', null);
    return -v_dif;
end $$;
revoke execute on function public._mot_realinear_tanque(uuid, uuid) from public, anon, authenticated;

/** Último registro vigente (no histórico) del tanque. */
create or replace function public._mot_ultimo_registro(p_tanque uuid)
returns table (id uuid, fecha date, visor_fin numeric) language sql stable security definer set search_path = public, pg_temp as $$
    select x.id, x.fecha, x.visor_fin
      from public.mot_registros x
      left join public.fert_operaciones o on o.id = x.id
     where x.tanque_id = p_tanque and x.anulado_at is null
       and not coalesce('REGISTRO_HISTORICO' = any(o.observaciones), false)
     order by x.fecha desc, x.fecha_hora desc, x.id desc
     limit 1
$$;
revoke execute on function public._mot_ultimo_registro(uuid) from public, anon, authenticated;

create or replace function public._mot_esperado_tanque(p_tanque uuid)
returns numeric language sql stable security definer set search_path = public, pg_temp as $$
    -- 193:regla-unica
    select r.visor_fin + public._mot_entradas_tras(p_tanque, r.fecha, public._mot_momento_doc(r.id))
      from public._mot_ultimo_registro(p_tanque) r
$$;
revoke execute on function public._mot_esperado_tanque(uuid) from public, anon, authenticated;

create or replace function public._mot_esperado_tanque(p_tanque uuid, p_sin_op uuid)
returns numeric language sql stable security definer set search_path = public, pg_temp as $$
    -- 193:regla-unica · sin las entradas de la operación p_sin_op
    select r.visor_fin + public._mot_entradas_tras(p_tanque, r.fecha, public._mot_momento_doc(r.id), p_sin_op)
      from public._mot_ultimo_registro(p_tanque) r
$$;
revoke execute on function public._mot_esperado_tanque(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- B4 · registro diario: visor inicial contra el saldo SIN entradas posteriores
select pg_temp.parchar('public._mot_op_registro_diario(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$            v_saldo := public._mot_saldo_actual(v_tanque);$p$,
$p$            v_saldo := public._mot_saldo_actual(v_tanque)
                       - public._mot_entradas_tras(v_tanque, v_fecha, public._mot_momento_doc(p_id));   -- 193:saldo-base$p$,
$p$193:saldo-base$p$);

-- ---------------------------------------------------------------- B5 · el estado manda el momento del original
select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$'recibido_en', o.recibido_en,   -- 189:recibido_en$p$,
$p$'recibido_en', case when o.datos ? 'corrige_id' then public._mot_momento_doc(r.id) else o.recibido_en end,   -- 189:recibido_en · 193:orden$p$,
$p$193:orden$p$);

select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$'recibido_en', ro.recibido_en,   -- 189:recepcion-recibido_en$p$,
$p$'recibido_en', case when ro.datos ? 'corrige_id' then public._mot_momento_doc(r.id) else ro.recibido_en end,   -- 189:recepcion-recibido_en · 193:orden-rec$p$,
$p$193:orden-rec$p$);

-- ---------------------------------------------------------------- A1 · la explicación única
alter table public.alertas add column if not exists datos jsonb;   -- 193:datos · campos de la explicación (la app los muestra)

/** Fecha dd/mm/aaaa. */
create or replace function public._mot_dm(p date)
returns text language sql immutable as $$ select to_char(p, 'DD/MM/YYYY') $$;

/**
 * Explicación del cuadre de un tanque tras la operación `p_op` (todos los números salen de aquí):
 *   operacion (recepcion | registro_diario | devolucion | anulacion | correccion_recepcion | correccion_registro | cambio_tanque |
 *   mantenimiento | retiro | alinear | otra), verbo, autor (quien guardó; null = Sistema), autor_id, a_nombre_de (si registró por otra), tanque, saldo_antes, saldo_despues,
 *   cambio (= después − antes: la cifra titular), recibido (lo que la operación declaró que entra; devolución en negativo),
 *   dentro_visor (galones de esa entrada que el visor ya incluía y no se suman), ajuste (lo que el sistema asentó para igualar
 *   al visor), visor (lo que el visor dice que debe haber), visor_fecha, diferencia (lo que queda sin cuadrar).
 */
create or replace function public._mot_cuadre_explicacion(p_tanque uuid, p_op uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    o        record;
    v_nombre text;
    c        record;
    r        record;
    v_cambio numeric := 0;
    v_ajuste numeric := 0;
    v_entra  numeric := 0;
    v_tras   numeric := 0;
    v_dentro numeric := 0;
    v_oper   text;
    v_verbo  text;
    v_autor  uuid;
begin
    select t.nombre into v_nombre from public.mot_tanques t where t.id = p_tanque;
    select x.tipo, x.perfil_id, x.en_nombre_de, x.datos into o from public.fert_operaciones x where x.id = p_op;
    select coalesce(sum(m.cantidad), 0),
           coalesce(sum(m.cantidad) filter (where m.tipo = 'AJUSTE_VISOR'), 0),
           coalesce(sum(m.cantidad) filter (where m.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO', 'DEVOLUCION_TANQUE') and m.anula_id is null), 0)
      into v_cambio, v_ajuste, v_entra
      from public.mot_movimientos m
     where m.operacion_id = p_op and m.tanque_id = p_tanque;
    select * into c from public._mot_cuadre_tanque(p_tanque);
    select * into r from public._mot_ultimo_registro(p_tanque);
    -- de lo que entró con esta operación, cuánto quedó DESPUÉS del visor (suma) y cuánto ya estaba dentro (no suma)
    if r.id is not null and v_entra > 0 then
        v_tras := public._mot_entradas_tras(p_tanque, r.fecha, public._mot_momento_doc(r.id))
                - public._mot_entradas_tras(p_tanque, r.fecha, public._mot_momento_doc(r.id), p_op);
        v_dentro := greatest(v_entra - v_tras, 0);
    end if;
    v_oper := case
        when o.tipo = 'diesel_recibir' and o.datos ? 'corrige_id' then 'correccion_recepcion'
        when o.tipo = 'diesel_recibir' then 'recepcion'
        when o.tipo = 'motor_registro_diario' and o.datos ? 'corrige_id' then 'correccion_registro'
        when o.tipo = 'motor_registro_diario' then 'registro_diario'
        when o.tipo = 'diesel_devolver' then 'devolucion'
        when o.tipo = 'anulacion' then 'anulacion'
        when o.tipo = 'motor_asignar' then 'cambio_tanque'
        when o.tipo = 'motor_mantenimiento' then 'mantenimiento'
        when o.tipo = 'motor_retiro' then 'retiro'
        when o.tipo = 'motor_realineo' then 'alinear'
        else 'otra' end;
    v_verbo := case v_oper
        when 'recepcion' then 'Recepción' when 'correccion_recepcion' then 'Corrección de recepción'
        when 'registro_diario' then 'Registro del día' when 'correccion_registro' then 'Corrección del registro'
        when 'devolucion' then 'Devolución' when 'anulacion' then 'Anulación' when 'cambio_tanque' then 'Cambio de tanque'
        when 'mantenimiento' then 'Mantenimiento' when 'retiro' then 'Retiro del motor' when 'alinear' then 'Alinear con el visor'
        else 'Operación' end;
    -- autor = quien GUARDÓ (el aviso ámbar le llega a esa persona); si registró a nombre de otra, va aparte
    v_autor := nullif(o.perfil_id, '00000000-0000-0000-0000-000000000000'::uuid);
    return jsonb_strip_nulls(jsonb_build_object(
        'operacion', v_oper, 'verbo', v_verbo,
        'autor_id', v_autor, 'autor', (select pf.nombre from public.perfiles pf where pf.id = v_autor),
        'a_nombre_de', case when o.en_nombre_de is distinct from o.perfil_id then (select pf.nombre from public.perfiles pf where pf.id = o.en_nombre_de) end,
        'tanque_id', p_tanque, 'tanque', v_nombre,
        'saldo_antes', round(c.saldo - v_cambio, 2), 'saldo_despues', round(c.saldo, 2), 'cambio', round(v_cambio, 2),
        'recibido', round(v_entra, 2), 'dentro_visor', round(v_dentro, 2), 'ajuste', round(v_ajuste, 2),
        'visor', round(c.esperado, 2), 'visor_fecha', r.fecha, 'diferencia', round(c.diferencia, 2)));
end $$;
revoke execute on function public._mot_cuadre_explicacion(uuid, uuid) from public, anon, authenticated;

/** Texto corto de la alerta / aviso (≤ 140 caracteres, nunca se corta a la mitad: se quitan partes enteras). */
create or replace function public._mot_cuadre_texto(e jsonb)
returns text language plpgsql immutable as $$
declare
    v_t     text := coalesce(e->>'tanque', 'Tanque');
    v_quien text := coalesce(e->>'verbo', 'Operación') || ' de ' || coalesce(e->>'autor', 'Sistema')
                    || coalesce(' (a nombre de ' || (e->>'a_nombre_de') || ')', '');
    v_cab   text;
    v_vis   text := '';
    v_dentro text := '';
    v_txt   text;
    n       numeric;
begin
    if coalesce((e->>'ajuste')::numeric, 0) <> 0 then
        n := (e->>'cambio')::numeric;
        if abs(n) < 0.005 then
            v_cab := format('%s: sigue en %s gal.', v_t, public._mot_num_txt((e->>'saldo_despues')::numeric));
        else
            v_cab := format('%s: %s → %s gal (%s%s).', v_t, public._mot_num_txt((e->>'saldo_antes')::numeric),
                            public._mot_num_txt((e->>'saldo_despues')::numeric), case when n > 0 then '+' else '−' end, public._mot_num_txt(abs(n)));
        end if;
        v_vis := case when e ? 'visor_fecha' then format(' Igualado al visor del %s.', public._mot_dm((e->>'visor_fecha')::date)) else ' Igualado al visor.' end;
        if coalesce((e->>'dentro_visor')::numeric, 0) > 0 then
            v_dentro := format(' %s gal ya estaban en el visor.', public._mot_num_txt((e->>'dentro_visor')::numeric));
        end if;
    else
        n := (e->>'diferencia')::numeric;
        v_cab := format('%s: tiene %s gal y el visor dice %s (%s %s gal).', v_t, public._mot_num_txt((e->>'saldo_despues')::numeric),
                        public._mot_num_txt((e->>'visor')::numeric), case when n < 0 then 'faltan' else 'sobran' end, public._mot_num_txt(abs(n)));
    end if;
    v_txt := v_cab || v_vis || v_dentro || ' ' || v_quien || '.';
    if char_length(v_txt) > 140 then v_txt := v_cab || v_vis || ' ' || v_quien || '.'; end if;
    if char_length(v_txt) > 140 then v_txt := v_cab || ' ' || v_quien || '.'; end if;
    if char_length(v_txt) > 140 then v_txt := v_cab; end if;
    if char_length(v_txt) > 140 then v_txt := left(v_txt, 139) || '…'; end if;
    return v_txt;
end $$;

-- ---------------------------------------------------------------- A2 · la alerta usa la explicación (reemplaza el cuerpo de 188/191)
create or replace function public._mot_verificar_cuadre(p_tanque uuid, p_op uuid default null)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
-- 193:explicacion · (reemplaza el cuerpo de 188:verificar y 191:cuerpo/191:vars; misma decisión de alertar)
declare
    t        public.mot_tanques%rowtype;
    c        record;
    v_clave  text := 'cuadre|' || coalesce(p_tanque::text, '');
    v_ajuste numeric := 0;
    v_dif    numeric;
    v_prev   record;
    v_exento boolean;
    v_exp    jsonb;
begin
    if p_tanque is null then
        return 0;
    end if;
    select * into t from public.mot_tanques where id = p_tanque;
    if not found then
        return 0;
    end if;
    select * into c from public._mot_cuadre_tanque(p_tanque);
    if c.esperado is null then
        return 0;   -- sin registro diario vigente no hay visor contra el cual comparar
    end if;
    if p_op is not null then
        select coalesce(sum(m.cantidad), 0) into v_ajuste
          from public.mot_movimientos m
         where m.operacion_id = p_op and m.tanque_id = p_tanque and m.tipo = 'AJUSTE_VISOR' and m.anula_id is null;
    end if;
    -- diferencia ANTES de alinear: lo que quedó sin cuadrar menos lo que se asentó para cuadrarlo
    v_dif := c.diferencia - v_ajuste;
    if abs(v_dif) <= 0.005 then
        v_dif := 0;
    end if;
    if v_dif = 0 then
        update public.alertas set estado = 'resuelta', resuelta_at = now()
         where clave = v_clave and estado = 'abierta';
        return 0;
    end if;
    v_exento := public.fn_es_admin() or public.fn_tiene_permiso('motores', 'motor_sin_alerta_cuadre');
    if v_exento or t.estacion_id is null or public._fert_es_prueba(t.estacion_id) then
        return v_dif;
    end if;

    v_exp := case when p_op is null
                  then jsonb_strip_nulls(jsonb_build_object('operacion', 'otra', 'verbo', 'Revisión', 'tanque_id', t.id, 'tanque', t.nombre,
                         'saldo_antes', round(c.saldo, 2), 'saldo_despues', round(c.saldo, 2), 'cambio', 0, 'recibido', 0, 'dentro_visor', 0,
                         'ajuste', 0, 'visor', round(c.esperado, 2), 'diferencia', round(c.diferencia, 2),
                         'visor_fecha', (select r.fecha from public._mot_ultimo_registro(t.id) r)))
                  else public._mot_cuadre_explicacion(p_tanque, p_op) end;
    v_exp := v_exp || jsonb_build_object('sin_cuadrar', round(v_dif, 2));

    select a.id, a.estado, a.destino->>'diferencia' as dif into v_prev from public.alertas a where a.clave = v_clave;
    perform public._alerta_emitir(jsonb_build_object(
        'clave', v_clave, 'tipo', 'descuadre_combustible', 'gravedad', 'alta',
        'titulo', 'Descuadre en ' || t.nombre,
        'cuerpo', public._mot_cuadre_texto(v_exp),
        'destino', jsonb_build_object('pantalla', 'motores', 'pestana', 'tanques', 'estacion_id', t.estacion_id::text, 'tanque_id', t.id::text,
                                      'diferencia', trim(to_char(v_dif, 'FM999990.00')))));
    update public.alertas set datos = v_exp where clave = v_clave;
    if v_prev.id is not null and v_prev.estado = 'abierta' and v_prev.dif is distinct from trim(to_char(v_dif, 'FM999990.00')) then
        update public.alertas
           set notificada_at = null, despacho_inicio = null, reenviar = true, creada_at = now(), reaperturas = reaperturas + 1
         where id = v_prev.id;
        perform public._alerta_disparar();
    end if;
    return v_dif;
exception when others then
    raise warning '193: no se pudo verificar el cuadre de %: % (%)', p_tanque, sqlerrm, sqlstate;
    return 0;   -- una falla de la alerta NUNCA debe rechazar el registro del campo
end $$;
revoke execute on function public._mot_verificar_cuadre(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- A3 · aviso ámbar al autor con los MISMOS números
-- Observación: CUADRE_AJUSTADO|<tanque>|<cambio>|<antes>|<después>|<dd/mm/aaaa del visor>|<gal dentro del visor>  (la app lee también el formato viejo de 3 partes)
create or replace function public._mot_obs_cuadre_ajustado(p_op uuid, p_datos jsonb default '{}'::jsonb)
returns text[] language plpgsql security definer set search_path = public, pg_temp as $$
-- 193:aviso · reemplaza la versión de la 190 (misma regla de quién lo recibe)
declare
    x     record;
    e     jsonb;
    v_obs text[] := '{}';
begin
    if public.fn_es_admin() or public.fn_tiene_permiso('motores', 'motor_sin_alerta_cuadre') then
        return v_obs;
    end if;
    for x in
        select t.id, t.nombre, t.estacion_id, sum(m.cantidad) as aj
          from public.mot_movimientos m
          join public.mot_tanques t on t.id = m.tanque_id
         where m.operacion_id = p_op and m.tipo = 'AJUSTE_VISOR' and m.anula_id is null
         group by t.id, t.nombre, t.estacion_id
    loop
        if abs(x.aj) > 0.005 and x.estacion_id is not null and not public._fert_es_prueba(x.estacion_id) then
            e := public._mot_cuadre_explicacion(x.id, p_op);
            v_obs := v_obs || ('CUADRE_AJUSTADO|' || replace(x.nombre, '|', '/') || '|' || trim(to_char((e->>'cambio')::numeric, 'FM999990.00'))
                               || '|' || trim(to_char((e->>'saldo_antes')::numeric, 'FM999990.00'))
                               || '|' || trim(to_char((e->>'saldo_despues')::numeric, 'FM999990.00'))
                               || '|' || coalesce(public._mot_dm((e->>'visor_fecha')::date), '')
                               || '|' || trim(to_char(coalesce((e->>'dentro_visor')::numeric, 0), 'FM999990.00')));
        end if;
    end loop;
    return v_obs;
exception when others then
    raise warning '193: aviso de cuadre de la operación %: % (%)', p_op, sqlerrm, sqlstate;
    return '{}';   -- informativo: nunca rechaza el registro
end $$;
revoke execute on function public._mot_obs_cuadre_ajustado(uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- A4 · ajustes del Historial: quién originó el ajuste automático
create or replace function public._mot_ajustes_json(p_ests uuid[], p_desde date)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
    -- 193:por · (versión de la 191 + `por`/`por_tipo`: la persona cuya operación hizo que el sistema ajustara)
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'id', x.id, 'tanque_id', x.tanque_id, 'estacion_id', x.estacion_id, 'cantidad', x.cantidad, 'fecha_hora', x.fecha_hora,
               'origen', x.origen, 'quien', x.quien, 'registrado_por', x.registrado_por, 'por', x.por, 'por_tipo', x.por_tipo))
               order by x.fecha_hora desc, x.id desc), '[]'::jsonb)
      from (select m.id, m.tanque_id, t.estacion_id, m.cantidad, m.fecha_hora, m.registrado_por,
                   case when m.documento_tipo = 'motor_realineo' and o.datos->>'motivo' = 'Alinear con el visor' then 'MANUAL'
                        when m.documento_tipo = 'motor_realineo' then 'AUTO'
                        when m.documento_tipo = 'motor_registro' then 'REGISTRO'
                        when m.documento_tipo = 'motor_asignacion' then 'CAMBIO_TANQUE'
                        else 'OTRO' end as origen,
                   case when m.documento_tipo = 'motor_realineo' and coalesce(o.datos->>'motivo', '') <> 'Alinear con el visor' then null
                        else pf.nombre end as quien,
                   case when m.documento_tipo = 'motor_realineo' and o.tipo <> 'motor_realineo'
                        then (select p2.nombre from public.perfiles p2 where p2.id = o.perfil_id) end as por,   -- quien guardó
                   case when m.documento_tipo = 'motor_realineo' and o.tipo <> 'motor_realineo' then o.tipo end as por_tipo,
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

-- ---------------------------------------------------------------- E · registro de columnas de persona derivado de los datos
insert into seguridad.perfil_referencias (tabla, columna, nota) values
  ('public.fert_relevos_diferencias', 'registrado_por', '193'),
  ('public.mot_registros', 'en_nombre_de', '193'),
  ('seguridad.agl_publicaciones', 'publicado_por', '193'),
  ('seguridad.bitacora_accesos', 'por', '193')
on conflict (tabla, columna) do nothing;
-- configuración o historial de la PROPIA persona: no bloquean el borrado (las encontró la función derivada de abajo)
insert into seguridad.perfil_referencias (tabla, columna, nota, excluida) values
  ('public.perfiles_estaciones', 'created_by', '193: configuración, no registro', true),
  ('seguridad.bitacora_accesos', 'perfil_id', '193: historial de accesos de la propia persona', true),
  ('seguridad.roles_administra', 'creado_por', '193: configuración, no registro', true),
  ('seguridad.fert_pruebas', 'cambiado_por', '193: configuración, no registro', true),
  ('seguridad.menu_rol', 'actualizado_por', '193: configuración, no registro', true)
on conflict (tabla, columna) do nothing;
-- lo que no exista en la tabla se ignora solo (fn_perfil_referencias tolera columnas que no existen); se limpian las inexistentes
delete from seguridad.perfil_referencias pr
 where pr.nota like '193%'
   and not exists (select 1 from pg_attribute a where a.attrelid = to_regclass(pr.tabla) and a.attname = pr.columna and not a.attisdropped);

create or replace function seguridad.fn_perfil_columnas_sin_registrar()
returns table (tabla text, columna text)
language plpgsql stable security definer set search_path = public, seguridad, pg_temp
as $fn$
-- 193:derivada · toda columna uuid de public/seguridad que guarde ids de personas (por sus DATOS o por su nombre), sin FK a
-- perfiles/auth.users y fuera de seguridad.perfil_referencias. Debe devolver 0 filas.
declare
    r     record;
    v_hay boolean;
begin
    for r in
        select n.nspname || '.' || c.relname as t, a.attname as col, c.oid as rel, a.attnum
          from pg_attribute a
          join pg_class c on c.oid = a.attrelid and c.relkind = 'r'
          join pg_namespace n on n.oid = c.relnamespace and n.nspname in ('public', 'seguridad')
         where a.attnum > 0 and not a.attisdropped and a.atttypid = 'uuid'::regtype
           and not (n.nspname = 'public' and c.relname = 'perfiles' and a.attname = 'id')
           and not exists (select 1 from seguridad.perfil_referencias pr where pr.tabla = n.nspname || '.' || c.relname and pr.columna = a.attname)
           -- una FK a perfiles o a auth.users ya protege (o borra en cascada datos personales)
           and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'f' and a.attnum = any (k.conkey)
                            and k.confrelid in ('public.perfiles'::regclass, 'auth.users'::regclass))
           -- la llave primaria de una tabla no guarda «quién»
           and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'p' and k.conkey = array[a.attnum])
    loop
        if r.col ~ '(^|_)(registrado|anulado|creado|corregido|eliminado|editado|hecho|cerrado|atendida|atendido|asignado|publicado|resuelto|medido|actualizado|archivado|declarado|otorgado|revocado|cambiado|autorizado|aprobado|revisado)_(por|by)$'
           or r.col ~ '^(ejecutor\d?_id|custodio_id|autorizador_id|entrega_id|recibe_id|en_nombre_de|revision_por|updated_by|created_by|usuario_id|perfil_id|persona_id|actor_id)$' then
            tabla := r.t; columna := r.col;   -- por su nombre
            return next;
            continue;
        end if;
        execute format('select exists (select 1 from %s x join public.perfiles p on p.id = x.%I limit 1)', r.rel::regclass, r.col) into v_hay;
        if v_hay then
            tabla := r.t; columna := r.col;   -- por sus datos
            return next;
        end if;
    end loop;
end $fn$;
revoke all on function seguridad.fn_perfil_columnas_sin_registrar() from public, anon, authenticated;

-- ---------------------------------------------------------------- A5 · la lista de alertas trae `datos` (la app muestra la explicación)
select pg_temp.parchar('public.fn_alertas_listar(jsonb)',
$p$a.cuerpo, a.url, a.destino,$p$,
$p$a.cuerpo, a.url, a.destino, a.datos /* 193:listar */,$p$,
$p$193:listar$p$);
