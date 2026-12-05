-- 192 · Una persona con registros NO se borra: se DESACTIVA (conserva su nombre en el historial).
-- Causa: muchas columnas de Campo (mot_movimientos.registrado_por, mot_registros.registrado_por, ...) guardan el id
-- de la persona SIN llave foránea; al borrar el perfil (o su usuario en auth.users, que borra el perfil en cascada)
-- los registros quedaban apuntando a nadie y la auditoría decía «alguien».
-- Decisión de diseño: un único mecanismo (trigger BEFORE DELETE en perfiles + registro explícito de columnas) en vez
-- de ~70 llaves foráneas, porque (1) no se puede validar una FK con huérfanos ya existentes (desarrollo 46 en
-- mot_movimientos; producción: ver informe), (2) la FK bloquearía también a los perfiles QA que solo tienen datos de
-- PRÁCTICA, y (3) un registro explícito permite un mensaje claro con tablas y conteos.
-- Regla de práctica: los registros de estaciones «PRUEBA · X» (estaciones_riego.prueba_de no nulo; para tablas sin
-- estacion_id, por su tanque) NO cuentan: si todo lo de la persona es de práctica el borrado se permite y esos
-- registros quedan sin autor (el modo pruebas los borra). Las FK que ya existían siguen mandando (no se tocan).
-- No agrega FKs: no cambia ningún embed de PostgREST (el registro vive en el esquema seguridad).
-- Idempotente. Re-correr si se re-corre algo que recree el trigger (ninguno hoy). Marcas: 192:tabla, 192:funciones, 192:trigger.

create table if not exists seguridad.perfil_referencias (
  tabla   text not null,            -- 'public.mot_movimientos'
  columna text not null,            -- 'registrado_por'
  nota    text,
  excluida boolean not null default false,  -- columna de persona que NO debe bloquear (poner true + nota)
  primary key (tabla, columna)
);
revoke all on seguridad.perfil_referencias from public, anon, authenticated;

