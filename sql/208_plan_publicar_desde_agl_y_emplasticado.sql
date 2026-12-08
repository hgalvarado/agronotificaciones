-- 208 · Plan por lote (Emplasticado = proceso APS) publicado desde AGL + reglas de Emplasticado. Idempotente.
--   1. planes.origen / agl_publicado_en: 'agl' = lo manda AGL (/EM01). Lo escrito en AgroNoti queda con origen null.
--   2. fn_plan_publicar(p): AGL publica el plan (upsert por temporada+lote+etapa+proceso). Con «simular» no escribe y da vista previa + huella.
--      Nunca borra un plan con avance registrado; solo retira planes de origen 'agl' que AGL ya no manda y que no tienen avance.
--      Los planes de origen null (escritos en AgroNoti) que AGL no manda NO se tocan: se reportan en «no_enviados».
--   3. Disparador: un plan de origen 'agl' solo se cambia desde fn_plan_publicar (AgroNoti queda de solo lectura ahí).
--   4. El avance de Emplasticado ya NO cuenta las líneas de la tarea «SERVICIO» (p. ej. BOMBA-6) en fn_plan_avance_lote,
--      fn_avance_por_zona_etapa y fn_avance_diario_emplasticado.
--   5. Etapa y proveedor de plástico obligatorios al registrar una línea de la labor con seguimiento de emplasticado.
-- Re-correr 208 si se re-corre 15, 21 o 207 (las funciones del punto 4 se vuelven a parchar).
-- Probar: pruebas/sql/208_plan_publicar.sql (con rollback).

-- ---------------------------------------------------------------- 1 · columnas
alter table public.planes add column if not exists origen text;
alter table public.planes add column if not exists agl_publicado_en timestamptz;
do $$ begin
    if not exists (select 1 from pg_constraint where conname = 'planes_origen_check') then
        alter table public.planes add constraint planes_origen_check check (origen is null or origen in ('agl'));
    end if;
end $$;
comment on column public.planes.origen is 'agl = el plan lo manda AGL (/EM01) y AgroNoti lo muestra de solo lectura; null = escrito en AgroNoti.';

-- ---------------------------------------------------------------- 2 · AGL publica el plan
/**
 * p = {temporada, proceso? ('APS' por omisión), simular?, planes:[{ut, etapa, area_plan, con_moto?, comentario?}]}
 * -> {simulado, huella, publicados, nuevos, actualizados, sin_cambio, retirados:[ut], conservados_con_avance:[ut],
 *     no_enviados:[ut], sin_cruce:[ut], omitidos:[{dato,error}], publicado_en}
 */
create or replace function public.fn_plan_publicar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_temp  text;
    v_proc  text;
    v_sim   boolean;
    v_tid   uuid;
    v_pid   uuid;
    x       jsonb;
    v_ut    text;
    v_lt    uuid;
    v_et    smallint;
    v_area  numeric;
    v_moto  boolean;
    v_com   text;
    v_ex    record;
    v_nue   integer := 0;
    v_act   integer := 0;
    v_sin   integer := 0;
    v_inv   jsonb := '[]'::jsonb;
    v_nc    text[] := '{}';
    v_ret   text[] := '{}';
    v_cons  text[] := '{}';
    v_noenv text[] := '{}';
    v_huella text;
    r       record;
