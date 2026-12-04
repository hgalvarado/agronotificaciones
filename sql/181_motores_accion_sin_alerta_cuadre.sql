-- =====================================================================
-- 181 · MOTORES · ACCIÓN «REGISTRAR SIN ALERTAS DE CUADRE»
-- =====================================================================
-- Diseño 2026-12-04 (docs/superpowers/specs/2026-12-04-motores-cuadre-alertas-design.md): las alertas de cuadre saltan solo cuando
-- OTROS usuarios hacen el trabajo. Quedan exentos el administrador (fn_es_admin) y los roles a los que el administrador les dé esta
-- acción en Permisos (a Torre de Control, por ejemplo). SIN concesiones automáticas. El estado de Motores la trae en
-- permisos.motor_sin_alerta_cuadre para que el teléfono no muestre la ventana de suma. (La alerta de la base viene en la 182.)
-- Correr DESPUÉS de la 130, 138, 147, 178, 179. Idempotente (marca «181:»). Si se re-corre 130/147/149/153/178 → re-correr la 181.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel) values
    ('motor_sin_alerta_cuadre', 'Registrar sin alertas de cuadre', 'Motores: registra y corrige sin que salte la alerta de cuadre ni la ventana de suma (quien arregla los errores).', 129, false, 2)
on conflict (codigo) do update
set nombre = excluded.nombre, descripcion = excluded.descripcion, escribe = excluded.escribe;

update public.pantallas
   set acciones = array_append(acciones, 'motor_sin_alerta_cuadre')
 where codigo = 'motores' and not ('motor_sin_alerta_cuadre' = any(acciones));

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
        raise exception '181: en % se esperaba 1 aparición de «%» y hay % (¿faltan la 178 o la 179?)', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '181: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

select pg_temp.parchar('public.fn_mot_estado_campo(date)',
$p$            'es_admin', public.fn_es_admin(),   /* 178:admin */$p$,
$p$            'es_admin', public.fn_es_admin(),   /* 178:admin */
            'motor_sin_alerta_cuadre', public.fn_es_admin() or public.fn_tiene_permiso('motores', 'motor_sin_alerta_cuadre'),   /* 181:exento */$p$,
$p$181:exento$p$);
