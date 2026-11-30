-- =====================================================================
-- 170 · FERTIRRIEGO · «CORREGIR» UN REGISTRO (diseño 2026-11-30: docs/superpowers/specs/2026-11-30-fertirriego-corregir-registros-design.md)
-- =====================================================================
-- Pedido del usuario: corregir directamente (fecha, turno/DDT, productos, dosis, cantidades, horas, cloro, %…)
-- sin depender del estacionero. El libro (fert_movimientos) sigue INALTERABLE: corregir = anular el original con la
-- lógica de «Anular» que ya existe (_fert_op_anulacion) + registrar el nuevo con la lógica de registro que ya existe
-- (_fert_op_*), en UNA transacción (fn_fert_corregir). Idempotente por el UUID del documento nuevo (p_id, del cliente).
--
--   · Acción nueva `corregir` («Corregir», nivel 4) en la pantalla `fertirriego`. SIN concesiones automáticas: solo la
--     tiene quien tiene acceso total (fn_es_admin, como la 119 con «Eliminar por completo»); el usuario la da en Permisos.
--     Alcance: el de la matriz (fn_fert_puede); NO depende de la custodia.
--   · Tipos: aplicación (también histórica), recepción (con sus envases), conteo (productos y envases) y horas de riego
--     (fert_bitacora_riego: no tiene anulación; se reemplaza la fila del turno y día dentro de la misma transacción).
--     FUERA (con motivo): relevo y traslado (son de dos personas con código/autorización; ya tienen su camino:
--     «Anular diferencia» de la 115, cancelar/rechazar traslado); devolución de sobrante y devolución a bodega (no pedidas).
--     Los envases se corrigen dentro de la recepción o del conteo que los movió.
--   · Mientras corrige, la transacción marca `fert.corregir` = estaciones del documento: fn_fert_puede, _fert_autorizar
--     y _fert_historico_vigente dejan pasar SOLO esas estaciones (ya se validó «Corregir»), sin custodia ni permiso
--     temporal de histórico. Se limpia al terminar.
--   · La ANULACIÓN se fecha a la hora del documento original (no «ahora»): así el saldo a esa hora queda como si el
--     original no hubiera existido (necesario para que el conteo corregido calcule bien su diferencia).
--   · CORRECCIÓN SILENCIOSA (cambio del usuario 2026-11-30): si corrige el ADMINISTRADOR (fn_es_admin) la fila lleva
--     `silenciosa = true`; el teléfono recibe en `correcciones.ocultos` el original y la operación de anulación y NO los
--     muestra (como si siempre hubiera sido el corregido; sin insignia ni antes→después). Si corrige otra persona con
--     «Corregir», queda la huella visible (`correcciones.visibles`: insignia «Corregido», original anulado, antes→después).
--     La fila se guarda SIEMPRE (rastro técnico) y baja a AGL con `silenciosa` para que AGL la oculte por omisión.
--   · Tabla fert_correcciones (huella sha256 de antes|después) con RLS; baja a AGL en fn_fert_exportar → `correcciones`
--     (solo las no confirmadas). AGL confirma con fn_fert_correcciones_confirmar([{id, huella}]). Limpieza: confirmadas
--     hace más de 30 días cuyo documento original ya no está en Supabase.
--
-- Parches (pg_temp.parchar, con marca; el resto de cada función queda igual):
--   fn_fert_puede (98) · _fert_autorizar (169) · _fert_historico_vigente (140) · _fert_estado_campo_base (permiso)
--   · fn_fert_estado_campo (100/131/152: clave `correcciones`) · fn_fert_exportar (99/100 + 128/131/134: `correcciones`).
-- RE-CORRER LA 170 si se vuelve a correr: 98 · 91 o 169 · 116 o 140 · 94/99/100/119/152/162 (estado del teléfono)
--   · 99/100/128/131/134 (exportación a AGL). Correr DESPUÉS de la 169. Idempotente. Todo UPDATE/DELETE con WHERE.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

