-- =====================================================================
-- 215 · LOS USUARIOS DE CAMPO VUELVEN A PODER AGREGAR Y EDITAR (deshace el cierre de la 212)
--
-- Decisión del usuario (2026-12-07): quien captura debe poder agregar equipos, operadores, labores y sus relaciones sin pedírselo
-- a nadie. La 212 dejó equipos, familias, puestos y departamentos solo para el administrador: el alta rápida de equipo en el
-- horómetro fallaba. Se restauran las políticas de la 58 (la matriz de permisos decide). Idempotente.
-- =====================================================================
do $$
declare t record;
begin
    for t in select * from (values
        ('equipos', 'equipos_write', 'equipos_update', 'catalogo_equipos'),
        ('familias_equipo', 'familias_insert', 'familias_update', 'catalogo_equipos'),
        ('puestos_trabajo', 'puestos_insert', 'puestos_update', 'catalogo_equipos'),
        ('departamentos', 'departamentos_insert', 'departamentos_update', 'catalogo_organizacion')) v(tabla, pol_i, pol_u, pantalla) loop
        execute format('drop policy if exists %I on public.%I', t.pol_i, t.tabla);
        execute format('create policy %I on public.%I for insert to authenticated with check ((select public.fn_tiene_permiso(%L, ''crear'')))', t.pol_i, t.tabla, t.pantalla);
        execute format('drop policy if exists %I on public.%I', t.pol_u, t.tabla);
        execute format('create policy %I on public.%I for update to authenticated using ((select public.fn_tiene_permiso(%L, ''editar'')))', t.pol_u, t.tabla, t.pantalla);
    end loop;
end $$;
