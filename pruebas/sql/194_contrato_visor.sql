-- 194 · PRUEBA DE CONTRATO (rollback, solo desarrollo, fixture PROPIO). La base calcula cada escenario y escribe lo esperado en JSON;
-- el teléfono (lib/motores/cuadre.ts) debe reproducir exactamente lo mismo (pruebas/unit/motores_contrato_visor.test.mjs).
-- Regenerar (después de cambiar la regla en SQL o en TS):
--   psql "$URL" -X -At -q -f pruebas/sql/194_contrato_visor.sql | grep '^\[' > pruebas/unit/fixtures/motores_contrato_visor.json
-- Cada escenario: estado ANTES (lo que baja al teléfono), la operación (los mismos datos que manda el teléfono) y DESPUÉS
-- (saldo, cuadre, explicación y texto de la alerta, visor inicial que se propone para el día siguiente sin registro).
begin;
\ir _fixture_motores.sql
create temp table contrato (n serial, caso jsonb);

-- lo que baja al teléfono, solo de la estación A del fixture
create or replace function pg_temp.fx_snap() returns jsonb language sql as $$
    with e as (select public.fn_mot_estado_campo(null) as j), f as (select * from fx)
    select jsonb_build_object(
        'servidor_en', (select j->'servidor_en' from e),
        'permisos', (select j->'permisos' from e),
        'motores', coalesce((select jsonb_agg(m) from e, jsonb_array_elements(j->'motores') m where m->>'equipo_id' = (select eq::text from f)), '[]'),
        'tanques', coalesce((select jsonb_agg(t) from e, jsonb_array_elements(j->'tanques') t where t->>'id' = (select tanque::text from f)), '[]'),
        'tanques_sin_motor', '[]'::jsonb,
        'registros', coalesce((select jsonb_agg(r) from e, jsonb_array_elements(j->'registros') r where r->>'tanque_id' = (select tanque::text from f)), '[]'),
        'recepciones', coalesce((select jsonb_agg(r) from e, jsonb_array_elements(j->'recepciones') r where r->>'tanque_id' = (select tanque::text from f)), '[]'),
        'devoluciones', coalesce((select jsonb_agg(r) from e, jsonb_array_elements(j->'devoluciones') r where r->>'tanque_id' = (select tanque::text from f)), '[]'),
        'mantenimientos', '[]'::jsonb, 'asignaciones', '[]'::jsonb)
$$;

-- visor inicial que se propone para un registro NUEVO del tanque en p_fecha (regla única de la base)
create or replace function pg_temp.fx_propuesto(p_fecha date) returns numeric language sql as $$
    select round(x.visor_fin + public._mot_entradas_tras(x.tanque_id, x.fecha, public._mot_momento_doc(x.id))
                 - public._mot_entradas_tras(x.tanque_id, p_fecha, 'infinity'::timestamptz), 2)
      from (select g.* from public.mot_registros g left join public.fert_operaciones o on o.id = g.id
             where g.tanque_id = (select tanque from fx) and g.anulado_at is null and g.fecha <= p_fecha
               and not coalesce('REGISTRO_HISTORICO' = any(o.observaciones), false)
             order by g.fecha desc, g.fecha_hora desc, g.visor_ini asc, g.id desc limit 1) x
$$;

-- visor inicial que DEBÍA tener cada registro vigente del tanque (lo que usan las señales VISOR_FALTA/SOBRA)
create or replace function pg_temp.fx_esperados_ini() returns jsonb language sql as $$
    select coalesce(jsonb_object_agg(x.id, round(x.p_vf + public._mot_entradas_tras(x.tanque_id, x.p_fecha, public._mot_momento_doc(x.p_id))
                                                  - public._mot_entradas_tras(x.tanque_id, x.fecha, public._mot_momento_doc(x.id)), 2))
                    filter (where x.p_id is not null), '{}'::jsonb)
      from (select g.*, lag(g.id) over w as p_id, lag(g.fecha) over w as p_fecha, lag(g.visor_fin) over w as p_vf
              from public.mot_registros g left join public.fert_operaciones o on o.id = g.id
             where g.tanque_id = (select tanque from fx) and g.anulado_at is null
               and not coalesce('REGISTRO_HISTORICO' = any(o.observaciones), false)
            window w as (order by g.fecha, g.fecha_hora, g.visor_ini desc, g.id)) x
