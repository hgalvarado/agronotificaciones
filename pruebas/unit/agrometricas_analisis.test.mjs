// Pruebas de src/lib/agrometricas/analisisPuro.ts. Correr: node --test pruebas/unit/agrometricas_analisis.test.mjs
// Los mismos casos los usa AGL (pruebas/prueba_agrometricas_analisis.py).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { numAnalisis, rangoPara, evaluar, textoDesviacion, textoRango, ddtPlanDe, numeroDe, lunesDe, lecturaAgronomica,
  agruparPorTurno, serieElemento, urlInformeAnalisis, filtrosDeUrlAnalisis, paramsListar, FILTROS_RESULTADOS_VACIOS,
  capturaDudosa, avisosRevision, estadoCelda, diasEntre, ddtActual, columnaCercana, columnasDdt, agruparMatriz, ddtValido, quitarDdt, PLAN_ESTANDAR } from '../../src/lib/agrometricas/analisisPuro.ts'

const R = (tipo, elemento, ddt_desde, ddt_hasta, minimo, maximo) => ({ tipo, elemento, ddt_desde, ddt_hasta, minimo, maximo })
const RANGOS = [
  R('SAVIA', 'CA', 0, 30, 300, 900),
  R('SAVIA', 'CA', 30, 61, 400, 1000),
  R('SAVIA', 'PH', 0, 61, 6.5, 7),
  R('SAVIA', 'K', 0, 61, 1500, null),
]

test('rangoPara: tramos que se tocan -> manda ddt_desde mayor', () => {
  assert.equal(rangoPara(RANGOS, 'SAVIA', 'CA', 30).ddt_desde, 30)
  assert.equal(rangoPara(RANGOS, 'SAVIA', 'CA', 29).ddt_desde, 0)
  assert.equal(rangoPara(RANGOS, 'savia', 'ca', 61).minimo, 400)
})

test('rangoPara: sin tramo para el DDT, tipo o elemento -> null', () => {
  assert.equal(rangoPara(RANGOS, 'SAVIA', 'CA', 62), null)
  assert.equal(rangoPara(RANGOS, 'EXTRACTOR', 'CA', 20), null)
  assert.equal(rangoPara(RANGOS, 'SAVIA', 'NA', 20), null)
  assert.equal(rangoPara(RANGOS, 'SAVIA', 'CA', null), null)
})

test('evaluar: desviaciones exactas', () => {
  const ca = evaluar(1200, R('SAVIA', 'CA', 0, 61, 300, 1000))
  assert.deepEqual(ca, { estado: 'alto', desviacionPct: 20 })
  assert.equal(textoDesviacion(ca), 'alto +20.0 %')
  const ph = evaluar(6.2, R('SAVIA', 'PH', 0, 61, 6.5, 7))
  assert.deepEqual(ph, { estado: 'bajo', desviacionPct: -4.6 })
  assert.equal(textoDesviacion(ph), 'bajo −4.6 %')
  assert.deepEqual(evaluar(6.8, R('SAVIA', 'PH', 0, 61, 6.5, 7)), { estado: 'dentro', desviacionPct: null })
  assert.equal(evaluar(7, R('SAVIA', 'PH', 0, 61, 6.5, 7)).estado, 'dentro')   // el límite cuenta como dentro
})

test('evaluar: vacío = no medido; sin rango = sin referencia (nunca fuera de rango)', () => {
  assert.equal(evaluar(null, RANGOS[0]).estado, 'no_medido')
  assert.equal(evaluar(undefined, RANGOS[0]).estado, 'no_medido')
  assert.equal(evaluar(5000, null).estado, 'sin_referencia')
  assert.equal(textoDesviacion(evaluar(5000, null)), 'sin referencia')
  assert.equal(textoDesviacion(evaluar(null, null)), 'no medido')
})

test('evaluar: solo mínimo', () => {
  assert.equal(evaluar(9000, RANGOS[3]).estado, 'dentro')
  assert.deepEqual(evaluar(1200, RANGOS[3]), { estado: 'bajo', desviacionPct: -20 })
})

test('textoRango', () => {
  assert.equal(textoRango(R('S', 'PH', 0, 61, 6.5, 7)), '6.5–7')
  assert.equal(textoRango(RANGOS[3]), '≥ 1,500')
  assert.equal(textoRango(null), '—')
})

