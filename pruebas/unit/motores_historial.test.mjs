// Pruebas de src/lib/motores/historial.ts (231). Correr: node --test pruebas/unit/motores_historial.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fusionarNucleo, fusionarTramo, siguienteTramo, sumarDias, VIDA_TRAMOS_MS } from '../../src/lib/motores/historial.ts'

const reg = (id, fecha, extra = {}) => ({ id, equipo_id: 'm1', estacion_id: 'e1', tanque_id: 't1', fecha, fecha_hora: `${fecha}T18:00:00Z`, anulado_at: null, ...extra })
const rec = (id, fecha, extra = {}) => ({ id, tanque_id: 't1', estacion_id: 'e1', galones: 10, fecha_hora: `${fecha}T15:00:00Z`, anulado_at: null, ...extra })
const estado = (o = {}) => ({ servidor_en: '2026-12-18T13:00:00Z', desde: '2026-11-27', registros: [], recepciones: [], devoluciones: [], ajustes: [], senales: [], personas: {}, motores_hist: [], motores: [], ...o })
const AHORA = Date.parse('2026-12-18T14:00:00Z')

test('sumarDias y siguienteTramo', () => {
  assert.equal(sumarDias('2026-12-01', -1), '2026-11-30')
  assert.deepEqual(siguienteTramo('2026-11-27'), { desde: '2026-10-28', hasta: '2026-11-26' })
  assert.deepEqual(siguienteTramo('2026-11-27', '2026-11-10'), { desde: '2026-10-28', hasta: '2026-11-26' }, 'objetivo cercano: el tramo normal ya lo cubre')
  assert.deepEqual(siguienteTramo('2026-11-27', '2026-01-01'), { desde: '2026-08-27', hasta: '2026-11-26' }, 'tope de 92 días')
  assert.equal(siguienteTramo('2026-11-27', '2026-12-30').desde, '2026-10-28', 'objetivo más nuevo que el tramo normal: dura 30 días')
})

test('fusionarTramo junta, no duplica, ordena y mueve lo cubierto', () => {
  const e = estado({ registros: [reg('a', '2026-12-10'), reg('b', '2026-11-30')], cubierto_desde: '2026-11-27', hay_mas: true })
  const t = { desde: '2026-10-28', hasta: '2026-11-26', hay_mas: false, registros: [reg('c', '2026-11-20'), reg('b', '2026-11-30'), reg('d', '2026-11-25')], recepciones: [rec('r1', '2026-11-22')], personas: { u1: 'Ana' } }
  const r = fusionarTramo(e, t, AHORA)
  assert.deepEqual(r.registros.map((x) => x.id), ['a', 'b', 'd', 'c'])
  assert.equal(r.cubierto_desde, '2026-10-28')
  assert.equal(r.hay_mas, false)
  assert.equal(r.recepciones.length, 1)
  assert.equal(r.personas.u1, 'Ana')
  assert.equal(r.historial_en, new Date(AHORA).toISOString())
})

test('fusionarNucleo: lo nuevo manda en su ventana y lo viejo ya bajado se conserva', () => {
  const anterior = estado({
    desde: '2026-11-26',
    servidor_en: '2026-12-17T20:00:00Z',
    registros: [reg('x', '2026-12-10', { anulado_at: null }), reg('v1', '2026-11-20')],
    recepciones: [rec('r-vieja', '2026-11-18')],
    cubierto_desde: '2026-11-01',
    hay_mas: true,
    historial_en: '2026-12-18T13:00:00Z',
  })
  const nuevo = estado({ registros: [reg('x', '2026-12-10', { anulado_at: '2026-12-18T12:00:00Z' }), reg('n', '2026-12-18')] })
  const r = fusionarNucleo(anterior, nuevo, AHORA)
  assert.deepEqual(r.registros.map((x) => x.id), ['n', 'x', 'v1'], 'x se actualiza (anulado), v1 viejo se conserva')
  assert.ok(r.registros.find((x) => x.id === 'x').anulado_at, 'se quedó con el cambio nuevo')
  assert.equal(r.recepciones.length, 1)
  assert.equal(r.cubierto_desde, '2026-11-01', 'sigue cubriendo lo que ya se había bajado')
  assert.equal(r.hay_mas, true)
})