$$;

-- un escenario: guarda antes, envía la operación como noex, guarda después
create or replace function pg_temp.fx_caso(p_nombre text, p_tipo text, p_datos jsonb, p_en_nombre uuid default null) returns jsonb language plpgsql as $$
declare
    v_id   uuid := gen_random_uuid();
    v_ant  jsonb := pg_temp.fx_snap();
    v_res  jsonb;
    v_exp  jsonb;
    c      record;
    v_dif  numeric;
    v_alerta jsonb;
begin
    v_res := pg_temp.fx_enviar(p_tipo, p_datos, v_id, p_en_nombre);
    select * into c from public._mot_cuadre_tanque((select tanque from fx));
    v_exp := public._mot_cuadre_explicacion((select tanque from fx), v_id);
    select jsonb_build_object('version', a.version, 'reaperturas', a.reaperturas, 'estado', a.estado) into v_alerta
      from public.alertas a where a.clave = 'cuadre|' || (select tanque::text from fx);
    insert into contrato (caso) values (jsonb_build_object(
        'nombre', p_nombre, 'hoy', (select hoy from fx), 'antes', v_ant,
        'op', jsonb_build_object('id', v_id, 'tipo', p_tipo, 'datos', p_datos),
        'resultado', v_res->>'estado', 'mensaje', v_res->>'mensaje', 'observaciones', v_res->'observaciones',
        'despues', jsonb_build_object(
            'saldo', round(c.saldo, 2), 'esperado', round(c.esperado, 2), 'diferencia', round(c.diferencia, 2),
            'explicacion', v_exp, 'texto', public._mot_cuadre_texto(v_exp),
            'ajuste_neto', round(public._mot_ajuste_neto(v_id, (select tanque from fx)), 2),
            'alerta', v_alerta,
            'propuesto_hoy', pg_temp.fx_propuesto((select hoy from fx)),
            'propuesto_manana', pg_temp.fx_propuesto((select hoy + 1 from fx)),
            'esperados_ini', pg_temp.fx_esperados_ini(),
            'estado', pg_temp.fx_snap())));
    return v_res;
end $$;

-- S1 · recepción ATRASADA (fecha de anteayer, ya hay registros de anteayer y ayer): ya estaba en el visor → sigue en 80
savepoint s;
select pg_temp.fx_caso('S1 recepcion atrasada', 'diesel_recibir', pg_temp.fx_recepcion((select hoy - 2 from fx), 20));
select coalesce(jsonb_agg(caso order by n), '[]')::text as g1 from contrato \gset
rollback to savepoint s;

-- S2 · recepción del MISMO día del último registro, guardada después → suma (100)
select pg_temp.fx_caso('S2 recepcion mismo dia despues', 'diesel_recibir', pg_temp.fx_recepcion((select hoy - 1 from fx), 20));
-- S5 · corregir esa recepción 20 → 25 (conserva su orden) → 105
create temp table s2 as select (caso->'op'->>'id')::uuid as id from contrato order by n desc limit 1;
select pg_temp.fx_atrasar(30);
select pg_temp.fx_caso('S5 corregir recepcion', 'diesel_recibir', pg_temp.fx_recepcion((select hoy - 1 from fx), 25,
    jsonb_build_object('corrige_id', (select id from s2), 'motivo', 'Corrección: eran 25 galones')));
select coalesce(jsonb_agg(caso order by n), '[]')::text as g2 from contrato \gset
rollback to savepoint s;

