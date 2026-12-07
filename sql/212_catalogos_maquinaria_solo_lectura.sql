-- =====================================================================================================================
-- 212 · Catálogos que AGL publica (departamentos, puestos_trabajo, familias_equipo, equipos): escritura SOLO del administrador.
-- DECISIÓN (§5 RLS del análisis): se cambian las políticas de INSERT/UPDATE de `catalogo_equipos`/`catalogo_organizacion`
-- a fn_es_admin(). El usuario técnico «Integración AGL» escribe por las funciones fn_agl_publicar_* (security definer, que
-- no pasan por RLS). NO se usa un disparador de bloqueo: rompería a los definer que ya escriben (fn_cambiar_contador,
-- fn_mot_publicar, modo pruebas 145, disparador del salario mínimo). DELETE ya era solo admin. SELECT no cambia.
-- Pérdida consciente: quien tenía «crear/editar» de esos permisos ya no escribe directo; la pantalla de Catálogos los
-- muestra de solo lectura con el aviso «Se administra en AGL». Idempotente. Reversa: recrear las políticas con fn_tiene_permiso.
-- =====================================================================================================================
do $$
declare t record;
begin
    for t in select * from (values
        ('departamentos','departamentos_insert','insert'), ('departamentos','departamentos_update','update'),
        ('puestos_trabajo','puestos_insert','insert'),     ('puestos_trabajo','puestos_update','update'),
        ('familias_equipo','familias_insert','insert'),    ('familias_equipo','familias_update','update'),
        ('equipos','equipos_write','insert'),              ('equipos','equipos_update','update')) v(tabla, pol, cmd) loop
        execute format('drop policy if exists %I on public.%I', t.pol, t.tabla);
        if t.cmd = 'insert' then
            execute format('create policy %I on public.%I for insert to authenticated with check ((select public.fn_es_admin()))', t.pol, t.tabla);
        else
            execute format('create policy %I on public.%I for update to authenticated using ((select public.fn_es_admin())) with check ((select public.fn_es_admin()))', t.pol, t.tabla);
        end if;
    end loop;
end $$;
