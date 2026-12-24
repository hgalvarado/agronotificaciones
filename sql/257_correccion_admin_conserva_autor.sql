-- 257 · Cuando CORRIGE EL ADMINISTRADOR (corrección silenciosa), el registro corregido conserva a quien lo ingresó:
-- «Quién» no cambia. Quién corrigió sigue guardado en fert_correcciones.corregido_por. Incluye las correcciones ya hechas
-- (respaldo en respaldo.fert_autor_257). Idempotente. Si se re-corre 170/182/185/189/252 (fn_fert_corregir) → re-correr 257.

create schema if not exists respaldo;
create table if not exists respaldo.fert_autor_257 (
    documento_nuevo uuid primary key,
    perfil_id       uuid not null,
    en_nombre_de    uuid,
    guardado_en     timestamptz not null default now()
);

create or replace function public._fert_corr_autor(p_viejo uuid, p_nuevo uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    o     record;
    v_reg uuid;
begin
    select perfil_id, en_nombre_de into o from public.fert_operaciones where id = p_viejo;
    if not found then return; end if;
    v_reg := coalesce(
        (select a.registrado_por from public.fert_aplicaciones a where a.id = p_viejo),
        (select r.registrado_por from public.fert_recepciones r where r.id = p_viejo),
        (select c.registrado_por from public.fert_conteos c where c.id = p_viejo),
        (select m.registrado_por from public.fert_movimientos m where m.documento_id = p_viejo and m.anula_id is null limit 1),
        o.perfil_id);
    update public.fert_operaciones set perfil_id = o.perfil_id, en_nombre_de = o.en_nombre_de where id = p_nuevo;
    update public.fert_aplicaciones set registrado_por = v_reg where id = p_nuevo;
    update public.fert_recepciones set registrado_por = v_reg where id = p_nuevo;
    update public.fert_conteos set registrado_por = v_reg where id = p_nuevo;
    update public.fert_movimientos set registrado_por = v_reg where documento_id = p_nuevo;   -- el libro solo lo permite desde aquí (definer)
    update public.fert_envases_movimientos set registrado_por = v_reg where documento_id = p_nuevo;
    update public.fert_bitacora_riego set updated_by = v_reg where operacion_id = p_nuevo;
end $$;
revoke execute on function public._fert_corr_autor(uuid, uuid) from public, anon, authenticated;

do $$
declare
    v_def text := replace(pg_get_functiondef('public.fn_fert_corregir(text, uuid, jsonb, text, uuid)'::regprocedure), E'\r\n', E'\n');
    v_viejo constant text := 'returning id into v_id;';
begin
    if position('257:autor' in v_def) > 0 then return; end if;
    if (length(v_def) - length(replace(v_def, v_viejo, ''))) <> length(v_viejo) then
        raise exception '257: fn_fert_corregir no tiene la forma esperada';
    end if;
    execute replace(v_def, v_viejo, v_viejo || $p$

    if v_silencio then perform public._fert_corr_autor(v_doc, p_id); end if;   -- 257:autor$p$);
end $$;

-- Las correcciones que el administrador ya hizo (en orden, para que una corrección de una corrección herede bien)
do $$
declare
    c record;
begin
    for c in select documento_original, documento_nuevo from public.fert_correcciones where silenciosa order by corregido_en loop
        insert into respaldo.fert_autor_257 (documento_nuevo, perfil_id, en_nombre_de)
        select o.id, o.perfil_id, o.en_nombre_de from public.fert_operaciones o where o.id = c.documento_nuevo
        on conflict (documento_nuevo) do nothing;
        begin
            perform public._fert_corr_autor(c.documento_original, c.documento_nuevo);
        exception when others then
            raise notice '257: no se pudo devolver el autor de %: %', c.documento_nuevo, sqlerrm;
        end;
    end loop;
end $$;
notify pgrst, 'reload schema';
