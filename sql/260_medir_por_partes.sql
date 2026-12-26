-- =====================================================================
-- 260 · Medir un lote POR PARTES (un lote partido en el campo por una calle)
--   AGL escribe los nombres por turno (= por ciclo). Cada parte se mide como un subturno: la lectura guarda
--   lote = «1003-070#Pista-3». El lote NO se divide: turno_lotes, plan, Fertirriego y SAP siguen igual.
--   Parcha funciones de la 259 → CORRER DESPUÉS DE LA 259 (y otra vez si se re-corre la 259 o las que ella lista).
--   Idempotente (marcas «260:»). Sin partes, todo igual.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

alter table public.turnos_ciclo add column if not exists partes jsonb not null default '[]'::jsonb;

/** Lo que se mide de un turno: cada lote, o sus partes. */
create or replace function public._agm_unidades(p_tc uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
    with partes as (
        select distinct x ->> 'lote' as lote, x ->> 'sub' as sub
          from public.turnos_ciclo c, jsonb_array_elements(c.partes) x
         where c.id = p_tc
    ), u as (
        select l.lote, l.lote as llave, l.nombre, coalesce(l.sub, l.lote) as sub, l.variedad, l.area_mz
          from public.turno_lotes l
         where l.turno_ciclo_id = p_tc and not exists (select 1 from partes p where p.lote = l.lote)
        union all
        select l.lote, l.lote || '#' || p.sub, l.nombre, p.sub, l.variedad, null
          from public.turno_lotes l join partes p on p.lote = l.lote
         where l.turno_ciclo_id = p_tc
    )
    select coalesce(jsonb_agg(jsonb_build_object('lote', llave, 'nombre', nombre, 'sub', sub, 'variedad', variedad, 'area_mz', area_mz)
                              order by lote, sub), '[]'::jsonb) from u
$$;
revoke execute on function public._agm_unidades(uuid) from public, anon, authenticated;

create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
begin
    if position(p_marca in v_def) > 0 then return; end if;
    if position(v_viejo in v_def) = 0 then
        raise exception '260: no se encontró el texto a cambiar en % (%).', p_fn, p_marca;
    end if;
    execute replace(v_def, v_viejo, replace(p_nuevo, E'\r\n', E'\n'));
end $$;

-- 1 · AGL publica las partes (sin la clave, p. ej. un AGL anterior, se conservan)
select pg_temp.parchar('public.fn_agm_publicar_turno_lotes(jsonb)',
$v$            if t ? 'responsable' then   -- 173$v$,
$n$            if jsonb_typeof(t -> 'partes') = 'array' then   /* 260:marca */
                update public.turnos_ciclo set partes = t -> 'partes' where id = v_tc and partes is distinct from t -> 'partes';
            end if;
            if t ? 'responsable' then   -- 173$n$, '260:marca');
select pg_temp.parchar('public.fn_agm_publicar_turno_lotes(jsonb)',
$v$'admite_por_lote', true /* 259:confirma */,$v$,
$n$'admite_por_lote', true /* 259:confirma */, 'admite_partes', true /* 260:confirma */,$n$, '260:confirma');

-- 2 · el teléfono recibe las partes como si fueran lotes (no cambia su código)
select pg_temp.parchar('public.fn_agm_mis_turnos()',
$v$case when t.parametros_por_lote /* 259:lotes */ then jsonb_build_object('lotes', coalesce((
                          select jsonb_agg(jsonb_build_object('lote', l.lote, 'nombre', l.nombre, 'sub', coalesce(l.sub, l.lote),
                                                              'variedad', l.variedad, 'area_mz', l.area_mz) order by l.lote)
                            from public.turno_lotes l where l.turno_ciclo_id = t.id), '[]'::jsonb))
                      else '{}'::jsonb end$v$,
$n$case when t.parametros_por_lote /* 259:lotes */ or t.partes <> '[]'::jsonb
                        then jsonb_build_object('lotes', public._agm_unidades(t.id))  /* 260:partes */
                      else '{}'::jsonb end$n$, '260:partes');

-- 3 · mis registros (parámetros e índice): «lote#parte» muestra la parte y filtra por su lote
select pg_temp.parchar(f, $v$'sub', (select coalesce(s.sub, s.lote) from public.turno_lotes s where s.turno_ciclo_id = tc.id and s.lote = a.lote),  /* 259:salida */$v$,
    $n$'sub', coalesce(nullif(split_part(a.lote, '#', 2), ''), (select coalesce(s.sub, s.lote) from public.turno_lotes s where s.turno_ciclo_id = tc.id and s.lote = a.lote)),  /* 259:salida */ /* 260:sub */$n$, '260:sub')
  from unnest(array['public.fn_agm_mis_registros(jsonb)', 'public.fn_agm_ic_mis_registros(jsonb)']) f;
select pg_temp.parchar(f, $v$(a.lote is null or tl.lote = a.lote)$v$,
    $n$(a.lote is null or tl.lote = split_part(a.lote, '#', 1) /* 260:lista */)$n$, '260:lista')
  from unnest(array['public.fn_agm_mis_registros(jsonb)', 'public.fn_agm_ic_mis_registros(jsonb)']) f;
select pg_temp.parchar('public.fn_agm_mis_registros(jsonb)',
$v$x.lote_reg = any (v_lotes))  /* 259:filtro */$v$,
$n$split_part(x.lote_reg, '#', 1) = any (v_lotes))  /* 259:filtro */ /* 260:filtro */$n$, '260:filtro');
select pg_temp.parchar('public.fn_agm_ic_mis_registros(jsonb)',
$v$a.lote = any (v_lotes))  /* 259:filtro */$v$,
$n$split_part(a.lote, '#', 1) = any (v_lotes))  /* 259:filtro */ /* 260:filtro */$n$, '260:filtro');

notify pgrst, 'reload schema';
