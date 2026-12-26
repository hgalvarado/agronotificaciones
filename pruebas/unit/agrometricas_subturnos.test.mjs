import { test } from 'node:test'
import assert from 'node:assert/strict'
import { conSubturno, esDeTurno, nombreSub, turnosElegidos, unaPorTurnoYDia } from '../../src/lib/agrometricas/subturnos.ts'

const regs = conSubturno([
  { turno: 'T1003-T11', sub: 'ST3', lote: '1003-030' },
  { turno: 'T1003-T11', sub: 'ST4', lote: '1003-040' },
  { turno: 'T1003-T11', sub: null, lote: null },
  { turno: 'T1003-T12' },
])

test('nombra cada subturno y conserva el principal', () => {
  assert.deepEqual(regs.map((r) => r.turno), ['T1003-T11-ST3', 'T1003-T11-ST4', 'T1003-T11', 'T1003-T12'])
  assert.ok(regs.every((r) => r.turno_base))
  assert.deepEqual(conSubturno(regs), regs)   // aplicarlo dos veces no repite el nombre
  assert.equal(nombreSub('T1', null), 'T1')
})

test('lote quitado del turno: se ve con su código', () => {
  assert.equal(conSubturno([{ turno: 'T1', sub: null, lote: '1003-030' }])[0].turno, 'T1-1003-030')
})

test('las horas del turno cuentan una vez por día', () => {
  const dia = regs.map((r) => ({ ...r, fecha: '2026-12-26' }))
  assert.equal(unaPorTurnoYDia(dia).length, 2)   // T1003-T11 (tres filas) y T1003-T12
})

test('elegir el turno principal incluye sus subturnos', () => {
  assert.equal(regs.filter((r) => esDeTurno(['T1003-T11'], r)).length, 3)
  assert.equal(regs.filter((r) => esDeTurno(['T1003-T11-ST4'], r)).length, 1)
  assert.equal(regs.filter((r) => esDeTurno([], r)).length, 4)
  assert.deepEqual(turnosElegidos(['T1003-T11', 'T9'], regs), ['T1003-T11-ST3', 'T1003-T11-ST4', 'T1003-T11', 'T9'])
})
