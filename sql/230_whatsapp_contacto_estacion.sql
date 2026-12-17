-- =====================================================================
-- 230 · Fertirriego: botón «WhatsApp» al encargado de la estación + número de WhatsApp siempre con formato
--
--   1. perfiles.whatsapp queda SIEMPRE como «+504 9999-9999» (Honduras). Un disparador lo arregla al guardar
--      (acepta 9999-9999, 99999999, +504 99999999, 504-9999-9999…); si no tiene 8 dígitos, avisa.
--      Los números que ya existen se reescriben así (respaldo en respaldo.perfiles_whatsapp_20261217).
--   2. Permiso nuevo «Contactar por WhatsApp» (acción `contactar`, pantalla Fertirriego): se marca por rol en Permisos,
--      sin concesiones automáticas. Baja al teléfono dentro de `permisos` de cada estación (como la 228).
--   3. fn_fert_contacto_custodio(estación): entrega nombre y número del encargado SOLO a quien tenga el permiso en esa
--      estación. El número NO viaja en el estado de la estación (no queda en el caché del teléfono de todos).
-- Idempotente. Parches con pg_temp.parchar: _fert_estado_campo_base y fn_fert_estado_campo_liviano.
-- Si se re-corre 96/99/165 → volver a correr esta 230.
-- =====================================================================

do $$
begin
    if to_regprocedure('public._fert_estado_campo_base(date)') is null
       or to_regprocedure('public.fn_fert_estado_campo_liviano(text)') is null then
        raise exception '230: faltan migraciones anteriores (99, 165).';
    end if;
end $$;

-- ---------------------------------------------------------------- 1 · formato del número
/** «+504 9999-9999» a partir de lo que se escriba. Vacío → null. Sin 8 dígitos hondureños → error claro. */
create or replace function public._whatsapp_formato(p text)
returns text language plpgsql immutable as $$
declare d text;
begin
    if p is null or btrim(p) = '' then return null; end if;
    d := regexp_replace(p, '\D', '', 'g');
    if length(d) = 11 and left(d, 3) = '504' then d := substr(d, 4); end if;
    if length(d) <> 8 then
        raise exception 'El WhatsApp debe tener 8 dígitos de Honduras (ejemplo: 9999-9999).' using errcode = '22023';
    end if;
    return '+504 ' || substr(d, 1, 4) || '-' || substr(d, 5, 4);
end $$;

create schema if not exists respaldo;
create table if not exists respaldo.perfiles_whatsapp_20261217 as select id, whatsapp from public.perfiles where false;
insert into respaldo.perfiles_whatsapp_20261217
select p.id, p.whatsapp from public.perfiles p
 where nullif(btrim(p.whatsapp), '') is not null
   and not exists (select 1 from respaldo.perfiles_whatsapp_20261217 r where r.id = p.id);

create or replace function public._perfil_whatsapp_trg()
returns trigger language plpgsql as $$
begin
    new.whatsapp := public._whatsapp_formato(new.whatsapp);
    return new;
end $$;

-- los que ya existen: se reescriben solo si traen 8 dígitos (o 504 + 8); lo raro se deja como está
update public.perfiles p
   set whatsapp = '+504 ' || substr(d.n, 1, 4) || '-' || substr(d.n, 5, 4)
  from (select id, case when length(x) = 11 and left(x, 3) = '504' then substr(x, 4) else x end as n
          from (select id, regexp_replace(whatsapp, '\D', '', 'g') as x from public.perfiles
                 where nullif(btrim(whatsapp), '') is not null) y) d
 where d.id = p.id and length(d.n) = 8
   and p.whatsapp is distinct from ('+504 ' || substr(d.n, 1, 4) || '-' || substr(d.n, 5, 4));

drop trigger if exists trg_perfil_whatsapp on public.perfiles;
create trigger trg_perfil_whatsapp before insert or update of whatsapp on public.perfiles
    for each row execute function public._perfil_whatsapp_trg();

-- ---------------------------------------------------------------- 2 · permiso «Contactar por WhatsApp»
insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel) values
    ('contactar', 'Contactar por WhatsApp',
     'Fertirriego: ve el botón «WhatsApp» junto a quien tiene la estación y abre su conversación. Solo para los roles que se decida.',
     137, false, 1)
on conflict (codigo) do update
set nombre = excluded.nombre, descripcion = excluded.descripcion, escribe = excluded.escribe, nivel = excluded.nivel;

update public.pantallas set acciones = acciones || 'contactar'::text
 where codigo = 'fertirriego' and not ('contactar' = any(acciones));

create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
    v_nuevo text := replace(p_nuevo, E'\r\n', E'\n');
    v_def   text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n     integer;
begin
    if position(p_marca in v_def) > 0 then
        return;   -- ya estaba parchada
    end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '230: en % se esperaba 1 aparición de «%» y hay %', p_fn, left(v_viejo, 80), v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '230: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

select pg_temp.parchar('public._fert_estado_campo_base(date)',
$v$'autorizar_traslado', public.fn_fert_puede(e.id, 'autorizar_traslado'),$v$,
$n$'autorizar_traslado', public.fn_fert_puede(e.id, 'autorizar_traslado'),
                    'contactar', public.fn_fert_puede(e.id, 'contactar'),$n$,
$m$'contactar', public.fn_fert_puede$m$);

select pg_temp.parchar('public.fn_fert_estado_campo_liviano(text)',
$v$'autorizar_traslado', public.fn_fert_puede(e.id, 'autorizar_traslado'),$v$,
$n$'autorizar_traslado', public.fn_fert_puede(e.id, 'autorizar_traslado'),
                    'contactar', public.fn_fert_puede(e.id, 'contactar'),$n$,
$m$'contactar', public.fn_fert_puede$m$);

-- ---------------------------------------------------------------- 3 · contacto del encargado (bajo demanda)
/** {nombre, whatsapp (solo dígitos con 504, p. ej. 50499999999) o null, estacion}. Exige «Contactar por WhatsApp» en esa estación. */
create or replace function public.fn_fert_contacto_custodio(p_estacion uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_est  text;
    v_cust uuid;
    v_nom  text;
    v_wa   text;
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.' using errcode = '42501';
    end if;
    if not public.fn_fert_puede(p_estacion, 'contactar') then
        raise exception 'No tienes permiso para contactar por WhatsApp en esta estación.' using errcode = '42501';
    end if;
    select e.nombre into v_est from public.estaciones_riego e where e.id = p_estacion;
    select c.custodio_id into v_cust from public.fert_custodia c where c.estacion_id = p_estacion;
    if v_cust is null then
        return jsonb_build_object('estacion', v_est, 'nombre', null, 'whatsapp', null);
    end if;
    select p.nombre, regexp_replace(coalesce(p.whatsapp, ''), '\D', '', 'g') into v_nom, v_wa
      from public.perfiles p where p.id = v_cust;
    if length(coalesce(v_wa, '')) = 8 then v_wa := '504' || v_wa; end if;
    if length(coalesce(v_wa, '')) <> 11 then v_wa := null; end if;
    return jsonb_build_object('estacion', v_est, 'nombre', v_nom, 'whatsapp', v_wa);
end $$;
revoke execute on function public.fn_fert_contacto_custodio(uuid) from public, anon;
grant  execute on function public.fn_fert_contacto_custodio(uuid) to authenticated;
