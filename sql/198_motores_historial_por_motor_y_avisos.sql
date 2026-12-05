-- =====================================================================
-- 198 · MOTORES · CADA RECEPCIÓN/DEVOLUCIÓN LIGADA AL MOTOR DE ESE MOMENTO + ORDEN DEL VISOR CORREGIDO POR DATOS
--       + AJUSTES DEL TANQUE COMO AVISOS DESCARTABLES (2026-12-05)
-- =====================================================================
-- Pedido del usuario (revisión de los registros de los motores):
--   A) Cada recepción y devolución queda ligada al MOTOR que estaba instalado en ese tanque cuando se hizo (hora del HECHO).
--      · `_mot_motor_en(tanque, instante)`: la regla ÚNICA. Lee `mot_custodias` (tramos ESTACION, medio abiertos:
--        desde <= instante < hasta). Al instante exacto de retirar ya NO cuenta el que se fue; al instante exacto de instalar
--        SÍ cuenta el que llega. Sin tramo (tanque sin motor) = null = «solo del tanque».
--      · Se guarda en una tabla APARTE `mot_doc_motor` (no en mot_recepciones/mot_devoluciones: entran en la huella de AGL con
--        to_jsonb y una columna nueva cambiaría todas las huellas; el libro no admite UPDATE).
--      · Se llena al guardar (disparador) y se recalcula para el tanque cuando cambia un tramo de custodia (instalar, retirar,
--        cambiar de tanque, anular un movimiento: `_mot_custodia_revertir` borra/reabre tramos y dispara el recálculo).
--      · El estado manda `motor_equipo_id` en recepciones y devoluciones y `motores_hist` (código de los motores que pasaron por
--        la estación aunque hoy estén en otra o retirados) para que el historial de cada motor muestre solo lo suyo.
--   B) Orden del visor: corrección de DATOS auditada (la regla 186/194 NO cambia). Solo recepciones (una devolución del mismo día
--      siempre cuenta después del visor por la regla, `mot_visor_orden` no la mueve). Ver `_mot_orden_candidatos`.
--      La corrección de una recepción movida conserva su `momento` (si no cambia el día): parche al disparador de la 194.
--   D) Los AJUSTE_VISOR ya no son filas del historial: el estado manda `avisos_ajuste` (solo vigentes: ajuste NETO ≠ 0 de la
--      operación, sin anular ni corregir, y sin otro ajuste posterior del mismo tanque que lo compense exacto), menos los que
--      la persona ya descartó con el mismo valor (`mot_avisos_descartados`, `fn_mot_descartar_aviso`). No crean alertas ni push.
-- Correr DESPUÉS de 194 (y 195–197). Idempotente (marcas «198:»). Orden: … → 193 → 194 → 198.
-- Re-correr la 198 si se re-corre: 194 (disparador `_mot_visor_orden_trg`), 155 (`_mot_devoluciones_json`), 191/193
--   (`_mot_ajustes_json` no se toca, pero el ancla de `fn_mot_estado_campo` es su línea) y todo lo que redefine
--   `fn_mot_estado_campo` (lista de la 193/194). La corrección de datos (B) no se repite: queda en `mot_orden_correcciones`.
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
        raise exception '198: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '198: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- ---------------------------------------------------------------- A1 · la regla única: qué motor estaba en el tanque
/** Motor instalado en el tanque en ese instante (hora del hecho). Tramo medio abierto [desde, hasta). null = sin motor. */
create or replace function public._mot_motor_en(p_tanque uuid, p_instante timestamptz)
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
    -- 198:motor-en
    select c.equipo_id
      from public.mot_custodias c
     where c.tanque_id = p_tanque and c.ubicacion = 'ESTACION'
       and c.desde <= p_instante and (c.hasta is null or c.hasta > p_instante)
     order by c.desde desc, c.creado_en desc
     limit 1
$$;
revoke execute on function public._mot_motor_en(uuid, timestamptz) from public, anon, authenticated;
create index if not exists idx_mot_custodias_tanque_desde on public.mot_custodias (tanque_id, desde);

