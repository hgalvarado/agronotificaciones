-- =====================================================================
-- 271 · Foto de la HOJA de papel de cada motor (pedido 2026-12-30).
--
-- El teléfono sube la foto; AgroNotificaciones conserva SOLO la última de cada motor. AGL baja TODAS, comprueba su copia y
-- recién entonces borra de aquí las que ya no son la última. Una foto sin copia en AGL NUNCA se ofrece para borrar.
--   * Tabla aparte, sin FK: ni la purga de registros, ni «Eliminar por completo», ni la huella de AGL la tocan.
--   * No entra en fn_mot_estado_campo (la foto se pide solo al abrir el motor): no pesa en la carga del teléfono.
-- Idempotente.
-- =====================================================================

create table if not exists public.mot_fotos_hoja (
    id              uuid primary key,                       -- lo pone el teléfono: reenviar no duplica
    equipo_id       uuid not null,
    estacion_id     uuid,
    tomada_en       timestamptz not null,
    subida_por      uuid,
    subida_en       timestamptz not null default now(),
    ruta            text not null,
    bytes           integer not null check (bytes > 0),
    bajada_a_agl_en timestamptz,
    borrada_en      timestamptz                             -- ya no está en el almacén (queda en AGL)
);
create index if not exists mot_fotos_hoja_equipo on public.mot_fotos_hoja (equipo_id, tomada_en desc);
create index if not exists mot_fotos_hoja_por_bajar on public.mot_fotos_hoja (subida_en) where bajada_a_agl_en is null;
alter table public.mot_fotos_hoja enable row level security;           -- sin políticas: solo por las funciones
revoke all on public.mot_fotos_hoja from anon, authenticated;

