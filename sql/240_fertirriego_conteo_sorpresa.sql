-- =====================================================================
-- 240 · FERTIRRIEGO · CONTEO SORPRESA (2026-12-20)
-- =====================================================================
-- El administrador le pide a una estación que cuente (todos sus productos o los que elija). El estacionero recibe una alerta, abre el
-- conteo y escribe lo que HAY: NO ve cuánto dice el sistema (conteo ciego). El servidor compara contra el saldo de ese momento:
--   · cuadra  -> el pedido se cierra solo;
--   · no cuadra -> NO cambia ningún saldo ni se marca como pérdida: queda un pendiente con la diferencia por producto. El administrador
--     pone la causa y decide si ajusta el saldo (solo entonces se mueve la bodega).
-- Lo que se hace:
--   1) acción «pedir_conteo» (Pedir conteo a la estación); se marca por rol (el administrador siempre puede).
--   2) tablas `fert_conteo_pedidos` y `fert_conteo_pedido_lineas` (sin acceso directo: solo por funciones).
--   3) fn_fert_conteo_pedir / pendientes / responder / revision / resolver / cancelar.
-- Idempotente. No parcha ninguna función existente.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- ---------------------------------------------------------------- 1 · permiso
insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel) values
    ('pedir_conteo', 'Pedir conteo a la estación',
     'Fertirriego: pedirle a una estación que cuente sus productos (conteo sorpresa, sin ver lo que dice el sistema) y ver el resultado.',
     141, true, 1)
on conflict (codigo) do update
set nombre = excluded.nombre, descripcion = excluded.descripcion, escribe = excluded.escribe, nivel = excluded.nivel;

update public.pantallas set acciones = acciones || 'pedir_conteo'::text
 where codigo = 'fertirriego' and not ('pedir_conteo' = any(acciones));

-- ---------------------------------------------------------------- 2 · tablas
create table if not exists public.fert_conteo_pedidos (
    id             uuid primary key default gen_random_uuid(),
    estacion_id    uuid not null references public.estaciones_riego(id),
    materiales     uuid[],                                   -- null = todos los productos de la estación
    nota           text,
    estado         text not null default 'PENDIENTE' check (estado in ('PENDIENTE', 'CUADRA', 'DIFERENCIA', 'RESUELTO', 'CANCELADO')),
    pedido_por     uuid not null references public.perfiles(id),
    pedido_en      timestamptz not null default now(),
    respondido_por uuid references public.perfiles(id),
    respondido_en  timestamptz,
    comentario     text,
    cerrado_por    uuid references public.perfiles(id),
    cerrado_en     timestamptz
);
create index if not exists fert_conteo_pedidos_estacion_idx on public.fert_conteo_pedidos (estacion_id, pedido_en desc);
create unique index if not exists fert_conteo_pedidos_uno_pendiente on public.fert_conteo_pedidos (estacion_id) where estado = 'PENDIENTE';

create table if not exists public.fert_conteo_pedido_lineas (
    pedido_id      uuid not null references public.fert_conteo_pedidos(id) on delete cascade,
    material_id    uuid not null references public.materiales(id),
    saldo_sistema  numeric not null,
    contado        numeric not null,
    diferencia     numeric not null,
    causa          text,
    ajustado       boolean not null default false,
    primary key (pedido_id, material_id)
);
alter table public.fert_conteo_pedidos enable row level security;
alter table public.fert_conteo_pedido_lineas enable row level security;
revoke all on public.fert_conteo_pedidos, public.fert_conteo_pedido_lineas from anon, authenticated;

-- ---------------------------------------------------------------- 3 · funciones
-- Productos que se cuentan en un pedido (null = los que la estación maneja: con saldo guardado)
create or replace function public._fert_conteo_productos(p_estacion uuid, p_materiales uuid[])
returns table (material_id uuid, nombre text, codigo text, unidad text)
language sql stable security definer set search_path = public, pg_temp as $$
    select m.id, coalesce(m.descripcion, m.codigo), m.codigo, m.unidad
      from public.materiales m
     where (case when p_materiales is not null then m.id = any(p_materiales)
                 else m.id in (select s.material_id from public.fert_saldos s where s.estacion_id = p_estacion) end)
     order by coalesce(m.descripcion, m.codigo)
$$;
revoke all on function public._fert_conteo_productos(uuid, uuid[]) from public, anon, authenticated;

