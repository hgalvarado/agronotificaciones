// Cumplimiento de aplicaciones contra el plan + pendientes (sql/197). Correr: node --test pruebas/unit/fertirriego_cumplimiento.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

// cumplimiento.ts importa ./ddt sin extensión (como el resto de src/): este gancho la completa solo para esta prueba
register(
  'data:text/javascript,' +
    encodeURIComponent(
      "export async function resolve(s,c,n){try{return await n(s,c)}catch(e){if(s.startsWith('.')&&!s.endsWith('.ts'))return n(s+'.ts',c);throw e}}"
    )
)
const {
  ATRASO_ALTA_DIAS, CERCA_PCT, EN_USO_DIAS, TOLERANCIA_DDT_DIAS, TOLERANCIA_PCT, VENTANA_PENDIENTES_DIAS,
  compararAplicacion, cumplimientoPorAplicacion, estadoProducto, pendientesDelPlan, textoAtraso, textoDiasDif,
} = await import('../../src/lib/fertirriego/cumplimiento.ts')

const sql197 = readFileSync(new URL('../../sql/197_fertirriego_aplicacion_pendiente.sql', import.meta.url), 'utf8')
const sql91 = readFileSync(new URL('../../sql/91_fertirriego_base.sql', import.meta.url), 'utf8')
const iny = readFileSync(new URL('../../src/lib/inyeccion/cumplimiento.ts', import.meta.url), 'utf8')

