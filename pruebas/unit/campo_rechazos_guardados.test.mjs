// Avisos «No se aceptó» persistentes (por persona, con tope y caducidad). Correr: node --test pruebas/unit/campo_rechazos_guardados.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const R = await import(pathToFileURL(resolve('src/lib/campo/rechazosGuardados.ts')).href)
const memoria = () => {
  const m = new Map()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), _m: m }
}
const r = (id) => ({ id, resumen: `resumen ${id}`, mensaje: `mensaje ${id}` })

test('guarda y lee por persona', () => {
  const a = memoria()
  R.guardarRechazos(a, 'u1', [r('a'), r('b')], 1000)
  assert.deepEqual(R.leerRechazos(a, 'u1', 2000), [r('a'), r('b')])
  assert.deepEqual(R.leerRechazos(a, 'u2', 2000), [])
})

test('lista vacía borra; datos dañados se ignoran', () => {
  const a = memoria()
  R.guardarRechazos(a, 'u1', [r('a')], 1000)
  R.guardarRechazos(a, 'u1', [], 1500)
  assert.deepEqual(R.leerRechazos(a, 'u1', 2000), [])
  a.setItem('campo-rechazos:u1', '{no es json')
  assert.deepEqual(R.leerRechazos(a, 'u1', 2000), [])
})

test('tope de 20 (ganan los nuevos) y caducidad de 7 días', () => {
  const a = memoria()
  R.guardarRechazos(a, 'u1', Array.from({ length: 30 }, (_, i) => r(`x${i}`)), 1000)
  const l = R.leerRechazos(a, 'u1', 2000)
  assert.equal(l.length, 20)
  assert.equal(l[0].id, 'x10')
  assert.deepEqual(R.leerRechazos(a, 'u1', 1000 + R.CADUCIDAD_RECHAZOS_MS + 1), [])
})

test('conserva la hora en que se vio por primera vez', () => {
  const a = memoria()
  R.guardarRechazos(a, 'u1', [r('a')], 1000)
  R.guardarRechazos(a, 'u1', [r('a'), r('b')], 5000)
  const guardado = JSON.parse(a.getItem('campo-rechazos:u1'))
  assert.equal(guardado.find((x) => x.id === 'a').en, 1000)
  assert.equal(guardado.find((x) => x.id === 'b').en, 5000)
})