test('fusionarNucleo: lo viejo pasadas 12 h se suelta', () => {
  const anterior = estado({ registros: [reg('v1', '2026-11-20')], cubierto_desde: '2026-11-01', historial_en: new Date(AHORA - VIDA_TRAMOS_MS - 1000).toISOString() })
  const r = fusionarNucleo(anterior, estado({ registros: [reg('n', '2026-12-18')] }), AHORA)
  assert.deepEqual(r.registros.map((x) => x.id), ['n'])
  assert.equal(r.cubierto_desde, '2026-11-27')
  assert.equal(r.hay_mas, true)
})

test('fusionarNucleo: primera vez o guardado viejo (sin cubierto_desde)', () => {
  const primera = fusionarNucleo(null, estado({ registros: [reg('n', '2026-12-18')] }), AHORA)
  assert.equal(primera.cubierto_desde, '2026-11-27')
  assert.equal(primera.hay_mas, true)
  const guardadoViejo = { servidor_en: '2026-12-18T12:00:00Z', registros: [reg('v', '2026-10-01'), reg('w', '2026-11-10')], recepciones: [], motores: [] }
  const r = fusionarNucleo(guardadoViejo, estado({ registros: [reg('n', '2026-12-18')] }), AHORA)
  assert.deepEqual(r.registros.map((x) => x.id), ['n', 'w', 'v'], 'conserva lo que ya estaba bajado')
  assert.ok(r.historial_en, 'y le pone edad para que caduque')
})

test('fusionarNucleo: una base sin la 231 (sin desde) baja todo como antes', () => {
  const nuevo = { servidor_en: 'x', registros: [reg('a', '2026-01-01')], recepciones: [], motores: [] }
  assert.equal(fusionarNucleo(estado({ registros: [reg('z', '2026-12-01')] }), nuevo, AHORA), nuevo)
})

test('fusionarTramo: un tramo que llega tarde y dejaría un hueco se descarta (se vuelve a pedir el que toca)', () => {
  const e = estado({ registros: [reg('a', '2026-12-10')], cubierto_desde: '2026-11-27', hay_mas: true })
  const tarde = { desde: '2026-09-28', hasta: '2026-10-27', hay_mas: true, registros: [reg('x', '2026-10-01')], recepciones: [] }
  assert.equal(fusionarTramo(e, tarde, AHORA), e, 'queda igual')
  const justo = { desde: '2026-10-28', hasta: '2026-11-26', hay_mas: true, registros: [reg('y', '2026-11-01')], recepciones: [] }
  assert.equal(fusionarTramo(e, justo, AHORA).cubierto_desde, '2026-10-28')
})

import { categoriaDe, CATEGORIAS_EVENTO } from '../../src/lib/motores/movimientos.ts'
test('categoriaDe separa el mantenimiento programado de la falla o arreglo y deja las demás acciones como están', () => {
  assert.equal(categoriaDe({ tipo: 'registro' }), 'registro')
  assert.equal(categoriaDe({ tipo: 'recepcion' }), 'recepcion')
  assert.equal(categoriaDe({ tipo: 'devolucion' }), 'devolucion')
  assert.equal(categoriaDe({ tipo: 'movimiento' }), 'movimiento')
  assert.equal(categoriaDe({ tipo: 'mantenimiento', ref: { tipo: 'PREVENTIVO' } }), 'mant_programado')
  assert.equal(categoriaDe({ tipo: 'mantenimiento', ref: { tipo: 'CORRECTIVO' } }), 'falla')
  assert.equal(CATEGORIAS_EVENTO.length, 6)
})
