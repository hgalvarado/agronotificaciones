import { test } from 'node:test'
import assert from 'node:assert/strict'
import { armarItems, estadoDe, porZona, textoAviso, lunesDe, sumar } from '../../src/lib/agrometricas/agendaPura.ts'

const turno = (id, turno, zona, siembra, ddts, responsable = 'Ana') => ({ id, turno, zona, siembra, ddts, responsable, ciclo: 'Ciclo 1', variedad: 'V', lotes: [] })
const HOY = '2026-12-23'

test('la fecha que toca es siembra + DDT, ordenada', () => {
  const xs = armarItems([turno('b', 'T1002-T10', 'Zona-2A', '2026-11-29', [24, 29]), turno('a', 'T1002-T9', 'Zona-2A', '2026-11-29', [24])])
  assert.deepEqual(xs.map((i) => [i.t.turno, i.fecha]), [['T1002-T9', '2026-12-23'], ['T1002-T10', '2026-12-23'], ['T1002-T10', '2026-12-28']])
})

test('estados: antes de la bitácora no es atrasado', () => {
  const i = armarItems([turno('a', 'T1', 'Z', '2026-12-01', [10])])[0]
  assert.equal(estadoDe(i, false, HOY, '2026-12-01'), 'atrasado')
  assert.equal(estadoDe(i, false, HOY, '2026-12-23'), 'antes')
  assert.equal(estadoDe(i, true, HOY, '2026-12-23'), 'hecho')
  assert.equal(estadoDe({ ...i, fecha: HOY }, false, HOY, HOY), 'hoy')
  assert.equal(estadoDe({ ...i, fecha: sumar(HOY, 2) }, false, HOY, HOY), 'pronto')
  assert.equal(estadoDe({ ...i, fecha: sumar(HOY, 3) }, false, HOY, HOY), 'despues')
})

test('agrupa por zona con su responsable', () => {
  const g = porZona(armarItems([turno('a', 'T1', 'Zona-2B', HOY, [0], null), turno('b', 'T2', 'Zona-1', HOY, [0], 'Beto')]))
  assert.deepEqual(g.map((z) => [z.zona, z.responsable, z.items.length]), [['Zona-1', 'Beto', 1], ['Zona-2B', 'Sin responsable', 1]])
})

test('aviso: corto, con cantidades y sin lista de turnos', () => {
  const xs = armarItems([turno('a', 'T1', 'Zona-1', HOY, [0, 1]), turno('b', 'T2', 'Zona-2A', '2026-12-20', [3, 1])])
  assert.deepEqual(textoAviso(xs, () => false, HOY, '2026-12-20'), { titulo: 'Hoy 2 análisis · 1 atrasados', cuerpo: 'Zona-1: 1  ·  Zona-2A: 1\nMañana 1  ·  Pasado mañana 0' })
  assert.equal(textoAviso(xs, () => true, HOY, '2026-12-20'), null)
})

test('la semana empieza el lunes', () => {
  assert.equal(lunesDe('2026-12-23'), '2026-12-21')
  assert.equal(lunesDe('2026-12-27'), '2026-12-21')
})
