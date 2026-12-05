// Pruebas de la lógica pura de «Corregir» (sql/170): ocultar lo silencioso, antes → después, llenar formularios, la llamada.
// Correr: node --test pruebas/unit/fertirriego_corregir.test.mjs   (la corre Opus)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const c = await import(pathToFileURL(resolve('src/lib/fertirriego/corregir.ts')).href)

const estado = {
  movimientos: [
    { id: 'm1', documento_id: 'ORIG', cantidad: -10 },
    { id: 'm2', documento_id: 'ORIG', cantidad: 10, tipo: 'ANULACION' },
    { id: 'm3', documento_id: 'NUEVO', cantidad: -12 },
  ],
  aplicaciones: [{ id: 'ORIG' }, { id: 'NUEVO' }],
  recepciones: [{ id: 'R1' }],
  conteos: [],
  envases_movimientos: [{ id: 'e1', documento_id: 'ORIG' }],
  mis_operaciones: [{ id: 'ANUL-OP' }, { id: 'NUEVO' }],
  correcciones: { ocultos: ['ORIG', 'ANUL-OP'], visibles: [] },
}

test('silenciosa: el original, su anulación y su operación no se ven; el saldo no cambia', () => {
  const v = c.ocultarCorregidos(estado)
  assert.deepEqual(v.movimientos.map((m) => m.id), ['m3'])
  assert.deepEqual(v.aplicaciones.map((a) => a.id), ['NUEVO'])
  assert.deepEqual(v.envases_movimientos, [])
  assert.deepEqual(v.mis_operaciones.map((o) => o.id), ['NUEVO'])
  const suma = (l) => l.reduce((s, m) => s + m.cantidad, 0)
  assert.equal(suma(v.movimientos), suma(estado.movimientos))
})

test('sin correcciones (o base sin la 170) el estado queda igual (misma referencia)', () => {
  const e = { movimientos: [], aplicaciones: [] }
  assert.equal(c.ocultarCorregidos(e), e)
  assert.equal(c.ocultarCorregidos({ ...e, correcciones: { ocultos: [], visibles: [] } }).movimientos, e.movimientos)
})

const visible = {
  id: 'C1', tipo: 'aplicacion', estacion_id: 'E', documento_original: 'A1', documento_nuevo: 'A2', motivo: 'Dosis',
  campos: ['fecha', 'lineas'], corregido_por: 'P', corregido_por_nombre: 'Ana', corregido_en: '2026-11-30T10:00:00Z',
  antes: { estacion_id: 'E', fecha: '2026-11-28', lineas: [{ material_id: 'M', cantidad: 10 }] },
  despues: { estacion_id: 'E', fecha: '2026-11-27', lineas: [{ material_id: 'M', cantidad: 12 }] },
}

test('visibles: buscar por nuevo y por original; insignia', () => {
  const e = { correcciones: { ocultos: [], visibles: [visible] } }
  assert.equal(c.correccionDelNuevo(e, 'A2').id, 'C1')
  assert.equal(c.correccionDelOriginal(e, 'A1').id, 'C1')
  assert.equal(c.correccionDelNuevo(e, 'A1'), null)
  assert.ok(c.idsCorregidos(e).has('A2'))
})

test('antes → después con nombres; sin estacion_id; solo lo que cambió', () => {
  const cambios = c.cambiosDe(visible, { material: () => 'Urea' })
  assert.deepEqual(cambios.map((x) => x.campo), ['fecha', 'lineas'])
  assert.equal(cambios[1].antes, 'Urea 10')
  assert.equal(cambios[1].despues, 'Urea 12')
  // sin `campos`: compara
  const sin = c.cambiosDe({ antes: { a: 1, b: 2 }, despues: { a: 1, b: 3 } })
  assert.deepEqual(sin.map((x) => x.campo), ['b'])
})

test('motivo: obligatorio y con tope', () => {
  assert.ok(c.validarMotivo('  '))
  assert.ok(c.validarMotivo('ab'))
  assert.ok(c.validarMotivo('Dosis mal'))   // menos de 10 letras
  assert.equal(c.validarMotivo('Dosis mal escrita'), null)
  assert.equal(c.validarMotivo('Dosis', 3), null)   // el administrador puede escribir uno corto
  assert.ok(c.validarMotivo('x'.repeat(501)))
})

test('corregibles: aplicación, recepción y conteo (relevos y traslados no)', () => {
  assert.ok(c.esCorregible('aplicacion') && c.esCorregible('recepcion') && c.esCorregible('conteo'))
  assert.ok(!c.esCorregible('relevo') && !c.esCorregible('traslado') && !c.esCorregible('devolucion_bodega'))
})