-- S3 · F1–F3: tanque 61 (descuadre −19), registro de HOY 90 → 85 (ajuste +29), recepción de hoy 15 guardada DESPUÉS (100);
--      corregir SOLO el RPM → 100, ajuste neto 0, sin aviso de visor, la alerta NO se toca
select pg_temp.fx_descuadrar(-19);
select pg_temp.fx_caso('S3a registro con descuadre previo', 'motor_registro_diario', pg_temp.fx_registro((select hoy from fx), 1010, 1015, 90, 85));
create temp table s3 as select (caso->'op'->>'id')::uuid as id from contrato order by n desc limit 1;
select pg_temp.fx_atrasar(20);
select pg_temp.fx_caso('S3b recepcion mismo dia despues', 'diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 15));
select pg_temp.fx_atrasar(10);
select pg_temp.fx_caso('S3c corregir solo rpm', 'motor_registro_diario', pg_temp.fx_registro((select hoy from fx), 1010, 1015, 90, 85,
    jsonb_build_object('rpm', 1700, 'corrige_id', (select id from s3), 'motivo', 'Corrección: el rpm estaba mal')));
create temp table s3c as select (caso->'op'->>'id')::uuid as id from contrato order by n desc limit 1;
select pg_temp.fx_atrasar(5);
-- S4 · corregir el visor inicial 90 → 80 (sobre S3c): ajuste neto −10 → 90
select pg_temp.fx_caso('S4 corregir visor', 'motor_registro_diario', pg_temp.fx_registro((select hoy from fx), 1010, 1015, 80, 75,
    jsonb_build_object('corrige_id', (select id from s3c), 'motivo', 'Corrección: el visor inicial era 80')));
select coalesce(jsonb_agg(caso order by n), '[]')::text as g3 from contrato \gset
rollback to savepoint s;

-- S6 · anular el registro de ayer → el tanque sigue al de anteayer (90)
select pg_temp.fx_caso('S6 anular registro', 'anulacion', jsonb_build_object('estacion_id', (select est from fx), 'documento_tipo', 'motor_registro',
    'documento_id', (select reg2 from fx), 'motivo', 'Se registró en el motor equivocado'));
select coalesce(jsonb_agg(caso order by n), '[]')::text as g4 from contrato \gset
rollback to savepoint s;

-- S7 · devolución de hoy (10) → 70
select pg_temp.fx_caso('S7 devolucion', 'diesel_devolver', jsonb_build_object('tanque_id', (select tanque from fx), 'estacion_id', (select est from fx),
    'galones', 10, 'fecha_hora', (now() - interval '1 minute')::text,
    'destino', 'BODEGA', 'motivo', 'Sobró diésel', 'chofer_id', (select c.id from fert_choferes c order by c.nombre limit 1),
    'vehiculo_id', (select v.id from fert_vehiculos v where nullif(btrim(v.tipo), '') is not null order by v.placa limit 1)));
-- S8 · registro de HOY guardado después de la devolución: visor 80 → 70; la devolución del mismo día va después del visor → 60
select pg_temp.fx_atrasar(10);
select pg_temp.fx_caso('S8 registro dia siguiente', 'motor_registro_diario', pg_temp.fx_registro((select hoy from fx), 1010, 1016, 80, 70));
select coalesce(jsonb_agg(caso order by n), '[]')::text as g5 from contrato \gset
rollback to savepoint s;

-- S9 · registro de madrugada: la hora que manda el teléfono queda en el futuro → la base la limita a ahora
select pg_temp.fx_caso('S9 registro madrugada', 'motor_registro_diario', pg_temp.fx_registro((select hoy from fx), 1010, 1014, 80, 72,
    jsonb_build_object('fecha_hora', (now() + interval '3 hours')::text)));
select coalesce(jsonb_agg(caso order by n), '[]')::text as g6 from contrato \gset
rollback to savepoint s;

-- S10 · recepción de hoy (antes de cualquier registro de hoy) y luego registro de hoy que ya la ve en el visor inicial: 80+30 → 110 → 100
select pg_temp.fx_caso('S10a recepcion hoy', 'diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 30));
select pg_temp.fx_atrasar(15);
select pg_temp.fx_caso('S10b registro hoy con lo recibido', 'motor_registro_diario', pg_temp.fx_registro((select hoy from fx), 1010, 1015, 110, 100));
select coalesce(jsonb_agg(caso order by n), '[]')::text as g7 from contrato \gset
rollback to savepoint s;

select (:'g1'::jsonb || :'g2'::jsonb || :'g3'::jsonb || :'g4'::jsonb || :'g5'::jsonb || :'g6'::jsonb || :'g7'::jsonb)::text;
rollback;
