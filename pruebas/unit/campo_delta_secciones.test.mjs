// Pruebas de src/lib/campo/deltaSecciones.ts y del flujo por secciones de condicional.ts (249).
// Correr: node --test pruebas/unit/campo_delta_secciones.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aplicarParcial, deltaValido, diaDe, esParcial, separarControl } from '../../src/lib/campo/deltaSecciones.ts'
import { pedirCondicional } from '../../src/lib/campo/condicional.ts'

const mov = (id, f) => ({ id, fecha_hora: `${f}T10:00:00+00:00`, cantidad: 1 })
const previo = () => ({
  mapa: { materiales: 'hm', movimientos: { '2026-12-20': 'a', '2026-12-21': 'b' }, yo: 'hy' },
  campos: { movimientos: 'fecha_hora' },
  crudo: { materiales: [1, 2], movimientos: [mov(3, '2026-12-21'), mov(2, '2026-12-20'), mov(1, '2026-12-20')], yo: { n: 'x' } },
})

test('diaDe: primeros 10 caracteres; vacío si no hay valor', () => {
  assert.equal(diaDe({ fecha_hora: '2026-12-21T10:00:00+00:00' }, 'fecha_hora'), '2026-12-21')
  assert.equal(diaDe({ fecha_hora: null }, 'fecha_hora'), '')
  assert.equal(diaDe({}, 'fecha_hora'), '')
  assert.equal(diaDe(null, 'fecha_hora'), '')
})

test('un día cambió: se reemplaza ese día y los demás salen de lo guardado, en el mismo orden', () => {
  const nuevo3 = mov(4, '2026-12-21')
  const p = {
    parcial: true, huella: 'H', claves: ['materiales', 'movimientos', 'yo'], campos: { movimientos: 'fecha_hora' }, planas: {}, mapas: {},
    listas: { movimientos: { orden: [['2026-12-21', 2], ['2026-12-20', 2]], datos: { '2026-12-21': [nuevo3, mov(3, '2026-12-21')] }, mapa: { '2026-12-20': 'a', '2026-12-21': 'b2' }, n: 4 } },
  }
  const r = aplicarParcial(previo(), p)
  assert.deepEqual(r.crudo.movimientos.map((m) => m.id), [4, 3, 2, 1])
  assert.deepEqual(r.crudo.materiales, [1, 2])
  assert.deepEqual(r.mapa.movimientos, { '2026-12-20': 'a', '2026-12-21': 'b2' })
  assert.equal(r.mapa.materiales, 'hm')
})

test('un día desapareció (ventana que avanza o anulación): ya no está', () => {
  const p = {
    parcial: true, huella: 'H', claves: ['materiales', 'movimientos', 'yo'], campos: { movimientos: 'fecha_hora' }, planas: {}, mapas: {},
    listas: { movimientos: { orden: [['2026-12-21', 1]], datos: {}, mapa: { '2026-12-21': 'b' }, n: 1 } },
  }
  const r = aplicarParcial(previo(), p)
  assert.deepEqual(r.crudo.movimientos.map((m) => m.id), [3])
})

test('filas de un mismo día que NO van juntas conservan su orden', () => {
  const pv = previo()
  pv.crudo.movimientos = [mov(5, '2026-12-21'), mov(4, '2026-12-20'), mov(3, '2026-12-21')]
  const p = {
    parcial: true, huella: 'H', claves: ['materiales', 'movimientos', 'yo'], campos: { movimientos: 'fecha_hora' }, planas: {}, mapas: {},
    listas: { movimientos: { orden: [['2026-12-21', 1], ['2026-12-20', 1], ['2026-12-21', 1]], datos: { '2026-12-20': [mov(4, '2026-12-20')] }, mapa: pv.mapa.movimientos, n: 3 } },
  }
  const r = aplicarParcial(pv, p)
  assert.deepEqual(r.crudo.movimientos.map((m) => m.id), [5, 4, 3])
})

