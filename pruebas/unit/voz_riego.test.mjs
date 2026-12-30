import test from 'node:test'
import assert from 'node:assert/strict'
import { entenderRiego, mismoMotivo } from '../../src/lib/riego/voz.ts'

const T = ['T1001-T13', 'T1001-T14']
const caso = (frase, esperado) => test(frase, () => assert.deepEqual(entenderRiego(frase, T), esperado))

caso('Regué el trece y el catorce, hora y media, para refrescar.', { turnos: T, horas: 1.5, motivo: 'Refrescamiento', dia: 0 })
caso('Turno 13 dos horas para bajar la temperatura', { turnos: ['T1001-T13'], horas: 2, motivo: 'Bajar temperatura', dia: 0 })
caso('Ayer regamos el T14 media hora', { turnos: ['T1001-T14'], horas: 0.5, motivo: null, dia: 1 })
caso('el catorce una hora y media', { turnos: ['T1001-T14'], horas: 1.5, motivo: null, dia: 0 })
caso('turno 13, 2.5 horas, antes de sembrar', { turnos: ['T1001-T13'], horas: 2.5, motivo: 'Humedecer antes de sembrar', dia: 0 })
caso('el trece 45 minutos', { turnos: ['T1001-T13'], horas: 0.75, motivo: null, dia: 0 })
caso('regué dos horas', { turnos: [], horas: 2, motivo: null, dia: 0 })
caso('el trece', { turnos: ['T1001-T13'], horas: null, motivo: null, dia: 0 })

test('una fecha dicha no se toma como turno', () => assert.deepEqual(entenderRiego('el dieciséis dos horas el veintisiete de diciembre', ['T1001-T16', 'T1001-T27']), { turnos: ['T1001-T16'], horas: 2, motivo: null, dia: 0, fecha: { dia: 27, mes: 12 } }))

test('un motivo agregado se reconoce al decirlo', () => assert.equal(entenderRiego('el trece una hora lavado de sales', ['T1001-T13'], ['Lavado de sales']).motivo, 'Lavado de sales'))
test('no se duplica un motivo escrito distinto', () => assert.equal(mismoMotivo('  refrescámiento', ['Refrescamiento']), 'Refrescamiento'))

caso('el trece 20 minutos', { turnos: ['T1001-T13'], horas: 0.33, motivo: null, dia: 0 })
caso('el trece veinte minutos', { turnos: ['T1001-T13'], horas: 0.33, motivo: null, dia: 0 })
caso('el catorce una hora y veinte minutos', { turnos: ['T1001-T14'], horas: 1.33, motivo: null, dia: 0 })
caso('el catorce hora y 15 minutos', { turnos: ['T1001-T14'], horas: 1.25, motivo: null, dia: 0 })
caso('el trece 2 horas 40 minutos', { turnos: ['T1001-T13'], horas: 2.67, motivo: null, dia: 0 })
caso('el trece un cuarto de hora', { turnos: ['T1001-T13'], horas: 0.25, motivo: null, dia: 0 })
caso('el trece hora y cuarto', { turnos: ['T1001-T13'], horas: 1.25, motivo: null, dia: 0 })
caso('el trece noventa minutos', { turnos: ['T1001-T13'], horas: 1.5, motivo: null, dia: 0 })
