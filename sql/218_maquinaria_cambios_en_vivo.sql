-- =====================================================================
-- 218 · MAQUINARIA: LO QUE CAMBIA EN CAMPO SE VE ENSEGUIDA EN AGL
--
-- Ejecutar DESPUÉS de la 217. Primero en DESARROLLO, luego en PRODUCCIÓN. Idempotente.
--
-- maq_cambios guarda UNA fila por ticket / horómetro / labor / línea que cambió o se borró (no crece con cada
-- edición: se actualiza su número). AGL pregunta «qué hay desde el número N» (fn_maq_cambios) y trae solo eso.
-- =====================================================================

create sequence if not exists public.maq_cambios_seq;

create table if not exists public.maq_cambios (
    tabla   text        not null,
    fila_id uuid        not null,
    seq     bigint      not null default nextval('public.maq_cambios_seq'),
    borrada boolean     not null default false,
    en      timestamptz not null default clock_timestamp(),
    primary key (tabla, fila_id)
);
create index if not exists maq_cambios_seq_idx on public.maq_cambios (seq);
create index if not exists maq_cambios_en_idx  on public.maq_cambios (en);
alter table public.maq_cambios enable row level security;   -- sin políticas: solo se lee por fn_maq_cambios
revoke all on public.maq_cambios from anon, authenticated;
revoke all on sequence public.maq_cambios_seq from anon, authenticated;

create or replace function public._maq_anotar_cambio()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    insert into public.maq_cambios (tabla, fila_id, borrada)
    values (tg_table_name, case when tg_op = 'DELETE' then old.id else new.id end, tg_op = 'DELETE')
    on conflict (tabla, fila_id) do update
        set seq = nextval('public.maq_cambios_seq'), borrada = excluded.borrada, en = clock_timestamp();
    return null;
end $$;
revoke execute on function public._maq_anotar_cambio() from public, anon, authenticated;

do $$
declare
    t text;