create or replace function public.fn_fert_conteo_pedir(p_estacion uuid, p_materiales uuid[] default null, p_nota text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_id uuid := gen_random_uuid();
    v_nombre text;
    v_n integer;
begin
    if not (public.fn_es_admin() or public.fn_fert_puede(p_estacion, 'pedir_conteo')) then
        raise exception 'No tienes permiso para pedir un conteo.';
    end if;
    select e.nombre into v_nombre from public.estaciones_riego e where e.id = p_estacion;
    if v_nombre is null then raise exception 'La estación no existe.'; end if;
    if p_materiales is not null and coalesce(array_length(p_materiales, 1), 0) = 0 then p_materiales := null; end if;
    select count(*) into v_n from public._fert_conteo_productos(p_estacion, p_materiales);
    if v_n = 0 then raise exception 'La estación no tiene productos para contar.'; end if;
    if exists (select 1 from public.fert_conteo_pedidos where estacion_id = p_estacion and estado = 'PENDIENTE') then
        raise exception 'Ya hay un conteo pedido a esta estación que no se ha enviado.';
    end if;
    insert into public.fert_conteo_pedidos (id, estacion_id, materiales, nota, pedido_por)
    values (v_id, p_estacion, p_materiales, nullif(left(btrim(coalesce(p_nota, '')), 200), ''), (select auth.uid()));
    perform public._alerta_emitir(jsonb_build_object(
        'clave', 'conteo|' || v_id, 'tipo', 'otro', 'gravedad', 'media',
        'titulo', 'Cuenta tus productos', 'cuerpo', left(coalesce(nullif(btrim(p_nota), ''), 'Te pidieron un conteo en ' || v_nombre || '. Cuenta lo que hay y envíalo.'), 140),
        'destino', jsonb_build_object('pantalla', 'fertirriego', 'estacion_id', p_estacion::text)));
    return v_id;
end $$;

-- Responder un conteo pedido NO exige el permiso «Contar» (ese botón se deja oculto a los estacioneros: el conteo normal es solo para el inicio);
-- basta ver la estación. Queda quién respondió.
-- Lo que ve QUIEN CUENTA: solo los productos, nunca el saldo del sistema
create or replace function public.fn_fert_conteo_pendientes(p_estacion uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    if not (public.fn_es_admin() or public.fn_fert_puede(p_estacion, 'ver')) then
        return '[]'::jsonb;
    end if;
    return coalesce((
        select jsonb_agg(jsonb_build_object(
                   'id', p.id, 'nota', p.nota, 'pedido_en', p.pedido_en,
                   'productos', (select coalesce(jsonb_agg(jsonb_build_object('material_id', x.material_id, 'nombre', x.nombre, 'codigo', x.codigo, 'unidad', x.unidad)
                                                           order by x.nombre), '[]'::jsonb)
                                   from public._fert_conteo_productos(p.estacion_id, p.materiales) x))
                   order by p.pedido_en)
          from public.fert_conteo_pedidos p
         where p.estacion_id = p_estacion and p.estado = 'PENDIENTE'), '[]'::jsonb);
end $$;

create or replace function public.fn_fert_conteo_responder(p_pedido uuid, p_lineas jsonb, p_comentario text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_p public.fert_conteo_pedidos%rowtype;
    v_l jsonb;
    v_mat uuid;
    v_real numeric;
    v_sis numeric;
    v_vistos uuid[] := '{}';
    v_permitidos uuid[];
    v_dif integer := 0;
    v_nombre text;
begin
    select * into v_p from public.fert_conteo_pedidos where id = p_pedido for update;
    if v_p.id is null then raise exception 'El conteo no existe.'; end if;
    if not (public.fn_es_admin() or public.fn_fert_puede(v_p.estacion_id, 'ver')) then
        raise exception 'No tienes permiso en esta estación.';
    end if;
    if v_p.estado <> 'PENDIENTE' then raise exception 'Este conteo ya se envió o se canceló.'; end if;
    if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then raise exception 'Escribe lo que contaste.'; end if;
    v_permitidos := array(select x.material_id from public._fert_conteo_productos(v_p.estacion_id, v_p.materiales) x);
    for v_l in select value from jsonb_array_elements(p_lineas) loop
        v_mat := public._fert_uuid(v_l->>'material_id');
        if v_mat is null or not (v_mat = any(v_permitidos)) then raise exception 'Un producto no es de este conteo. Actualiza la aplicación.'; end if;
        if v_mat = any(v_vistos) then raise exception 'Un producto está repetido.'; end if;
        v_vistos := v_vistos || v_mat;
        begin
            v_real := round(replace(btrim(v_l->>'cantidad_real'), ',', '')::numeric, 4);
        exception when others then raise exception 'La cantidad contada no es un número válido.'; end;
        if v_real is null or v_real < 0 or v_real > 1000000 then raise exception 'La cantidad contada debe estar entre 0 y 1,000,000.'; end if;
        v_sis := coalesce((select s.disponible from public.fert_saldos s where s.estacion_id = v_p.estacion_id and s.material_id = v_mat), 0);
        insert into public.fert_conteo_pedido_lineas (pedido_id, material_id, saldo_sistema, contado, diferencia)
        values (p_pedido, v_mat, v_sis, v_real, round(v_real - v_sis, 4));
        if abs(v_real - v_sis) > 0.001 then v_dif := v_dif + 1; end if;
    end loop;
    -- Lo que no contó cuenta como no enviado: el pedido exige todos los productos
    if exists (select 1 from unnest(v_permitidos) u where not (u = any(v_vistos))) then
        raise exception 'Faltan productos por contar. Escribe 0 si no hay.';
    end if;
    update public.fert_conteo_pedidos
       set estado = case when v_dif = 0 then 'CUADRA' else 'DIFERENCIA' end,
           respondido_por = (select auth.uid()), respondido_en = now(),
           comentario = nullif(left(btrim(coalesce(p_comentario, '')), 300), ''),
           cerrado_por = case when v_dif = 0 then (select auth.uid()) end, cerrado_en = case when v_dif = 0 then now() end
     where id = p_pedido;
    perform public._alerta_cerrar_prefijo('conteo|' || p_pedido);
    if v_dif > 0 then
        select e.nombre into v_nombre from public.estaciones_riego e where e.id = v_p.estacion_id;
        perform public._alerta_emitir(jsonb_build_object(
            'clave', 'conteodif|' || p_pedido, 'tipo', 'otro', 'gravedad', 'alta',
            'titulo', 'Conteo con diferencias', 'cuerpo', left(v_nombre || ': ' || v_dif || ' producto(s) no cuadran. Revísalo.', 140),
            'destino', jsonb_build_object('pantalla', 'fertirriego', 'estacion_id', v_p.estacion_id::text, 'pestana', 'revisar')));
    end if;
    return jsonb_build_object('enviado', true);   -- el estacionero NO recibe el resultado (conteo ciego)
end $$;

-- Pedidos con su resultado: solo quien pide conteos
create or replace function public.fn_fert_conteo_revision(p_estacion uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    if not (public.fn_es_admin() or public.fn_fert_puede(p_estacion, 'pedir_conteo')) then
        raise exception 'No tienes permiso para ver los conteos pedidos.';
    end if;
    return jsonb_build_object(
        'puede_resolver', public.fn_es_admin(),
        'pedidos', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'id', p.id, 'estado', p.estado, 'nota', p.nota, 'pedido_en', p.pedido_en,
                       'pedido_por', (select n.nombre from public.perfiles n where n.id = p.pedido_por),
                       'respondido_en', p.respondido_en,
                       'respondido_por', (select n.nombre from public.perfiles n where n.id = p.respondido_por),
                       'comentario', p.comentario,
                       'productos', case when p.estado = 'PENDIENTE'
                           then (select count(*) from public._fert_conteo_productos(p.estacion_id, p.materiales))
                           else (select count(*) from public.fert_conteo_pedido_lineas l where l.pedido_id = p.id) end,
                       'lineas', (select coalesce(jsonb_agg(jsonb_build_object(
                                      'material_id', l.material_id, 'nombre', coalesce(m.descripcion, m.codigo), 'unidad', m.unidad,
                                      'sistema', l.saldo_sistema, 'contado', l.contado, 'diferencia', l.diferencia,
                                      'causa', l.causa, 'ajustado', l.ajustado)
                                      order by (abs(l.diferencia) > 0.001) desc, m.descripcion), '[]'::jsonb)
                                    from public.fert_conteo_pedido_lineas l join public.materiales m on m.id = l.material_id
                                   where l.pedido_id = p.id))
                       order by p.pedido_en desc)
              from (select * from public.fert_conteo_pedidos where estacion_id = p_estacion order by pedido_en desc limit 20) p), '[]'::jsonb));
