// Pruebas de src/lib/fertirriego/porPartes.ts (232). Correr: node --test pruebas/unit/fert_por_partes.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fusionarNucleo, fusionarTramo, fusionarTurno, turnoCompleto, movimientosConocidos, siguienteTramo, sumarDias, VIDA_MS, hayCopiaVieja, turnosConCopiaVieja } from '../../src/lib/fertirriego/porPartes.ts'

const AHORA = Date.parse('2026-12-18T14:00:00Z')
// «hoy» = 2026-12-18 → ventana desde 2026-11-03 (medianoche de Honduras = 06:00 UTC)
const DESDE = '2026-11-03T06:00:00+00:00'
const mov = (id, dia, cantidad, extra = {}) => ({ id, cursor: Number(id.replace(/\D/g, '')) || 1, estacion_id: 'e1', material_id: 'm1', tipo: 'RECEPCION', cantidad, fecha_hora: `${dia}T15:00:00Z`, turno_ciclo_id: null, documento_tipo: 'recepcion', documento_id: `d-${id}`, anula_id: null, registrado_por: 'u1', ...extra })
const apl = (id, dia, turno, extra = {}) => ({ id, estacion_id: 'e1', turno_ciclo_id: turno, fecha: dia, fecha_hora: `${dia}T16:00:00Z`, anulado_at: null, lineas: [], ...extra })
const plan = (turno, fecha, ddt, material = 'm1') => ({ turno_ciclo_id: turno, fecha, ddt, material_id: material, cantidad: 5, horas_riego: null })
const nucleo = (o = {}) => ({
  servidor_en: '2026-12-18T13:00:00Z', desde: DESDE, plan_desde: '2026-11-03', plan_hasta: '2027-01-17', yo: { id: 'u1', nombre: 'Ana' },
  estaciones: [{ id: 'e1' }], turnos: [{ id: 't1' }, { id: 't2' }], plan: [], materiales: [], choferes: [], vehiculos: [], choferes_vehiculos: [],
  saldos: [], saldos_previos: [{ estacion_id: 'e1', material_id: 'm1', saldo: 100 }], movimientos: [], recepciones: [], aplicaciones: [], bitacora_riego: [], mis_operaciones: [], ...o,
})
const libro = (e) => { // el saldo final del libro: previos + todos los movimientos
  const p = e.saldos_previos.find((x) => x.material_id === 'm1')?.saldo ?? 0
  return Math.round((p + e.movimientos.reduce((t, m) => t + m.cantidad, 0)) * 100) / 100
}

test('siguienteTramo / sumarDias', () => {
  assert.equal(sumarDias('2026-12-01', -1), '2026-11-30')
  assert.deepEqual(siguienteTramo('2026-11-03'), { desde: '2026-10-04', hasta: '2026-11-02' })
  assert.deepEqual(siguienteTramo('2026-11-03', '2026-01-01'), { desde: '2026-08-03', hasta: '2026-11-02' })
})

test('fusionarTramo: junta sin duplicar y el saldo final del libro NO cambia', () => {
  // la base dijo: antes de 03/11 había 100; el núcleo trae un movimiento de +10 → saldo final 110
  const e = nucleo({ movimientos: [mov('m1', '2026-12-10', 10)] })
  assert.equal(libro(e), 110)
  const t = { desde: '2026-10-04', hasta: '2026-11-02', hay_mas: false, movimientos: [mov('m2', '2026-10-20', 30), mov('m3', '2026-10-25', -5), mov('m1', '2026-12-10', 10)], recepciones: [], aplicaciones: [apl('a1', '2026-10-21', 't1')], bitacora_riego: [] }
  const r = fusionarTramo(e, t, AHORA)
  assert.equal(r.movimientos.length, 3, 'el movimiento que ya estaba no se duplica')
  assert.equal(libro(r), 110, 'el saldo final es el mismo: lo anterior se restó del saldo previo')
  assert.equal(r.saldos_previos[0].saldo, 75, '100 − 30 + 5')
  assert.equal(r.cubierto_desde, '2026-10-04')
  assert.equal(r.hay_mas, false)
  assert.equal(r.aplicaciones.length, 1)
  // otra vez el mismo tramo: igual
  assert.equal(libro(fusionarTramo(r, t, AHORA)), 110)
  assert.equal(fusionarTramo(r, t, AHORA).saldos_previos[0].saldo, 75)
})