insert into seguridad.perfil_referencias (tabla, columna) values
  ('public.agm_analisis','creado_por'),('public.agm_analisis','editado_por'),('public.agm_analisis','eliminado_por'),
  ('public.agm_analisis_config_cambios','cambiado_por'),('public.agm_calicatas','medido_por'),
  ('public.agm_clima','actualizado_por'),('public.agm_clima','creado_por'),('public.agm_ic_formula','creado_por'),
  ('public.agm_ic_registros','creado_por'),('public.agm_ic_registros','editado_por'),('public.agm_ic_registros','eliminado_por'),
  ('public.agm_parametros','actualizado_por'),('public.agm_parametros','creado_por'),('public.agm_parametros','editado_por'),
  ('public.agm_parametros','eliminado_por'),
  ('public.alertas','atendida_por'),('public.alertas_silencios','creado_por'),
  ('public.fert_aplicaciones','anulado_por'),('public.fert_aplicaciones','registrado_por'),
  ('public.fert_aplicaciones','ejecutor_id'),('public.fert_aplicaciones','ejecutor2_id'),
  ('public.fert_bitacora_riego','updated_by'),('public.fert_bitacora_riego','ejecutor_id'),('public.fert_bitacora_riego','ejecutor2_id'),
  ('public.fert_capacidad_cambios','hecho_por'),('public.fert_capacidad_prestamos','cerrado_por'),('public.fert_capacidad_prestamos','declarado_por'),
  ('public.fert_choferes','created_by'),('public.fert_vehiculos','created_by'),
  ('public.fert_conteos','anulado_por'),('public.fert_conteos','registrado_por'),
  ('public.fert_correcciones','corregido_por'),('public.fert_custodia','custodio_id'),
  ('public.fert_devoluciones','anulado_por'),('public.fert_devoluciones','registrado_por'),
  ('public.fert_devoluciones_bodega','anulado_por'),('public.fert_devoluciones_bodega','registrado_por'),
  ('public.fert_eliminaciones','eliminado_por'),('public.fert_eliminaciones','registrado_por'),
  ('public.fert_envases_movimientos','registrado_por'),('public.fert_movimientos','registrado_por'),
  ('public.fert_historico_permisos','otorgado_por'),('public.fert_historico_permisos','persona_id'),('public.fert_historico_permisos','revocado_por'),
  ('public.fert_operaciones','en_nombre_de'),('public.fert_operaciones','perfil_id'),('public.fert_operaciones','revision_por'),
  ('public.fert_publicaciones','publicado_por'),
  ('public.fert_recepciones','anulado_por'),('public.fert_recepciones','registrado_por'),
  ('public.fert_relevos','registrado_por'),('public.fert_relevos','entrega_id'),('public.fert_relevos','recibe_id'),
  ('public.fert_relevos_diferencias','anulado_por'),
  ('public.fert_traslados','creado_por'),('public.fert_traslados','resuelto_por'),('public.fert_traslados','autorizador_id'),
  ('public.iny_aplicaciones','anulado_por'),('public.iny_aplicaciones','registrado_por'),
  ('public.iny_correcciones','corregido_por'),('public.iny_objetivos','creado_por'),
  ('public.mot_asignaciones','anulado_por'),('public.mot_asignaciones','registrado_por'),
  ('public.mot_devoluciones','anulado_por'),('public.mot_devoluciones','registrado_por'),
  ('public.mot_mantenimientos','anulado_por'),('public.mot_mantenimientos','registrado_por'),
  ('public.mot_movimientos','registrado_por'),
  ('public.mot_recepciones','anulado_por'),('public.mot_recepciones','registrado_por'),
  ('public.mot_reemplazos','cerrado_por'),('public.mot_reemplazos','creado_por'),
  ('public.mot_registros','anulado_por'),('public.mot_registros','registrado_por'),
  ('public.mot_tanque_historial','hecho_por'),('public.mot_tanques','asignado_por'),
  ('public.turnos_ciclo','archivado_por'),
  ('public.tickets','usuario_id'),('public.tickets','cerrado_by'),
  ('public.horometros','usuario_id'),('public.registros','usuario_id'),('public.registro_detalle','usuario_id'),
  ('public.contadores_equipo','usuario_id'),('public.desinfeccion_plan','usuario_id'),
  ('public.desinfeccion_ejecucion','usuario_id'),('public.desinfeccion_logistica','usuario_id'),
  ('public.rotacion_avance','usuario_id'),('public.planes','created_by'),('public.tarifas_puesto','created_by'),
  ('public.log_auditoria','usuario_id'),('public.notificaciones','actor_id')
on conflict (tabla, columna) do nothing;

-- Configuración, no historia de registros: no bloquean el borrado.
insert into seguridad.perfil_referencias (tabla, columna, nota, excluida) values
  ('public.fert_configuracion','updated_by','configuración, no registro',true),
  ('public.fert_envases_tipos','created_by','catálogo, no registro',true)
on conflict (tabla, columna) do nothing;

-- ---------------------------------------------------------------------------------------------------------------
-- Dónde tiene registros una persona (reales = sin contar lo de estaciones de práctica). Tolera tablas o columnas
-- que no existan en esa base (producción puede ir atrás de desarrollo).
create or replace function seguridad.fn_perfil_referencias(p_id uuid)
returns table (tabla text, columna text, total bigint, reales bigint)
language plpgsql stable security definer set search_path = public, seguridad, pg_temp
as $fn$
declare
  r record; v_oid oid; v_pred text := 'true'; v_t bigint; v_r bigint;
  v_prac_est text := 'select e.id from public.estaciones_riego e where e.prueba_de is not null';
