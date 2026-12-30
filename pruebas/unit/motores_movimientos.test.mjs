// 198 · Contrato SQL↔TS del motor de cada recepción/devolución + armado y filtro de eventos (lib/motores/movimientos.ts).
// El fixture lo escribe la base: pruebas/sql/198_motor_por_documento.sql → fixtures/motores_motor_por_documento.json
// Correr: node --test pruebas/unit/motores_movimientos.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const M = await import(pathToFileURL(resolve('src/lib/motores/movimientos.ts')).href)
const f = JSON.parse(readFileSync(resolve('pruebas/unit/fixtures/motores_motor_por_documento.json'), 'utf8'))

const reg = (id, equipo, fecha, gastado) => ({
  id, equipo_id: equipo, estacion_id: f.estacion_id, tanque_id: f.tanque_id, fecha, fecha_hora: `${fecha}T18:00:00Z`, horas: 5, rpm: 1800,
  gastado_gal: gastado, visor_ini: 100, visor_fin: 100 - gastado, horo_ini: 1, horo_fin: 6, anulado_at: null,
})
const estado = {
  registros: [reg('r1', f.a80, '2026-08-17', 20), reg('r2', f.a84, '2026-11-01', 15), reg('r3', f.a06, '2026-12-01', 10)],
  recepciones: f.recepciones,
  devoluciones: f.devoluciones,
  asignaciones: [
    { id: 'm1', equipo_id: f.a80, tipo: 'INSTALADO', estacion_origen: null, estacion_destino: f.estacion_id, tanque_id: f.tanque_id, fecha_hora: '2026-08-17T19:48:00Z', motivo: 'Recepción', anulado_at: null },
    { id: 'm2', equipo_id: f.a06, tipo: 'CAMBIO_TANQUE', estacion_origen: f.estacion_id, estacion_destino: f.estacion_id, tanque_id: f.tanque_id, fecha_hora: '2026-11-28T17:35:00Z', motivo: 'Cambio', anulado_at: null },
  ],
}

test('la base ligó el caso Espino: agosto-septiembre a A80, 30/10 a A84, hueco = solo tanque', () => {
  const g = (gal) => f.recepciones.find((r) => Number(r.galones) === gal).motor_equipo_id
  assert.equal(g(100), f.a80)
  assert.equal(g(50), f.a80)
  assert.equal(f.devoluciones[0].motor_equipo_id, f.a80)
  assert.equal(g(300), f.a84)
  assert.equal(g(10), null)
  assert.equal(g(5), null)
  assert.equal(g(20), f.a06)
})

test('historial por motor: A80 solo lo suyo (sus registros, sus recepciones y devolución) y nada de A84', () => {
  const ev = M.eventosEstacion(estado, f.estacion_id)
  const a80 = M.filtrarEventos(ev, { motores: [f.a80] })
  assert.deepEqual(a80.filter((e) => e.tipo === 'recepcion').map((e) => Number(e.galones)).sort((a, b) => a - b), [50, 100])
  assert.equal(a80.filter((e) => e.tipo === 'devolucion').length, 1)
  assert.deepEqual(a80.filter((e) => e.tipo === 'registro').map((e) => e.ref.id), ['r1'])
  const a84 = M.filtrarEventos(ev, { motores: [f.a84] })
  assert.ok(a84.every((e) => e.dia >= '2026-10-30' || e.tipo === 'movimiento'), 'nada de agosto-septiembre en A84')
  assert.deepEqual(a84.filter((e) => e.tipo === 'recepcion').map((e) => Number(e.galones)), [300])
  // el cambio de tanque toca a dos motores: se ve con cualquiera
  assert.ok(a84.some((e) => e.clave === 'mm2'))
})