test('fusionarNucleo: lo nuevo manda en su ventana y lo viejo ya bajado se conserva (saldo consistente)', () => {
  // ayer se bajó: ventana desde 02/11; tramo traído hasta 02/10
  const anterior = nucleo({
    desde: '2026-11-02T06:00:00+00:00', servidor_en: '2026-12-17T20:00:00Z',
    movimientos: [mov('m5', '2026-11-02', 7), mov('m6', '2026-12-10', 10), mov('m7', '2026-10-20', 30)],
    saldos_previos: [{ estacion_id: 'e1', material_id: 'm1', saldo: 70 }], // 100 − 30 (tramo ya sumado)
    cubierto_desde: '2026-10-04', hay_mas: false, historial_en: '2026-12-18T13:00:00Z', plan_desde: '2026-11-02', plan_hasta: '2027-01-16',
  })
  // hoy: ventana desde 03/11. El servidor dice: antes de 03/11 hay 107 (100 + 7 de m5, sin m7 que está más atrás… previos = todo lo anterior a 03/11)
  const hoy = nucleo({ movimientos: [mov('m6', '2026-12-10', 10)], saldos_previos: [{ estacion_id: 'e1', material_id: 'm1', saldo: 137 }] })
  const r = fusionarNucleo(anterior, hoy, AHORA)
  assert.deepEqual(r.movimientos.map((m) => m.id).sort(), ['m5', 'm6', 'm7'], 'se conservan los más viejos')
  assert.equal(libro(r), 137 + 10, 'el saldo final sale del servidor, sin doble conteo')
  assert.equal(r.cubierto_desde, '2026-10-04')
  assert.equal(r.hay_mas, false)
})

test('fusionarNucleo: lo viejo caduca a las 12 h; guardado de antes de la 232 se suelta', () => {
  const viejo = nucleo({ movimientos: [mov('m7', '2026-10-20', 30)], cubierto_desde: '2026-10-04', historial_en: new Date(AHORA - VIDA_MS - 1000).toISOString() })
  const r = fusionarNucleo(viejo, nucleo({ saldos_previos: [{ estacion_id: 'e1', material_id: 'm1', saldo: 130 }] }), AHORA)
  assert.equal(r.movimientos.length, 0)
  assert.equal(r.cubierto_desde, '2026-11-03')
  assert.equal(r.hay_mas, true)
  const legado = { ...nucleo(), plan_desde: undefined, plan: [plan('t1', '2026-01-01', 1)] }
  const r2 = fusionarNucleo(legado, nucleo(), AHORA)
  assert.equal(r2.plan.length, 0, 'no arrastra el plan completo viejo')
  assert.equal(fusionarNucleo(nucleo(), { ...nucleo(), plan_desde: undefined }, AHORA).plan_desde, undefined, 'base sin la 232: tal cual')
})

test('fusionarTurno: trae todo el plan del turno y sus aplicaciones; sobrevive al núcleo', () => {
  const e = nucleo({ plan: [plan('t1', '2026-12-18', 40), plan('t2', '2026-12-18', 10)], aplicaciones: [apl('a9', '2026-12-17', 't1')] })
  const d = { turno_ciclo_id: 't1', plan: [plan('t1', '2026-09-01', 1), plan('t1', '2026-12-18', 40)], aplicaciones: [apl('a1', '2026-09-02', 't1'), apl('a9', '2026-12-17', 't1')], movimientos: [mov('m20', '2026-09-02', -3, { documento_id: 'a1' })], bitacora_riego: [{ turno_ciclo_id: 't1', fecha: '2026-09-02' }] }
  const r = fusionarTurno(e, d, AHORA)
  assert.equal(r.plan.filter((p) => p.turno_ciclo_id === 't1').length, 2)
  assert.equal(r.plan.filter((p) => p.turno_ciclo_id === 't2').length, 1, 'no toca otros turnos')
  assert.equal(r.aplicaciones.length, 2, 'a9 no se duplica')
  assert.equal(r.movimientos.length, 0, 'los movimientos de un turno NO entran al libro')
  assert.equal(movimientosConocidos(r).length, 1, 'pero el detalle del documento sí los ve')
  assert.ok(turnoCompleto(r, 't1', AHORA))
  assert.ok(!turnoCompleto(r, 't2', AHORA))
  assert.ok(!turnoCompleto(r, 't1', AHORA + VIDA_MS + 5000))
  // el núcleo de mañana conserva el turno completo
  const manana = fusionarNucleo(r, nucleo({ plan: [plan('t1', '2026-12-18', 40)] }), AHORA + 3600_000)
  assert.equal(manana.plan.filter((p) => p.turno_ciclo_id === 't1').length, 2, 'el plan viejo del turno completo se conserva')
  assert.equal(manana.aplicaciones.some((a) => a.id === 'a1'), true)
  assert.equal(movimientosConocidos(manana).some((m) => m.id === 'm20'), true)
  // y caduca
  const tarde = fusionarNucleo(r, nucleo({ plan: [plan('t1', '2026-12-18', 40)] }), AHORA + VIDA_MS + 5000)
  assert.equal(tarde.plan.filter((p) => p.turno_ciclo_id === 't1').length, 1)
  assert.equal(tarde.aplicaciones.some((a) => a.id === 'a1'), false)
})

