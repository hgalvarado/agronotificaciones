// 194 · un botón = una acción: los clics extra mientras está en vuelo no hacen nada ni pisan el mensaje (3.ª QA, F8 y F10).
// Correr: node --test pruebas/unit/accion_unica.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const { crearAccionUnica } = await import(pathToFileURL(resolve('src/lib/ui/accionUnica.ts')).href)

test('triple clic: una sola llamada; solo la primera respuesta fija el mensaje (F8 «Alinear»)', async () => {
  const llamadas = []
  let mensaje = null
  const a = crearAccionUnica()
  const alinear = () => a.ejecutar(async () => {
    llamadas.push(1)
    await new Promise((r) => setTimeout(r, 20))
    return llamadas.length === 1 ? -29 : 0   // la base: la 1.ª alinea, las demás ya cuadraban
  }).then((aj) => { if (aj !== undefined) mensaje = aj === 0 ? 'Ya cuadraba' : 'Listo' })
  await Promise.all([alinear(), alinear(), alinear()])
  assert.equal(llamadas.length, 1)
  assert.equal(mensaje, 'Listo')
})

test('doble clic en «Anular»: una sola operación (F10)', async () => {
  const ops = []
  const a = crearAccionUnica()
  const anular = () => a.ejecutar(async () => { ops.push(crypto.randomUUID()); await new Promise((r) => setTimeout(r, 5)) })
  await Promise.all([anular(), anular()])
  assert.equal(ops.length, 1)
})

test('al terminar (aun con error) se puede volver a usar; avisa ocupado/libre', async () => {
  const estados = []
  const a = crearAccionUnica((o) => estados.push(o))
  await assert.rejects(a.ejecutar(async () => { throw new Error('sin señal') }))
  assert.equal(a.enVuelo(), false)
  assert.equal(await a.ejecutar(async () => 7), 7)
  assert.deepEqual(estados, [true, false, true, false])
})