test('llenar formularios con el original', () => {
  let n = 0
  const clave = () => `k${n++}`
  const a = c.inicialAplicacion({ turno_ciclo_id: 'T', fecha: '2026-11-28', ejecutor2_id: null, extra: false, fecha_plan: '2026-11-29', lineas: [{ material_id: 'M', cantidad: 10 }] }, clave)
  assert.deepEqual(a, { turno: 'T', fecha: '2026-11-28', ejecutor2: '', editadas: [{ clave: 'k0', material_id: 'M', cantidad: '10' }], eleccion: 'plan:2026-11-29' })
  assert.equal(c.inicialAplicacion({ turno_ciclo_id: 'T', fecha: 'x', extra: true, lineas: [] }, clave).eleccion, 'extra')
  const r = c.inicialRecepcion(
    { fecha_hora: '2026-11-28T15:00:00Z', chofer_id: 'CH', vehiculo_id: null, documento: 'F1', turnos: ['T'], comentario: null, envases: [{ envase_id: 'E', recibidos: 3, entregados: 0 }] },
    [{ material_id: 'M', cantidad: 5 }], clave, () => '2026-11-28T09:00')
  assert.equal(r.fechaHora, '2026-11-28T09:00')
  assert.deepEqual(r.envases, { E: { recibidos: '3', entregados: '' } })
  assert.equal(r.lineas[0].cantidad, '5')
  const k = c.inicialConteo({ lineas: [{ material_id: 'M', cantidad_real: 40 }] }, ['E'], new Map([['E', 7]]))
  assert.deepEqual(k, { extra: ['M'], contado: { M: '40' }, envases: { E: '7' } })
})

test('lo que el formulario no tiene se conserva (fijos)', () => {
  assert.deepEqual(c.fijosDe('aplicacion_historica', { comentario: 'Registro inicial del proceso · ok' }), { comentario: 'ok' })
  assert.deepEqual(c.fijosDe('aplicacion_historica', { comentario: 'Registro inicial del proceso' }), { comentario: null })
  assert.deepEqual(c.fijosDe('conteo', { fecha_hora: 'F', comentario: 'x' }), { fecha_hora: 'F', comentario: 'x' })
  assert.deepEqual(c.fijosDe('recepcion', { lugar: 'L' }), { lugar: 'L' })
})

test('la llamada: toma la operación del tipo, pone fijos y ubicación; rechaza extras', () => {
  const op = { id: 'NUEVO', tipo: 'aplicacion', datos: { fecha: 'F', comentario: 'del form' }, ubicacion: { lat: 1, lon: 2 } }
  const l = c.armarCorreccion([op], { tipo: 'aplicacion', documentoId: 'ORIG', motivo: ' Dosis mal escrita ', fijos: { comentario: 'original' } })
  assert.deepEqual(l, { p_tipo: 'aplicacion', p_documento: 'ORIG', p_datos: { fecha: 'F', comentario: 'original', _ubicacion: { lat: 1, lon: 2 } }, p_motivo: 'Dosis mal escrita', p_id: 'NUEVO' })
  assert.equal(typeof c.armarCorreccion([op], { tipo: 'aplicacion', documentoId: 'ORIG', motivo: '' }), 'string')
  assert.equal(typeof c.armarCorreccion([op, { id: 'P', tipo: 'producto', datos: {} }], { tipo: 'aplicacion', documentoId: 'ORIG', motivo: 'Dosis mal escrita' }), 'string')
  assert.equal(typeof c.armarCorreccion([], { tipo: 'conteo', documentoId: 'ORIG', motivo: 'Dosis mal escrita' }), 'string')
  const h = c.armarCorreccion([{ id: 'B', tipo: 'bitacora', datos: { fecha: 'F' }, ubicacion: null }],
    { tipo: 'bitacora', documentoId: null, motivo: 'Día mal puesto', extra: { original_turno_ciclo_id: 'T', original_fecha: 'G' } })
  assert.deepEqual(h.p_datos, { fecha: 'F', original_turno_ciclo_id: 'T', original_fecha: 'G' })
})

test('horas: la corrección visible del turno y día', () => {
  const e = { correcciones: { ocultos: [], visibles: [{ ...visible, tipo: 'bitacora', despues: { turno_ciclo_id: 'T', fecha: '2026-11-27' } }] } }
  assert.equal(c.correccionDeHoras(e, 'T', '2026-11-27').id, 'C1')
  assert.equal(c.correccionDeHoras(e, 'T', '2026-11-28'), null)
})

test('sql/189: el motivo cuenta LETRAS (no espacios, números ni signos)', async () => {
  const M = await import(pathToFileURL(resolve('src/lib/fertirriego/corregir.ts')).href)
  assert.equal(M.contarLetras('a b c.   1234 ñÁ'), 5)
  assert.notEqual(M.validarMotivo('1 2 3 4 5 6 7 8 9 0 . . .'), null)       // 10 caracteres pero 0 letras
  assert.notEqual(M.validarMotivo('abc def gh'), null)                       // 8 letras
  assert.equal(M.validarMotivo('abc def ghij'), null)                        // 10 letras
  assert.equal(M.validarMotivo('ok', 2), null)
})
