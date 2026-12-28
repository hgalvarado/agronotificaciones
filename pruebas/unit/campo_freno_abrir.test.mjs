import { test } from 'node:test'
import assert from 'node:assert/strict'
import { anotarBien, anotarFalla, olvidarBajadas, tocaAlAbrir } from '../../src/lib/campo/frenoAbrir.ts'
import { pedirCondicional } from '../../src/lib/campo/condicional.ts'

const caja = () => {
  const m = new Map()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }
}

test('recién bajado no se vuelve a pedir al abrir; pasado el mínimo sí', () => {
  const a = caja()
  assert.equal(tocaAlAbrir(a, 'u', 'fert', 1000), true)
  anotarBien(a, 'u', 'fert', 1000)
  assert.equal(tocaAlAbrir(a, 'u', 'fert', 60_000), false)
  assert.equal(tocaAlAbrir(a, 'u', 'motores', 60_000), true)
  assert.equal(tocaAlAbrir(a, 'u', 'fert', 200_000), true)
  assert.equal(tocaAlAbrir(a, 'u', 'fert', 200_000, 5), false)
})

test('tras un fallo se espera; lo enviado deja todo viejo', () => {
  const a = caja()
  anotarFalla(a, 'u', 'fert', 1000)
  assert.equal(tocaAlAbrir(a, 'u', 'fert', 20_000), false)
  assert.equal(tocaAlAbrir(a, 'u', 'fert', 40_000), true)
  anotarBien(a, 'u', 'motores', 1000)
  olvidarBajadas(a, 'u')
  assert.equal(tocaAlAbrir(a, 'u', 'motores', 2000), true)
})

test('base ocupada: reintenta y entrega el estado', async () => {
  let n = 0
  const esperas = []
  const sb = { rpc: async () => (++n < 3 ? { data: null, error: { code: 'PT429', message: 'ocupado' } } : { data: { x: 1, huella: 'h' }, error: null }) }
  const r = await pedirCondicional(sb, null, 'motores', { usarHuella: false, original: async () => ({ data: null, error: null }), esperar: async (ms) => void esperas.push(ms) })
  assert.equal(r.tipo, 'datos')
  assert.equal(esperas.length, 2)
})

test('base ocupada todo el tiempo: se rinde sin usar la función de siempre', async () => {
  let original = 0
  const sb = { rpc: async () => ({ data: null, error: { code: 'PT429', message: 'Hay mucha gente' } }) }
  const r = await pedirCondicional(sb, null, 'fert', { usarHuella: false, original: async () => (original++, { data: null, error: null }), esperar: async () => {} })
  assert.equal(r.tipo, 'error')
  assert.equal(original, 0)
})