test('fusionarTramo: un tramo que llega tarde y dejaría un hueco se descarta (se vuelve a pedir el que toca)', () => {
  const e = nucleo({ movimientos: [mov('m1', '2026-12-10', 10)] }) // cubierto desde 2026-11-03
  const tarde = { desde: '2026-09-04', hasta: '2026-10-03', hay_mas: true, movimientos: [mov('m9', '2026-09-20', 7)], recepciones: [], aplicaciones: [], bitacora_riego: [] }
  const r = fusionarTramo(e, tarde, AHORA)
  assert.equal(r, e, 'queda igual: ni movimientos ni cubierto_desde cambian')
  const justo = { desde: '2026-10-04', hasta: '2026-11-02', hay_mas: true, movimientos: [mov('m8', '2026-10-20', 7)], recepciones: [], aplicaciones: [], bitacora_riego: [] }
  assert.equal(fusionarTramo(e, justo, AHORA).cubierto_desde, '2026-10-04', 'el contiguo sí entra')
})

// 2026-12-24 (producción): al corregir un registro anterior a la ventana «desaparecía» de la Bitácora: la copia guardada seguía
// teniendo el original (que se oculta) y no el corregido.
const correcciones = (ocultos = [], visibles = []) => ({ ocultos, visibles })
const conCopiaVieja = () => fusionarTurno(
  nucleo(),
  { turno_ciclo_id: 't1', plan: [], aplicaciones: [apl('viejo', '2026-10-21', 't1')], movimientos: [mov('m5', '2026-10-21', -275, { documento_id: 'viejo', turno_ciclo_id: 't1' })], bitacora_riego: [] },
  AHORA,
)

for (const [como, corr] of [['en silencio (administrador)', correcciones(['viejo'])], ['visible', correcciones([], [{ id: 'c1', documento_original: 'viejo', documento_nuevo: 'nuevo' }])]]) {
  test(`corregido ${como} algo anterior a la ventana: la copia guardada se suelta y el turno se vuelve a pedir`, () => {
    const antes = conCopiaVieja()
    const r = fusionarNucleo(antes, nucleo({ correcciones: corr }), AHORA + 1000)
    assert.equal(r.aplicaciones.some((a) => a.id === 'viejo'), false)
    assert.equal(turnoCompleto(r, 't1', AHORA + 1000), false, 'al no estar completo, la pantalla lo vuelve a bajar y llega el corregido')
  })
}

test('una copia ya marcada como corregida en el teléfono (antes de este arreglo) se detecta', () => {
  assert.equal(hayCopiaVieja({ ...conCopiaVieja(), correcciones: correcciones(['viejo']) }), true)
})

test('lo vuelto a bajar trae el original ANULADO: ya no cuenta como copia vieja (no se repite sin fin)', () => {
  const corr = correcciones(['viejo'])
  const fresco = fusionarTurno(
    nucleo({ correcciones: corr }),
    { turno_ciclo_id: 't1', plan: [], aplicaciones: [apl('viejo', '2026-10-21', 't1', { anulado_at: '2026-12-18T13:00:00Z' }), apl('nuevo', '2026-10-21', 't1')], movimientos: [], bitacora_riego: [] },
    AHORA,
  )
  assert.equal(hayCopiaVieja(fresco), false)
  const r = fusionarNucleo(fresco, nucleo({ correcciones: corr }), AHORA + 1000)
  assert.equal(r.aplicaciones.some((a) => a.id === 'nuevo'), true)
})

test('corregir algo RECIENTE no suelta los turnos viejos que ya se tenían', () => {
  const antes = fusionarNucleo(conCopiaVieja(), nucleo({ aplicaciones: [apl('hoy', '2026-12-18', 't2')] }), AHORA)
  const r = fusionarNucleo(antes, nucleo({ correcciones: correcciones(['hoy']) }), AHORA + 1000)
  assert.equal(turnoCompleto(r, 't1', AHORA + 1000), true)
  assert.equal(r.aplicaciones.some((a) => a.id === 'viejo'), true)
})

test('se sabe qué turno quedó con la copia vieja', () => {
  assert.deepEqual(turnosConCopiaVieja(conCopiaVieja(), correcciones(['viejo']), '2026-11-03'), ['t1'])
  assert.equal(turnosConCopiaVieja(conCopiaVieja(), correcciones(['otro']), '2026-11-03'), null)
})
