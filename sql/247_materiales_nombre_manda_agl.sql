-- 247 · Materiales: el NOMBRE de MARA (AGL) manda en AgroNoti.
-- Antes: al publicar, el nombre ya guardado en Supabase nunca se cambiaba (coalesce(materiales.descripcion, excluded.descripcion)),
-- por eso un nombre corregido en MARA seguía viejo en el teléfono. Ahora el nombre que manda AGL gana (si llega vacío se conserva).
-- El GRUPO no se toca: Fertirriego manda su etiqueta y Inyección el código, y se pisarían entre sí.
-- Aplica a fn_fert_publicar y fn_iny_publicar. Idempotente (marca «247:»). Si se re-corren 99/129/221 → re-correr esta 247.
-- Al final se corrige el nombre de los productos que ya están publicados pero cambiados en AGL: se arreglan solos en la
-- próxima publicación desde AGL (botón de publicar a campo).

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
        raise exception '247: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    execute replace(v_def, v_viejo, v_nuevo);
end $$;

-- ---------------------------------------------------------------- Fertirriego
select pg_temp.parchar('public.fn_fert_publicar(jsonb)',
$p$            descripcion = coalesce(materiales.descripcion, excluded.descripcion),
            grupo = coalesce(materiales.grupo, excluded.grupo),
            activo = true
        where (materiales.unidad,$p$,
$p$            descripcion = coalesce(nullif(btrim(excluded.descripcion), ''), materiales.descripcion),   -- 247:nombre
            grupo = coalesce(materiales.grupo, excluded.grupo),
            activo = true
        where (materiales.unidad,$p$,
$p$247:nombre$p$);

select pg_temp.parchar('public.fn_fert_publicar(jsonb)',
$p$                                coalesce(materiales.descripcion, excluded.descripcion), coalesce(materiales.grupo, excluded.grupo), true);$p$,
$p$                                coalesce(nullif(btrim(excluded.descripcion), ''), materiales.descripcion), coalesce(materiales.grupo, excluded.grupo), true);   -- 247:cmp$p$,
$p$247:cmp$p$);

-- ---------------------------------------------------------------- Inyección
select pg_temp.parchar('public.fn_iny_publicar(jsonb)',
$p$            descripcion = coalesce(materiales.descripcion, excluded.descripcion),
            grupo = coalesce(materiales.grupo, excluded.grupo),
            fertirriego = true, activo = true, iny_activo = true,$p$,
$p$            descripcion = coalesce(nullif(btrim(excluded.descripcion), ''), materiales.descripcion),   -- 247:nombre
            grupo = coalesce(materiales.grupo, excluded.grupo),
            fertirriego = true, activo = true, iny_activo = true,$p$,
$p$247:nombre$p$);

select pg_temp.parchar('public.fn_iny_publicar(jsonb)',
$p$coalesce(excluded.unidad, materiales.unidad), coalesce(materiales.descripcion, excluded.descripcion),$p$,
$p$coalesce(excluded.unidad, materiales.unidad), coalesce(nullif(btrim(excluded.descripcion), ''), materiales.descripcion),   -- 247:cmp$p$,
$p$247:cmp$p$);