test('contrato SQL↔TS: umbrales y tolerancias son los mismos números', () => {
  assert.equal(Number(/aplicacion_ventana_dias\s+integer\s+not null default (\d+)/.exec(sql197)[1]), VENTANA_PENDIENTES_DIAS)
  assert.equal(Number(/aplicacion_atraso_alta_dias integer\s+not null default (\d+)/.exec(sql197)[1]), ATRASO_ALTA_DIAS)
  assert.equal(Number(/\('tolerancia_ddt_dias', '(\d+)'/.exec(sql197)[1]), TOLERANCIA_DDT_DIAS)
  assert.equal(Number(/\('tolerancia_plan_pct', '(\d+)'/.exec(sql91)[1]), TOLERANCIA_PCT)
  assert.equal(Number(/TOLERANCIA_DIAS = (\d+)/.exec(iny)[1]), TOLERANCIA_DDT_DIAS, 'misma tolerancia de días que Inyección')
  assert.equal(Number(/TOLERANCIA_CANTIDAD = ([\d.]+)/.exec(iny)[1]) * 100, TOLERANCIA_PCT, 'mismo % que Inyección')
  assert.equal(Number(/x\.fecha >= cfg\.hoy - (\d+)/.exec(sql197)[1]), EN_USO_DIAS)
})

test('productos: verde / ámbar / rojo / no aplicado / extra', () => {
  assert.equal(estadoProducto(100, 100).estado, 'ok')
  assert.equal(estadoProducto(100, 105).estado, 'ok')
  assert.equal(estadoProducto(100, 110).estado, 'cerca')
  assert.equal(estadoProducto(100, 85).estado, 'cerca')
  assert.equal(estadoProducto(100, 116).estado, 'fuera')
  assert.equal(estadoProducto(100, 0).estado, 'no_aplicado')
  assert.equal(estadoProducto(0, 3).estado, 'extra')
  assert.equal(CERCA_PCT, 15)
  assert.equal(textoDiasDif(0), 'a tiempo')
  assert.equal(textoDiasDif(2), '+2 d')
  assert.equal(textoDiasDif(-1), '−1 d')
})

// ---- el MISMO fixture de pruebas/sql/197_aplicacion_pendiente.sql (hoy = 2026-12-05) ----
const HOY = '2026-12-05'
const d = (o) => new Date(Date.parse(`${HOY}T12:00:00Z`) + o * 86400000).toISOString().slice(0, 10)
const A = 'mat-A', B = 'mat-B', TC = 'tc1', EST = 'est1'
const turnos = [{ id: TC, turno: 'T1', temporada: '2026', ciclo: 'Ciclo 1', fecha_siembra: d(-30), estacion_id: EST, orden_sap: null, plan: null, area_mz: 1, activo: true }]
const plan = [[-5, A, 100], [-4, A, 100], [-3, A, 50], [-3, B, 20], [-2, A, 10], [2, A, 10], [-10, A, 10], [-6, A, 10]].map(([o, m, c]) => ({
  turno_ciclo_id: TC, fecha: d(o), ddt: 30 + o, material_id: m, cantidad: c, horas_riego: null,
}))
const apl = (id, fecha, fplan, m, c, extra = false) => ({
  id, estacion_id: EST, turno_ciclo_id: TC, fecha: d(fecha), fecha_hora: `${d(fecha)}T18:00:00Z`, ejecutor_id: null, ejecutor2_id: null, comentario: null,
  registrado_por: 'u', anulado_at: null, motivo_anulacion: null, lineas: [{ material_id: m, cantidad: c }],
  ddt_plan: fplan === null ? null : 30 + fplan, fecha_plan: fplan === null ? null : d(fplan), extra, ddt_real: null,
})
const aplicaciones = [apl('a', -5, -5, A, 100), apl('b', -2, -4, A, 100), apl('c', -3, -3, A, 50), apl('g', -6, null, A, 10), apl('x', -1, null, B, 5, true)]
const estado = { turnos, plan, aplicaciones }

test('pendientes = las del fixture SQL (c·B atraso 3 alta, d·A atraso 2 media)', () => {
  const p = pendientesDelPlan(estado, [], EST, HOY)
  assert.deepEqual(p.map((x) => [x.ddt, x.material_id, x.atraso, x.alta]), [[27, B, 3, true], [28, A, 2, false]])
  assert.equal(textoAtraso(2), 'faltó aplicar hace 2 días')
  assert.equal(textoAtraso(1), 'faltó aplicar hace 1 día')
  assert.equal(textoAtraso(0), 'toca aplicar hoy')
})

test('pendientes: lo guardado sin enviar cuenta como aplicado; estación sin uso no reclama; anuladas no cuentan', () => {
  const cola = [{ id: 'q1', tipo: 'aplicacion', estado_local: 'PENDIENTE', creado_en: `${d(-1)}T18:00:00Z`, datos: { estacion_id: EST, turno_ciclo_id: TC, fecha: d(-1), fecha_plan: d(-2), ddt_plan: 28, lineas: [{ material_id: A, cantidad: 10 }] } }]
  assert.equal(pendientesDelPlan(estado, cola, EST, HOY).length, 1)
  const viejas = { ...estado, aplicaciones: aplicaciones.map((a) => ({ ...a, fecha: d(-60) })) }
  assert.equal(pendientesDelPlan(viejas, [], EST, HOY).length, 0)
  const anulada = { ...estado, aplicaciones: aplicaciones.map((a) => (a.id === 'c' ? { ...a, anulado_at: 'x' } : a)) }
  assert.equal(pendientesDelPlan(anulada, [], EST, HOY).length, 3)
})

test('cumplimiento: a tiempo, tarde, sin plan, extra', () => {
  const m = cumplimientoPorAplicacion(estado, [], EST)
  assert.equal(m.get('a').chip, 'DDT 25 · a tiempo')
  assert.equal(m.get('a').indicador, 'cumple')
  const b = m.get('b') // plan hoy-4, aplicada hoy-2 → +2 d, fuera de rango
  assert.equal(b.dias, 2)
  assert.equal(b.dentro, false)
  assert.equal(b.indicador, 'fuera')
  assert.equal(b.chip, 'DDT 28 · +2 d')
  const c = m.get('c') // DDT -3: A ok pero B no aplicado → fuera
  assert.equal(c.productos.find((p) => p.material_id === B).estado, 'no_aplicado')
  assert.equal(c.indicador, 'fuera')
  const x = m.get('x')
  assert.equal(x.sinPlan, true)
  assert.equal(x.motivo, 'Aplicación extra')
  const g = m.get('g') // vieja sin fecha_plan, mismo día que el plan
  assert.equal(g.sinPlan, false)
  assert.equal(g.indicador, 'cumple')
})

test('cumplimiento: ±1 día es dentro de rango; cerca = ámbar → revisar; extra en el DDT → revisar; turno sin plan', () => {
  const ddtPlan = (fecha, productos) => ({ clave: 'p', tipo: 'plan', declarada: false, fechaPlan: fecha, ddtPlan: 24, fechasReales: [], ddtsReales: [], productos, aplicaciones: [{}], fecha })
  const a = { id: 'z', fecha: '2026-12-03', ddt_plan: 24, fecha_plan: '2026-12-02', extra: false, ddt_real: 25, lineas: new Map(), pendiente: false }
  const r1 = compararAplicacion(a, ddtPlan('2026-12-02', [{ material_id: A, plan: 100, real: 100, pendiente: 0, variacion: 0 }]), '2026-11-08', true)
  assert.equal(r1.dentro, true)
  assert.equal(r1.dias, 1)
  assert.equal(r1.indicador, 'cumple')
  const r2 = compararAplicacion(a, ddtPlan('2026-12-02', [{ material_id: A, plan: 100, real: 110, pendiente: 0, variacion: 10 }]), '2026-11-08', true)
  assert.equal(r2.indicador, 'revisar')
  const r3 = compararAplicacion(a, ddtPlan('2026-12-02', [{ material_id: A, plan: 100, real: 100, pendiente: 0, variacion: 0 }, { material_id: B, plan: 0, real: 4, pendiente: 0, variacion: 4 }]), '2026-11-08', true)
  assert.equal(r3.indicador, 'revisar')
  const r4 = compararAplicacion({ ...a, fecha_plan: null }, null, '2026-11-08', false)
  assert.equal(r4.sinPlan, true)
  assert.equal(r4.motivo, 'El turno no tiene plan publicado')
})
