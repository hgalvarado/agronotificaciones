-- =====================================================================
-- 221 · «Publicar a campo» (AGL) NO reescribe lo que no cambió
--
--   Hallazgo (2026-12-10, pg_stat_user_tables): en 3 meses `fert_plan` tuvo 485 mil altas y 475 mil bajas, `iny_plan` 93 mil altas y
--   91 mil bajas y `materiales` 77 mil UPDATE (689 altas). Cada «Publicar a campo» borraba y volvía a crear TODO el plan de cada turno y
--   reescribía cada material aunque fueran idénticos: desgaste de la base (WAL, bloat, IO) sin ningún cambio visible.
--
--   Qué hace ahora (el resultado final en las tablas es EL MISMO; solo se evita escribir lo igual):
--     · Materiales: el UPDATE del «on conflict» solo ocurre si algún valor cambia (fn_fert_publicar y fn_iny_publicar).
--     · Plan de Fertirriego e Inyección: se anota una HUELLA (md5) de lo último publicado por turno en `pub_huellas`. Si llega
--       exactamente lo mismo y la base conserva el mismo número de filas, ese turno NO se toca. Cualquier diferencia (o un turno al
--       que le faltan filas, o un material/estación/lote/categoría que cambió) → se reemplaza como siempre.
--     · Un turno con filas omitidas (material o categoría que no existe) no anota huella: se reintenta en cada publicación.
--     · `forzar: true` en el paquete obliga a reescribir todo (por si hiciera falta).
--
-- Parche por texto sobre fn_fert_publicar(jsonb) y fn_iny_publicar(jsonb), marcas «221:». Idempotente.
-- RE-CORRIDAS: si se vuelve a correr la 91/99/100/105/129/139/141/142/143/146/166/167 (redefinen esas funciones) → CORRER LA 221 OTRA VEZ.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create table if not exists public.pub_huellas (
    clave         text primary key,
    huella        text not null,
    filas         integer not null,
    actualizado_at timestamptz not null default now()
);
alter table public.pub_huellas enable row level security;   -- sin políticas: solo las funciones de publicación (security definer)
revoke all on public.pub_huellas from anon, authenticated;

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
        raise exception '221: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    execute replace(v_def, v_viejo, v_nuevo);
end $$;

-- ---------------------------------------------------------------- fn_fert_publicar
select pg_temp.parchar('public.fn_fert_publicar(jsonb)',
$p$    g jsonb;
begin
    if (select auth.uid()) is null then$p$,
$p$    g jsonb;
    v_huella text;        -- 221:huella
    v_h_prev text;
    v_filas_prev integer;
begin
    if (select auth.uid()) is null then$p$,
$p$221:huella$p$);

select pg_temp.parchar('public.fn_fert_publicar(jsonb)',
$p$            grupo = coalesce(materiales.grupo, excluded.grupo),
            activo = true;
        v_n_mat := v_n_mat + 1;$p$,
$p$            grupo = coalesce(materiales.grupo, excluded.grupo),
            activo = true
        where (materiales.unidad, materiales.fertirriego, materiales.fert_analisis, materiales.descripcion, materiales.grupo, materiales.activo)   -- 221:mat
              is distinct from (coalesce(excluded.unidad, materiales.unidad), true, coalesce(m.analisis, materiales.fert_analisis),
                                coalesce(materiales.descripcion, excluded.descripcion), coalesce(materiales.grupo, excluded.grupo), true);
        v_n_mat := v_n_mat + 1;$p$,
$p$221:mat$p$);

select pg_temp.parchar('public.fn_fert_publicar(jsonb)',
$p$        delete from public.fert_plan where turno_ciclo_id = v_tc;

        insert into public.fert_plan$p$,
$p$        -- 221:plan · huella de lo que llega (+ la unidad actual de los materiales que usa: si cambia, el plan cambia)
        v_huella := md5((g->'filas')::text || coalesce((
            select string_agg(mt.codigo || ':' || coalesce(mt.unidad, ''), ',' order by mt.codigo)
              from public.materiales mt
             where mt.codigo in (select distinct btrim(f->>'material') from jsonb_array_elements(coalesce(g->'filas', '[]'::jsonb)) f)), ''));
        select h.huella, h.filas into v_h_prev, v_filas_prev from public.pub_huellas h where h.clave = 'fert:' || (g->>'agl_id');
        if not coalesce((p->>'forzar')::boolean, false) and v_h_prev = v_huella
           and v_filas_prev = (select count(*) from public.fert_plan where turno_ciclo_id = v_tc) then
            v_n_plan := v_n_plan + v_filas_prev;   -- igual a lo publicado y la base conserva sus filas: no se toca
            continue;
        end if;
        delete from public.fert_plan where turno_ciclo_id = v_tc;

        insert into public.fert_plan$p$,
$p$221:plan$p$);