test('numAnalisis: es-HN como el resto de la app', () => {
  assert.equal(numAnalisis(1600), '1,600')
  assert.equal(numAnalisis(6.7), '6.7')
  assert.equal(numAnalisis(0.35), '0.35')
  assert.equal(numAnalisis(1234567.8914), '1,234,567.891')
  assert.equal(numAnalisis(-2.5), (-2.5).toLocaleString('es-HN'))
  assert.equal(numAnalisis(null), '—')
  assert.equal(textoDesviacion({ estado: 'alto', desviacionPct: 1250 }), 'alto +1,250.0 %')
})

test('ddtPlanDe: variedad propia o la de todas', () => {
  const plan = [
    ...[24, 29, 35].map((ddt) => ({ variedad: '*', ddt })),
    { variedad: 'Sugar Kiss', ddt: 40 }, { variedad: 'Sugar Kiss', ddt: 28 }, { variedad: 'Sugar Kiss', ddt: 28 },
  ]
  assert.deepEqual(ddtPlanDe(plan, 'sugar kiss'), [28, 40])
  assert.deepEqual(ddtPlanDe(plan, 'Gallicum'), [24, 29, 35])
  assert.deepEqual(ddtPlanDe(plan, null), [24, 29, 35])
})

test('primera variedad del turno = la del primer lote por orden (la elige quien llama)', () => {
  const lotes = [{ lote: 'B', orden: 2, variedad: 'Gallicum' }, { lote: 'A', orden: 1, variedad: 'Sugar Kiss' }]
  const primera = lotes.slice().sort((a, b) => a.orden - b.orden)[0].variedad
  assert.deepEqual(ddtPlanDe([{ variedad: '*', ddt: 24 }, { variedad: 'Sugar Kiss', ddt: 28 }], primera), [28])
})

test('numeroDe: coma o punto, vacío y basura', () => {
  assert.equal(numeroDe('6,2'), 6.2)
  assert.equal(numeroDe(' 1200 '), 1200)
  assert.equal(numeroDe(''), null)
  assert.ok(Number.isNaN(numeroDe('abc')))
})

test('lunesDe', () => {
  assert.equal(lunesDe('2026-11-30'), '2026-11-30')   // lunes
  assert.equal(lunesDe('2026-12-06'), '2026-11-30')   // domingo
  assert.equal(lunesDe('2026-12-02'), '2026-11-30')
})

test('lecturaAgronomica: fuera de rango, racha y tendencia', () => {
  const serie = [
    { ddt: 24, elemento: 'CA', estado: 'dentro', valor: 800 },
    { ddt: 29, elemento: 'CA', estado: 'alto', valor: 1100 },
    { ddt: 35, elemento: 'CA', estado: 'alto', valor: 1200 },
    { ddt: 24, elemento: 'K', estado: 'dentro', valor: 2000 },
    { ddt: 29, elemento: 'K', estado: 'dentro', valor: 2500 },
    { ddt: 35, elemento: 'K', estado: 'dentro', valor: 3000 },
    { ddt: 35, elemento: 'PH', estado: 'no_medido', valor: null },
  ]
  assert.deepEqual(lecturaAgronomica(serie), [
    'Alto: Ca en DDT 29 y 35.',
    'Tendencia (3 últimas): Ca sube, K sube.',
  ])
})

test('capturaDudosa y avisosRevision', () => {
  const rangos = [R('EXTRACTOR', 'CE', 0, 61, 2, 3.5)]
  const m = (ddt, ce, observacion = null) => ({ tipo: 'EXTRACTOR', ddt, ca: null, k: null, na: null, no3: null, ph: null, ce, p: null, observacion })
  assert.equal(capturaDudosa(m(24, 58), rangos), true)
  assert.equal(capturaDudosa(m(24, 4), rangos), false)
  assert.equal(capturaDudosa({ ...m(24, 58), tipo: 'SAVIA' }, rangos), false)
  const grupo = { tipos: [{ tipo: 'EXTRACTOR', tipo_nombre: 'Extractor', muestras: [m(24, 1, '**C.E** por encima'), m(24, 58), m(29, 1, 'por debajo')] }] }
  assert.deepEqual(avisosRevision(grupo, rangos), [
    'Extractor DDT 24: la observación no coincide con los números.',
    'Extractor DDT 24: captura dudosa, revisar los valores.',
    'Extractor DDT 24: hay 2 registros del mismo día de cultivo.',
  ])
})

