-- =====================================================================
-- 228 · Traslados: «Autorizar sus propios traslados» (permiso nuevo, se da a mano por rol)
--
-- Hasta hoy nadie podía autorizarse su propio traslado. Con este permiso, el rol que lo tenga:
--   · aparece en su propia lista de «¿Quién lo autoriza?» (si además tiene «Autorizar traslado» en la estación), y
--   · puede autorizar o no autorizar un traslado que él mismo pidió.
-- Quien tiene «Autorizar traslado» en la estación de origen ya podía autorizar aunque se hubiera elegido a otra persona
-- (no cambia). Sin concesiones automáticas: se marca en Permisos, solo a los roles que se decida.
--
-- Parches con pg_temp.parchar (el resto de cada función queda igual): _fert_op_traslado_crear, _fert_op_traslado_autorizar,
-- _fert_estado_campo_base y fn_fert_estado_campo_liviano. Si se re-corre 96/99/165 → volver a correr esta.
-- Idempotente. No borra datos.
-- =====================================================================

do $$
begin
    if to_regprocedure('public._fert_op_traslado_crear(uuid,jsonb,timestamptz,boolean,uuid)') is null
       or to_regprocedure('public._fert_op_traslado_autorizar(uuid,jsonb,timestamptz,boolean)') is null
       or to_regprocedure('public._fert_estado_campo_base(date)') is null
       or to_regprocedure('public.fn_fert_estado_campo_liviano(text)') is null then
        raise exception '228: faltan migraciones anteriores (96, 99, 165).';
    end if;
end $$;

insert into public.acciones (codigo, nombre, descripcion, orden, escribe, nivel) values
    ('autorizar_propio', 'Autorizar sus propios traslados',
     'Fertirriego: puede elegirse a sí mismo para autorizar un traslado que pidió y autorizarlo (requiere también «Autorizar traslado»). Solo para los roles que se decida.',
     136, true, 3)
on conflict (codigo) do update
set nombre = excluded.nombre, descripcion = excluded.descripcion, escribe = excluded.escribe, nivel = excluded.nivel;

update public.pantallas set acciones = acciones || 'autorizar_propio'::text
 where codigo = 'fertirriego' and not ('autorizar_propio' = any(acciones));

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
        raise exception '228: en % se esperaba 1 aparición de «%» y hay %', p_fn, left(v_viejo, 80), v_n;
    end if;
    begin
        execute replace(v_def, v_viejo, v_nuevo);
    exception when others then
        raise exception '228: falló el parche de % -> % (%)', p_fn, sqlerrm, sqlstate;
    end;
end $$;

-- Crear: elegirse a sí mismo solo con el permiso
select pg_temp.parchar('public._fert_op_traslado_crear(uuid, jsonb, timestamptz, boolean, uuid)',
$v$    if v_aut = (select auth.uid()) then$v$,
$n$    if v_aut = (select auth.uid()) and not public.fn_fert_puede(v_origen, 'autorizar_propio') then   -- 228:propio$n$,
'228:propio');

-- Autorizar: el creador puede resolver el suyo solo con el permiso (la revisión de «Autorizar traslado» sigue después)
select pg_temp.parchar('public._fert_op_traslado_autorizar(uuid, jsonb, timestamptz, boolean)',
$v$    if v_t.creado_por = (select auth.uid()) then$v$,
$n$    if v_t.creado_por = (select auth.uid()) and not public.fn_fert_puede(v_t.origen_id, 'autorizar_propio') then   -- 228:propio$n$,
'228:propio');

-- Lo que baja al teléfono: el permiso y, con él, uno mismo en la lista de autorizadores
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$v$'autorizar_traslado', public.fn_fert_puede(e.id, 'autorizar_traslado'),$v$,
$n$'autorizar_traslado', public.fn_fert_puede(e.id, 'autorizar_traslado'),
                    'autorizar_propio', public.fn_fert_puede(e.id, 'autorizar_propio'),$n$,
$m$'autorizar_propio', public.fn_fert_puede$m$);
select pg_temp.parchar('public._fert_estado_campo_base(date)',
$v$from public._fert_autorizadores(e.id) a where a.id <> v_yo$v$,
$n$from public._fert_autorizadores(e.id) a where (a.id <> v_yo or public.fn_fert_puede(e.id, 'autorizar_propio'))$n$,
$m$or public.fn_fert_puede(e.id, 'autorizar_propio'))$m$);

select pg_temp.parchar('public.fn_fert_estado_campo_liviano(text)',
$v$'autorizar_traslado', public.fn_fert_puede(e.id, 'autorizar_traslado'),$v$,
$n$'autorizar_traslado', public.fn_fert_puede(e.id, 'autorizar_traslado'),
                    'autorizar_propio', public.fn_fert_puede(e.id, 'autorizar_propio'),$n$,
$m$'autorizar_propio', public.fn_fert_puede$m$);
select pg_temp.parchar('public.fn_fert_estado_campo_liviano(text)',
$v$from public._fert_autorizadores(e.id) a where a.id <> v_yo$v$,
$n$from public._fert_autorizadores(e.id) a where (a.id <> v_yo or public.fn_fert_puede(e.id, 'autorizar_propio'))$n$,
$m$or public.fn_fert_puede(e.id, 'autorizar_propio'))$m$);
