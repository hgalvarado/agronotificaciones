// Pruebas del resumen y la agrupación por ciclo del plan de UN lote. Correr: node --test pruebas/unit/inyeccion_resumen_lote.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { resumenDeLote, agruparPorCiclo, planDeLote } = await import(pathToFileURL(resolve('src/lib/inyeccion/planGeneral.ts')).href)

const f = (extra) => ({ id: 'x', estacion_id: null, temporada: '2026-2027', ciclo: 'Ciclo 1', turno_agl_id: 'T1', turno: 'T1', lote: '1002-001', categoria_clave: 'INY', ddt: 10, fecha_plan: '2026-12-01', material_id: 'm1', dosis_mz: 1, area_mz: 5, cantidad_plan: 5, variedad: 'Sugar Kiss', ...extra })
const hoy = '2026-12-05'

test('resumen: área, variedades, ciclos, turnos, total, hechos, atrasados y porcentaje', () => {
  const lineas = [
    f({ ddt: 10 }), f({ ddt: 15, fecha_plan: '2026-12-06' }), f({ ddt: 20, fecha_plan: '2026-12-20' }),
    f({ ddt: 10, ciclo: 'Ciclo 2', turno_agl_id: 'T2', turno: 'T2', variedad: 'Honeymoon', fecha_plan: '2026-12-02', area_mz: 7 }),
  ]
  const hechos = new Set(['1002-001|10|m1'])
  const planes = planDeLote(lineas, '1002-001', hechos, hoy)
  const r = resumenDeLote(lineas, planes)
  assert.equal(r.total, planes.length)
  assert.deepEqual(r.variedades.sort(), ['Honeymoon', 'Sugar Kiss'])
  assert.deepEqual(r.ciclos, ['Ciclo 1', 'Ciclo 2'])
  assert.deepEqual(r.turnos.sort(), ['T1', 'T2'])
  assert.equal(r.area_mz, 7)
  assert.equal(r.hechos + r.pendientes, r.total)
  assert.equal(r.pct, Math.round((r.hechos / r.total) * 100))
  assert.equal(r.atrasados, planes.filter((p) => p.estado === 'atrasado').length)
})

test('resumen de un lote sin líneas: ceros y sin dividir entre cero', () => {
  const r = resumenDeLote([], [])
  assert.deepEqual([r.total, r.hechos, r.atrasados, r.pct], [0, 0, 0, 0])
  assert.equal(r.area_mz, null)
})

test('agruparPorCiclo: un grupo por ciclo, en orden natural, con sus DDT por fecha y «Sin ciclo» al final', () => {
  const lineas = [f({ ddt: 20, fecha_plan: '2026-12-20' }), f({ ddt: 10 }), f({ ddt: 5, ciclo: 'Ciclo 2', fecha_plan: '2026-12-02' }), f({ ddt: 3, ciclo: null, fecha_plan: '2026-11-30' })]
  const planes = planDeLote(lineas, '1002-001', new Set(), hoy)
  const g = agruparPorCiclo(planes)
  assert.deepEqual(g.map((x) => x.ciclo), ['Ciclo 1', 'Ciclo 2', null])
  assert.deepEqual(g[0].planes.map((p) => p.ddt), [10, 20])
  assert.equal(g[0].hechos, 0)
})