do $$
begin
    if to_regprocedure('public._fert_autorizar(uuid,text,timestamptz,boolean,uuid)') is null
       or to_regprocedure('public._fert_historico_vigente(uuid,uuid,date)') is null
       or to_regprocedure('public.fn_fert_exportar(bigint,integer)') is null
       or to_regclass('public.fert_eliminaciones') is null then
        raise exception '170: faltan migraciones anteriores (116, 119, 140).';
    end if;
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'acciones' and column_name = 'pestana') then
        raise exception '170: falta correr antes la 169.';
    end if;
end $$;


-- ---------------------------------------------------------------- 1 · permiso
insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel) values
    ('corregir', 'Corregir',
     'Fertirriego: corrige cualquier registro (aplicación, recepción, conteo, horas): anula el original y guarda el corregido con motivo. Lo del administrador no deja huella visible en la app.',
     134, true, 4)
on conflict (codigo) do update
set nombre = excluded.nombre, descripcion = excluded.descripcion, escribe = excluded.escribe, nivel = excluded.nivel;

update public.pantallas set acciones = acciones || 'corregir'::text
 where codigo = 'fertirriego' and not ('corregir' = any(acciones));
-- Sin concesiones automáticas: solo quien tiene acceso total (fn_es_admin). Los roles se la dan a mano en Permisos.


-- ---------------------------------------------------------------- 2 · tabla
create table if not exists public.fert_correcciones (
    id                  uuid primary key default gen_random_uuid(),
    tipo                text not null check (tipo in ('aplicacion', 'aplicacion_historica', 'recepcion', 'conteo', 'bitacora')),
    estacion_id         uuid not null references public.estaciones_riego(id) on delete cascade,
    documento_original  uuid not null,
    documento_nuevo     uuid not null unique,
    anulacion_operacion uuid,
    motivo              text not null,
    antes               jsonb not null,
    despues             jsonb not null,
    campos              text[] not null default '{}',
    observaciones       text[] not null default '{}',
    silenciosa          boolean not null default false,
    es_prueba           boolean not null default false,
    huella              text not null,
    corregido_por       uuid not null references public.perfiles(id),
    corregido_en        timestamptz not null default now(),
    bajado_at           timestamptz
);
create index if not exists idx_fert_correcciones_estacion on public.fert_correcciones (estacion_id, corregido_en desc);
create index if not exists idx_fert_correcciones_original on public.fert_correcciones (documento_original);
create index if not exists idx_fert_correcciones_pendientes on public.fert_correcciones (corregido_en) where bajado_at is null;
comment on table public.fert_correcciones is
'170: cada «Corregir» de Fertirriego (antes/después, motivo, quién, cuándo). silenciosa = la hizo el administrador: el teléfono oculta el original. Se baja a AGL y se purga.';

alter table public.fert_correcciones enable row level security;
drop policy if exists fert_correcciones_leer on public.fert_correcciones;
create policy fert_correcciones_leer on public.fert_correcciones for select to authenticated
    using (public.fn_es_admin() or (not silenciosa and public._fert_puede_base(estacion_id, 'ver')));
revoke insert, update, delete on public.fert_correcciones from anon, authenticated;
grant select on public.fert_correcciones to authenticated;


-- ---------------------------------------------------------------- 3 · parches
create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
    v_nuevo text := replace(p_nuevo, E'\r\n', E'\n');
    v_def   text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n     integer;
begin
    if position(p_marca in v_def) > 0 then
        return;   -- ya estaba parchada
    end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '170: en % se esperaba 1 aparición de «%» y hay %', p_fn, left(v_viejo, 80), v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '170: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- 3a · durante una corrección, las estaciones del documento pasan (ya se validó «Corregir»)
select pg_temp.parchar('public.fn_fert_puede(uuid, text)',
    $p$    select case
        when public._fert_es_prueba(p_estacion)$p$,
    $p$    select case
        when p_estacion::text = any(string_to_array(coalesce(current_setting('fert.corregir', true), ''), ',')) then true   -- 170:corregir
        when public._fert_es_prueba(p_estacion)$p$,
    '170:corregir');

