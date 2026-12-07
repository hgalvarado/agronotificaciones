// Pruebas de src/lib/labores/laboresPura.ts. Correr: node --test pruebas/unit/labores_cultura.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aplica, planDeLote, qpm, semaforo, sumarDiasIso, semanaIso, nombreDia, resumenLote, ordenPrioridad, demandaSemanal, numeroDe, fraseQpm } from '../../src/lib/labores/laboresPura.ts'

const L = (id, ddt, jornal_mz, extra = {}) => ({ id, nombre: id, ddt, jornal_mz, ciclos: [], variedades: [], zonas: [], ...extra })
const CAT = [L('TRAS', 0, 12), L('HERB1', 10, 1.5), L('QMANTA', 18, 6), L('PODA', 25, 8, { variedades: ['Sugar Kiss'] })]
const LOTE = { turno_ciclo_id: 't1', lote: '1002-090', variedad: 'Honeymoon', zona: 'Zona-3A', ciclo: 'Ciclo 1', area_mz: 10, fecha_siembra: '2026-12-01' }
const R = (id, labor_id, fecha, personas, area_mz) => ({ id, turno_ciclo_id: 't1', lote: '1002-090', labor_id, fecha, personas, area_mz })

test('aplica: listas vacías = todas; sin tildes ni mayúsculas', () => {
  assert.equal(aplica(CAT[0], LOTE), true)
  assert.equal(aplica(CAT[3], LOTE), false)
  assert.equal(aplica(CAT[3], { ...LOTE, variedad: 'SUGAR-KISS' }), true)
  assert.equal(aplica(L('X', 0, 1, { activo: false }), LOTE), false)
  assert.equal(aplica(L('Y', 0, 1, { zonas: ['zona 3a'] }), LOTE), true)
  assert.equal(aplica(L('Z', 0, 1, { ciclos: ['Ciclo 2'] }), LOTE), false)
})

test('fechas: siembra + DDT, día y semana', () => {
  assert.equal(sumarDiasIso('2026-12-28', 5), '2027-01-02')
  assert.equal(nombreDia('2026-12-28'), 'lunes')
  assert.equal(semanaIso('2026-12-28'), 53)
  assert.equal(semanaIso('2027-01-04'), 1)
})

test('jornales necesarios = jornal/mz × mz (0,8 × 10 = 8)', () => {
  const f = planDeLote(LOTE, [L('A', 3, 0.8)], [], '2026-12-01')[0]
  assert.equal(f.jornalesNecesarios, 8)
  assert.equal(f.fecha, '2026-12-04')
})

test('plan: solo labores que aplican, ordenadas por fecha', () => {
  const p = planDeLote(LOTE, CAT, [], '2026-12-01')
  assert.deepEqual(p.map((f) => f.labor.id), ['TRAS', 'HERB1', 'QMANTA'])
  assert.equal(p[0].estado, 'hoy')
  assert.equal(p[1].estado, 'proxima')
})

test('estados: atrasada, en curso, completa', () => {
  const regs = [R('1', 'TRAS', '2026-12-01', 60, 5), R('2', 'TRAS', '2026-12-02', 60, 5)]
  const p = planDeLote(LOTE, CAT, regs, '2026-12-15')
  const t = p.find((f) => f.labor.id === 'TRAS')
  assert.equal(t.estado, 'completa')
  assert.equal(t.hechas, 10)
  assert.equal(t.qpmReal, 12)
  assert.equal(t.semaforo, 'verde')
  assert.equal(p.find((f) => f.labor.id === 'HERB1').estado, 'atrasada')
  const parcial = planDeLote(LOTE, CAT, [R('3', 'HERB1', '2026-12-11', 8, 4)], '2026-12-12').find((f) => f.labor.id === 'HERB1')
  assert.equal(parcial.estado, 'en_curso')
  assert.equal(parcial.pendientes, 6)
  assert.equal(parcial.diasTrabajados.length, 1)
})