test('lecturaAgronomica: todo bien o sin referencia', () => {
  assert.deepEqual(lecturaAgronomica([{ ddt: 24, elemento: 'CA', estado: 'dentro', valor: 500 }]), ['Todo dentro de rango.'])
  assert.deepEqual(lecturaAgronomica([{ ddt: 24, elemento: 'CA', estado: 'sin_referencia', valor: 500 }]), ['Sin referencia para comparar.'])
  assert.deepEqual(lecturaAgronomica([]), [])
})

test('agruparPorTurno y serieElemento', () => {
  const base = { tipo_nombre: 'Savia', temporada: 'T', ciclo: 'Ciclo 1', area_mz: 10, zona_id: 'z', zona: 'Zona 1', k: null, na: null, no3: null,
    ph: null, ce: null, p: null, observacion: null, variedad: 'SK', variedades: ['SK'], lotes: [] }
  const ms = [
    { ...base, id: '2', tipo: 'SAVIA', turno_ciclo_id: 'a', turno: 'T1', fecha: '2026-11-20', ddt: 35, ca: 1200, creado_por_nombre: 'Ana', responsable: 'Marco Reyes' },
    { ...base, id: '1', tipo: 'SAVIA', turno_ciclo_id: 'a', turno: 'T1', fecha: '2026-11-10', ddt: 25, ca: 500, creado_por_nombre: 'Ana', responsable: 'Marco Reyes' },
    { ...base, id: '3', tipo: 'SAVIA', turno_ciclo_id: 'b', turno: 'T0', fecha: '2026-11-10', ddt: 25, ca: null, creado_por_nombre: 'Luis', responsable: null },
  ]
  const g = agruparPorTurno(ms)
  assert.deepEqual(g.map((x) => x.turno), ['T0', 'T1'])
  assert.deepEqual(g[1].tipos[0].muestras.map((m) => m.ddt), [25, 35])
  assert.equal(g[1].responsable, 'Marco Reyes')   // responsable del TURNO, no quien registró (Ana)
  assert.equal(g[0].responsable, null)            // sin responsable: la pantalla muestra «—» (nunca el usuario)
  const s = serieElemento(g[1].tipos[0].muestras, 'ca', 'CA', 'SAVIA', RANGOS)
  assert.deepEqual(s.puntos.map((p) => [p.x, p.y, p.fuera]), [[25, 500, false], [35, 1200, true]])
  assert.deepEqual(s.banda, [{ x: 25, min: 300, max: 900 }, { x: 35, min: 400, max: 1000 }])
})

test('filtros del informe: ida y vuelta por la dirección', () => {
  const f = { ...FILTROS_RESULTADOS_VACIOS, turnos: ['a', 'b'], ddts: ['24', '35'] }
  const url = urlInformeAnalisis(f)
  const sp = {}
  for (const [k, v] of new URLSearchParams(url.split('?')[1])) sp[k] = sp[k] ? [].concat(sp[k], v) : v
  assert.deepEqual(filtrosDeUrlAnalisis(sp), f)
  assert.deepEqual(paramsListar(f).ddts, [24, 35])
  assert.equal(paramsListar(f).temporada, undefined)   // sql/173: siempre la temporada activa (la pone la base)
  assert.equal('temporada' in FILTROS_RESULTADOS_VACIOS, false)
})

test('DDT del plan: 1 a 200, ni vacío ni 0; el plan de todas nunca queda vacío (sql/173)', () => {
  assert.equal(ddtValido(''), null)
  assert.equal(ddtValido('0'), null)
  assert.equal(ddtValido(' 24 '), 24)
  assert.equal(ddtValido('201'), null)
  assert.equal(ddtValido('2.5'), null)
  assert.equal(ddtValido(200), 200)
  assert.deepEqual(quitarDdt([24, 29], 24, '*'), { ddts: [29], repuesto: false })
  assert.deepEqual(quitarDdt([24], 24, '*'), { ddts: PLAN_ESTANDAR, repuesto: true })
  assert.deepEqual(quitarDdt([30], 30, 'Gallicum'), { ddts: [], repuesto: false })   // variedad: vacío = usa el de todas
})