select pg_temp.parchar('public.fn_fert_publicar(jsonb)',
$p$        if v_faltan > 0 then
            v_avisos := v_avisos || format('Plan del turno %s: %s fila(s) con material que no se publicó.', g->>'agl_id', v_faltan);
        end if;$p$,
$p$        if v_faltan > 0 then
            v_avisos := v_avisos || format('Plan del turno %s: %s fila(s) con material que no se publicó.', g->>'agl_id', v_faltan);
            delete from public.pub_huellas where clave = 'fert:' || (g->>'agl_id');   -- 221:anotar · con faltantes se reintenta cada vez
        else
            insert into public.pub_huellas (clave, huella, filas)
            values ('fert:' || (g->>'agl_id'), v_huella, (select count(*) from public.fert_plan where turno_ciclo_id = v_tc))
            on conflict (clave) do update set huella = excluded.huella, filas = excluded.filas, actualizado_at = now();
        end if;$p$,
$p$221:anotar$p$);

-- ---------------------------------------------------------------- fn_iny_publicar
select pg_temp.parchar('public.fn_iny_publicar(jsonb)',
$p$    v_mat     uuid;
begin
    perform public._iny_exigir_agl('publicar');$p$,
$p$    v_mat     uuid;
    v_skip    text[] := '{}';   -- 221:huella
    v_sal     text;
begin
    perform public._iny_exigir_agl('publicar');$p$,
$p$221:huella$p$);

select pg_temp.parchar('public.fn_iny_publicar(jsonb)',
$p$            carencia_dias = excluded.carencia_dias,
            restricciones = excluded.restricciones,
            notas_tecnicas = excluded.notas_tecnicas;
        v_codigos := v_codigos || btrim(m.codigo);$p$,
$p$            carencia_dias = excluded.carencia_dias,
            restricciones = excluded.restricciones,
            notas_tecnicas = excluded.notas_tecnicas
        where (materiales.unidad, materiales.descripcion, materiales.grupo, materiales.fertirriego, materiales.activo, materiales.iny_activo,   -- 221:mat
               materiales.ingrediente_activo, materiales.plagas_controla, materiales.carencia_dias, materiales.restricciones, materiales.notas_tecnicas)
              is distinct from (coalesce(excluded.unidad, materiales.unidad), coalesce(materiales.descripcion, excluded.descripcion),
                                coalesce(materiales.grupo, excluded.grupo), true, true, true,
                                coalesce(excluded.ingrediente_activo, materiales.ingrediente_activo), excluded.plagas_controla,
                                excluded.carencia_dias, excluded.restricciones, excluded.notas_tecnicas);
        v_codigos := v_codigos || btrim(m.codigo);$p$,
$p$221:mat$p$);