test('fuera de plan: labor registrada que no le toca al lote', () => {
  const p = planDeLote(LOTE, CAT, [R('9', 'PODA', '2026-12-26', 16, 2)], '2026-12-27')
  const f = p.find((x) => x.labor.id === 'PODA')
  assert.equal(f.fueraDePlan, true)
  assert.equal(f.hechas, 2)
  assert.equal(f.estado, 'completa')
  assert.equal(resumenLote(p).total, 3)
})

test('qpm y semáforo: menor es mejor', () => {
  assert.equal(qpm(60, 5), 12)
  assert.equal(qpm(5, 0), null)
  assert.equal(semaforo(12, 12), 'verde')
  assert.equal(semaforo(13.2, 12), 'verde')
  assert.equal(semaforo(14, 12), 'ambar')
  assert.equal(semaforo(16, 12), 'rojo')
  assert.equal(semaforo(null, 12), null)
  assert.equal(fraseQpm(16, 12), 'Mucha más gente de la prevista')
})

test('prioridad y demanda semanal', () => {
  const p = ordenPrioridad(planDeLote(LOTE, CAT, [R('1', 'TRAS', '2026-12-01', 120, 10)], '2026-12-20'))
  assert.equal(p[0].estado, 'atrasada')
  assert.equal(p[p.length - 1].estado, 'completa')
  const d = demandaSemanal([LOTE], [L('A', 3, 0.8)], [], '2026-12-01')
  assert.deepEqual(d, [{ semana: 49, jornales: 8 }])
})

test('numeroDe acepta coma', () => {
  assert.equal(numeroDe('1,5'), 1.5)
  assert.equal(numeroDe(''), null)
  assert.equal(numeroDe('-2'), null)
  assert.equal(numeroDe('abc'), null)
})

import { resumenGlobal, lunesDe } from '../../src/lib/labores/laboresPura.ts'
test('resumen: cumplimiento, atrasadas, QPM, zonas y semanas', () => {
  const l2 = { ...LOTE, turno_ciclo_id: 't2', lote: '1003-320', zona: 'Zona-2B', area_mz: 5 }
  const regs = [R('1', 'TRAS', '2026-12-01', 60, 5), { ...R('2', 'TRAS', '2026-12-02', 60, 5), }]
  const r = resumenGlobal([LOTE, l2], [L('A', 3, 0.8), L('TRAS', 0, 12)], regs, '2026-12-10')
  assert.equal(r.lotes, 2)
  // L1: TRAS completa (10 de 10), A atrasada (0 de 10). L2: TRAS y A atrasadas (0 de 5 cada una)
  assert.equal(r.atrasadas, 3)
  assert.equal(r.cumplimiento, Math.round((10 / (10 + 10 + 5 + 5)) * 1000) / 10)
  assert.equal(r.qpmReal, 12)
  assert.equal(r.qpmPlan, 12)
  assert.equal(r.semaforoQpm, 'verde')
  assert.equal(r.porZona[0].zona, 'Zona-2B')
  assert.ok(r.semanas.every((s) => s.desde === lunesDe(s.desde)))
  assert.equal(lunesDe('2026-12-06'), '2026-11-30')
  assert.equal(r.semanas.reduce((s, x) => s + x.usados, 0), 120)
})

import { textoDdt } from '../../src/lib/labores/laboresPura.ts'
test('semanas pasadas muestran lo que pedía el plan; DDT en palabras', () => {
  const r = resumenGlobal([LOTE], [L('A', 3, 0.8)], [R('1', 'A', '2026-12-04', 8, 10)], '2026-12-20')
  const s = r.semanas.find((x) => x.desde === '2026-11-30')
  assert.equal(s.necesarios, 8)
  assert.equal(s.usados, 8)
  assert.equal(textoDdt(-7), '7 días antes de la siembra')
  assert.equal(textoDdt(0), 'el día de la siembra')
  assert.equal(textoDdt(10), 'día 10 desde la siembra')
})
