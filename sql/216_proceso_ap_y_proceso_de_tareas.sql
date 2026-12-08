-- =====================================================================
-- 216 · AGL MANDA EN LOS PROCESOS SAP: «APS» pasa a llamarse «AP», y las tareas reciben su proceso desde AGL
--
-- Requiere la 214. El plan de Emplasticado cuelga del proceso por id, así que renombrar el código no mueve nada; la función que
-- publica el plan sigue aceptando «APS» (lo manda la versión de AGL ya instalada) y lo traduce. La app busca los dos códigos.
-- Idempotente.
-- =====================================================================
alter table public.procesos_sap add column if not exists agl_id text;
create unique index if not exists procesos_sap_agl_uidx on public.procesos_sap (agl_id) where agl_id is not null;

update public.procesos_sap set codigo = 'AP'
 where codigo = 'APS' and not exists (select 1 from public.procesos_sap x where x.codigo = 'AP');

do $$
declare v_def text; v_nueva text;
begin
    select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'fn_plan_publicar';
    if v_def is null or v_def like '%216:AP%' then return; end if;
    v_nueva := replace(v_def, $a$''), 'APS'));$a$, $b$''), 'AP'));
    if v_proc = 'APS' then v_proc := 'AP'; end if;   -- 216:AP$b$);
    if v_nueva = v_def then raise exception '216 · No se encontró el texto esperado en fn_plan_publicar. No se cambió nada.'; end if;
    execute v_nueva;
end $$;

-- Definición del motor de la 214 con los procesos y el proceso de cada tarea (si se re-corre la 214, re-correr esta)
create or replace function public._agl_mq_definicion(p_catalogo text)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
    select case p_catalogo
      when 'operadores' then '{"cols":["codigo","nombre","tipo_perfil","activo"],"llaves":[["codigo"],["nombre"]],"refs":{},"nuevo":{},"nombre":"nombre"}'
      when 'categorias_labor' then '{"cols":["nombre","activo"],"llaves":[["nombre"]],"refs":{},"nuevo":{},"nombre":"nombre"}'
      when 'procesos_sap' then '{"cols":["codigo","orden"],"llaves":[["codigo"]],"refs":{},"nuevo":{"nombre":"Proceso"},"nombre":"codigo"}'
      when 'tareas_sap' then '{"cols":["codigo","nombre","proceso_id","activo"],"llaves":[["codigo"]],"refs":{"proceso_id":"procesos_sap"},"nuevo":{},"nombre":"codigo"}'
      when 'labores' then '{"cols":["nombre","categoria_labor_id","usa_proveedor_plastico","usa_proveedor_manguera","seguimiento_emplasticado","activo"],"llaves":[["nombre"]],"refs":{"categoria_labor_id":"categorias_labor"},"nuevo":{},"nombre":"nombre"}'
      when 'implementos' then '{"cols":["codigo","nombre","puesto_trabajo_id","activo"],"llaves":[["codigo"],["nombre"]],"refs":{"puesto_trabajo_id":"puestos_trabajo"},"nuevo":{},"nombre":"codigo"}'
      when 'implementos_fisicos' then '{"cols":["codigo","descripcion","implemento_id","activo"],"llaves":[["codigo"]],"refs":{"implemento_id":"implementos"},"nuevo":{"tipo_equipo":"Implementos"},"nombre":"codigo"}'
      when 'proveedores' then '{"cols":["nombre","tipo","activo"],"llaves":[["nombre","tipo"]],"refs":{},"nuevo":{},"nombre":"nombre"}'
      when 'tarifas_puesto' then '{"cols":["temporada_id","puesto_trabajo_id","costo_hora","moneda","vigente_desde","vigente_hasta"],"llaves":[["temporada_id","puesto_trabajo_id","vigente_desde"]],"refs":{"temporada_id":"temporadas","puesto_trabajo_id":"puestos_trabajo"},"nuevo":{},"nombre":null}'
    end::jsonb
$$;