create or replace function public._mot_hoja_ruta(p_equipo uuid, p_id uuid)
returns text language sql immutable set search_path = public, pg_temp as
$$ select 'hojas/' || p_equipo::text || '/' || p_id::text || '.jpg' $$;
revoke execute on function public._mot_hoja_ruta(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- teléfono
create or replace function public.fn_mot_hoja_registrar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_id uuid := (p->>'id')::uuid;
    v_equipo uuid := (p->>'equipo_id')::uuid;
    v_bytes integer := (p->>'bytes')::integer;
    v_tomada timestamptz := least(coalesce((p->>'tomada_en')::timestamptz, now()), now());
begin
    perform public._mot_exigir_permiso('registrar');
    if v_id is null or v_equipo is null or coalesce(v_bytes, 0) <= 0 then
        raise exception 'Faltan datos de la foto.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.equipos e where e.id = v_equipo) then
        raise exception 'Ese motor ya no existe.' using errcode = '22023';
    end if;
    if to_regclass('storage.objects') is not null then
        if not exists (select 1 from storage.objects o where o.bucket_id = 'motores' and o.name = public._mot_hoja_ruta(v_equipo, v_id)) then
            raise exception 'La foto todavía no llegó. Se vuelve a intentar.' using errcode = '55000';
        end if;
    end if;
    insert into public.mot_fotos_hoja (id, equipo_id, estacion_id, tomada_en, subida_por, ruta, bytes)
    values (v_id, v_equipo, (p->>'estacion_id')::uuid, v_tomada, (select auth.uid()), public._mot_hoja_ruta(v_equipo, v_id), v_bytes)
    on conflict (id) do nothing;
    return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke execute on function public.fn_mot_hoja_registrar(jsonb) from public, anon;
grant execute on function public.fn_mot_hoja_registrar(jsonb) to authenticated;

-- La última hoja de UN motor (se pide al abrirlo). null = todavía no hay.
create or replace function public.fn_mot_hoja_ultima(p_equipo uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    perform public._mot_exigir_permiso('ver');
    return (select jsonb_build_object('id', f.id, 'ruta', f.ruta, 'tomada_en', f.tomada_en,
                                      'quien', (select pf.nombre from public.perfiles pf where pf.id = f.subida_por))
              from public.mot_fotos_hoja f
             where f.equipo_id = p_equipo and f.borrada_en is null
             order by f.tomada_en desc, f.subida_en desc limit 1);
end $$;
revoke execute on function public.fn_mot_hoja_ultima(uuid) from public, anon;
grant execute on function public.fn_mot_hoja_ultima(uuid) to authenticated;

-- ---------------------------------------------------------------- AGL
create or replace function public.fn_mot_hojas_pendientes(p_limite integer default 100)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    perform public._mot_exigir_agl('ver');
    return coalesce((
        select jsonb_agg(to_jsonb(x) order by x.subida_en)
          from (select f.id, f.equipo_id, f.ruta, f.bytes, f.tomada_en, f.subida_en,
                       e.codigo as equipo_codigo, e.nombre as equipo_nombre, s.nombre as estacion,
                       (select pf.nombre from public.perfiles pf where pf.id = f.subida_por) as quien
                  from public.mot_fotos_hoja f
                  left join public.equipos e on e.id = f.equipo_id
                  left join public.estaciones_riego s on s.id = f.estacion_id
                 where f.bajada_a_agl_en is null and f.borrada_en is null
                 order by f.subida_en
                 limit least(greatest(coalesce(p_limite, 100), 1), 500)) x), '[]'::jsonb);
end $$;
revoke execute on function public.fn_mot_hojas_pendientes(integer) from public, anon;
grant execute on function public.fn_mot_hojas_pendientes(integer) to authenticated;

-- AGL confirma lo que guardó (id + tamaño que comprobó). Devuelve lo que ya se puede borrar del almacén.
create or replace function public.fn_mot_hojas_confirmar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_n integer := 0;
begin
    perform public._mot_exigir_agl('publicar');
    update public.mot_fotos_hoja f set bajada_a_agl_en = now()
      from jsonb_array_elements(coalesce(p->'fotos', '[]'::jsonb)) as x
     where f.id = (x->>'id')::uuid and f.bytes = (x->>'bytes')::integer and f.bajada_a_agl_en is null;
    get diagnostics v_n = row_count;
    -- las que AGL ya borró del almacén
    update public.mot_fotos_hoja f set borrada_en = now()
     where f.ruta in (select jsonb_array_elements_text(coalesce(p->'borradas', '[]'::jsonb)))
       and f.bajada_a_agl_en is not null and f.borrada_en is null;
    -- si el almacén ya no la tiene (se borró y la confirmación se perdió), no se ofrece para siempre
    if to_regclass('storage.objects') is not null then
        update public.mot_fotos_hoja f set borrada_en = now()
         where f.bajada_a_agl_en is not null and f.borrada_en is null
           and not exists (select 1 from storage.objects o where o.bucket_id = 'motores' and o.name = f.ruta);
    end if;
    return jsonb_build_object('confirmadas', v_n, 'por_borrar', coalesce((
        select jsonb_agg(y.ruta)
          from (select f.ruta
                  from public.mot_fotos_hoja f
                 where f.bajada_a_agl_en is not null and f.borrada_en is null
                   and exists (select 1 from public.mot_fotos_hoja n                     -- hay una más nueva del mismo motor
                                where n.equipo_id = f.equipo_id and n.borrada_en is null and n.id <> f.id
                                  and (n.tomada_en, n.subida_en, n.id) > (f.tomada_en, f.subida_en, f.id))
                 order by f.subida_en
                 limit 500) y), '[]'::jsonb));
end $$;
revoke execute on function public.fn_mot_hojas_confirmar(jsonb) from public, anon;
grant execute on function public.fn_mot_hojas_confirmar(jsonb) to authenticated;

-- ---------------------------------------------------------------- almacén de fotos (se omite donde no hay Storage)
do $$
begin
    if to_regclass('storage.buckets') is null then
        raise notice 'Sin Storage (réplica local): se omite el almacén de fotos.';
        return;
    end if;
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('motores', 'motores', false, 3145728, array['image/jpeg'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

    execute 'drop policy if exists mot_hojas_subir on storage.objects';
    execute $p$create policy mot_hojas_subir on storage.objects for insert to authenticated
        with check (bucket_id = 'motores' and (public.fn_es_admin() or public.fn_tiene_permiso('motores', 'registrar')))$p$;
    execute 'drop policy if exists mot_hojas_reemplazar on storage.objects';
    execute $p$create policy mot_hojas_reemplazar on storage.objects for update to authenticated
        using (bucket_id = 'motores' and owner = (select auth.uid()))$p$;
    execute 'drop policy if exists mot_hojas_ver on storage.objects';
    execute $p$create policy mot_hojas_ver on storage.objects for select to authenticated
        using (bucket_id = 'motores' and (public.fn_es_admin() or public.fn_tiene_permiso('motores', 'ver')
                                          or public.fn_tiene_permiso('fertirriego_agl', 'ver')))$p$;
    execute 'drop policy if exists mot_hojas_borrar on storage.objects';
    execute $p$create policy mot_hojas_borrar on storage.objects for delete to authenticated
        using (bucket_id = 'motores' and (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego_agl', 'publicar')))$p$;
end
$$;

notify pgrst, 'reload schema';
