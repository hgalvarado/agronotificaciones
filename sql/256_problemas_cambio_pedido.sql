-- 256 · Envíos con problemas: en una CORRECCIÓN rechazada, la lista trae ya armado el «antes → después» (turno y productos).
-- Solo agrega el dato «cambio» a fn_fert_problemas. Idempotente. Si se re-corre 136/253 (fn_fert_problemas) → re-correr 256.

create or replace function public._fert_problema_cambio(p_datos jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_doc uuid;
    v_res jsonb;
begin
    begin
        v_doc := (p_datos->>'p_documento')::uuid;
        if v_doc is null or jsonb_typeof(p_datos->'p_datos'->'lineas') is distinct from 'array' then return null; end if;
        with v as (
            select d.material_id, sum(d.cantidad) as c from public.fert_aplicaciones_detalle d where d.aplicacion_id = v_doc group by 1
            union all
            select d.material_id, sum(d.cantidad) from public.fert_recepciones_detalle d where d.recepcion_id = v_doc group by 1
        ), n as (
            select (l->>'material_id')::uuid as material_id, sum((l->>'cantidad')::numeric) as c
              from jsonb_array_elements(p_datos->'p_datos'->'lineas') l group by 1
        )
        select jsonb_build_object(
                   'turno', (select t.codigo from public.fert_aplicaciones a
                               join public.turnos_ciclo tc on tc.id = a.turno_ciclo_id
                               join public.turnos t on t.id = tc.turno_id where a.id = v_doc),
                   'lineas', coalesce((
                       select jsonb_agg(jsonb_build_object('producto', coalesce(m.descripcion, m.codigo),
                                  'antes', trim_scale(coalesce(v.c, 0)), 'despues', trim_scale(coalesce(n.c, 0))) order by m.descripcion)
                         from v full join n on n.material_id = v.material_id
                         join public.materiales m on m.id = coalesce(v.material_id, n.material_id)
                        where v.c is distinct from n.c), '[]'::jsonb))
          into v_res
         where exists (select 1 from v);
    exception when others then
        return null;   -- un dato raro nunca deja sin lista al administrador
    end;
    return v_res;
end $$;
revoke execute on function public._fert_problema_cambio(jsonb) from public, anon, authenticated;

do $$
declare
    v_def text := replace(pg_get_functiondef('public.fn_fert_problemas(text, uuid, date, date, uuid)'::regprocedure), E'\r\n', E'\n');
    v_viejo constant text := $p$'detalle', public._fert_problema_detalle(o.tipo, o.datos),$p$;
begin
    if position('256:cambio' in v_def) > 0 then return; end if;
    if (length(v_def) - length(replace(v_def, v_viejo, ''))) <> length(v_viejo) then
        raise exception '256: fn_fert_problemas no tiene la forma esperada';
    end if;
    execute replace(v_def, v_viejo, v_viejo || $p$
                   'cambio', case when o.tipo = 'correccion' then public._fert_problema_cambio(o.datos) end,   -- 256:cambio$p$);
end $$;
notify pgrst, 'reload schema';