-- ---------------------------------------------------------------- A2 · el vínculo guardado
create table if not exists public.mot_doc_motor (
    documento_id    uuid primary key,             -- id de mot_recepciones o mot_devoluciones
    tipo            text not null check (tipo in ('recepcion', 'devolucion')),
    tanque_id       uuid,
    instante        timestamptz not null,         -- fecha_hora del hecho
    motor_equipo_id uuid,                         -- null = solo del tanque (no había motor)
    calculado_en    timestamptz not null default now()
);
comment on table public.mot_doc_motor is '198: motor instalado en el tanque cuando se hizo cada recepción/devolución (regla _mot_motor_en; se recalcula si cambia la custodia).';
alter table public.mot_doc_motor enable row level security;   -- solo funciones security definer
revoke all on public.mot_doc_motor from anon, authenticated;
create index if not exists idx_mot_doc_motor_tanque on public.mot_doc_motor (tanque_id);

/** Recalcula el motor de TODOS los documentos de un tanque (pocos por tanque). Solo escribe si cambió. */
create or replace function public._mot_doc_motor_tanque(p_tanque uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n integer;
begin
    if p_tanque is null then return 0; end if;
    with docs as (
        select r.id, 'recepcion'::text as tipo, r.tanque_id, r.fecha_hora from public.mot_recepciones r where r.tanque_id = p_tanque
        union all
        select d.id, 'devolucion', d.tanque_id, d.fecha_hora from public.mot_devoluciones d where d.tanque_id = p_tanque
    ), calc as (
        select x.id, x.tipo, x.tanque_id, x.fecha_hora,
               (select c.equipo_id from public.mot_custodias c
                 where c.tanque_id = x.tanque_id and c.ubicacion = 'ESTACION'
                   and c.desde <= x.fecha_hora and (c.hasta is null or c.hasta > x.fecha_hora)
                 order by c.desde desc, c.creado_en desc limit 1) as motor   -- misma regla que _mot_motor_en (198:motor-en)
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

/** Al guardar una recepción o devolución: su motor, una vez. */
create or replace function public._mot_doc_motor_trg()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    -- 198:doc-trg
    insert into public.mot_doc_motor (documento_id, tipo, tanque_id, instante, motor_equipo_id)
    values (new.id, case tg_table_name when 'mot_recepciones' then 'recepcion' else 'devolucion' end, new.tanque_id, new.fecha_hora,
            case when new.tanque_id is null then null else public._mot_motor_en(new.tanque_id, new.fecha_hora) end)
    on conflict (documento_id) do nothing;
    return null;
end $$;
revoke execute on function public._mot_doc_motor_trg() from public, anon, authenticated;

drop trigger if exists mot_recepciones_doc_motor on public.mot_recepciones;
create trigger mot_recepciones_doc_motor after insert on public.mot_recepciones
    for each row execute function public._mot_doc_motor_trg();
drop trigger if exists mot_devoluciones_doc_motor on public.mot_devoluciones;
create trigger mot_devoluciones_doc_motor after insert on public.mot_devoluciones
    for each row execute function public._mot_doc_motor_trg();

/** Cambió un tramo de custodia (instalar, retirar, cambio de tanque, anular): se recalculan los tanques tocados. */
create or replace function public._mot_doc_motor_custodia_trg()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if tg_op in ('UPDATE', 'DELETE') then perform public._mot_doc_motor_tanque(old.tanque_id); end if;
    if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or new.tanque_id is distinct from old.tanque_id) then
        perform public._mot_doc_motor_tanque(new.tanque_id);
    end if;
    return null;
end $$;
revoke execute on function public._mot_doc_motor_custodia_trg() from public, anon, authenticated;
drop trigger if exists mot_custodias_doc_motor on public.mot_custodias;
create trigger mot_custodias_doc_motor after insert or update or delete on public.mot_custodias
    for each row execute function public._mot_doc_motor_custodia_trg();

-- backfill (idempotente: solo escribe lo que cambió)
select public._mot_doc_motor_tanque(t.id) from public.mot_tanques t
 where exists (select 1 from public.mot_recepciones r where r.tanque_id = t.id)
    or exists (select 1 from public.mot_devoluciones d where d.tanque_id = t.id);
-- recepciones viejas sin tanque (nivel estación, 144): solo del tanque/estación
insert into public.mot_doc_motor (documento_id, tipo, tanque_id, instante, motor_equipo_id)
select r.id, 'recepcion', null, r.fecha_hora, null from public.mot_recepciones r where r.tanque_id is null
on conflict (documento_id) do nothing;

-- ---------------------------------------------------------------- B1 · la corrección conserva el MOMENTO del original (mismo día)
select pg_temp.parchar('public._mot_visor_orden_trg()',
$p$    v_pt      boolean;$p$,
$p$    v_pt      boolean;
    v_pm      timestamptz;   -- 198:hereda-momento$p$,
$p$198:hereda-momento$p$);
select pg_temp.parchar('public._mot_visor_orden_trg()',
$p$        select v.guardado, v.tardia into v_pg, v_pt from public.mot_visor_orden v where v.documento_id = v_corr;$p$,
$p$        select v.guardado, v.tardia, v.momento into v_pg, v_pt, v_pm from public.mot_visor_orden v where v.documento_id = v_corr;$p$,
$p$v.momento into v_pg, v_pt, v_pm$p$);
select pg_temp.parchar('public._mot_visor_orden_trg()',
$p$    values (new.id, new.tanque_id, v_guard, case when v_tardia then '-infinity'::timestamptz else v_guard end, v_tardia)$p$,
$p$    values (new.id, new.tanque_id, v_guard,
            case when v_tardia then '-infinity'::timestamptz
                 -- 198:momento · misma fecha que el original: conserva su momento (p. ej. el que corrigió la 198)
                 when tg_table_name = 'mot_recepciones' and v_corr is not null and v_pdia = v_dia and v_pm is not null and v_pm > '-infinity'::timestamptz then v_pm
                 else v_guard end, v_tardia)$p$,
$p$198:momento$p$);

-- ---------------------------------------------------------------- B2 · corrección de datos del orden (auditada)
create table if not exists public.mot_orden_correcciones (
    documento_id    uuid primary key,             -- recepción movida
    tanque_id       uuid not null,
    registro_id     uuid not null,                -- registro diario del mismo día
    momento_antes   timestamptz not null,
    momento_despues timestamptz not null,
    galones         numeric not null,
    visor_ini       numeric not null,
    base            numeric not null,             -- visor inicial esperado SIN la recepción
    motivo          text not null,
    corregido_at    timestamptz not null default now()
);
comment on table public.mot_orden_correcciones is '198: recepciones del mismo día de un registro de captura tardía guardadas después de él, cuyo visor ya las incluía: se pasaron ANTES del visor.';
alter table public.mot_orden_correcciones enable row level security;
revoke all on public.mot_orden_correcciones from anon, authenticated;

/**
 * Candidatas: recepción vigente con tanque, no atrasada, del MISMO día de UN solo registro vigente (no histórico) del tanque,
 * guardada DESPUÉS de él, y el registro es de CAPTURA TARDÍA (guardado un día posterior a su fecha). Base = visor inicial
 * esperado del registro sin la recepción (final del registro anterior del tanque + lo que entró entre los dos; sin anterior:
 * lo que el libro tenía antes de ese día). decision: 'mover' si visor_ini ≈ base + galones (±0,51) y no ≈ base; 'dejar' si
 * visor_ini ≈ base; 'revisar' si no coincide con ninguna o hay varios registros ese día.
 */
create or replace function public._mot_orden_candidatos()
returns table (documento_id uuid, tanque_id uuid, registro_id uuid, galones numeric, visor_ini numeric, base numeric,
               momento_doc timestamptz, momento_reg timestamptz, regs_dia integer, decision text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    x  record;
    p  record;
    v_base numeric;
begin
    for x in
        select r.id as doc, r.tanque_id as t, r.galones as gal, vo.momento as mdoc, g.id as reg, g.fecha, g.visor_ini as vi,
               g.fecha_hora as gfh, vg.momento as mreg,
               (select count(*) from public.mot_registros g2 left join public.fert_operaciones o2 on o2.id = g2.id
                 where g2.tanque_id = r.tanque_id and g2.fecha = g.fecha and g2.anulado_at is null
                   and not coalesce('REGISTRO_HISTORICO' = any(o2.observaciones), false))::integer as n
          from public.mot_recepciones r
          join public.mot_visor_orden vo on vo.documento_id = r.id and not vo.tardia and vo.momento > '-infinity'::timestamptz
          join public.mot_registros g on g.tanque_id = r.tanque_id and g.fecha = public._mot_dia(r.fecha_hora) and g.anulado_at is null
          join public.mot_visor_orden vg on vg.documento_id = g.id
          left join public.fert_operaciones go on go.id = g.id
         where r.anulado_at is null and r.tanque_id is not null
           and not coalesce('REGISTRO_HISTORICO' = any(go.observaciones), false)
           and vo.momento > vg.momento                      -- hoy cuenta DESPUÉS del visor
           and public._mot_dia(vg.guardado) > g.fecha        -- captura tardía
           and not exists (select 1 from public.mot_movimientos a join public.mot_movimientos m on m.id = a.anula_id
                            where m.documento_id = r.id)
    loop
        select q.id, q.fecha, q.visor_fin, vq.momento into p
          from public.mot_registros q
          left join public.fert_operaciones oq on oq.id = q.id
          left join public.mot_visor_orden vq on vq.documento_id = q.id
         where q.tanque_id = x.t and q.anulado_at is null and q.id <> x.reg
           and not coalesce('REGISTRO_HISTORICO' = any(oq.observaciones), false)
           and (q.fecha < x.fecha or (q.fecha = x.fecha and q.fecha_hora < x.gfh))
         order by q.fecha desc, q.fecha_hora desc, q.id desc limit 1;
        if p.id is not null then
            v_base := p.visor_fin + public._mot_entradas_tras(x.t, p.fecha, coalesce(p.momento, public._mot_momento_doc(p.id)))
                                  - public._mot_entradas_tras(x.t, x.fecha, x.mreg);
        else
            v_base := coalesce((select sum(m.cantidad) from public.mot_movimientos m
                                 where m.tanque_id = x.t and public._mot_dia(m.fecha_hora) < x.fecha), 0);
        end if;
        documento_id := x.doc; tanque_id := x.t; registro_id := x.reg; galones := x.gal; visor_ini := x.vi; base := round(v_base, 2);
        momento_doc := x.mdoc; momento_reg := x.mreg; regs_dia := x.n;
        decision := case when x.n <> 1 then 'revisar'
                         when abs(x.vi - (v_base + x.gal)) <= 0.51 and abs(x.vi - v_base) > 0.51 then 'mover'
                         when abs(x.vi - v_base) <= 0.51 then 'dejar'
                         else 'revisar' end;
        return next;
    end loop;
end $$;
revoke execute on function public._mot_orden_candidatos() from public, anon, authenticated;

-- aplicar (una vez por documento; si el cuadre del tanque cambiara, se revierte y no se aplica)
do $$
declare
    c      record;
    v_dif0 numeric;
    v_dif1 numeric;
    v_n    integer := 0;
begin
    for c in select * from public._mot_orden_candidatos() k
              where k.decision = 'mover'
                and not exists (select 1 from public.mot_orden_correcciones z where z.documento_id = k.documento_id) loop
        select q.diferencia into v_dif0 from public._mot_cuadre_tanque(c.tanque_id) q;
        update public.mot_visor_orden set momento = c.momento_reg - interval '1 second', tardia = false
         where documento_id = c.documento_id;
        select q.diferencia into v_dif1 from public._mot_cuadre_tanque(c.tanque_id) q;
        if abs(coalesce(v_dif1, 0) - coalesce(v_dif0, 0)) > 0.005 then
            update public.mot_visor_orden set momento = c.momento_doc where documento_id = c.documento_id;
            raise warning '198: NO se corrigió el orden de % (el cuadre del tanque cambiaría de % a %)', c.documento_id, v_dif0, v_dif1;
            continue;
        end if;
        insert into public.mot_orden_correcciones (documento_id, tanque_id, registro_id, momento_antes, momento_despues, galones, visor_ini, base, motivo)
        values (c.documento_id, c.tanque_id, c.registro_id, c.momento_doc, c.momento_reg - interval '1 second', c.galones, c.visor_ini, c.base,
                'Captura tardía: el visor inicial del registro ya incluía esta recepción; se cuenta antes del visor.');
        v_n := v_n + 1;
    end loop;
    raise notice '198: orden corregido en % recepciones', v_n;
end $$;

-- ---------------------------------------------------------------- D1 · descartes de avisos (por persona, en el servidor)
create table if not exists public.mot_avisos_descartados (
    perfil_id     uuid not null,
    clave         text not null,                 -- 'aj|<operacion>|<tanque>'
    valor         numeric not null,              -- ajuste neto que vio: si cambia, el aviso vuelve
    descartado_at timestamptz not null default now(),
    primary key (perfil_id, clave)
);
alter table public.mot_avisos_descartados enable row level security;
revoke all on public.mot_avisos_descartados from anon;
grant select, delete on public.mot_avisos_descartados to authenticated;
drop policy if exists mot_avisos_desc_propios on public.mot_avisos_descartados;
create policy mot_avisos_desc_propios on public.mot_avisos_descartados for select to authenticated
    using (perfil_id = (select auth.uid()));
drop policy if exists mot_avisos_desc_borrar on public.mot_avisos_descartados;
create policy mot_avisos_desc_borrar on public.mot_avisos_descartados for delete to authenticated
    using (perfil_id = (select auth.uid()));

/** Descarta un aviso de ajuste para la persona que llama (todas sus sesiones). Idempotente. */
create or replace function public.fn_mot_descartar_aviso(p_clave text, p_valor numeric)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare v_yo uuid := (select auth.uid());
begin
    if v_yo is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;
    if p_clave is null or p_clave !~ '^aj\|[0-9a-f-]{36}\|[0-9a-f-]{36}$' or p_valor is null then
        raise exception 'Aviso no válido.' using errcode = '22023';
    end if;
    insert into public.mot_avisos_descartados (perfil_id, clave, valor) values (v_yo, p_clave, round(p_valor, 2))
    on conflict (perfil_id, clave) do update set valor = excluded.valor, descartado_at = now();
    return true;
end $$;
revoke execute on function public.fn_mot_descartar_aviso(text, numeric) from public, anon;
grant execute on function public.fn_mot_descartar_aviso(text, numeric) to authenticated;

-- ---------------------------------------------------------------- D2 · avisos vigentes de ajuste
/**
 * Un aviso por operación con AJUSTE_VISOR vigente (sin anular), con ajuste NETO ≠ 0 (`_mot_ajuste_neto`: una corrección
 * que deja igual el ajuste da 0), que no compensó otro ajuste POSTERIOR del mismo tanque de igual valor y signo contrario
 * (p. ej. +100 y −100 de dos realineos), y que la persona no descartó con ese mismo valor.
 */
create or replace function public._mot_avisos_ajuste_json(p_ests uuid[], p_desde date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
-- 198:avisos
declare
    x      record;
    v_pend jsonb := '[]'::jsonb;   -- [{clave, tanque_id, estacion_id, tanque, cantidad, fecha_hora}]
    v_i    integer;
    v_hit  integer;
    v_yo   uuid := (select auth.uid());
begin
    for x in
        select o.op, o.tanque_id, o.estacion_id, o.tanque, o.fh, public._mot_ajuste_neto(o.op, o.tanque_id) as neto
          from (select m.operacion_id as op, m.tanque_id, t.estacion_id, t.nombre as tanque, min(m.fecha_hora) as fh
                  from public.mot_movimientos m
                  join public.mot_tanques t on t.id = m.tanque_id
                 where t.estacion_id = any(p_ests)
                   and m.tipo = 'AJUSTE_VISOR' and m.anula_id is null
                   and m.fecha_hora >= p_desde::timestamptz
                   and not exists (select 1 from public.mot_movimientos a where a.anula_id = m.id)
                 group by m.operacion_id, m.tanque_id, t.estacion_id, t.nombre) o
         order by o.tanque_id, o.fh
    loop
        if abs(x.neto) <= 0.005 then continue; end if;
        v_hit := null;
        for v_i in 0 .. jsonb_array_length(v_pend) - 1 loop
            if (v_pend->v_i->>'tanque_id')::uuid = x.tanque_id and abs((v_pend->v_i->>'cantidad')::numeric + x.neto) <= 0.005 then
                v_hit := v_i;
                exit;
            end if;
        end loop;
        if v_hit is not null then
            v_pend := v_pend - v_hit;   -- se compensan: ninguno de los dos es vigente
        else
            v_pend := v_pend || jsonb_build_object('clave', 'aj|' || x.op || '|' || x.tanque_id, 'tanque_id', x.tanque_id,
                                                   'estacion_id', x.estacion_id, 'tanque', x.tanque,
                                                   'cantidad', round(x.neto, 2), 'fecha_hora', x.fh);
        end if;
    end loop;
    return coalesce((select jsonb_agg(e order by (e->>'fecha_hora') desc)
                       from jsonb_array_elements(v_pend) e
                      where not exists (select 1 from public.mot_avisos_descartados d
                                         where d.perfil_id = v_yo and d.clave = e->>'clave'
                                           and abs(d.valor - (e->>'cantidad')::numeric) <= 0.005)), '[]'::jsonb);
end $$;
revoke execute on function public._mot_avisos_ajuste_json(uuid[], date) from public, anon, authenticated;

-- ---------------------------------------------------------------- E · el estado
select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$                       'orden_visor', (select public._mot_orden_txt(vo.momento) from public.mot_visor_orden vo where vo.documento_id = r.id),   -- 194:orden-rec$p$,
$p$                       'orden_visor', (select public._mot_orden_txt(vo.momento) from public.mot_visor_orden vo where vo.documento_id = r.id),   -- 194:orden-rec
                       'motor_equipo_id', (select dm.motor_equipo_id from public.mot_doc_motor dm where dm.documento_id = r.id),   -- 198:motor-rec$p$,
$p$198:motor-rec$p$);

select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$        'ajustes', public._mot_ajustes_json(v_ests, v_desde),   -- 191:ajustes$p$,
$p$        'ajustes', public._mot_ajustes_json(v_ests, v_desde),   -- 191:ajustes
        'avisos_ajuste', public._mot_avisos_ajuste_json(v_ests, v_desde),   -- 198:avisos-estado
        -- 198:motores-hist · motores que pasaron por la estación (aunque hoy estén en otra o retirados): solo código y nombre
        'motores_hist', coalesce((select jsonb_agg(jsonb_build_object('equipo_id', e.id, 'codigo', e.codigo, 'nombre', e.nombre) order by e.codigo)
                                    from public.equipos e
                                   where e.id in (select c.equipo_id from public.mot_custodias c
                                                   where c.estacion_id = any(v_ests) and (c.hasta is null or c.hasta >= v_desde::timestamptz)
                                                  union
                                                  select r.equipo_id from public.mot_registros r
                                                   where r.estacion_id = any(v_ests) and r.fecha >= v_desde)), '[]'::jsonb),$p$,
$p$198:avisos-estado$p$);

select pg_temp.parchar('public._mot_devoluciones_json(uuid[], date)',
$p$               'lat', o.lat, 'lon', o.lon))$p$,
$p$               'lat', o.lat, 'lon', o.lon,
               'motor_equipo_id', (select dm.motor_equipo_id from public.mot_doc_motor dm where dm.documento_id = x.id) /* 198:motor-dev */))$p$,
$p$198:motor-dev$p$);

-- ---------------------------------------------------------------- F · control de columnas de persona (sql/192)
-- `mot_avisos_descartados.perfil_id` es una preferencia de pantalla (qué avisos ya vio), no un registro de trabajo.
insert into seguridad.perfil_referencias (tabla, columna, nota, excluida) values
  ('public.mot_avisos_descartados', 'perfil_id', 'preferencia de pantalla (avisos descartados, 198), no registro', true)
on conflict (tabla, columna) do nothing;
