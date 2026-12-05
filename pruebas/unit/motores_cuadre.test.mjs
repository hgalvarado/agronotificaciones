// Pruebas del cuadre del tanque en el teléfono (diseño 2026-12-04): la suma antes de guardar y quién queda exento.
// Correr: node --test pruebas/unit/motores_cuadre.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const cargar = (p) => import(pathToFileURL(resolve(p)).href)
const { esperadoTanque, resumenRecepcion, resumenDevolucion, exentoDeAlertasCuadre, ultimoRegistroTanque, recepcionesRecientes } = await cargar('src/lib/motores/cuadre.ts')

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
  assert.match(r.avisos[0].texto, /ya estaban dentro del visor/)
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

// ---- 2026-12-04 (falla 3 del QA): decir la verdad cuando el tanque ya venía descuadrado
test('caso QA: tanque 210, visor 213, recepción de fecha anterior → Quedarán 213 (no 210) y avisa el descuadre previo', () => {
  const r = resumenRecepcion({ ...base, saldoAntes: 210, galones: 40, fecha: '2026-08-17', esperadoAntes: 213 })
  assert.equal(r.suma, false)
  assert.equal(r.despues, 213)
  // 193: una sola cifra titular (cuánto cambia el tanque) y la frase clara; sin «Se suma: No» ni otra cifra de descuadre
  // 194: la cuenta suma a la vista: 210 + (ya en el visor) + 3 (igualar) = 213
  assert.deepEqual(r.lineas.map((l) => l.texto), ['Tenías', 'Recibes', 'Igualar al visor', 'Quedarán'])
  assert.match(r.lineas[1].valor, /ya en el visor/)
  assert.equal(r.lineas[2].valor, '+ 3 gal')
  assert.equal(r.lineas[3].valor, '213 gal')
  assert.equal(r.titulo, 'El tanque pasa de 210 a 213 gal (+3)')
  assert.ok(!r.avisos.some((x) => x.codigo === 'DESCUADRE_PREVIO'))
  assert.ok(!r.lineas.some((l) => /\.00/.test(l.valor)))
})

test('fecha normal con tanque descuadrado: suma y avisa que se avisará al supervisor (no promete igualar)', () => {
  const r = resumenRecepcion({ ...base, saldoAntes: 210, galones: 40, fecha: '2026-12-04', esperadoAntes: 213 })
  assert.equal(r.suma, true)
  assert.equal(r.despues, 250)
  // 194: un solo signo («sobran» = el visor marca MÁS que el sistema) y siempre los dos números
  assert.equal(r.avisos.find((x) => x.codigo === 'DESCUADRE_PREVIO').texto, 'El sistema dice 250 gal y el visor 253: sobran 3 gal. Se avisará a tu supervisor.')
})

test('tanque que cuadra con el visor: sin aviso de descuadre previo; sin visor (null) tampoco', () => {
  assert.ok(!resumenRecepcion({ ...base, saldoAntes: 213, esperadoAntes: 213 }).avisos.some((x) => x.codigo === 'DESCUADRE_PREVIO'))
  assert.ok(!resumenRecepcion({ ...base, esperadoAntes: null }).avisos.some((x) => x.codigo === 'DESCUADRE_PREVIO'))
})

test('esperadoTanque: visor final + recepciones posteriores − devoluciones; mismo día solo si llegó después del registro', () => {
  const estado = {
    registros: [
      { tanque_id: 'T', fecha: '2026-12-02', fecha_hora: '2026-12-02T18:00:00Z', visor_fin: 100, anulado_at: null, observaciones: null, recibido_en: '2026-12-02T19:00:00Z' },
      { tanque_id: 'T', fecha: '2026-12-03', fecha_hora: '2026-12-03T18:00:00Z', visor_fin: 80, anulado_at: null, observaciones: null, recibido_en: '2026-12-03T19:00:00Z' },
      { tanque_id: 'T', fecha: '2026-12-04', fecha_hora: '2026-12-04T18:00:00Z', visor_fin: 999, anulado_at: null, observaciones: ['REGISTRO_HISTORICO'], recibido_en: null },
      { tanque_id: 'T', fecha: '2026-12-05', fecha_hora: '2026-12-05T18:00:00Z', visor_fin: 999, anulado_at: '2026-12-05T20:00:00Z', observaciones: null, recibido_en: null },
    ],
    recepciones: [
      { tanque_id: 'T', fecha_hora: '2026-12-03T10:00:00Z', galones: 50, anulado_at: null, recibido_en: '2026-12-03T12:00:00Z' }, // mismo día, ANTES del registro: ya está en el visor
      { tanque_id: 'T', fecha_hora: '2026-12-03T22:00:00Z', galones: 20, anulado_at: null, recibido_en: '2026-12-03T22:30:00Z' }, // mismo día, DESPUÉS: suma
      { tanque_id: 'T', fecha_hora: '2026-12-04T15:00:00Z', galones: 10, anulado_at: null, recibido_en: '2026-12-04T15:10:00Z' }, // día posterior: suma
      { tanque_id: 'T', fecha_hora: '2026-12-04T16:00:00Z', galones: 500, anulado_at: '2026-12-04T17:00:00Z', recibido_en: '2026-12-04T16:10:00Z' }, // anulada
      { tanque_id: 'OTRO', fecha_hora: '2026-12-04T15:00:00Z', galones: 7, anulado_at: null, recibido_en: null },
    ],
    devoluciones: [{ tanque_id: 'T', fecha_hora: '2026-12-04T09:00:00Z', galones: 5, anulado_at: null }],
  }
  assert.equal(esperadoTanque(estado, 'T'), 80 + 20 + 10 - 5)
  assert.equal(esperadoTanque(estado, 'SIN_REGISTRO'), null)
})
