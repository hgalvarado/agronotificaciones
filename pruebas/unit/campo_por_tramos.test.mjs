import test from 'node:test'
import assert from 'node:assert/strict'
import { recortarDias, topeParaDestino } from '../../src/lib/campo/porTramos.ts'

const bloque = (doc, clave) => ({ clave: `${doc}|X`, filas: [{ documento_id: doc, clave }] })
const dias = [
  { dia: '2026-12-28', bloques: [bloque('a', 'a1'), bloque('b', 'b1')] },
  { dia: '2026-12-27', bloques: [bloque('c', 'c1'), bloque('d', 'd1'), bloque('e', 'e1')] },
  { dia: '2026-12-26', bloques: [bloque('f', 'f1')] },
]
const resumen = (r) => r.visibles.map((d) => `${d.dia.slice(8)}:${d.bloques.map((b) => b.filas[0].documento_id).join('')}`)

test('corta por bloques enteros y dice cuántos faltan', () => {
  const r = recortarDias(dias, 3)
  assert.deepEqual(resumen(r), ['28:ab', '27:c'])
  assert.equal(r.quedan, 3)
})
test('con tope de sobra salen todos y no queda nada', () => {
  const r = recortarDias(dias, 100)
  assert.deepEqual(resumen(r), ['28:ab', '27:cde', '26:f'])
  assert.equal(r.quedan, 0)
})
test('sin destino o si no está, basta un tramo', () => {
  assert.equal(topeParaDestino(dias, [undefined, undefined], 2), 2)
  assert.equal(topeParaDestino(dias, ['zzz'], 2), 2)
})
test('sube el tope hasta el tramo que contiene el registro', () => {
  assert.equal(topeParaDestino(dias, ['e'], 2), 6)
  assert.equal(topeParaDestino(dias, ['f1'], 2), 6)
})
test('un día como destino pinta hasta su primer bloque', () => {
  assert.equal(topeParaDestino(dias, [undefined, '2026-12-26'], 2), 6)
})