end $$;

-- El administrador pone la causa de una diferencia y decide si ajusta el saldo (solo entonces se mueve la bodega)
create or replace function public.fn_fert_conteo_resolver(p_pedido uuid, p_material uuid, p_causa text, p_ajustar boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_p public.fert_conteo_pedidos%rowtype;
    v_l public.fert_conteo_pedido_lineas%rowtype;
    v_actual numeric;
    v_op uuid := gen_random_uuid();
    v_pend integer;
begin
    if not public.fn_es_admin() then raise exception 'Solo el administrador resuelve las diferencias de un conteo.'; end if;
    p_causa := nullif(left(btrim(coalesce(p_causa, '')), 200), '');
    if p_causa is null then raise exception 'Elige o escribe la causa de la diferencia.'; end if;
    select * into v_p from public.fert_conteo_pedidos where id = p_pedido for update;
    if v_p.id is null or v_p.estado <> 'DIFERENCIA' then raise exception 'Este conteo no tiene diferencias por resolver.'; end if;
    select * into v_l from public.fert_conteo_pedido_lineas where pedido_id = p_pedido and material_id = p_material for update;
    if v_l.pedido_id is null or abs(v_l.diferencia) <= 0.001 then raise exception 'Ese producto no tiene diferencia.'; end if;
    if v_l.causa is not null then raise exception 'Esa diferencia ya se resolvió.'; end if;
    if p_ajustar then
        v_actual := coalesce((select s.disponible from public.fert_saldos s where s.estacion_id = v_p.estacion_id and s.material_id = p_material), 0);
        if abs(v_l.contado - v_actual) > 0.0001 then
            insert into public.fert_operaciones (id, tipo, estacion_id, perfil_id, creado_en, enviado_en, inmediato, datos, resultado, mensaje)
            values (v_op, 'conteo_sorpresa', v_p.estacion_id, (select auth.uid()), now(), now(), true,
                    jsonb_build_object('pedido_id', p_pedido, 'causa', p_causa), 'ACEPTADO', 'Ajuste por conteo sorpresa: ' || p_causa);
            perform public._fert_mover(v_op, v_p.estacion_id, p_material, 'AJUSTE_CONTEO', round(v_l.contado - v_actual, 4), now(), null,
                                       'conteo', p_pedido, true);
        end if;
    end if;
    update public.fert_conteo_pedido_lineas set causa = p_causa, ajustado = coalesce(p_ajustar, false)
     where pedido_id = p_pedido and material_id = p_material;
    select count(*) into v_pend from public.fert_conteo_pedido_lineas where pedido_id = p_pedido and abs(diferencia) > 0.001 and causa is null;
    if v_pend = 0 then
        update public.fert_conteo_pedidos set estado = 'RESUELTO', cerrado_por = (select auth.uid()), cerrado_en = now() where id = p_pedido;
        perform public._alerta_cerrar_prefijo('conteodif|' || p_pedido);
    end if;
    return jsonb_build_object('pendientes', v_pend);
end $$;

create or replace function public.fn_fert_conteo_cancelar(p_pedido uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_p public.fert_conteo_pedidos%rowtype;
begin
    select * into v_p from public.fert_conteo_pedidos where id = p_pedido for update;
    if v_p.id is null then raise exception 'El conteo no existe.'; end if;
    if not (public.fn_es_admin() or public.fn_fert_puede(v_p.estacion_id, 'pedir_conteo')) then
        raise exception 'No tienes permiso para cancelar este conteo.';
    end if;
    if v_p.estado <> 'PENDIENTE' then raise exception 'Solo se cancela un conteo que todavía no se envió.'; end if;
    update public.fert_conteo_pedidos set estado = 'CANCELADO', cerrado_por = (select auth.uid()), cerrado_en = now() where id = p_pedido;
    perform public._alerta_cerrar_prefijo('conteo|' || p_pedido);
end $$;

revoke all on function public.fn_fert_conteo_pedir(uuid, uuid[], text), public.fn_fert_conteo_pendientes(uuid),
    public.fn_fert_conteo_responder(uuid, jsonb, text), public.fn_fert_conteo_revision(uuid),
    public.fn_fert_conteo_resolver(uuid, uuid, text, boolean), public.fn_fert_conteo_cancelar(uuid) from public, anon;
grant execute on function public.fn_fert_conteo_pedir(uuid, uuid[], text), public.fn_fert_conteo_pendientes(uuid),
    public.fn_fert_conteo_responder(uuid, jsonb, text), public.fn_fert_conteo_revision(uuid),
    public.fn_fert_conteo_resolver(uuid, uuid, text, boolean), public.fn_fert_conteo_cancelar(uuid) to authenticated;
notify pgrst, 'reload schema';
