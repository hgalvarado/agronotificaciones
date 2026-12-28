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
  assert.equal(tocaAlAbrir(a, 'u', 'fert', 80_000), true)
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

test('base ocupada: responde enseguida (sin esperas que retrasen los envíos) y sin usar la función de siempre', async () => {
  let n = 0
  let original = 0
  const sb = { rpc: async () => (n++, { data: null, error: { code: 'PT429', message: 'Hay mucha gente' } }) }
  const r = await pedirCondicional(sb, null, 'fert', { usarHuella: false, original: async () => (original++, { data: null, error: null }) })
  assert.equal(r.tipo, 'error')
  assert.equal(n, 1)
  assert.equal(original, 0)
})

test('264: «sin cambios» con marca nueva se guarda para la próxima vez', async () => {
  const guardado = new Map([['huella:motores', 'abc.v1.1']])
  const almacen = { leerPreferencia: async (k) => guardado.get(k) ?? null, guardarPreferencia: async (k, v) => void guardado.set(k, v) }
  const sb = { rpc: async () => ({ data: { sin_cambios: true, huella: 'abc.v2.2' }, error: null }) }
  const r = await pedirCondicional(sb, almacen, 'motores', { usarHuella: true, original: async () => ({ data: null, error: null }) })
  assert.equal(r.tipo, 'sin_cambios')
  assert.equal(guardado.get('huella:motores'), 'abc.v2.2')
})
