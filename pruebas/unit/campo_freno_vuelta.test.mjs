import test from 'node:test'
import assert from 'node:assert/strict'
import { tocaAlVolver, MIN_VUELTA_MS, MIN_VUELTA_GRANDE_MS } from '../../src/lib/campo/frenoVuelta.ts'

test('nunca bajó: toca', () => {
  assert.equal(tocaAlVolver(0, 1_000_000, 1), true)
})
test('una estación: no repite antes de 3 min y sí después', () => {
  const t = 1_000_000
  assert.equal(tocaAlVolver(t, t + MIN_VUELTA_MS - 1, 1), false)
  assert.equal(tocaAlVolver(t, t + MIN_VUELTA_MS, 1), true)
})
test('muchas estaciones (resumen grande): espera 10 min', () => {
  const t = 1_000_000
  assert.equal(tocaAlVolver(t, t + MIN_VUELTA_MS + 1, 18), false)
  assert.equal(tocaAlVolver(t, t + MIN_VUELTA_GRANDE_MS, 18), true)
})