select pg_temp.parchar('public._fert_autorizar(uuid, text, timestamptz, boolean, uuid)',
    $p$    if public._fert_custodio_en(p_estacion, p_momento) is distinct from (select auth.uid()) then$p$,
    $p$    if p_estacion::text = any(string_to_array(coalesce(current_setting('fert.corregir', true), ''), ',')) then
        return '{}';   -- 170:corregir · la corrección no pide custodia
    end if;
    if public._fert_custodio_en(p_estacion, p_momento) is distinct from (select auth.uid()) then$p$,
    '170:corregir');

select pg_temp.parchar('public._fert_historico_vigente(uuid, uuid, date)',
    $p$select public._campo_historico_vigente(p_persona, p_estacion, p_dia, 'fertirriego')$p$,
    $p$select p_estacion::text = any(string_to_array(coalesce(current_setting('fert.corregir', true), ''), ','))   /* 170:corregir */
           or public._campo_historico_vigente(p_persona, p_estacion, p_dia, 'fertirriego')$p$,
    '170:corregir');

-- 3b · el teléfono: el permiso por estación
select pg_temp.parchar('public._fert_estado_campo_base(date)',
    $p$'eliminar_definitivo', public.fn_fert_puede(e.id, 'eliminar_definitivo')$p$,
    $p$'eliminar_definitivo', public.fn_fert_puede(e.id, 'eliminar_definitivo'),
                    'corregir', public.fn_fert_puede(e.id, 'corregir') /* 170:permiso */$p$,
    '170:permiso');

-- 3c · el teléfono: qué ocultar (silenciosas) y qué marcar «Corregido» (visibles)
select pg_temp.parchar('public.fn_fert_estado_campo(date)',
    $p$    -- Nombres de todas las personas que aparecen$p$,
    $p$    -- 170:correcciones · silenciosas (administrador): solo los ids a ocultar; visibles: antes → después
    v_res := v_res || jsonb_build_object('correcciones', jsonb_build_object(
        'ocultos', coalesce((
            select jsonb_agg(x) from (
                select c.documento_original as x from public.fert_correcciones c where c.silenciosa and c.estacion_id = any(v_est)
                union all
                select c.anulacion_operacion from public.fert_correcciones c
                 where c.silenciosa and c.estacion_id = any(v_est) and c.anulacion_operacion is not null) o), '[]'::jsonb),
        'visibles', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', c.id, 'tipo', c.tipo, 'estacion_id', c.estacion_id,
                'documento_original', c.documento_original, 'documento_nuevo', c.documento_nuevo,
                'motivo', c.motivo, 'campos', to_jsonb(c.campos), 'antes', c.antes, 'despues', c.despues,
                'corregido_por', c.corregido_por,
                'corregido_por_nombre', (select p.nombre from public.perfiles p where p.id = c.corregido_por),
                'corregido_en', c.corregido_en) order by c.corregido_en)
            from public.fert_correcciones c
            where not c.silenciosa and c.estacion_id = any(v_est) and c.corregido_en >= v_desde), '[]'::jsonb)));

    -- Nombres de todas las personas que aparecen$p$,
    '170:correcciones');