test('sección plana que cambió y sección nueva: se toman de lo que llega', () => {
  const p = {
    parcial: true, huella: 'H', servidor_en: 'ahora', claves: ['materiales', 'movimientos', 'yo', 'nueva'], campos: { movimientos: 'fecha_hora' },
    planas: { materiales: [9], nueva: { z: 1 } }, mapas: { materiales: 'hm2', nueva: 'hn' }, listas: {},
  }
  const r = aplicarParcial(previo(), p)
  assert.deepEqual(r.crudo.materiales, [9])
  assert.deepEqual(r.crudo.nueva, { z: 1 })
  assert.equal(r.mapa.nueva, 'hn')
  assert.equal(r.crudo.servidor_en, 'ahora')
  assert.deepEqual(r.crudo.yo, { n: 'x' })
})

test('una sección que ya no viene se quita', () => {
  const p = { parcial: true, huella: 'H', claves: ['materiales'], campos: {}, planas: {}, mapas: {}, listas: {} }
  const r = aplicarParcial(previo(), p)
  assert.deepEqual(Object.keys(r.crudo), ['materiales'])
})

test('inconsistencias devuelven null: falta una sección guardada, falta un día, el conteo no cuadra', () => {
  const base = { parcial: true, huella: 'H', claves: ['materiales', 'movimientos', 'yo'], campos: { movimientos: 'fecha_hora' }, planas: {}, mapas: {} }
  const sinSeccion = previo(); delete sinSeccion.crudo.yo
  assert.equal(aplicarParcial(sinSeccion, { ...base, listas: { movimientos: { orden: [['2026-12-21', 1]], datos: {}, mapa: {}, n: 1 } } }), null)
  assert.equal(aplicarParcial(previo(), { ...base, listas: { movimientos: { orden: [['2026-12-19', 1]], datos: {}, mapa: {}, n: 1 } } }), null)
  assert.equal(aplicarParcial(previo(), { ...base, listas: { movimientos: { orden: [['2026-12-21', 1]], datos: {}, mapa: {}, n: 2 } } }), null)
  assert.equal(aplicarParcial(previo(), { ...base, listas: { movimientos: { orden: [['2026-12-20', 5]], datos: {}, mapa: {}, n: 5 } } }), null)
})

test('deltaValido rechaza lo dañado', () => {
  assert.equal(deltaValido(previo()), true)
  assert.equal(deltaValido(null), false)
  assert.equal(deltaValido({ mapa: {}, campos: {}, crudo: {} }), false)
  assert.equal(deltaValido({ mapa: { a: 'x' }, crudo: 3, campos: {} }), false)
})

test('separarControl quita huella, mapa y campos del estado que llega completo', () => {
  const r = separarControl({ a: 1, huella: 'h', secciones: { a: 'x' }, campos: { l: 'f' } })
  assert.deepEqual(r.crudo, { a: 1 })
  assert.equal(r.huella, 'h')
  assert.deepEqual(r.secciones, { a: 'x' })
  assert.equal(esParcial({ parcial: true }), true)
  assert.equal(esParcial({ a: 1 }), false)
})

// ------------------------------------------------------------ flujo completo con almacén y cliente falsos
const almacenFalso = (inicial = {}) => {
  const datos = { ...inicial }
  return { datos, async leerPreferencia(k) { return datos[k] ?? null }, async guardarPreferencia(k, v) { datos[k] = structuredClone(v) } }
}
const clienteFalso = (respuestas) => {
  const llamadas = []
  return { llamadas, rpc(nombre, args) { llamadas.push({ nombre, args }); return Promise.resolve(respuestas.shift()) } }
}

test('primera vez: pide con mapa vacío, recibe el estado completo + mapa y guarda la copia cruda', async () => {
  const alm = almacenFalso()
  const cli = clienteFalso([{ data: { a: [1], huella: 'H1', secciones: { a: 'ha' }, campos: {} }, error: null }])
  const r = await pedirCondicional(cli, alm, 'fert', { usarHuella: false, original: async () => null })
  assert.deepEqual(cli.llamadas[0].args.p_secciones, {})
  assert.equal(r.tipo, 'datos')
  assert.deepEqual(r.datos, { a: [1] })
  assert.deepEqual(alm.datos['delta:fert'], { mapa: { a: 'ha' }, campos: {}, crudo: { a: [1] } })
})

