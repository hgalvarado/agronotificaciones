import test from 'node:test'
import assert from 'node:assert/strict'
import { esFilaAnulada, sinParejasAnuladas } from '../../src/lib/fertirriego/anulados.ts'
import { filasEnvases } from '../../src/lib/fertirriego/bitacora.ts'

test('quita el original y su anulación; queda la corrección', () => {
  const m = [{ id: 'a', cantidad: -35 }, { id: 'b', anula_id: 'a', cantidad: 35 }, { id: 'c', cantidad: -36 }]
  assert.deepEqual(sinParejasAnuladas(m).map((x) => x.id), ['c'])
})

test('una anulación sin su original cargado sigue contando en el saldo', () => {
  assert.deepEqual(sinParejasAnuladas([{ id: 'b', anula_id: 'viejo' }, { id: 'c' }]).map((x) => x.id), ['b', 'c'])
})

test('una anulación sin enviar no se oculta', () => {
  assert.equal(esFilaAnulada({ anulado: false, tipo: 'ANULACION', pendiente: true }), false)
})

test('envases de un conteo anulado: el ajuste original también va oculto', () => {
  const m = [
    { id: '1', estacion_id: 'e', envase_id: 'v', cantidad: 2, motivo: 'CONTEO', documento_id: 'c', fecha_hora: '2026-12-01T12:00:00Z' },
    { id: '2', estacion_id: 'e', envase_id: 'v', cantidad: -2, motivo: 'ANULACION', documento_id: 'c', fecha_hora: '2026-12-02T12:00:00Z' },
  ]
  const filas = filasEnvases({ envases_movimientos: m, recepciones: [] }, [], 'e')
  assert.deepEqual(filas.map(esFilaAnulada), [true, true])
})

test('reconoce lo que va oculto', () => {
  assert.equal(esFilaAnulada({ anulado: true, tipo: 'APLICACION' }), true)
  assert.equal(esFilaAnulada({ anulado: false, tipo: 'ANULACION' }), true)
  assert.equal(esFilaAnulada({ anulado: false, tipo: 'ENVASE', motivo: 'ANULACION' }), true)
  assert.equal(esFilaAnulada({ anulado: false, tipo: 'APLICACION' }), false)
})
