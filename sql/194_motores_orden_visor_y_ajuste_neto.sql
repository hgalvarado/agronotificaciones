-- =====================================================================
-- 194 · MOTORES · ORDEN DEL VISOR GUARDADO + AJUSTE NETO + VERSIÓN DE LA ALERTA (2026-12-05)
-- =====================================================================
-- Causas raíz (3.ª QA):
--   1) «Qué entradas ya están dentro del visor de un registro» se volvía a deducir con horas de guardado en varias copias (SQL y
--      teléfono) y cada copia se desviaba. Ahora la decisión se GUARDA una vez, al guardar el documento, en `mot_visor_orden`
--      (tabla aparte: `mot_registros`/`mot_recepciones` entran en la huella de AGL con to_jsonb y el libro no admite UPDATE):
--        · guardado = cuándo se guardó el documento ORIGINAL (una corrección hereda el de su original: no cambia el orden).
--        · momento  = con qué se compara contra un registro del mismo día. Igual a `guardado`, salvo la recepción ATRASADA:
--          la que se guarda cuando ya existe un registro vigente de un día POSTERIOR a su fecha. Esa ya estaba dentro del visor
--          de su propio día (-infinity): así el visor inicial del día siguiente sigue donde terminó el anterior (F4).
--        · `_mot_momento_doc` lee la tabla (los documentos viejos se llenan con el valor que ya daba: 0 cambios en lo esperado).
--        · `_mot_tras_visor(...)`: el predicado ÚNICO (lo usan `_mot_entradas_tras` y `_mot_senales`; el teléfono tiene su copia
--          exacta y una prueba de contrato lo compara con la base).
--        · El estado manda `orden_visor` de cada registro y recepción y el cuadre de cada tanque (esperado y diferencia).
--   2) La alerta leía el ajuste BRUTO de la operación: una corrección anula el original (asiento ANULACION) y lo vuelve a crear
--      (AJUSTE_VISOR) y neto da cero. `_mot_ajuste_neto(op, tanque)` suma los dos en una corrección. Lo usan la alerta, el aviso
--      ámbar al autor, la explicación y el aviso VISOR_*_QUE_SALDO de la corrección. Una operación con ajuste neto 0 y sin
--      diferencia NO toca la alerta (ni la reabre ni la resuelve).
--   F7) La alerta tiene `version` y `actualizada_at`: sube cuando cambia su valor y se borra la lectura de cada persona, para que
--      la ventana flotante vuelva a salir.
--   Otras: el autor de la operación no atiende su propia alerta ni recibe el push (salvo «Configurar» o administrador); la hora
--      del registro diario nunca queda en el futuro; texto del cuadre con una sola convención de signo («faltan» = el visor
--      marca MENOS que el sistema; «sobran» = marca MÁS) y siempre con los dos números.
-- Correr DESPUÉS de 193. Idempotente (marcas «194:»). Orden: 154 → … → 186 → 187 → 188 → 189 → 190 → 191 → 192 → 193 → 194.
-- Re-correr la 194 si se re-corre: 193 (redefine _mot_momento_doc, _mot_entradas_tras, explicación, texto, verificar y aviso),
--   154 (fn_alertas_listar, fn_alertas_marcar, fn_alertas_plan_despacho), 147/155/161 (redefinen _mot_senales),
--   y todo lo que redefine `_mot_op_registro_diario` o `fn_mot_estado_campo` (lista de la 193).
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
        raise exception '194: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '194: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- ---------------------------------------------------------------- 1a · el momento de antes queda como «base»