test('historial del tanque: completo (todo), y filtros por tipo y motor', () => {
  const ev = M.eventosEstacion(estado, f.estacion_id)
  const tanque = M.filtrarEventos(ev, { tanque: f.tanque_id })
  assert.equal(tanque.length, estado.registros.length + f.recepciones.length + f.devoluciones.length + estado.asignaciones.length)
  assert.equal(M.filtrarEventos(tanque, { tipos: ['recepcion'] }).length, f.recepciones.length)
  assert.ok(tanque.every((e, i) => i === 0 || tanque[i - 1].dia >= e.dia), 'más reciente primero')
})

test('avisos: descartado localmente con el mismo valor no se ve; con otro valor sí', () => {
  const avisos = [{ clave: 'aj|x|t', tanque_id: 't', estacion_id: 'e', tanque: 'Tololar', cantidad: 58, fecha_hora: '2026-12-05T16:14:00Z' }]
  assert.equal(M.avisosAjusteVisibles(avisos, { estacionId: 'e' }, new Map([['aj|x|t', 58]])).length, 0)
  assert.equal(M.avisosAjusteVisibles(avisos, { estacionId: 'e' }, new Map([['aj|x|t', 50]])).length, 1)
  assert.equal(M.textoAvisoAjuste(avisos[0]), 'Ajuste de +58 gal · 05/12 · Tololar · se igualó al visor')
})

test('mantenimientos: aparecen en el historial de la estación y se filtran por motor', () => {
  const m = (id, equipo, est, fh, extra = {}) => ({ id, equipo_id: equipo, estacion_id: est, fecha_hora: fh, horometro: 100, tipo: 'PREVENTIVO', nota: 'Cambio de aceite', horas_antes: 250, registrado_por: null, anulado_at: null, motivo_anulacion: null, ...extra })
  const estado = { registros: [], recepciones: [], devoluciones: [], asignaciones: [], mantenimientos: [], motores: [{ equipo_id: 'A84', estacion_id: 'E1' }],
    mantenimientos_hist: [m('1', 'A84', 'E1', '2026-12-07T14:10:00Z'), m('2', 'A84', 'E1', '2026-11-01T14:10:00Z', { anulado_at: '2026-11-02T00:00:00Z' }), m('3', 'A99', 'E2', '2026-12-01T14:10:00Z'), m('4', 'A84', null, '2026-10-01T14:10:00Z')] }
  const ev = M.eventosEstacion(estado, 'E1').filter((e) => e.tipo === 'mantenimiento')
  assert.deepEqual(ev.map((e) => e.ref.id), ['1', '2', '4'])
  assert.equal(ev[0].dia, '2026-12-07')
  assert.equal(ev[1].anulado, true)
  assert.equal(M.filtrarEventos(M.eventosEstacion(estado, 'E1'), { motores: ['A84'] }).length, 3)
  assert.equal(M.filtrarEventos(M.eventosEstacion(estado, 'E1'), { motores: ['otro'] }).length, 0)
  // sin la 204 solo llega el último: se muestra ese
  const viejo = { ...estado, mantenimientos_hist: undefined, mantenimientos: [{ id: '9', equipo_id: 'A84', estacion_id: 'E1', fecha_hora: '2026-12-07T14:10:00Z', horometro: 5, tipo: 'CORRECTIVO', nota: null, horas_antes: null }] }
  assert.equal(M.eventosEstacion(viejo, 'E1').filter((e) => e.tipo === 'mantenimiento').length, 1)
})

test('el mantenimiento de un motor fuera de toda estación (taller) se ve en el historial', () => {
  const m = { id: 'x1', equipo_id: 'fuera', estacion_id: null, fecha_hora: '2026-12-30T14:00:00Z', tipo: 'PREVENTIVO' }
  const estado = { registros: [], recepciones: [], devoluciones: [], asignaciones: [], mantenimientos_hist: [m], motores: [{ equipo_id: 'fuera', estacion_id: null }] }
  assert.equal(M.eventosEstacion(estado, 'e1').length, 1)
  assert.equal(M.eventosEstacion({ ...estado, motores: [{ equipo_id: 'fuera', estacion_id: 'e2' }] }, 'e1').length, 0)
})
