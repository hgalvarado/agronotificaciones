-- =====================================================================
-- 242 · PERFILES OCULTOS (usuario técnico de AGL) (2026-12-20)
-- =====================================================================
-- El usuario técnico «Usuario Tecnico AGL» (rol «Integración AGL») es privado: no debe salir en NINGUNA lista donde se elige a una persona
-- (estacionero que participó, encargado, equipo de apoyo, quién autoriza un traslado). Se marca con `perfiles.oculto` (la lista la decide
-- el dato, no un nombre de rol en el código) y las funciones que arman esas listas lo excluyen.
--   · columna `perfiles.oculto` (por defecto false); se marca el/los perfiles del rol «Integración AGL» (solo en esta migración);
--   · parches (marca «242:») a `_fert_estado_campo_base` (personas y apoyables), `fn_fert_estado_campo_liviano` (personas) y `_fert_autorizadores`.
-- La pantalla de Usuarios del administrador sigue mostrándolo (ahí se administra).
-- Idempotente. Si se re-corren 91/165/228/235 o la que defina `_fert_autorizadores` → re-correr la 242.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

alter table public.perfiles add column if not exists oculto boolean not null default false;
update public.perfiles set oculto = true
 where not oculto and rol_id in (select r.id from public.roles r where r.nombre = 'Integración AGL');

create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
    v_nuevo text := replace(p_nuevo, E'\r\n', E'\n');
    v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n   integer;
begin
    if position(p_marca in v_def) > 0 then return; end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '242: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '242: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

select pg_temp.parchar('public._fert_estado_campo_base(date)',
$p$                    where pe.estacion_id = e.id and p.activo), '[]'::jsonb),$p$,
$p$                    where pe.estacion_id = e.id and p.activo and not p.oculto /* 242:personas */), '[]'::jsonb),$p$,
$p$242:personas$p$);
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$p$                         where pe.estacion_id = e.id and pf.activo and pf.id is distinct from c.custodio_id$p$,
$p$                         where pe.estacion_id = e.id and pf.activo and not pf.oculto /* 242:apoyables */ and pf.id is distinct from c.custodio_id$p$,
$p$242:apoyables$p$);
select pg_temp.parchar('public.fn_fert_estado_campo_liviano(text)',
$p$                    where pe.estacion_id = e.id and p.activo), '[]'::jsonb),$p$,
$p$                    where pe.estacion_id = e.id and p.activo and not p.oculto /* 242:personas */), '[]'::jsonb),$p$,
$p$242:personas$p$);
select pg_temp.parchar('public._fert_autorizadores(uuid)',
$p$    where p.activo
      and exists ($p$,
$p$    where p.activo and not p.oculto /* 242:autorizadores */
      and exists ($p$,
$p$242:autorizadores$p$);
notify pgrst, 'reload schema';
