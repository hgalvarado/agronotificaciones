// Pruebas de la ficha de turno con ciclo (proyecto Campo: ciclos y UX).
// Correr: node --test pruebas/unit/ficha_turno.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const f = await import(pathToFileURL(resolve('src/lib/fertirriego/fichaTurno.ts')).href)
const T = (turno, ciclo, fecha_siembra) => ({ id: `${turno}|${ciclo}`, turno, ciclo, fecha_siembra })
const HOY = '2026-12-13'
const lista = [T('T1002-T36', 'Ciclo 2', '2027-01-21'), T('T1002-T36', 'Ciclo 1', '2026-10-29'), T('T1001-T01', 'Ciclo 1', '2026-11-12')]

test('el ciclo se normaliza y tiene color propio', () => {
  assert.equal(f.textoCiclo('Ciclo-2'), 'Ciclo 2')
  assert.equal(f.textoCiclo('2'), 'Ciclo 2')
  assert.equal(f.textoCiclo(null), 'Sin ciclo')
  assert.equal(f.tonoDeCiclo('Ciclo 1'), 'azul')
  assert.equal(f.tonoDeCiclo('Ciclo 2'), 'violeta')
  assert.equal(f.tonoDeCiclo('Otro'), 'gris')
})

test('el ciclo en curso es el de la siembra más reciente que ya pasó', () => {
  assert.equal(f.cicloEnCurso(lista, HOY), 'Ciclo 1')
  assert.equal(f.cicloEnCurso(lista, '2027-02-01'), 'Ciclo 2')   // ya sembró el Ciclo 2
  assert.equal(f.cicloEnCurso([T('A', 'Ciclo 2', '2027-01-21')], HOY), 'Ciclo 2')   // todo futuro: el más próximo
  assert.equal(f.cicloEnCurso([T('A', null, null)], HOY), null)
})

test('ordenar: ciclo en curso primero; los pares del mismo código quedan juntos', () => {
  const o = f.ordenarTurnos(lista, HOY).map((t) => `${t.turno}|${t.ciclo}`)
  assert.deepEqual(o, ['T1001-T01|Ciclo 1', 'T1002-T36|Ciclo 1', 'T1002-T36|Ciclo 2'])
  const o2 = f.ordenarTurnos(lista, '2027-02-01').map((t) => `${t.turno}|${t.ciclo}`)
  assert.deepEqual(o2, ['T1002-T36|Ciclo 2', 'T1001-T01|Ciclo 1', 'T1002-T36|Ciclo 1'])
})

test('aviso: turno de otro ciclo o con siembra lejana pregunta; el del ciclo en curso no', () => {
  assert.equal(f.avisoDeTurno(lista[1], lista, HOY), null)
  assert.equal(f.avisoDeTurno(lista[0], lista, HOY), 'Este turno es del Ciclo 2 (siembra 21/01). ¿Es el que aplicaste?')
  // un solo ciclo: no hay con qué confundirse, salvo siembra lejana
  const solo = [T('A', 'Ciclo 1', '2026-12-10'), T('B', 'Ciclo 1', '2026-12-30')]
  assert.equal(f.avisoDeTurno(solo[0], solo, HOY), null)
  assert.match(f.avisoDeTurno(solo[1], solo, HOY), /siembra 30\/12/)
  assert.equal(f.avisoDeTurno(T('C', 'Ciclo 1', '2026-12-18'), [T('C', 'Ciclo 1', '2026-12-18')], HOY), null)   // 5 días: no es lejana
})

test('día y mes de la siembra', () => {
  assert.equal(f.diaMes('2027-01-21'), '21/01')
  assert.equal(f.diaMes(null), '')
})
