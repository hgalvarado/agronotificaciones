-- 265: finca de cada lote para el encabezado del informe de analisis (solo lectura; lab_lotes no se lee directo).
create or replace function public.fn_agm_analisis_finca()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
    select coalesce(jsonb_object_agg(x.lote, x.finca), '{}'::jsonb)
      from (select l.lote, max(initcap(lower(btrim(l.finca)))) as finca
              from public.lab_lotes l
             where (select auth.uid()) is not null and btrim(coalesce(l.finca, '')) <> ''
             group by l.lote) x
$$;
revoke all on function public.fn_agm_analisis_finca() from public, anon;
grant execute on function public.fn_agm_analisis_finca() to authenticated;
notify pgrst, 'reload schema';