select pg_temp.parchar('public.fn_iny_publicar(jsonb)',
$p$    -- Plan: se reemplaza el de cada (temporada, turno) que llega
    for x in select distinct nullif(btrim(t.temporada), '') as temporada, nullif(btrim(t.turno_agl_id), '') as turno_agl_id
               from jsonb_to_recordset(coalesce(v_p->'plan', '[]'::jsonb)) as t(temporada text, turno_agl_id text) loop
        continue when x.temporada is null or x.turno_agl_id is null;
        delete from public.iny_plan where temporada = x.temporada and turno_agl_id = x.turno_agl_id;
        v_turnos := v_turnos || x.turno_agl_id;
    end loop;$p$,
$p$    -- 221:plan · huella de lo que llega por (temporada, turno), con la «sal» de lo que el plan resuelve en la base (estaciones, lotes, categorías):
    -- si es igual a la última publicada y la base conserva sus filas, ese turno NO se toca
    v_sal := md5(coalesce((select string_agg(e.id::text || lower(e.nombre), ',' order by e.id) from public.estaciones_riego e), '') || '|' ||
                 coalesce((select string_agg(l.id::text, ',' order by l.id) from public.lotes_temporada l), '') || '|' ||
                 coalesce((select string_agg(ic.clave, ',' order by ic.clave) from public.iny_categorias ic), ''));
    if not coalesce((v_p->>'forzar')::boolean, false) then
        for x in select nullif(btrim(l->>'temporada'), '') as temporada, nullif(btrim(l->>'turno_agl_id'), '') as turno_agl_id,
                        md5(string_agg(l::text, '|' order by l::text) || v_sal) as huella
                   from jsonb_array_elements(coalesce(v_p->'plan', '[]'::jsonb)) l group by 1, 2 loop
            continue when x.temporada is null or x.turno_agl_id is null;
            if exists (select 1 from public.pub_huellas h
                        where h.clave = 'iny:' || x.temporada || '|' || x.turno_agl_id and h.huella = x.huella
                          and h.filas = (select count(*) from public.iny_plan ip where ip.temporada = x.temporada and ip.turno_agl_id = x.turno_agl_id)) then
                v_skip := v_skip || (x.temporada || '|' || x.turno_agl_id);
            end if;
        end loop;
    end if;
    -- Plan: se reemplaza el de cada (temporada, turno) que llega
    for x in select distinct nullif(btrim(t.temporada), '') as temporada, nullif(btrim(t.turno_agl_id), '') as turno_agl_id
               from jsonb_to_recordset(coalesce(v_p->'plan', '[]'::jsonb)) as t(temporada text, turno_agl_id text) loop
        continue when x.temporada is null or x.turno_agl_id is null;
        if not ((x.temporada || '|' || x.turno_agl_id) = any(v_skip)) then
            delete from public.iny_plan where temporada = x.temporada and turno_agl_id = x.turno_agl_id;
        end if;
        v_turnos := v_turnos || x.turno_agl_id;
    end loop;$p$,
$p$221:plan$p$);

select pg_temp.parchar('public.fn_iny_publicar(jsonb)',
$p$        continue when nullif(btrim(x.temporada), '') is null or nullif(btrim(x.turno_agl_id), '') is null
                      or nullif(btrim(x.lote), '') is null;$p$,
$p$        continue when nullif(btrim(x.temporada), '') is null or nullif(btrim(x.turno_agl_id), '') is null
                      or nullif(btrim(x.lote), '') is null;
        if (btrim(x.temporada) || '|' || btrim(x.turno_agl_id)) = any(v_skip) then   -- 221:saltar
            v_n_lin := v_n_lin + 1;
            continue;
        end if;$p$,
$p$221:saltar$p$);

select pg_temp.parchar('public.fn_iny_publicar(jsonb)',
$p$    return public._iny_publicar_objetivos(v_p) || jsonb_build_object('categorias', v_n_cat, 'lineas', v_n_lin, 'materiales', v_n_mat, 'avisos', to_jsonb(v_avisos));$p$,
$p$    -- 221:anotar · se anota la huella de cada turno que se reemplazó SOLO si quedaron todas sus líneas (si se omitió alguna, se reintenta)
    for x in select nullif(btrim(l->>'temporada'), '') as temporada, nullif(btrim(l->>'turno_agl_id'), '') as turno_agl_id,
                    md5(string_agg(l::text, '|' order by l::text) || v_sal) as huella, count(*)::integer as lineas
               from jsonb_array_elements(coalesce(v_p->'plan', '[]'::jsonb)) l group by 1, 2 loop
        continue when x.temporada is null or x.turno_agl_id is null;
        continue when (x.temporada || '|' || x.turno_agl_id) = any(v_skip);
        if (select count(*) from public.iny_plan ip where ip.temporada = x.temporada and ip.turno_agl_id = x.turno_agl_id) = x.lineas then
            insert into public.pub_huellas (clave, huella, filas) values ('iny:' || x.temporada || '|' || x.turno_agl_id, x.huella, x.lineas)
            on conflict (clave) do update set huella = excluded.huella, filas = excluded.filas, actualizado_at = now();
        else
            delete from public.pub_huellas where clave = 'iny:' || x.temporada || '|' || x.turno_agl_id;
        end if;
    end loop;

    return public._iny_publicar_objetivos(v_p) || jsonb_build_object('categorias', v_n_cat, 'lineas', v_n_lin, 'materiales', v_n_mat, 'avisos', to_jsonb(v_avisos));$p$,
$p$221:anotar$p$);

notify pgrst, 'reload schema';
