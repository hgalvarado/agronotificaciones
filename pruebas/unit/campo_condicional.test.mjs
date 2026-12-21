// Pruebas de src/lib/campo/condicional.ts (239). Correr: node --test pruebas/unit/campo_condicional.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claveHuella, esSinCambios, separarHuella, pedirCondicional, faltaFuncionCondicional } from '../../src/lib/campo/condicional.ts'

const almacenFalso = (inicial = {}, falla = false) => {
  const datos = { ...inicial }
  return {
    datos,
    async leerPreferencia(k) { return datos[k] ?? null },
    async guardarPreferencia(k, v) { if (falla) throw new Error('sin espacio'); datos[k] = v },
  }
}
const clienteFalso = (respuestas) => {
  const llamadas = []
  return {
    llamadas,
    rpc(nombre, args) {
      llamadas.push({ nombre, args })
      const r = respuestas.shift()
      return Promise.resolve(r)
    },
  }
}

test('claveHuella distingue estado y módulo', () => {
  assert.equal(claveHuella('fert'), 'huella:fert')
  assert.equal(claveHuella('liviano', 'motores'), 'huella:liviano:motores')
})

test('sin_cambios se reconoce y nada más', () => {
  assert.equal(esSinCambios({ sin_cambios: true, huella: 'h' }), true)
  assert.equal(esSinCambios({ estaciones: [] }), false)
  assert.equal(esSinCambios(null), false)
})

test('separarHuella quita la huella del objeto y desenvuelve listas', () => {
  assert.deepEqual(separarHuella({ a: 1, huella: 'h' }), { datos: { a: 1 }, huella: 'h' })
  assert.deepEqual(separarHuella({ datos: [1, 2], huella: 'h' }), { datos: [1, 2], huella: 'h' })
  assert.deepEqual(separarHuella({ a: 1 }), { datos: { a: 1 }, huella: null })
})

test('sin huella guardada o sin permiso de usarla: pide con huella nula y guarda la nueva DESPUÉS', async () => {
  const alm = almacenFalso({ 'huella:fert': 'vieja' })
  const cli = clienteFalso([{ data: { estaciones: [1], huella: 'nueva' }, error: null }])
  const r = await pedirCondicional(cli, alm, 'fert', { usarHuella: false, original: async () => { throw new Error('no debe usarse') } })
  assert.equal(cli.llamadas[0].args.p_huella, null)           // usarHuella=false: nunca manda la guardada
  assert.equal(r.tipo, 'datos')
  assert.deepEqual(r.datos, { estaciones: [1] })
  assert.equal(alm.datos['huella:fert'], 'vieja')              // aún no se guardó la nueva
  await r.guardarHuella()
  assert.equal(alm.datos['huella:fert'], 'nueva')
})

test('con huella guardada y usarHuella: la manda; si coincide devuelve sin_cambios y NO toca la huella', async () => {
  const alm = almacenFalso({ 'huella:motores': 'h1' })
  const cli = clienteFalso([{ data: { sin_cambios: true, huella: 'h1' }, error: null }])
  const r = await pedirCondicional(cli, alm, 'motores', { usarHuella: true, original: async () => { throw new Error('no') } })
  assert.equal(cli.llamadas[0].args.p_huella, 'h1')
  assert.equal(cli.llamadas[0].args.p_cual, 'motores')
  assert.equal(r.tipo, 'sin_cambios')
})

test('liviano manda su módulo como arg y guarda por módulo', async () => {
  const alm = almacenFalso()
  const cli = clienteFalso([{ data: { saldos: [], huella: 'x' }, error: null }])
  const r = await pedirCondicional(cli, alm, 'liviano', { arg: 'inyeccion', usarHuella: true, original: async () => null })
  assert.equal(cli.llamadas[0].args.p_arg, 'inyeccion')
  await r.guardarHuella()
  assert.equal(alm.datos['huella:liviano:inyeccion'], 'x')
})

test('base sin la 239: cae a la función de siempre y no guarda huella', async () => {
  const alm = almacenFalso({ 'huella:fert': 'h' })
  const sinFuncion = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fn_estado_si_cambio' } }
  const cli = clienteFalso([sinFuncion, sinFuncion])   // 249: primero con mapa de secciones, luego como en la 239; ninguna existe
  const r = await pedirCondicional(cli, alm, 'fert', { usarHuella: true, original: async () => ({ data: { estaciones: [9] }, error: null }) })
  assert.equal(r.tipo, 'datos')
  assert.deepEqual(r.datos, { estaciones: [9] })
  await r.guardarHuella()
  assert.equal(alm.datos['huella:fert'], 'h')                  // intacta
  assert.equal(faltaFuncionCondicional({ code: '42883' }), true)
  assert.equal(faltaFuncionCondicional({ code: '500', message: 'otra cosa' }), false)
})

test('un error de red se devuelve como error (no se confunde con sin_cambios)', async () => {
  const cli = clienteFalso([{ data: null, error: { message: 'Failed to fetch' } }])
  const r = await pedirCondicional(cli, almacenFalso(), 'fert', { usarHuella: true, original: async () => null })
  assert.equal(r.tipo, 'error')
})

test('si el almacén no tiene espacio, la huella no se guarda y la próxima vez se baja completo', async () => {
  const alm = almacenFalso({}, true)
  const cli = clienteFalso([{ data: { a: 1, huella: 'h' }, error: null }])
  const r = await pedirCondicional(cli, alm, 'bodega', { usarHuella: true, original: async () => null })
  await r.guardarHuella()   // no lanza
  assert.equal(alm.datos['huella:bodega'], undefined)
})
