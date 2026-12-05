// Pruebas del cuadre del tanque en el teléfono (diseño 2026-12-04): la suma antes de guardar y quién queda exento.
// Correr: node --test pruebas/unit/motores_cuadre.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const cargar = (p) => import(pathToFileURL(resolve(p)).href)
const { resumenRecepcion, resumenDevolucion, exentoDeAlertasCuadre, ultimoRegistroTanque, recepcionesRecientes } = await cargar('src/lib/motores/cuadre.ts')

const base = { saldoAntes: 43, galones: 100, fecha: '2026-12-04', ultimoRegistroFecha: '2026-09-09', capacidad: 300, recientes: [50, 100] }

test('recibir 100 con 43 → quedan 143, sin avisos', () => {
  const r = resumenRecepcion(base)
  assert.equal(r.antes, 43)
  assert.equal(r.despues, 143)
  assert.deepEqual(r.avisos, [])
})

test('fecha anterior al último registro → aviso FECHA_ANTERIOR_AL_VISOR (caso Espino Mendez)', () => {
  const r = resumenRecepcion({ ...base, fecha: '2026-08-17' })
  assert.deepEqual(r.avisos.map((x) => x.codigo), ['FECHA_ANTERIOR_AL_VISOR'])
  assert.match(r.avisos[0].texto, /seguir en 43/)
  assert.ok(r.avisos[0].texto.includes('09/09/2026'))
  assert.equal(r.despues, 43)   // no se contradice con el aviso: la base realinea y el saldo no sube
})

test('el mismo día del último registro SÍ suma (sql/186); un día anterior avisa', () => {
  assert.equal(resumenRecepcion({ ...base, fecha: '2026-09-09' }).despues, 143)
  assert.equal(resumenRecepcion({ ...base, fecha: '2026-09-08' }).avisos[0].codigo, 'FECHA_ANTERIOR_AL_VISOR')
})

test('supera la capacidad del tanque', () => {
  const r = resumenRecepcion({ ...base, saldoAntes: 250, galones: 100, capacidad: 300 })
  assert.deepEqual(r.avisos.map((x) => x.codigo), ['SUPERA_CAPACIDAD'])
})

test('galones atípicos: más del doble de la mayor recepción reciente', () => {
  assert.deepEqual(resumenRecepcion({ ...base, saldoAntes: 100, galones: 250, recientes: [100] }).avisos.map((x) => x.codigo), ['SUPERA_CAPACIDAD', 'GALONES_ATIPICOS'])
  assert.deepEqual(resumenRecepcion({ ...base, galones: 200, recientes: [100] }).avisos, [])
})

test('sin registros ni recientes no avisa por fecha ni por atípicos', () => {
  assert.deepEqual(resumenRecepcion({ ...base, ultimoRegistroFecha: null, recientes: [] }).avisos, [])
})

test('devolución: 143 − 100 = 43; si queda negativo avisa', () => {
  assert.equal(resumenDevolucion({ saldoAntes: 143, galones: 100 }).despues, 43)
  assert.equal(resumenDevolucion({ saldoAntes: 40, galones: 50 }).avisos[0].codigo, 'SALDO_NEGATIVO')
})

test('exentos: administrador o rol con motor_sin_alerta_cuadre; los demás no', () => {
  assert.equal(exentoDeAlertasCuadre({ permisos: { es_admin: true } }), true)
  assert.equal(exentoDeAlertasCuadre({ permisos: { motor_sin_alerta_cuadre: true } }), true)
  assert.equal(exentoDeAlertasCuadre({ permisos: { registrar: true } }), false)
  assert.equal(exentoDeAlertasCuadre(null), false)
})

test('último registro y recientes del tanque ignoran lo anulado', () => {
  const e = {
    registros: [
      { tanque_id: 'T', fecha: '2026-09-09' },
      { tanque_id: 'T', fecha: '2026-10-01', anulado_at: 'x' },
      { tanque_id: 'U', fecha: '2026-11-01' },
    ],
    recepciones: [
      { tanque_id: 'T', galones: 50 },
      { tanque_id: 'T', galones: 80, anulado_at: 'x' },
      { tanque_id: 'U', galones: 10 },
    ],
  }
  assert.equal(ultimoRegistroTanque(e, 'T'), '2026-09-09')
  assert.deepEqual(recepcionesRecientes(e, 'T'), [50])
})