begin
    perform public._agm_exigir_agl('publicar');
    p := coalesce(p, '{}'::jsonb);
    v_temp := nullif(btrim(coalesce(p ->> 'temporada', '')), '');
    v_proc := upper(coalesce(nullif(btrim(coalesce(p ->> 'proceso', '')), ''), 'APS'));
    v_sim  := coalesce((p ->> 'simular')::boolean, false);
    if v_temp is null or jsonb_typeof(p -> 'planes') is distinct from 'array' then
        raise exception 'Se esperaba {temporada, planes: [...]}.' using errcode = '22023';
    end if;
    select t.id into v_tid from public.temporadas t
     where public._lab_k(t.nombre) = public._lab_k(v_temp) or public._lab_k(t.nombre) = public._lab_k('Temporada ' || v_temp)
     order by t.nombre limit 1;
    if v_tid is null then
        raise exception 'La temporada «%» no existe en AgroNotificaciones.', v_temp using errcode = '22023';
    end if;
    select s.id into v_pid from public.procesos_sap s where upper(s.codigo) = v_proc limit 1;
    if v_pid is null then
        raise exception 'El proceso «%» no existe.', v_proc using errcode = '22023';
    end if;

    -- llaves recibidas (para saber luego qué ya no manda AGL)
    create temp table if not exists pg_temp.plan_llaves (lote_temporada_id uuid, etapa smallint) on commit drop;
    truncate pg_temp.plan_llaves;
    perform set_config('app.plan_agl', '1', true);   -- deja pasar el disparador de solo lectura

    for x in select e from jsonb_array_elements(p -> 'planes') e loop
        begin
            v_ut := nullif(btrim(coalesce(x ->> 'ut', '')), '');
            if v_ut is null then
                v_inv := v_inv || jsonb_build_object('dato', x, 'error', 'Falta el lote (UT).');
                continue;
            end if;
            v_et := (x ->> 'etapa')::smallint;
            if v_et is null or v_et not between 1 and 3 then
                v_inv := v_inv || jsonb_build_object('dato', v_ut, 'error', 'La etapa debe ser 1, 2 o 3.');
                continue;
            end if;
            v_area := coalesce(public._agm_num(x, 'area_plan'), 0);
            if v_area < 0 or v_area >= 100000000 then
                v_inv := v_inv || jsonb_build_object('dato', v_ut, 'error', 'Área inválida.');
                continue;
            end if;
            v_moto := case when nullif(btrim(coalesce(x ->> 'con_moto', '')), '') is null then null else (x ->> 'con_moto')::boolean end;
            v_com  := nullif(btrim(coalesce(x ->> 'comentario', '')), '');
            select lt.id into v_lt
              from public.lotes_temporada lt join public.lotes lo on lo.id = lt.lote_id
             where lt.temporada_id = v_tid
               and public._lab_k(lo.nomenclatura) = public._lab_k(v_ut)
             order by lt.activo desc limit 1;
            if v_lt is null then
                if not (v_ut = any (v_nc)) then v_nc := v_nc || v_ut; end if;
                continue;
            end if;
            if exists (select 1 from pg_temp.plan_llaves k where k.lote_temporada_id = v_lt and k.etapa = v_et) then
                v_inv := v_inv || jsonb_build_object('dato', v_ut, 'error', 'El lote viene repetido en la etapa ' || v_et || '.');
                continue;
            end if;
            insert into pg_temp.plan_llaves values (v_lt, v_et);

            select pl.id, pl.area_plan, pl.con_moto, pl.comentario, pl.origen into v_ex
              from public.planes pl
             where pl.lote_temporada_id = v_lt and pl.proceso_id = v_pid and pl.etapa = v_et;
            if not found then
                v_nue := v_nue + 1;
                if not v_sim then
                    insert into public.planes (temporada_id, lote_temporada_id, proceso_id, etapa, area_plan, con_moto, comentario, origen, agl_publicado_en)
                    values (v_tid, v_lt, v_pid, v_et, v_area, v_moto, v_com, 'agl', now());
                end if;
            elsif v_ex.area_plan is not distinct from v_area and v_ex.con_moto is not distinct from v_moto
              and v_ex.comentario is not distinct from v_com and v_ex.origen = 'agl' then
                v_sin := v_sin + 1;
            else
                v_act := v_act + 1;
                if not v_sim then
                    update public.planes
                       set area_plan = v_area, con_moto = v_moto, comentario = v_com, origen = 'agl',
                           agl_publicado_en = now(), updated_at = now()
                     where id = v_ex.id;
                end if;
            end if;
        exception when others then
            v_inv := v_inv || jsonb_build_object('dato', v_ut, 'error', sqlerrm);
        end;
    end loop;

    -- lo que AGL ya no manda
    for r in
        select pl.id, pl.origen, lo.nomenclatura as ut, pl.lote_temporada_id,
               exists (select 1 from public.registro_detalle rd
                        join public.registros rg on rg.id = rd.registro_id
                        join public.labores lb on lb.id = rg.labor_id
                       where rd.lote_temporada_id = pl.lote_temporada_id and lb.seguimiento_emplasticado
                         and coalesce(rd.avance_mz, 0) > 0) as con_avance
          from public.planes pl
          join public.lotes_temporada lt on lt.id = pl.lote_temporada_id
          join public.lotes lo on lo.id = lt.lote_id
         where pl.temporada_id = v_tid and pl.proceso_id = v_pid
           and not exists (select 1 from pg_temp.plan_llaves k where k.lote_temporada_id = pl.lote_temporada_id and k.etapa = pl.etapa)
         order by lo.nomenclatura
    loop
        if r.origen is null then
            v_noenv := v_noenv || r.ut;                      -- escrito en AgroNoti: no se toca
        elsif r.con_avance then
            v_cons := v_cons || r.ut;                        -- con avance: nunca se borra
        else
            v_ret := v_ret || r.ut;
            if not v_sim then delete from public.planes where id = r.id; end if;
        end if;
    end loop;

    perform set_config('app.plan_agl', '', true);      -- vuelve a cerrar la puerta del disparador
    select md5(coalesce(jsonb_agg(jsonb_build_array(k.lote_temporada_id, k.etapa) order by k.lote_temporada_id, k.etapa)::text, ''))
      into v_huella from pg_temp.plan_llaves k;
    return jsonb_build_object(
        'simulado', v_sim, 'huella', v_huella, 'publicados', v_nue + v_act + v_sin,
        'nuevos', v_nue, 'actualizados', v_act, 'sin_cambio', v_sin,
        'retirados', to_jsonb(v_ret), 'conservados_con_avance', to_jsonb(v_cons), 'no_enviados', to_jsonb(v_noenv),
        'sin_cruce', to_jsonb(v_nc), 'omitidos', v_inv, 'publicado_en', case when v_sim then null else now() end);