/** Momento del documento ORIGINAL calculado como en la 193 (primer movimiento del libro o llegada a la base). Solo para llenar. */
create or replace function public._mot_momento_doc_base(p_doc uuid)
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
revoke execute on function public._mot_momento_doc_base(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 1b · la decisión guardada
create table if not exists public.mot_visor_orden (
    documento_id uuid primary key,          -- id de mot_registros o mot_recepciones
    tanque_id    uuid,
    guardado     timestamptz not null,      -- cuándo se guardó el ORIGINAL
    momento      timestamptz not null,      -- con qué se compara contra un registro del mismo día (-infinity = atrasada)
    tardia       boolean not null default false,
    creado_en    timestamptz not null default now()
);
comment on table public.mot_visor_orden is '194: orden de cada registro/recepción frente al visor (decisión guardada una vez; la corrección hereda la del original).';
alter table public.mot_visor_orden enable row level security;   -- solo funciones security definer la leen/escriben
revoke all on public.mot_visor_orden from anon, authenticated;
create index if not exists idx_mot_visor_orden_tanque on public.mot_visor_orden (tanque_id);

-- llenar lo existente con EXACTAMENTE lo que ya daba la 193 (0 cambios en lo esperado de cada tanque)
insert into public.mot_visor_orden (documento_id, tanque_id, guardado, momento, tardia)
select r.id, r.tanque_id, public._mot_momento_doc_base(r.id), public._mot_momento_doc_base(r.id), false from public.mot_registros r
on conflict (documento_id) do nothing;
insert into public.mot_visor_orden (documento_id, tanque_id, guardado, momento, tardia)
select r.id, r.tanque_id, public._mot_momento_doc_base(r.id), public._mot_momento_doc_base(r.id), false from public.mot_recepciones r
on conflict (documento_id) do nothing;

/** Momento con el que el documento se compara frente al visor (lo guardado; lo viejo sin fila: el cálculo de la 193). */
create or replace function public._mot_momento_doc(p_doc uuid)
returns timestamptz language sql stable security definer set search_path = public, pg_temp as $$
    -- 194:tabla
    select coalesce((select v.momento from public.mot_visor_orden v where v.documento_id = p_doc), public._mot_momento_doc_base(p_doc))
$$;
revoke execute on function public._mot_momento_doc(uuid) from public, anon, authenticated;

/** Al guardar un registro o una recepción se decide su orden UNA vez (la corrección hereda la del documento que corrige). */
create or replace function public._mot_visor_orden_trg()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_corr    uuid;
    v_pg      timestamptz;
    v_pt      boolean;
    v_pdia    date;
    v_guard   timestamptz;
    v_tardia  boolean := false;
    v_dia     date;
begin
    select public._fert_uuid(coalesce(o.datos->>'corrige_id', '')) into v_corr from public.fert_operaciones o where o.id = new.id;
    if v_corr is not null and v_corr <> new.id then
        select v.guardado, v.tardia into v_pg, v_pt from public.mot_visor_orden v where v.documento_id = v_corr;
        v_guard := coalesce(v_pg, public._mot_momento_doc_base(v_corr));
    end if;
    v_guard := coalesce(v_guard, clock_timestamp());   -- clock: en un lote del teléfono se respeta el orden en que se hizo
    if tg_table_name = 'mot_recepciones' then
        v_dia := public._mot_dia(new.fecha_hora);
        if v_corr is not null then
            select public._mot_dia(x.fecha_hora) into v_pdia from public.mot_recepciones x where x.id = v_corr;
        end if;
        if v_corr is not null and v_pdia = v_dia and v_pt is not null then
            v_tardia := v_pt;    -- misma fecha: la corrección conserva la decisión del original
        else
            -- ATRASADA: ya había un registro vigente de un día posterior, guardado antes que esta recepción
            v_tardia := exists (select 1 from public.mot_registros g
                                  left join public.fert_operaciones go on go.id = g.id
                                 where g.tanque_id = new.tanque_id and g.anulado_at is null and g.fecha > v_dia
                                   and not coalesce('REGISTRO_HISTORICO' = any(go.observaciones), false)
                                   and public._mot_momento_doc(g.id) < v_guard);
        end if;
    end if;
    insert into public.mot_visor_orden (documento_id, tanque_id, guardado, momento, tardia)
    values (new.id, new.tanque_id, v_guard, case when v_tardia then '-infinity'::timestamptz else v_guard end, v_tardia)
    on conflict (documento_id) do nothing;
    return null;
end $$;
revoke execute on function public._mot_visor_orden_trg() from public, anon, authenticated;

drop trigger if exists mot_registros_visor_orden on public.mot_registros;
create trigger mot_registros_visor_orden after insert on public.mot_registros
    for each row execute function public._mot_visor_orden_trg();
drop trigger if exists mot_recepciones_visor_orden on public.mot_recepciones;
create trigger mot_recepciones_visor_orden after insert on public.mot_recepciones
    for each row execute function public._mot_visor_orden_trg();

-- ---------------------------------------------------------------- 1c · el predicado único y la regla de entradas
/**
 * ¿Una entrada (día, tipo, momento) va DESPUÉS del visor de un registro del día p_fecha con momento p_corte?
 * Días posteriores sí; anteriores no; devolución del mismo día sí (se hace tras la lectura); recepción/suministro del mismo día
 * solo si su momento es posterior (186). El teléfono tiene la copia exacta (`trasVisor`, lib/motores/visor.ts).
 */
create or replace function public._mot_tras_visor(p_dia date, p_tipo text, p_momento timestamptz, p_fecha date, p_corte timestamptz)
returns boolean language sql immutable as $$
    select case when p_dia > p_fecha then true
                when p_dia < p_fecha then false
                when p_tipo = 'DEVOLUCION_TANQUE' then true
                else coalesce(p_momento > p_corte, false) end
$$;

create or replace function public._mot_entradas_tras(p_tanque uuid, p_fecha date, p_momento timestamptz, p_sin_op uuid default null)
returns numeric language sql stable security definer set search_path = public, pg_temp as $$
    -- 194:predicado · (155:realinear, 186:mismo-dia y 193:orden a través de _mot_tras_visor y mot_visor_orden)
    select coalesce(sum(m.cantidad + coalesce((select sum(a.cantidad) from public.mot_movimientos a where a.anula_id = m.id), 0)), 0)
      from public.mot_movimientos m
      left join public.mot_visor_orden vo on vo.documento_id = m.documento_id
     where m.tanque_id = p_tanque and m.anula_id is null
       and m.operacion_id is distinct from p_sin_op
       and m.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO', 'DEVOLUCION_TANQUE')
       and public._mot_tras_visor(public._mot_dia(m.fecha_hora), m.tipo,
               case when m.documento_id is null then m.creado_en
                    else coalesce(vo.momento, public._mot_momento_doc_base(m.documento_id)) end,
               p_fecha, p_momento)
$$;
revoke execute on function public._mot_entradas_tras(uuid, date, timestamptz, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 2 · ajuste NETO de una operación
/**
 * Ajuste contable que dejó la operación en el tanque. En una CORRECCIÓN (datos.corrige_id) se resta la anulación del ajuste del
 * original (asiento ANULACION): corregir solo el RPM da 0. En las demás operaciones, solo sus AJUSTE_VISOR (como antes).
 */
create or replace function public._mot_ajuste_neto(p_op uuid, p_tanque uuid)
returns numeric language sql stable security definer set search_path = public, pg_temp as $$
    select coalesce(sum(m.cantidad), 0)
      from public.mot_movimientos m
     where m.operacion_id = p_op and m.tanque_id = p_tanque
       and ((m.tipo = 'AJUSTE_VISOR' and m.anula_id is null)
            or (m.tipo = 'ANULACION'
                and exists (select 1 from public.fert_operaciones o where o.id = p_op and o.datos ? 'corrige_id')
                and exists (select 1 from public.mot_movimientos a where a.id = m.anula_id and a.tipo = 'AJUSTE_VISOR')))
$$;
revoke execute on function public._mot_ajuste_neto(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 3 · una sola frase de la diferencia (signo único)
/** «faltan N gal» si según el visor hay MENOS que lo que dice el sistema; «sobran N gal» si hay MÁS. Igual en el teléfono. */
create or replace function public._mot_frase_dif(p_sistema numeric, p_visor numeric)
returns text language sql immutable as $$
    select case when p_visor < p_sistema then 'faltan ' else 'sobran ' end || public._mot_num_txt(abs(p_visor - p_sistema)) || ' gal'
$$;

/** Explicación del cuadre (como la 193, con el ajuste NETO). */
create or replace function public._mot_cuadre_explicacion(p_tanque uuid, p_op uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
-- 194:neto · (versión de la 193 con _mot_ajuste_neto)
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
           coalesce(sum(m.cantidad) filter (where m.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO', 'DEVOLUCION_TANQUE') and m.anula_id is null), 0)
      into v_cambio, v_entra
      from public.mot_movimientos m
     where m.operacion_id = p_op and m.tanque_id = p_tanque;
    v_ajuste := public._mot_ajuste_neto(p_op, p_tanque);
    select * into c from public._mot_cuadre_tanque(p_tanque);
    select * into r from public._mot_ultimo_registro(p_tanque);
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

/** Texto corto (≤ 140, nunca se corta a la mitad). Mismo texto en el teléfono (`textoExplicacion`). */
create or replace function public._mot_cuadre_texto(e jsonb)
returns text language plpgsql immutable as $$
-- 194:texto · sin ajuste: «el sistema dice S gal y según el visor debería haber V (faltan/sobran N gal)»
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
    if abs(coalesce((e->>'ajuste')::numeric, 0)) >= 0.005 then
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
        v_cab := format('%s: el sistema dice %s gal y según el visor debería haber %s (%s).', v_t,
                        public._mot_num_txt((e->>'saldo_despues')::numeric), public._mot_num_txt((e->>'visor')::numeric),
                        public._mot_frase_dif((e->>'saldo_despues')::numeric, (e->>'visor')::numeric));
    end if;
    v_txt := v_cab || v_vis || v_dentro || ' ' || v_quien || '.';
    if char_length(v_txt) > 140 then v_txt := v_cab || v_vis || ' ' || v_quien || '.'; end if;
    if char_length(v_txt) > 140 then v_txt := v_cab || ' ' || v_quien || '.'; end if;
    if char_length(v_txt) > 140 then v_txt := v_cab; end if;
    if char_length(v_txt) > 140 then v_txt := left(v_txt, 139) || '…'; end if;
    return v_txt;
end $$;

-- ---------------------------------------------------------------- 4 · la alerta: ajuste neto, no tocar si neto 0, versión
alter table public.alertas add column if not exists version integer not null default 0;   -- 194:version
alter table public.alertas add column if not exists actualizada_at timestamptz;          -- 194:version

create or replace function public._mot_verificar_cuadre(p_tanque uuid, p_op uuid default null)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
-- 194:neto · (versión de la 193 con ajuste NETO, sin tocar la alerta si la operación no cambió nada, y con versión)
declare
    t        public.mot_tanques%rowtype;
    c        record;
    v_clave  text := 'cuadre|' || coalesce(p_tanque::text, '');
    v_ajuste numeric := 0;
    v_dif    numeric;
    v_prev   record;
    v_exento boolean;
    v_exp    jsonb;
    v_txt    text;
    v_cambio boolean;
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
        return 0;
    end if;
    if p_op is not null then
        v_ajuste := public._mot_ajuste_neto(p_op, p_tanque);
        if abs(v_ajuste) <= 0.005 and abs(c.diferencia) <= 0.005 then
            return 0;   -- la operación no cambió el cuadre (p. ej. corregir solo el RPM): la alerta no se toca
        end if;
    end if;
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
    v_txt := trim(to_char(v_dif, 'FM999990.00'));

    select a.id, a.estado, a.destino->>'diferencia' as dif into v_prev from public.alertas a where a.clave = v_clave;
    v_cambio := v_prev.id is null or v_prev.estado <> 'abierta' or v_prev.dif is distinct from v_txt;
    perform public._alerta_emitir(jsonb_build_object(
        'clave', v_clave, 'tipo', 'descuadre_combustible', 'gravedad', 'alta',
        'titulo', 'Descuadre en ' || t.nombre,
        'cuerpo', public._mot_cuadre_texto(v_exp),
        'destino', jsonb_build_object('pantalla', 'motores', 'pestana', 'tanques', 'estacion_id', t.estacion_id::text, 'tanque_id', t.id::text,
                                      'diferencia', v_txt)));
    update public.alertas
       set datos = v_exp,
           version = version + case when v_cambio then 1 else 0 end,
           actualizada_at = case when v_cambio then now() else coalesce(actualizada_at, creada_at) end
     where clave = v_clave;
    if v_prev.id is not null and v_prev.estado = 'abierta' and v_prev.dif is distinct from v_txt then
        update public.alertas
           set notificada_at = null, despacho_inicio = null, reenviar = true, creada_at = now(), reaperturas = reaperturas + 1
         where id = v_prev.id;
        delete from public.alertas_lecturas where alerta_id = v_prev.id;   -- vuelve a salir como nueva para todos
        perform public._alerta_disparar();
    end if;
    return v_dif;
exception when others then
    raise warning '194: no se pudo verificar el cuadre de %: % (%)', p_tanque, sqlerrm, sqlstate;
    return 0;   -- una falla de la alerta NUNCA debe rechazar el registro del campo
end $$;
revoke execute on function public._mot_verificar_cuadre(uuid, uuid) from public, anon, authenticated;

create or replace function public._mot_obs_cuadre_ajustado(p_op uuid, p_datos jsonb default '{}'::jsonb)
returns text[] language plpgsql security definer set search_path = public, pg_temp as $$
-- 194:neto · (versión de la 193 con el ajuste NETO por tanque)
declare
    x     record;
    e     jsonb;
    v_aj  numeric;
    v_obs text[] := '{}';
begin
    if public.fn_es_admin() or public.fn_tiene_permiso('motores', 'motor_sin_alerta_cuadre') then
        return v_obs;
    end if;
    for x in
        select distinct t.id, t.nombre, t.estacion_id
          from public.mot_movimientos m
          join public.mot_tanques t on t.id = m.tanque_id
         where m.operacion_id = p_op and m.tipo in ('AJUSTE_VISOR', 'ANULACION')
    loop
        v_aj := public._mot_ajuste_neto(p_op, x.id);
        if abs(v_aj) > 0.005 and x.estacion_id is not null and not public._fert_es_prueba(x.estacion_id) then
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
    raise warning '194: aviso de cuadre de la operación %: % (%)', p_op, sqlerrm, sqlstate;
    return '{}';
end $$;
revoke execute on function public._mot_obs_cuadre_ajustado(uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- 5 · registro diario: hora nunca futura; corrección sin aviso falso
select pg_temp.parchar('public._mot_op_registro_diario(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$    v_fh     timestamptz := coalesce(nullif(btrim(coalesce(d->>'fecha_hora', '')), '')::timestamptz, p_creado);$p$,
$p$    v_fh     timestamptz := least(coalesce(nullif(btrim(coalesce(d->>'fecha_hora', '')), '')::timestamptz, p_creado), now());   -- 194:hora$p$,
$p$194:hora$p$);

select pg_temp.parchar('public._mot_op_registro_diario(uuid, jsonb, timestamp with time zone, boolean, uuid)',
$p$    return public._fert_obs(v_obs, v_obs_corr);   -- 189:corregir-obs$p$,
$p$    -- 194:corr-obs · una corrección que no cambió el ajuste del tanque no repite el aviso de visor del original
    if d ? 'corrige_id' and abs(public._mot_ajuste_neto(p_id, v_tanque)) <= 0.005 then
        v_obs := array_remove(array_remove(v_obs, 'VISOR_MENOR_QUE_SALDO'), 'VISOR_MAYOR_QUE_SALDO');
    end if;
    return public._fert_obs(v_obs, v_obs_corr);   -- 189:corregir-obs$p$,
$p$194:corr-obs$p$);

-- ---------------------------------------------------------------- 6 · señales de la base con la regla única (VistaGeneral y AGL)
select pg_temp.parchar('public._mot_senales(uuid[], date, date)',
$p$               lag(x.visor_fin)   over wt as t_vf$p$,
$p$               lag(x.visor_fin)   over wt as t_vf,
               lag(x.id)          over wt as t_id   /* 194:t_id */$p$,
$p$194:t_id$p$);

select pg_temp.parchar('public._mot_senales(uuid[], date, date)',
$p$           where mv.tanque_id = r.tanque_id and r.t_fecha is not null   -- 155:senales
             and ((mv.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO')
                   and public._mot_dia(mv.fecha_hora) > r.t_fecha and public._mot_dia(mv.fecha_hora) <= r.fecha)
                  or (mv.tipo = 'DEVOLUCION_TANQUE'
                   and public._mot_dia(mv.fecha_hora) >= r.t_fecha and public._mot_dia(mv.fecha_hora) < r.fecha))
             and not exists (select 1 from public.mot_movimientos a where a.anula_id = mv.id)) u on true$p$,
$p$           where mv.tanque_id = r.tanque_id and r.t_fecha is not null   -- 155:senales · 194:regla (después del anterior y no después de este)
             and mv.anula_id is null and mv.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO', 'DEVOLUCION_TANQUE')
             and public._mot_tras_visor(public._mot_dia(mv.fecha_hora), mv.tipo,
                     coalesce((select vo.momento from public.mot_visor_orden vo where vo.documento_id = mv.documento_id), mv.creado_en),
                     r.t_fecha, coalesce((select vo.momento from public.mot_visor_orden vo where vo.documento_id = r.t_id), '-infinity'::timestamptz))
             and not public._mot_tras_visor(public._mot_dia(mv.fecha_hora), mv.tipo,
                     coalesce((select vo.momento from public.mot_visor_orden vo where vo.documento_id = mv.documento_id), mv.creado_en),
                     r.fecha, coalesce((select vo.momento from public.mot_visor_orden vo where vo.documento_id = r.id), '-infinity'::timestamptz))
             and not exists (select 1 from public.mot_movimientos a where a.anula_id = mv.id)) u on true$p$,
$p$194:regla$p$);

-- SALDO_FALTA/SOBRA usaban `dif_visor_gal`, que queda viejo al corregir (el teléfono ya no lo usa): se apagan
select pg_temp.parchar('public._mot_senales(uuid[], date, date)',
$p$            case when r.dif_visor_gal is not null and r.dif_visor_gal < -3$p$,
$p$            case when false /* 194:sin-saldo */ and r.dif_visor_gal is not null and r.dif_visor_gal < -3$p$,
$p$194:sin-saldo$p$);
select pg_temp.parchar('public._mot_senales(uuid[], date, date)',
$p$            case when r.dif_visor_gal is not null and r.dif_visor_gal > 3$p$,
$p$            case when false /* 194:sin-saldo2 */ and r.dif_visor_gal is not null and r.dif_visor_gal > 3$p$,
$p$194:sin-saldo2$p$);

-- ---------------------------------------------------------------- 7 · el estado manda el orden y el cuadre de cada tanque
/** Cuadre del tanque para el teléfono: {esperado, diferencia (sistema − visor), visor_fecha}; null sin registro diario. */
create or replace function public._mot_cuadre_json(p_tanque uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
    select case when c.esperado is null then null
                else jsonb_build_object('esperado', round(c.esperado, 2), 'diferencia', round(c.diferencia, 2),
                                        'visor_fecha', (select r.fecha from public._mot_ultimo_registro(p_tanque) r)) end
      from public._mot_cuadre_tanque(p_tanque) c
$$;
revoke execute on function public._mot_cuadre_json(uuid) from public, anon, authenticated;

/** Orden para el teléfono: milisegundos con fracción (precisión de microsegundos) o '-infinity' (recepción atrasada). */
create or replace function public._mot_orden_txt(p timestamptz)
returns text language sql immutable as $$
    select case when p is null then null when p = '-infinity'::timestamptz then '-infinity' when p = 'infinity'::timestamptz then 'infinity'
                else trim(to_char(extract(epoch from p) * 1000, 'FM9999999999999990.000')) end
$$;

-- (desarrollo corrió una versión previa con «momento::text»: se cambia al formato de arriba; en una base nueva no hace nada)
do $$
declare v_def text := pg_get_functiondef('public.fn_mot_estado_campo(date)'::regprocedure);
begin
    if position('(select vo.momento::text from public.mot_visor_orden vo' in v_def) > 0 then
        execute replace(v_def, '(select vo.momento::text from public.mot_visor_orden vo', '(select public._mot_orden_txt(vo.momento) from public.mot_visor_orden vo');
    end if;
end $$;

select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$'recibido_en', case when o.datos ? 'corrige_id' then public._mot_momento_doc(r.id) else o.recibido_en end,   -- 189:recibido_en · 193:orden$p$,
$p$'recibido_en', case when o.datos ? 'corrige_id' then public._mot_momento_doc(r.id) else o.recibido_en end,   -- 189:recibido_en · 193:orden
                       'orden_visor', (select public._mot_orden_txt(vo.momento) from public.mot_visor_orden vo where vo.documento_id = r.id),   -- 194:orden$p$,
$p$194:orden$p$);

select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$'recibido_en', case when ro.datos ? 'corrige_id' then public._mot_momento_doc(r.id) else ro.recibido_en end,   -- 189:recepcion-recibido_en · 193:orden-rec$p$,
$p$'recibido_en', case when ro.datos ? 'corrige_id' then public._mot_momento_doc(r.id) else ro.recibido_en end,   -- 189:recepcion-recibido_en · 193:orden-rec
                       'orden_visor', (select public._mot_orden_txt(vo.momento) from public.mot_visor_orden vo where vo.documento_id = r.id),   -- 194:orden-rec$p$,
$p$194:orden-rec$p$);

select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$'saldo_gal', coalesce(sa.disponible, 0))) order by t.nombre)$p$,
$p$'saldo_gal', coalesce(sa.disponible, 0), 'cuadre', public._mot_cuadre_json(t.id) /* 194:cuadre */)) order by t.nombre)$p$,
$p$194:cuadre$p$);

