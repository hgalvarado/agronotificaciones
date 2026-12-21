// Pruebas de src/lib/fertirriego/liviano.ts (165). Correr: node --test pruebas/unit/campo_liviano.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fusionarLiviano, liviandadPosible, faltaFuncion } from '../../src/lib/fertirriego/liviano.ts'

const completo = {
  servidor_en: '2026-11-28T10:00:00Z',
  desde: '2026-08-01T00:00:00Z',
  yo: { id: 'u1', nombre: 'Ana' },
  estaciones: [{ id: 'e1', nombre: 'Vieja' }],
  turnos: [{ id: 't1' }],
  plan: [{ turno_ciclo_id: 't1', material_id: 'm1', cantidad: 5 }],
  materiales: [{ id: 'm1', descripcion: 'Urea' }],
  choferes: [],
  vehiculos: [],
  choferes_vehiculos: [],
  saldos: [{ estacion_id: 'e1', material_id: 'm1', disponible: 10 }],
  saldos_previos: [],
  movimientos: [{ id: 'mv1' }],
  recepciones: [],
  aplicaciones: [{ id: 'a1' }],
  bitacora_riego: [],
  mis_operaciones: [],
}

test('lo liviano reemplaza lo que trae y conserva plan, movimientos y aplicaciones de Fertirriego', () => {
  const liv = {
    liviano: 'motores',
    servidor_en: '2026-11-29T10:00:00Z',
    yo: { id: 'u1', nombre: 'Ana' },
    estaciones: [{ id: 'e1', nombre: 'Nueva' }],
    saldos: [{ estacion_id: 'e1', material_id: 'm1', disponible: 7 }],
    choferes: [{ id: 'c1', nombre: 'Luis' }],
    vehiculos: [],
    choferes_vehiculos: [],
    mis_operaciones: [{ id: 'o1' }],
  }
  const r = fusionarLiviano(completo, liv)
  assert.equal(r.estaciones[0].nombre, 'Nueva')
  assert.equal(r.saldos[0].disponible, 7)
  assert.equal(r.servidor_en, '2026-11-29T10:00:00Z')
  assert.deepEqual(r.plan, completo.plan)
  assert.deepEqual(r.movimientos, completo.movimientos)
  assert.deepEqual(r.aplicaciones, completo.aplicaciones)
  assert.deepEqual(r.materiales, completo.materiales) // Motores no trae materiales: se quedan los guardados
  assert.equal('liviano' in r, false)
})

test('sin nada guardado: las listas que no trae quedan vacías (Fertirriego no se cae)', () => {
  const r = fusionarLiviano(null, { liviano: 'inyeccion', servidor_en: 'x', yo: { id: 'u', nombre: 'n' }, estaciones: [], materiales: [{ id: 'm' }] })
  for (const k of ['plan', 'turnos', 'movimientos', 'aplicaciones', 'recepciones', 'bitacora_riego', 'saldos_previos']) {
    assert.ok(Array.isArray(r[k]), k)
    assert.equal(r[k].length, 0, k)
  }
  assert.equal(r.materiales.length, 1)
})

test('solo se baja liviano si todo lo pendiente es de Motores/Inyección/choferes/vehículos', () => {
  assert.equal(liviandadPosible([]), true)
  assert.equal(liviandadPosible([{ tipo: 'motor_registro_diario' }, { tipo: 'aplicacion_lote' }, { tipo: 'diesel_recibir' }]), true)
  assert.equal(liviandadPosible([{ tipo: 'motor_registro_diario' }, { tipo: 'aplicacion' }]), false)
  assert.equal(liviandadPosible([{ tipo: 'anulacion' }]), false)
  assert.equal(liviandadPosible([{ tipo: 'relevo_recibir' }]), false)
})

test('base sin la 165: se reconoce para caer a la función completa', () => {
  assert.equal(faltaFuncion({ code: 'PGRST202', message: 'Could not find the function' }), true)
  assert.equal(faltaFuncion({ code: '42883' }), true)
  assert.equal(faltaFuncion({ code: '42501', message: 'Tu rol no tiene «Ver» en Fertirriego.' }), false)
})

test('lo liviano NO borra los permisos ni la lista de apoyables que la estación completa ya traía (el administrador no pierde «Corregir» ni «Revisar»)', () => {
  const ant = {
    ...completo,
    estaciones: [{ id: 'e1', nombre: 'Vieja', permisos: { aplicar: true, corregir: true, equipo: true, revisar_saldos: true }, apoyables: [{ id: 'p1' }] }],
  }
  const r = fusionarLiviano(ant, { liviano: 'motores', servidor_en: 'x', yo: { id: 'u1', nombre: 'Ana' }, estaciones: [{ id: 'e1', nombre: 'Nueva', permisos: { aplicar: true, recibir: true } }] })
  assert.equal(r.estaciones[0].nombre, 'Nueva')
  assert.equal(r.estaciones[0].permisos.recibir, true)
  assert.equal(r.estaciones[0].permisos.corregir, true)
  assert.equal(r.estaciones[0].permisos.revisar_saldos, true)
  assert.equal(r.estaciones[0].permisos.equipo, true)
  assert.deepEqual(r.estaciones[0].apoyables, [{ id: 'p1' }])
})

test('si el liviano trae un permiso en falso, manda el liviano (se quitó el acceso)', () => {
  const ant = { ...completo, estaciones: [{ id: 'e1', permisos: { aplicar: true } }] }
  const r = fusionarLiviano(ant, { liviano: 'motores', servidor_en: 'x', yo: { id: 'u', nombre: 'n' }, estaciones: [{ id: 'e1', permisos: { aplicar: false } }] })
  assert.equal(r.estaciones[0].permisos.aplicar, false)
})