-- 3d · AGL: las correcciones pendientes de bajar (con `silenciosa` para ocultarlas por omisión)
select pg_temp.parchar('public.fn_fert_exportar(bigint, integer)',
    $p$        'rechazados', coalesce(($p$,
    $p$        'correcciones', coalesce((   -- 170:correcciones · AGL verifica sha256(firmado) = huella y confirma
            select jsonb_agg(jsonb_build_object(
                'id', c.id, 'tipo', c.tipo, 'estacion', e.nombre, 'zona', z.nombre,
                'documento_original', c.documento_original, 'documento_nuevo', c.documento_nuevo,
                'anulacion_operacion', c.anulacion_operacion,
                'motivo', c.motivo, 'silenciosa', c.silenciosa, 'es_prueba', c.es_prueba,
                'corregido_por', p.nombre, 'corregido_en', c.corregido_en,
                'campos', to_jsonb(c.campos), 'observaciones', to_jsonb(c.observaciones),
                'antes', c.antes, 'despues', c.despues,
                'firmado', c.antes::text || '|' || c.despues::text, 'huella', c.huella)
                order by c.corregido_en)
            from public.fert_correcciones c
            join public.estaciones_riego e on e.id = c.estacion_id
            left join public.zonas z on z.id = e.zona_id
            left join public.perfiles p on p.id = c.corregido_por
            where c.estacion_id = any(v_reales) and c.bajado_at is null), '[]'::jsonb),

        'rechazados', coalesce(($p$,
    '170:correcciones');


-- ---------------------------------------------------------------- 4 · foto de un documento (forma del formulario)
create or replace function public._fert_corr_foto(p_tipo text, p_doc uuid)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
    select case
        when p_tipo in ('aplicacion', 'aplicacion_historica') then (
            select jsonb_build_object(
                'estacion_id', a.estacion_id, 'turno_ciclo_id', a.turno_ciclo_id, 'fecha', a.fecha,
                'ddt_plan', a.ddt_plan, 'fecha_plan', a.fecha_plan, 'extra', a.extra,
                'ejecutor_id', a.ejecutor_id, 'ejecutor2_id', a.ejecutor2_id, 'comentario', a.comentario,
                'lineas', coalesce((select jsonb_agg(jsonb_build_object('material_id', d.material_id, 'cantidad', d.cantidad)
                                                     order by d.material_id)
                                    from public.fert_aplicaciones_detalle d where d.aplicacion_id = a.id), '[]'::jsonb))
            from public.fert_aplicaciones a where a.id = p_doc)
        when p_tipo = 'recepcion' then (
            select jsonb_build_object(
                'estacion_id', r.estacion_id, 'fecha_hora', r.fecha_hora, 'chofer_id', r.chofer_id,
                'vehiculo_id', r.vehiculo_id, 'documento', r.documento, 'lugar', r.lugar, 'comentario', r.comentario,
                'turnos', coalesce((select jsonb_agg(t order by t) from unnest(r.turnos) t), '[]'::jsonb),
                'lineas', coalesce((select jsonb_agg(jsonb_build_object('material_id', d.material_id, 'cantidad', d.cantidad)
                                                     order by d.material_id)
                                    from public.fert_recepciones_detalle d where d.recepcion_id = r.id), '[]'::jsonb),
                'envases', coalesce((select jsonb_agg(jsonb_build_object('envase_id', x.envase_id, 'recibidos', x.rec, 'entregados', x.ent)
                                                      order by x.envase_id)
                                     from (select em.envase_id,
                                                  coalesce(sum(em.cantidad) filter (where em.motivo = 'RECEPCION'), 0)::integer as rec,
                                                  coalesce(-sum(em.cantidad) filter (where em.motivo = 'ENTREGA'), 0)::integer as ent
                                           from public.fert_envases_movimientos em
                                           where em.documento_id = r.id and em.motivo in ('RECEPCION', 'ENTREGA')
                                           group by em.envase_id) x), '[]'::jsonb))
            from public.fert_recepciones r where r.id = p_doc)
        when p_tipo = 'conteo' then (
            select jsonb_build_object(
                'estacion_id', c.estacion_id, 'fecha_hora', c.fecha_hora, 'comentario', c.comentario,
                'lineas', coalesce((select jsonb_agg(jsonb_build_object('material_id', d.material_id, 'cantidad_real', d.cantidad_real,
                                                                        'saldo_sistema', d.saldo_sistema) order by d.material_id)
                                    from public.fert_conteos_detalle d where d.conteo_id = c.id), '[]'::jsonb),
                'envases_ajuste', coalesce((select jsonb_agg(jsonb_build_object('envase_id', em.envase_id, 'ajuste', em.cantidad)
                                                             order by em.envase_id)
                                            from public.fert_envases_movimientos em
                                            where em.documento_id = c.id and em.motivo = 'CONTEO'), '[]'::jsonb))
            from public.fert_conteos c where c.id = p_doc)
        when p_tipo = 'bitacora' then (
            select jsonb_build_object(
                'estacion_id', b.estacion_id, 'turno_ciclo_id', b.turno_ciclo_id, 'fecha', b.fecha,
                'horas_fertilizacion', b.horas_fertilizacion, 'horas_riego', b.horas_riego,
                'hora_inicio', b.hora_inicio, 'hora_fin', b.hora_fin,
                'ppm_cloro_cabezal', b.ppm_cloro_cabezal, 'ppm_cloro_campo', b.ppm_cloro_campo,
                'pct_fertilizacion', b.pct_fertilizacion,
                'ejecutor_id', b.ejecutor_id, 'ejecutor2_id', b.ejecutor2_id, 'comentario', b.comentario)
            from public.fert_bitacora_riego b where b.operacion_id = p_doc)
    end
$$;
revoke execute on function public._fert_corr_foto(text, uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------- 5 · corregir
-- p_tipo: aplicacion | aplicacion_historica | recepcion | conteo | bitacora
-- p_documento: id del documento (en «bitacora», puede ir null: se busca por p_datos.original_turno_ciclo_id + original_fecha)
-- p_datos: los datos del registro corregido, iguales a los del formulario (+ opcional `_ubicacion` {lat, lon, precision})
-- p_id: UUID del documento nuevo (lo genera el cliente): repetir la llamada con el mismo p_id no repite nada
create or replace function public.fn_fert_corregir(p_tipo text, p_documento uuid, p_datos jsonb, p_motivo text, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_yo        uuid := (select auth.uid());
    v_motivo    text := nullif(btrim(coalesce(p_motivo, '')), '');
    v_tipo      text := p_tipo;
    v_prev      public.fert_correcciones%rowtype;
    v_estacion  uuid;
    v_est2      uuid;
    v_anulado   timestamptz;
    v_historica boolean;
    v_fecha_doc timestamptz;
    v_doc       uuid := p_documento;
    v_turno_o   uuid;
    v_fecha_o   date;
    v_turno_n   uuid;
    v_antes     jsonb;
    v_despues   jsonb;
    v_datos     jsonb;
    v_ubic      jsonb;
    v_anul_id   uuid;
    v_obs       text[] := '{}';
    v_campos    text[];
    v_silencio  boolean;
    v_huella    text;
    v_id        uuid;
begin
    if v_yo is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.' using errcode = '42501';
    end if;
    if p_id is null then
        raise exception 'Falta el identificador del registro corregido. Actualiza la aplicación.';
    end if;

    -- Reintento: ya se corrigió con este mismo id → se responde lo mismo
    select * into v_prev from public.fert_correcciones where documento_nuevo = p_id;
    if found then
        return jsonb_build_object('id', v_prev.id, 'documento_nuevo', v_prev.documento_nuevo,
                                  'observaciones', to_jsonb(v_prev.observaciones), 'silenciosa', v_prev.silenciosa,
                                  'ya_existia', true);
    end if;
    if exists (select 1 from public.fert_operaciones where id = p_id) then
        raise exception 'Ese identificador ya se usó en otro registro. Vuelve a abrir la corrección.';
    end if;

    if v_motivo is null or char_length(v_motivo) < 3 then
        raise exception 'Escribe el motivo de la corrección.';
    end if;
    if char_length(v_motivo) > 500 then
        raise exception 'El motivo es muy largo (máximo 500 letras).';
    end if;
    if p_datos is null or jsonb_typeof(p_datos) <> 'object' then
        raise exception 'Faltan los datos corregidos.';
    end if;
    if v_tipo is null or v_tipo not in ('aplicacion', 'aplicacion_historica', 'recepcion', 'conteo', 'bitacora') then
        raise exception 'Ese tipo de registro no se puede corregir aquí (relevos y traslados tienen su propio camino).';
    end if;

    -- El original (bloqueado mientras se corrige)
    if v_tipo in ('aplicacion', 'aplicacion_historica') then
        select a.estacion_id, a.anulado_at, coalesce(a.historica, false), a.fecha_hora
          into v_estacion, v_anulado, v_historica, v_fecha_doc
          from public.fert_aplicaciones a where a.id = v_doc for update;
        v_tipo := case when v_historica then 'aplicacion_historica' else 'aplicacion' end;   -- manda el documento
    elsif v_tipo = 'recepcion' then
        select r.estacion_id, r.anulado_at, r.fecha_hora into v_estacion, v_anulado, v_fecha_doc
          from public.fert_recepciones r where r.id = v_doc for update;
    elsif v_tipo = 'conteo' then
        select c.estacion_id, c.anulado_at, c.fecha_hora into v_estacion, v_anulado, v_fecha_doc
          from public.fert_conteos c where c.id = v_doc for update;
    else
        if v_doc is not null then
            select b.estacion_id, b.turno_ciclo_id, b.fecha into v_estacion, v_turno_o, v_fecha_o
              from public.fert_bitacora_riego b where b.operacion_id = v_doc for update;
        else
            v_turno_o := public._fert_uuid(p_datos->>'original_turno_ciclo_id');
            begin
                v_fecha_o := nullif(btrim(coalesce(p_datos->>'original_fecha', '')), '')::date;
            exception when others then
                raise exception 'La fecha original de las horas no es válida.';
            end;
            select b.estacion_id, b.operacion_id into v_estacion, v_doc
              from public.fert_bitacora_riego b where b.turno_ciclo_id = v_turno_o and b.fecha = v_fecha_o for update;
        end if;
    end if;

    if v_estacion is null then
        raise exception 'El registro a corregir no existe (puede que ya esté en AGL: corrígelo allá).';
    end if;
    if v_anulado is not null then
        raise exception 'Ese registro está anulado: no se corrige.';
    end if;
    if v_tipo <> 'bitacora' and exists (select 1 from public.fert_correcciones where documento_original = v_doc) then
        raise exception 'Ese registro ya fue corregido.';
    end if;
    if not public.fn_fert_puede(v_estacion, 'corregir') then
        raise exception 'Tu rol no tiene «Corregir» en Fertirriego para esta estación. Se configura en Permisos.' using errcode = '42501';
    end if;

    -- La estación no cambia al corregir (salvo las horas, que van con su turno)
    v_ubic := p_datos->'_ubicacion';
    v_datos := (p_datos - '_ubicacion' - 'original_turno_ciclo_id' - 'original_fecha' - 'acepta_negativo' - 'codigo');
    if v_tipo = 'bitacora' then
        v_turno_n := public._fert_uuid(v_datos->>'turno_ciclo_id');
        select tc.estacion_id into v_est2 from public.turnos_ciclo tc where tc.id = v_turno_n;
        if v_est2 is null then
            raise exception 'El turno no existe o no tiene estación. Actualiza la aplicación.';
        end if;
        if v_est2 <> v_estacion and not public.fn_fert_puede(v_est2, 'corregir') then
            raise exception 'Tu rol no tiene «Corregir» en la estación del turno nuevo.' using errcode = '42501';
        end if;
    else
        v_datos := v_datos || jsonb_build_object('estacion_id', v_estacion);
    end if;

    v_antes := public._fert_corr_foto(v_tipo, v_doc);
    v_silencio := public.fn_es_admin();

    -- Solo estas estaciones pasan las reglas de permiso/custodia mientras dura la corrección
    perform set_config('fert.corregir', concat_ws(',', v_estacion::text, v_est2::text), true);

    -- 1 · anular el original (la misma lógica de «Anular»), fechado a la hora del original
    if v_tipo = 'bitacora' then
        -- las horas no tienen anulación: se quita la fila del turno y día y se escribe la corregida (misma transacción)
        delete from public.fert_bitacora_riego b
         where b.turno_ciclo_id = v_turno_o and b.fecha = v_fecha_o and b.operacion_id = v_doc;
    else
        v_anul_id := gen_random_uuid();
        v_obs := public._fert_obs(v_obs, public._fert_procesar(jsonb_build_object(
            'id', v_anul_id, 'tipo', 'anulacion', 'creado_en', v_fecha_doc, 'inmediato', false,
            'dispositivo', 'corregir', 'ubicacion', v_ubic,
            'datos', jsonb_build_object('estacion_id', v_estacion,
                                        'documento_tipo', case when v_tipo = 'aplicacion_historica' then 'aplicacion' else v_tipo end,
                                        'documento_id', v_doc, 'motivo', 'Corrección: ' || v_motivo))));
    end if;

    -- 2 · registrar el corregido (la misma lógica de registro)
    v_obs := public._fert_obs(v_obs, public._fert_procesar(jsonb_build_object(
        'id', p_id, 'tipo', v_tipo, 'creado_en', now(), 'inmediato', false,
        'dispositivo', 'corregir', 'ubicacion', v_ubic, 'datos', v_datos)));

    perform set_config('fert.corregir', '', true);

    v_despues := public._fert_corr_foto(v_tipo, p_id);
    if v_despues is null then
        raise exception 'No se pudo leer el registro corregido.';
    end if;
    v_campos := array(select k from (select jsonb_object_keys(v_antes) k union select jsonb_object_keys(v_despues)) x
                       where (v_antes -> k) is distinct from (v_despues -> k) order by k);
    -- quitar del aviso lo que no es error (sin ubicación al corregir no es del campo)
    v_obs := array(select o from unnest(v_obs) o where o <> 'SIN_UBICACION');
    v_huella := encode(sha256(convert_to(v_antes::text || '|' || v_despues::text, 'UTF8')), 'hex');

    insert into public.fert_correcciones
        (tipo, estacion_id, documento_original, documento_nuevo, anulacion_operacion, motivo, antes, despues, campos,
         observaciones, silenciosa, es_prueba, huella, corregido_por)
    values
        (v_tipo, v_estacion, v_doc, p_id, v_anul_id, v_motivo, v_antes, v_despues, v_campos,
         v_obs, v_silencio, public._fert_es_prueba(v_estacion), v_huella, v_yo)
    returning id into v_id;

    return jsonb_build_object('id', v_id, 'documento_nuevo', p_id, 'observaciones', to_jsonb(v_obs),
                              'silenciosa', v_silencio, 'campos', to_jsonb(v_campos), 'ya_existia', false);
end;
$$;
revoke execute on function public.fn_fert_corregir(text, uuid, jsonb, text, uuid) from public, anon;
grant execute on function public.fn_fert_corregir(text, uuid, jsonb, text, uuid) to authenticated;


-- ---------------------------------------------------------------- 6 · AGL confirma lo que guardó bien
create or replace function public.fn_fert_correcciones_confirmar(p_confirmaciones jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_ok  jsonb;
    v_mal jsonb;
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.' using errcode = '42501';
    end if;
    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego_agl', 'publicar')) then
        raise exception 'Tu rol no tiene permiso para confirmar correcciones (Conexión AGL · publicar).' using errcode = '42501';
    end if;
    if p_confirmaciones is null or jsonb_typeof(p_confirmaciones) <> 'array' then
        raise exception 'Se esperaba una lista de {id, huella}.' using errcode = '22023';
    end if;

    update public.fert_correcciones c
       set bajado_at = coalesce(c.bajado_at, now())
      from (select public._fert_uuid(x->>'id') as id, x->>'huella' as h from jsonb_array_elements(p_confirmaciones) x) k
     where c.id = k.id and c.huella = k.h;

    -- limpieza: ya en AGL hace más de 30 días y el original ya no está en Supabase (no hace falta ocultarlo)
    delete from public.fert_correcciones c
     where c.bajado_at is not null and c.bajado_at < now() - interval '30 days'
       and not exists (select 1 from public.fert_operaciones o where o.id = c.documento_original);

    select coalesce(jsonb_agg(k.id), '[]'::jsonb) into v_ok
      from (select public._fert_uuid(x->>'id') as id, x->>'huella' as h from jsonb_array_elements(p_confirmaciones) x) k
     where exists (select 1 from public.fert_correcciones c where c.id = k.id and c.huella = k.h and c.bajado_at is not null)
        or not exists (select 1 from public.fert_correcciones c where c.id = k.id);   -- ya purgada = estaba confirmada
    select coalesce(jsonb_agg(k.id), '[]'::jsonb) into v_mal
      from (select public._fert_uuid(x->>'id') as id, x->>'huella' as h from jsonb_array_elements(p_confirmaciones) x) k
     where exists (select 1 from public.fert_correcciones c where c.id = k.id and c.huella is distinct from k.h);
    return jsonb_build_object('confirmadas', v_ok, 'rechazadas', v_mal);
end;
$$;
revoke execute on function public.fn_fert_correcciones_confirmar(jsonb) from public, anon;
grant execute on function public.fn_fert_correcciones_confirmar(jsonb) to authenticated;

notify pgrst, 'reload schema';