-- ---------------------------------------------------------------- 8 · alertas: versión en la lista, el autor no atiende ni recibe el push
select pg_temp.parchar('public.fn_alertas_listar(jsonb)',
$p$a.datos /* 193:listar */,$p$,
$p$a.datos /* 193:listar */, a.version, coalesce(a.actualizada_at, a.creada_at) as actualizada_at /* 194:version */,$p$,
$p$194:version$p$);

select pg_temp.parchar('public.fn_alertas_marcar(uuid[], text, text)',
$p$    if coalesce(cardinality(v_ids), 0) = 0 then return 0; end if;$p$,
$p$    if coalesce(cardinality(v_ids), 0) = 0 then return 0; end if;
    -- 194:autor · quien causó el descuadre no atiende su propia alerta (la revisa otra persona), salvo «Configurar» o administrador
    if p_accion = 'atendida'
       and exists (select 1 from public.alertas a where a.id = any (v_ids) and a.datos->>'autor_id' = v_yo::text)
       and not (public.fn_es_admin() or public.fn_tiene_permiso('motores', 'configurar')) then
        raise exception 'Este aviso es de tu propia operación: lo revisa tu supervisor.' using errcode = '42501';
    end if;$p$,
$p$194:autor$p$);

select pg_temp.parchar('public.fn_alertas_plan_despacho(integer, uuid)',
$p$                  where pf.activo and public._alerta_ve(pf.id, a.zona_id, a.estacion_id) is not null loop$p$,
$p$                  where pf.activo and public._alerta_ve(pf.id, a.zona_id, a.estacion_id) is not null
                    and pf.id::text is distinct from (a.datos->>'autor_id') /* 194:sin-autor */ loop$p$,
$p$194:sin-autor$p$);

-- ---------------------------------------------------------------- 9 · borrar una persona con registros: 409 claro por la API REST
-- (con 23001 PostgREST respondía 400; con 23503 responde 409 Conflict y el mismo mensaje de la 192. El borrado desde
--  Auth (/auth/v1/admin/users) lo envuelve Supabase y responde 500 «Database error deleting user»: no depende de nosotros.)
select pg_temp.parchar('seguridad.trg_perfil_no_borrar_con_registros()',
$p$      using errcode = '23001',$p$,
$p$      using errcode = '23503',   -- 194:409$p$,
$p$194:409$p$);