// ---------------------------------------------------------------- seguimiento en matriz (sql/172; mismos casos en AGL)
test('estadoCelda: hecho, pendiente, toca, futuro y bordes ±3', () => {
  const hoy = '2026-11-30'
  assert.equal(estadoCelda('2026-11-01', hoy, true), 'hecho')         // con muestra manda «hecho» aunque haya pasado
  assert.equal(estadoCelda('2026-12-25', hoy, true), 'hecho')
  assert.equal(estadoCelda('2026-11-21', hoy, false), 'pendiente')    // hoy − 9
  assert.equal(estadoCelda('2026-11-26', hoy, false), 'pendiente')    // hoy − 4: ventana pasada
  assert.equal(estadoCelda('2026-11-27', hoy, false), 'toca')         // hoy − 3: aún en ventana
  assert.equal(estadoCelda('2026-11-30', hoy, false), 'toca')
  assert.equal(estadoCelda('2026-12-03', hoy, false), 'toca')         // hoy + 3
  assert.equal(estadoCelda('2026-12-04', hoy, false), 'futuro')       // hoy + 4
  assert.equal(estadoCelda(null, hoy, false), 'futuro')               // turno sin siembra
})

test('diasEntre y ddtActual (cruce de mes y año)', () => {
  assert.equal(diasEntre('2026-10-29', '2026-11-30'), 32)
  assert.equal(diasEntre('2026-12-30', '2027-01-02'), 3)
  assert.equal(ddtActual('2026-10-29', '2026-11-30'), 32)
  assert.equal(ddtActual(null, '2026-11-30'), null)
})

test('columnaCercana: el DDT plan más cercano; empate = el que viene', () => {
  const cols = [24, 29, 35, 41, 45, 49, 55]
  assert.equal(columnaCercana(cols, 32), 35)    // 29 y 35 a 3 días: empate → el que viene
  assert.equal(columnaCercana(cols, 31), 29)
  assert.equal(columnaCercana(cols, 33), 35)
  assert.equal(columnaCercana(cols, 0), 24)
  assert.equal(columnaCercana(cols, 90), 55)
  assert.equal(columnaCercana(cols, null), null)
  assert.equal(columnaCercana([], 30), null)
})

test('columnasDdt y agruparMatriz: Ciclo → Zona, contadores y «solo con pendientes»', () => {
  const C = (ddt, estado) => ({ ddt, fecha_plan: null, estado, muestra_id: null, fecha_muestra: null, ddt_muestra: null })
  const F = (turno, ciclo, zona, siembra, celdas) => ({ turno_ciclo_id: turno, turno, ciclo, zona_id: zona, zona, fecha_siembra: siembra,
    lotes: [], variedad: null, ddt_actual: null, puede_registrar: true, celdas })
  const filas = [
    F('T3', 'Ciclo 2', 'Zona 1', '2026-10-01', [C(24, 'hecho')]),
    F('T2', 'Ciclo 1', 'Zona 2', '2026-10-05', [C(24, 'hecho'), C(29, 'pendiente')]),
    F('T1', 'Ciclo 1', 'Zona 2', '2026-10-01', [C(24, 'hecho'), C(29, 'hecho'), C(35, 'toca')]),
    F('T4', 'Ciclo 10', 'Zona 1', null, [C(41, 'futuro')]),
    F('T5', 'Ciclo 1', 'Zona 1', '2026-10-09', [C(55, 'futuro')]),
  ]
  assert.deepEqual(columnasDdt(filas), [24, 29, 35, 41, 55])
  const g = agruparMatriz(filas)
  assert.deepEqual(g.map((x) => x.ciclo), ['Ciclo 1', 'Ciclo 2', 'Ciclo 10'])   // por número de ciclo
  assert.deepEqual(g[0].zonas.map((z) => z.zona), ['Zona 1', 'Zona 2'])
  assert.deepEqual(g[0].zonas[1].filas.map((f) => f.turno), ['T1', 'T2'])        // por fecha de siembra
  assert.deepEqual([g[0].zonas[1].hechos, g[0].zonas[1].total, g[0].zonas[1].pendientes], [3, 5, 1])
  assert.deepEqual([g[0].hechos, g[0].total, g[0].pendientes], [3, 6, 1])
  const p = agruparMatriz(filas, true)
  assert.deepEqual(p.map((x) => x.ciclo), ['Ciclo 1'])
  assert.deepEqual(p[0].zonas.flatMap((z) => z.filas.map((f) => f.turno)), ['T2'])
})
