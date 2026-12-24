import test from 'node:test'
import assert from 'node:assert/strict'
import { esFilaAnulada, sinParejasAnuladas } from '../../src/lib/fertirriego/anulados.ts'

test('quita el original y su anulación; queda la corrección', () => {
  const m = [{ id: 'a', cantidad: -35 }, { id: 'b', anula_id: 'a', cantidad: 35 }, { id: 'c', cantidad: -36 }]
  assert.deepEqual(sinParejasAnuladas(m).map((x) => x.id), ['c'])
})

test('una anulación sin su original cargado sigue contando en el saldo', () => {
  assert.deepEqual(sinParejasAnuladas([{ id: 'b', anula_id: 'viejo' }, { id: 'c' }]).map((x) => x.id), ['b', 'c'])
})

test('reconoce lo que va oculto', () => {
  assert.equal(esFilaAnulada({ anulado: true, tipo: 'APLICACION' }), true)
  assert.equal(esFilaAnulada({ anulado: false, tipo: 'ANULACION' }), true)
  assert.equal(esFilaAnulada({ anulado: false, tipo: 'ENVASE', motivo: 'ANULACION' }), true)
  assert.equal(esFilaAnulada({ anulado: false, tipo: 'APLICACION' }), false)
})