test('segunda vez con cambios: manda el mapa, arma el estado y guarda la copia nueva (aunque no se mande huella completa)', async () => {
  const alm = almacenFalso({ 'delta:fert': { mapa: { a: 'ha', b: 'hb' }, campos: {}, crudo: { a: [1], b: [2] } } })
  const parcial = { data: { parcial: true, huella: 'H2', claves: ['a', 'b'], campos: {}, planas: { a: [7] }, mapas: { a: 'ha2' }, listas: {} }, error: null }
  const cli = clienteFalso([parcial])
  const r = await pedirCondicional(cli, alm, 'fert', { usarHuella: false, original: async () => null })
  assert.equal(cli.llamadas[0].args.p_huella, null)
  assert.deepEqual(cli.llamadas[0].args.p_secciones, { a: 'ha', b: 'hb' })
  assert.deepEqual(r.datos, { a: [7], b: [2] })
  assert.deepEqual(alm.datos['delta:fert'].mapa, { a: 'ha2', b: 'hb' })
  await r.guardarHuella()
  assert.equal(alm.datos['huella:fert'], 'H2')
})

test('lo guardado no cuadra con lo que llega: pide el estado completo una sola vez', async () => {
  const alm = almacenFalso({ 'delta:fert': { mapa: { a: 'ha' }, campos: {}, crudo: { a: [1] } } })
  const malo = { data: { parcial: true, huella: 'H2', claves: ['a', 'b'], campos: {}, planas: {}, mapas: {}, listas: {} }, error: null } // b no está guardada
  const completo = { data: { a: [1], b: [2], huella: 'H2', secciones: { a: 'ha', b: 'hb' }, campos: {} }, error: null }
  const cli = clienteFalso([malo, completo])
  const r = await pedirCondicional(cli, alm, 'fert', { usarHuella: false, original: async () => null })
  assert.equal(cli.llamadas.length, 2)
  assert.deepEqual(cli.llamadas[1].args.p_secciones, {})
  assert.equal(cli.llamadas[1].args.p_huella, null)
  assert.deepEqual(r.datos, { a: [1], b: [2] })
})

test('copia guardada dañada: se ignora y se empieza de nuevo', async () => {
  const alm = almacenFalso({ 'delta:fert': { mapa: 5, crudo: 'x' } })
  const cli = clienteFalso([{ data: { a: [1], huella: 'H', secciones: { a: 'h' }, campos: {} }, error: null }])
  await pedirCondicional(cli, alm, 'fert', { usarHuella: false, original: async () => null })
  assert.deepEqual(cli.llamadas[0].args.p_secciones, {})
})

test('base sin la 249: reintenta como en la 239 (con huella, sin mapa)', async () => {
  const alm = almacenFalso({ 'huella:fert': 'h' })
  const sinFuncion = { data: null, error: { code: 'PGRST202', message: 'x' } }
  const cli = clienteFalso([sinFuncion, { data: { sin_cambios: true, huella: 'h' }, error: null }])
  const r = await pedirCondicional(cli, alm, 'fert', { usarHuella: true, original: async () => null })
  assert.equal(r.tipo, 'sin_cambios')
  assert.ok('p_secciones' in cli.llamadas[0].args)
  assert.ok(!('p_secciones' in cli.llamadas[1].args))
})

test('la bodega no usa secciones', async () => {
  const alm = almacenFalso()
  const cli = clienteFalso([{ data: { datos: [1], huella: 'h' }, error: null }])
  await pedirCondicional(cli, alm, 'bodega', { usarHuella: false, original: async () => null })
  assert.ok(!('p_secciones' in cli.llamadas[0].args))
})
