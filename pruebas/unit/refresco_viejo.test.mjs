import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const d = mkdtempSync(join(tmpdir(), 'refresco-'))
copyFileSync('src/lib/campo/refrescoViejo.ts', join(d, 'refrescoViejo.ts'))
const { diaDeOperacion, hastaDondeRefrescar } = await import(pathToFileURL(join(d, 'refrescoViejo.ts')).href)

test('día de la operación: fecha, fecha_hora (UTC-6) o nada', () => {
  assert.equal(diaDeOperacion({ fecha: '2026-11-13' }), '2026-11-13')
  assert.equal(diaDeOperacion({ fecha: '2026-11-13T00:00:00' }), '2026-11-13')
  assert.equal(diaDeOperacion({ fecha_hora: '2026-11-14T03:00:00Z' }), '2026-11-13') // 21:00 del 13 en Honduras
  assert.equal(diaDeOperacion({ otra: 1 }), null)
  assert.equal(diaDeOperacion(undefined), null)
})

test('registrar un día anterior a la ventana pide volver a traerlo', () => {
  assert.equal(hastaDondeRefrescar({ ventana: '2026-11-27', cubierto: null, fechas: ['2026-11-13'], sinFecha: false }), '2026-11-13')
})

test('registrar dentro de la ventana no pide nada (el resumen ya lo trae)', () => {
  assert.equal(hastaDondeRefrescar({ ventana: '2026-11-27', cubierto: '2026-10-28', fechas: ['2026-11-30'], sinFecha: false }), null)
})

test('un día viejo con más tramos bajados restituye hasta donde se tenía', () => {
  assert.equal(hastaDondeRefrescar({ ventana: '2026-11-27', cubierto: '2026-10-28', fechas: ['2026-11-13'], sinFecha: false }), '2026-10-28')
  assert.equal(hastaDondeRefrescar({ ventana: '2026-11-27', cubierto: '2026-11-20', fechas: ['2026-11-13'], sinFecha: false }), '2026-11-13')
})

test('anular o corregir sin fecha solo refresca si había algo viejo bajado', () => {
  assert.equal(hastaDondeRefrescar({ ventana: '2026-11-27', cubierto: null, fechas: [], sinFecha: true }), null)
  assert.equal(hastaDondeRefrescar({ ventana: '2026-11-27', cubierto: '2026-11-27', fechas: [], sinFecha: true }), null)
  assert.equal(hastaDondeRefrescar({ ventana: '2026-11-27', cubierto: '2026-10-28', fechas: [], sinFecha: true }), '2026-10-28')
})
