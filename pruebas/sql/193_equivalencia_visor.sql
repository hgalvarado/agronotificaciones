-- 193 · SOLO LECTURA. Correr en producción ANTES de la 193 (y en desarrollo después, para ver el efecto):
--   psql "$URL" -X -At -v ON_ERROR_STOP=1 -c "set default_transaction_read_only=on" -f pruebas/sql/193_equivalencia_visor.sql
-- Compara, por tanque, el visor esperado con la fórmula ANTERIOR (188: momento = primer movimiento del registro, sin seguir
-- correcciones) contra la NUEVA (193: momento del ORIGINAL de cada documento; regla única). Lista los tanques donde cambia
-- (> 0,005 gal): en esos tanques la siguiente operación de una persona NO exenta igualaría el saldo y avisaría al supervisor.
with r as (
    select distinct on (x.tanque_id) x.tanque_id, x.id, x.fecha, x.visor_fin
      from mot_registros x left join fert_operaciones o on o.id = x.id
     where x.anulado_at is null and not coalesce('REGISTRO_HISTORICO' = any(o.observaciones), false)
     order by x.tanque_id, x.fecha desc, x.fecha_hora desc, x.id desc
), viejo as (
    select r.tanque_id, r.visor_fin + coalesce((
        select sum(m.cantidad + coalesce((select sum(a.cantidad) from mot_movimientos a where a.anula_id = m.id), 0))
          from mot_movimientos m
         where m.tanque_id = r.tanque_id and m.anula_id is null and m.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO', 'DEVOLUCION_TANQUE')
           and (_mot_dia(m.fecha_hora) > r.fecha
                or (m.tipo = 'DEVOLUCION_TANQUE' and _mot_dia(m.fecha_hora) = r.fecha)
                or (m.tipo in ('RECEPCION_DIESEL', 'SUMINISTRO') and _mot_dia(m.fecha_hora) = r.fecha
                    and m.creado_en > coalesce((select min(z.creado_en) from mot_movimientos z where z.documento_id = r.id), '-infinity'::timestamptz)))), 0) as esp
      from r
)
select t.nombre, e.nombre as estacion, (e.prueba_de is not null) as practica, round(v.esp, 2) as visor_antes,
       round(_mot_esperado_tanque(t.id), 2) as visor_ahora, round(_mot_esperado_tanque(t.id) - v.esp, 2) as cambio,
       round(_mot_saldo_actual(t.id), 2) as saldo
  from viejo v join mot_tanques t on t.id = v.tanque_id left join estaciones_riego e on e.id = t.estacion_id
 where abs(_mot_esperado_tanque(t.id) - v.esp) > 0.005
 order by e.prueba_de is not null, abs(_mot_esperado_tanque(t.id) - v.esp) desc;
