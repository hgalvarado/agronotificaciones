// Fecha del conteo (Honduras). Correr: node --test pruebas/unit/conteo_fecha.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const C = await import(pathToFileURL(resolve('src/lib/fertirriego/conteoFecha.ts')).href)

test('sin fecha = hoy', () => {
  assert.deepEqual(C.fechaConteo(null, '2026-12-04'), { iso: '2026-12-04', texto: '04/12/2026', esHoy: true })
})
test('conteo viejo: día de Honduras (UTC-6), no el UTC', () => {
  const r = C.fechaConteo('2026-11-30T02:30:00Z', '2026-12-04')   // 29-nov 20:30 en Honduras
  assert.equal(r.texto, '29/11/2026')
  assert.equal(r.esHoy, false)
})
test('mismo día de Honduras = hoy', () => {
  assert.equal(C.fechaConteo('2026-12-04T05:59:00Z', '2026-12-03').esHoy, true)
})