end $$;
revoke execute on function public.fn_plan_publicar(jsonb) from public, anon;
grant  execute on function public.fn_plan_publicar(jsonb) to authenticated;

-- ---------------------------------------------------------------- 3 · solo lectura en AgroNoti
create or replace function public.fn_planes_solo_agl() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
    if current_setting('app.plan_agl', true) = '1' then
        return coalesce(new, old);
    end if;
    if tg_op = 'DELETE' then
        -- borrar el lote entero (cascada) sigue permitido
        if old.origen = 'agl' and exists (select 1 from public.lotes_temporada where id = old.lote_temporada_id) then
            raise exception 'Este plan se administra en AGL (/EM01). Cámbialo allá y publícalo.' using errcode = 'check_violation';
        end if;
        return old;
    end if;
    if tg_op = 'UPDATE' and old.origen = 'agl' then
        raise exception 'Este plan se administra en AGL (/EM01). Cámbialo allá y publícalo.' using errcode = 'check_violation';
    end if;
    if tg_op = 'INSERT' and exists (select 1 from public.planes q where q.temporada_id = new.temporada_id
                                     and q.proceso_id is not distinct from new.proceso_id and q.origen = 'agl') then
        raise exception 'El plan de esta temporada se administra en AGL (/EM01). Agrégalo allá y publícalo.' using errcode = 'check_violation';
    end if;
    return new;
end $$;
drop trigger if exists trg_planes_solo_agl on public.planes;
create trigger trg_planes_solo_agl before insert or update or delete on public.planes
    for each row execute function public.fn_planes_solo_agl();

-- ---------------------------------------------------------------- 4 · SERVICIO no cuenta como avance de Emplasticado
do $$
declare
    f   regprocedure;
    d   text;
    nuevo text;
    pat constant text := 'r.labor_id = p_labor_id';
    add_ constant text := 'r.labor_id = p_labor_id and not exists (select 1 from public.tareas_sap ts_serv where ts_serv.id = r.tarea_id and upper(ts_serv.codigo) = ''SERVICIO'')';
begin
    foreach f in array array[
        'public.fn_plan_avance_lote(uuid,uuid,uuid,date)'::regprocedure,
        'public.fn_avance_por_zona_etapa(uuid,uuid,uuid,date)'::regprocedure,
        'public.fn_avance_diario_emplasticado(uuid,uuid,date,date)'::regprocedure] loop
        d := pg_get_functiondef(f);
        if position('ts_serv' in d) = 0 then
            nuevo := replace(d, pat, add_);
            if nuevo = d then raise exception '208: no encontré el filtro de labor en %', f; end if;
            execute nuevo;
        end if;
    end loop;
end $$;

-- ---------------------------------------------------------------- 5 · etapa y proveedor de plástico obligatorios
create or replace function public.fn_exigir_etapa_y_plastico() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare v_lab record;
begin
    if tg_op = 'UPDATE' and not ((old.etapa is not null and new.etapa is null)
                               or (old.proveedor_plastico_id is not null and new.proveedor_plastico_id is null)) then
        return new;      -- solo se vigila crear o vaciar; editar otra cosa de un registro viejo no se bloquea
    end if;
    select lb.seguimiento_emplasticado, lb.usa_proveedor_plastico into v_lab
      from public.registros r join public.labores lb on lb.id = r.labor_id where r.id = new.registro_id;
    if coalesce(v_lab.seguimiento_emplasticado, false) and new.avance_mz is not null then
        if new.etapa is null then
            raise exception 'Emplasticado: elige la etapa (1, 2 o 3).' using errcode = 'check_violation';
        end if;
        if coalesce(v_lab.usa_proveedor_plastico, false) and new.proveedor_plastico_id is null then
            raise exception 'Emplasticado: elige el proveedor de plástico.' using errcode = 'check_violation';
        end if;
    end if;
    return new;
end $$;
drop trigger if exists trg_exigir_etapa_y_plastico on public.registro_detalle;
create trigger trg_exigir_etapa_y_plastico before insert or update on public.registro_detalle
    for each row execute function public.fn_exigir_etapa_y_plastico();