begin
  for r in select pr.tabla t, pr.columna c from seguridad.perfil_referencias pr where not pr.excluida order by 1, 2 loop
    v_oid := to_regclass(r.t);
    continue when v_oid is null;
    continue when not exists (select 1 from pg_attribute a where a.attrelid = v_oid and a.attname = r.c and not a.attisdropped);
    if to_regclass('public.estaciones_riego') is not null
       and exists (select 1 from pg_attribute a where a.attrelid = v_oid and a.attname = 'estacion_id' and not a.attisdropped) then
      v_pred := format('coalesce(t.estacion_id in (%s), false)', v_prac_est);
    elsif to_regclass('public.mot_tanques') is not null
       and exists (select 1 from pg_attribute a where a.attrelid = v_oid and a.attname = 'tanque_id' and not a.attisdropped) then
      v_pred := format('coalesce(t.tanque_id in (select tq.id from public.mot_tanques tq where tq.estacion_id in (%s)), false)', v_prac_est);
    else
      v_pred := 'false';
    end if;
    execute format('select count(*), count(*) filter (where not (%s)) from %s t where t.%I = $1', v_pred, v_oid::regclass, r.c)
      into v_t, v_r using p_id;
    if v_t > 0 then
      tabla := r.t; columna := r.c; total := v_t; reales := v_r;
      return next;
    end if;
  end loop;
end $fn$;
revoke all on function seguridad.fn_perfil_referencias(uuid) from public, anon, authenticated;

-- Columnas que parecen guardar una persona y NO están en el registro (para que una columna nueva no se escape).
-- Pantalla de control / prueba: debe devolver 0 filas.
create or replace function seguridad.fn_perfil_columnas_sin_registrar()
returns table (tabla text, columna text)
language sql stable security definer set search_path = public, seguridad, pg_temp
as $fn$
  select (n.nspname || '.' || c.relname)::text, a.attname::text
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid and c.relkind = 'r'
  join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
  where a.attnum > 0 and not a.attisdropped and a.atttypid = 'uuid'::regtype
    and (c.relname ~ '^(mot|fert|iny|agm|alertas)' or c.relname in ('tickets','horometros','registros','registro_detalle'))
    and (a.attname ~ '(^|_)(registrado|anulado|creado|corregido|eliminado|editado|hecho|cerrado|atendida|asignado|publicado|resuelto|medido|actualizado|archivado|declarado|otorgado|revocado|cambiado)_(por|by)$'
         or a.attname in ('ejecutor_id','ejecutor2_id','custodio_id','autorizador_id','entrega_id','recibe_id','en_nombre_de','revision_por','updated_by','created_by','usuario_id'))
    and not exists (select 1 from seguridad.perfil_referencias pr where pr.tabla = n.nspname || '.' || c.relname and pr.columna = a.attname)
    -- las que tienen FK con borrado en cascada o a nulo son datos personales, no historia
    and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'f' and a.attnum = any (k.conkey)
                    and k.confdeltype in ('c', 'n'))
  order by 1, 2;
$fn$;
revoke all on function seguridad.fn_perfil_columnas_sin_registrar() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
create or replace function seguridad.trg_perfil_no_borrar_con_registros()
returns trigger
language plpgsql security definer set search_path = public, seguridad, pg_temp
as $fn$
declare v_det text; v_n bigint;
begin
  select coalesce(sum(x.reales), 0),
         string_agg(replace(x.tabla, 'public.', '') || '.' || x.columna || ' (' || x.reales || ')', ', ' order by x.reales desc)
    into v_n, v_det
  from seguridad.fn_perfil_referencias(old.id) x
  where x.reales > 0;
  if v_n > 0 then
    raise exception 'Esta persona tiene registros (%); desactívala en vez de borrarla.', v_n
      using errcode = '23001',
            detail = left(v_det, 600),
            hint = 'Desactiva la cuenta en Usuarios: no podrá ingresar y su nombre se conserva en el historial.';
  end if;
  return old;
end $fn$;
revoke all on function seguridad.trg_perfil_no_borrar_con_registros() from public, anon, authenticated;

drop trigger if exists trg_perfil_no_borrar_con_registros on public.perfiles;
create trigger trg_perfil_no_borrar_con_registros
  before delete on public.perfiles
  for each row execute function seguridad.trg_perfil_no_borrar_con_registros();

comment on table seguridad.perfil_referencias is
  '192: columnas que guardan el id de una persona. El trigger de perfiles impide borrar a quien tenga registros reales (no de práctica); se desactiva en su lugar. Columna nueva de persona = agregarla aquí (fn_perfil_columnas_sin_registrar() lo avisa).';