begin
    foreach t in array array['tickets', 'horometros', 'registros', 'registro_detalle']
    loop
        execute format('drop trigger if exists trg_zzz_maq_cambio on public.%I', t);
        execute format('create trigger trg_zzz_maq_cambio after insert or update or delete on public.%I
                        for each row execute function public._maq_anotar_cambio()', t);
    end loop;
end $$;

-- p = { desde: número o null }
--   desde null  -> solo { hasta }: AGL hace su bajada completa y sigue desde ahí.
--   desde N     -> { hasta, hay_mas, filas: {tabla: [fila como texto]}, eliminados: {tabla: [id]} }
-- Además de lo posterior a N repite lo de los últimos 20 s: una transacción puede confirmar tarde con un número menor.
create or replace function public.fn_maq_cambios(p jsonb default '{}'::jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_desde  bigint := nullif(p ->> 'desde', '')::bigint;
    v_tope   constant integer := 1500;
    v_hasta  bigint;
    v_mas    boolean := false;
    v_filas  jsonb := '{}'::jsonb;
    v_fuera  jsonb := '{}'::jsonb;
    v_t      text;
    v_ids    uuid[];
    v_txt    jsonb;
begin
    perform public._maq_exigir_agl();
    select coalesce(max(seq), 0) into v_hasta from public.maq_cambios;
    if v_desde is null then
        return jsonb_build_object('hasta', v_hasta);
    end if;
    if (select count(*) from public.maq_cambios where seq > v_desde) > v_tope then
        v_mas := true;
        select max(seq) into v_hasta from (select seq from public.maq_cambios where seq > v_desde order by seq limit v_tope) x;
    end if;
    foreach v_t in array array['tickets', 'horometros', 'registros', 'registro_detalle']
    loop
        select array_agg(fila_id) into v_ids from public.maq_cambios
         where tabla = v_t and not borrada and ((seq > v_desde and seq <= v_hasta) or en > now() - interval '20 seconds');
        if v_ids is not null then
            execute format('select coalesce(jsonb_agg(to_jsonb(to_jsonb(x)::text)), ''[]''::jsonb) from public.%I x where x.id = any ($1)', v_t)
               into v_txt using v_ids;
            v_filas := v_filas || jsonb_build_object(v_t, v_txt);
        end if;
        select jsonb_agg(fila_id) into v_txt from public.maq_cambios
         where tabla = v_t and borrada and ((seq > v_desde and seq <= v_hasta) or en > now() - interval '20 seconds');
        if v_txt is not null then
            v_fuera := v_fuera || jsonb_build_object(v_t, v_txt);
        end if;
    end loop;
    return jsonb_build_object('hasta', v_hasta, 'hay_mas', v_mas, 'filas', v_filas, 'eliminados', v_fuera);
end $$;
revoke execute on function public.fn_maq_cambios(jsonb) from public, anon;
grant  execute on function public.fn_maq_cambios(jsonb) to authenticated;

-- =====================================================================
-- LO NOTIFICADO EN SAP NO LO MUEVE EL REPARTO DE HORAS
--
-- Al guardar un documento de SAP las horas de esa línea quedan FIJAS (horas_manual): cambiar el horómetro, otro lote u
-- otra labor reparte solo entre las demás líneas. Si se anulan todos sus documentos, vuelve a como estaba.
-- (El candado de la 217 sigue: tocar la propia línea pide motivo, y no se baja ni se elimina sin anular en SAP.)
-- =====================================================================

alter table public.maq_notificaciones_sap add column if not exists era_manual boolean;

create or replace function public._maq_sap_fija_horas()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if tg_op = 'INSERT' then
        -- cómo estaba la línea ANTES del primer documento vigente
        select coalesce((select n.era_manual from public.maq_notificaciones_sap n
                          where n.detalle_id = new.detalle_id and n.anulada_en is null limit 1),
                        (select d.horas_manual from public.registro_detalle d where d.id = new.detalle_id), false)
          into new.era_manual;
        return new;
    end if;
    return null;
end $$;

create or replace function public._maq_sap_aplica_horas()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if new.anulada_en is null then
        update public.registro_detalle set horas_manual = true where id = new.detalle_id and not horas_manual;
    elsif not exists (select 1 from public.maq_notificaciones_sap n where n.detalle_id = new.detalle_id and n.anulada_en is null) then
        update public.registro_detalle set horas_manual = coalesce(new.era_manual, false)
         where id = new.detalle_id and horas_manual is distinct from coalesce(new.era_manual, false);
    end if;
    return null;
end $$;
revoke execute on function public._maq_sap_fija_horas() from public, anon, authenticated;
revoke execute on function public._maq_sap_aplica_horas() from public, anon, authenticated;

drop trigger if exists trg_maq_sap_antes on public.maq_notificaciones_sap;
create trigger trg_maq_sap_antes before insert on public.maq_notificaciones_sap
    for each row execute function public._maq_sap_fija_horas();
drop trigger if exists trg_maq_sap_despues on public.maq_notificaciones_sap;
create trigger trg_maq_sap_despues after insert or update of anulada_en on public.maq_notificaciones_sap
    for each row execute function public._maq_sap_aplica_horas();

-- Lo que ya estuviera guardado antes de esta migración
update public.registro_detalle d set horas_manual = true
 where not d.horas_manual
   and exists (select 1 from public.maq_notificaciones_sap n where n.detalle_id = d.id and n.anulada_en is null);

-- La marca de «horas fijas» de una línea en SAP no se puede quitar (ni «volver al reparto automático» en campo ni en AGL).
-- Redefine el candado de la 217: si se vuelve a correr la 217, correr otra vez la 218.
create or replace function public._maq_candado_detalle()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v record;
    v_base text;
begin
    select * into v from public._maq_notificadas(old.id);
    if v.horas = 0 then
        return case when tg_op = 'DELETE' then old else new end;
    end if;
    v_base := format('Esta línea ya está notificada en SAP (documento %s). ', v.documentos);
    if tg_op = 'DELETE' then
        raise exception '%', v_base || 'No se puede eliminar: primero se anula en SAP.' using errcode = 'P0001';
    end if;
    if (new.lote_temporada_id, new.registro_id, new.ciclo, new.fecha) is distinct from (old.lote_temporada_id, old.registro_id, old.ciclo, old.fecha) then
        raise exception '%', v_base || 'No se puede cambiar el lote, el ciclo ni la fecha: primero se anula en SAP.' using errcode = 'P0001';
    end if;
    if old.horas_manual and not new.horas_manual then
        raise exception '%', v_base || 'Sus horas quedan fijas, no vuelven al reparto automático: primero se anula en SAP.' using errcode = 'P0001';
    end if;
    if new.horas_maquina is distinct from old.horas_maquina then
        if coalesce(new.horas_maquina, 0) < v.horas - 0.005 then
            raise exception '%', v_base || format('No pueden quedar menos de %s h: primero se anula en SAP.', round(v.horas, 3)) using errcode = 'P0001';
        end if;
        if not exists (select 1 from public.maq_notif_autorizaciones a where a.detalle_id = old.id and a.vence_en > now()) then
            raise exception '%', v_base || 'Para cambiar sus horas hace falta autorización con motivo (desde AGL).' using errcode = 'P0001';
        end if;
    end if;
    return new;
end $$;
