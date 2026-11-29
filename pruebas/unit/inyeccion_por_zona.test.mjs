// Inyección por zona (sql/166): zonas, plan e historial por zona, ciclos, estación por producto, filtros rápidos del plan
// y los datos que se envían (por zona sin estación; envío viejo con estación).
// Correr: node --test pruebas/unit/inyeccion_por_zona.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { join, resolve } from 'node:path'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

// Los imports sin extensión no los resuelve Node: se copian a una carpeta temporal con la ruta completa
const dir = mkdtempSync(join(tmpdir(), 'iny-zona-'))
const copiar = (nombre, reemplazos = []) => {
  let t = readFileSync(resolve(`src/lib/inyeccion/${nombre}`), 'utf8')
  for (const [a, b] of reemplazos) t = t.replaceAll(a, b)
  writeFileSync(join(dir, nombre), t)
}
copiar('lotes.ts')
copiar('zona.ts', [["'./lotes'", "'./lotes.ts'"]])
copiar('filtrosPlan.ts')
copiar('aplicarLote.ts')
const Z = await import(pathToFileURL(join(dir, 'zona.ts')).href)
const F = await import(pathToFileURL(join(dir, 'filtrosPlan.ts')).href)
const A = await import(pathToFileURL(join(dir, 'aplicarLote.ts')).href)

const lotes = [
  { lote_temporada_id: 't1', nomenclatura: '1002-010', nombre: 'Santa Rosa', temporada: '2026-27', activa: true, zona_id: 'Z1', zona: 'Zona-1' },
  { lote_temporada_id: 't2', nomenclatura: '1002-020', nombre: 'Arenales', temporada: '2026-27', activa: true, zona_id: 'Z2', zona: 'Zona-2A' },
  { lote_temporada_id: 't3', nomenclatura: '1002-030', nombre: null, temporada: '2026-27', activa: true, zona_id: null, zona: null },
]
const estaciones = [
  { id: 'E1', nombre: 'Est-1', zona_id: 'Z1', zona: 'Zona-1', saldos: { M1: 5 } },
  { id: 'E2', nombre: 'Est-2', zona_id: 'Z1', zona: 'Zona-1' },
  { id: 'E3', nombre: 'Est-3', zona_id: 'Z2', zona: 'Zona-2A' },
]
const fp = (o) => ({ id: 'p', estacion_id: null, temporada: '2026-27', ciclo: 'Ciclo 1', turno_agl_id: 'T1', turno: null, lote: '1002-010', categoria_clave: 'ferti|iny', ddt: 22, fecha_plan: '2026-11-20', material_id: 'M1', dosis_mz: 2, area_mz: 10, cantidad_plan: 20, variedad: 'Sugar Kiss', ...o })

test('zonas: de lotes y estaciones, sin repetir, con «Sin zona»', () => {
  const z = Z.zonasDisponibles(lotes, estaciones)
  assert.deepEqual(z.map((x) => x.id).sort(), ['', 'Z1', 'Z2'])
  assert.equal(z.find((x) => x.id === '').nombre, 'Sin zona')
})

test('plan de la zona: por la zona del lote, de cualquier estación; categorías inactivas fuera', () => {
  const plan = [fp({ id: 'a' }), fp({ id: 'b', lote: '1002-020', estacion_id: 'E3' }), fp({ id: 'c', categoria_clave: 'otra' }), fp({ id: 'd', estacion_id: 'E2' })]
  const r = Z.planDeZona(plan, lotes, estaciones, 'Z1', new Set(['ferti|iny']))
  assert.deepEqual(r.map((x) => x.id), ['a', 'd'])
})

test('lote fuera del catálogo: cuenta la zona de la estación del plan', () => {
  const r = Z.planDeZona([fp({ id: 'x', lote: '9999-999', estacion_id: 'E3' })], lotes, estaciones, 'Z2', new Set(['ferti|iny']))
  assert.equal(r.length, 1)
})

test('historial de la zona: registro por zona, registro viejo por su estación', () => {
  const ap = (id, o) => ({ id, lote: '1002-010', estacion_id: null, zona_id: null, fecha_hora: `2026-11-2${id.length}T10:00:00-06:00`, ...o })
  const r = Z.historialDeZona([ap('a', { zona_id: 'Z1' }), ap('bb', { estacion_id: 'E3', lote: '1002-020' }), ap('ccc', { estacion_id: 'E1' })], lotes, estaciones, 'Z1')
  assert.deepEqual(r.map((x) => x.id), ['ccc', 'a'])
})

test('ciclos para un lote: los de su plan; si no tiene, los del plan', () => {
  const plan = [fp({ ciclo: 'Ciclo 2' }), fp({ ciclo: 'Ciclo 1' }), fp({ lote: '1002-020', ciclo: 'Ciclo 3' })]
  assert.deepEqual(Z.ciclosParaLote(plan, '1002-010'), ['Ciclo 1', 'Ciclo 2'])
  assert.deepEqual(Z.ciclosParaLote(plan, '1002-099'), ['Ciclo 1', 'Ciclo 2', 'Ciclo 3'])
})

test('estación por defecto: la preferida si es de la zona; si hay una sola, esa', () => {
  assert.equal(Z.estacionPorDefecto([{ id: 'E1' }, { id: 'E2' }], 'E2'), 'E2')
  assert.equal(Z.estacionPorDefecto([{ id: 'E1' }, { id: 'E2' }], 'E3'), '')
  assert.equal(Z.estacionPorDefecto([{ id: 'E3' }], null), 'E3')
})

test('zona inicial: guardada > la de la estación de Campo > la primera', () => {
  const z = Z.zonasDisponibles(lotes, estaciones)
  assert.equal(Z.zonaInicial(z, 'Z2', 'Z1').id, 'Z2')
  assert.equal(Z.zonaInicial(z, null, 'Z1').id, 'Z1')
  assert.equal(Z.zonaInicial(z, 'nada', undefined).id, z[0].id)
})

test('marco de la zona: la persona registra a su nombre con los permisos de Inyección', () => {
  const m = Z.marcoDeZona({ id: 'Z1', nombre: 'Zona-1' }, { id: 'U', nombre: 'Ana' }, { registrar: true, anular: false })
  assert.equal(m.custodio_id, 'U')
  assert.equal(m.permisos.aplicar, true)
  assert.equal(m.permisos.anular, false)
})

test('filtros rápidos: tipo, ciclo, variedad (combinada) y DDT', () => {
  const plan = [fp({ id: 'a' }), fp({ id: 'b', ciclo: 'Ciclo 2', ddt: 30 }), fp({ id: 'c', variedad: 'Valentina / Palo Verde', categoria_clave: 'fito|iny' }), fp({ id: 'd', ciclo: null, variedad: null })]
  const o = F.opcionesFiltroPlan(plan)
  assert.deepEqual(o.variedades, ['Palo Verde', 'Sin variedad', 'Sugar Kiss', 'Valentina'])
  assert.deepEqual(o.ciclos, ['Ciclo 1', 'Ciclo 2', 'Sin ciclo'])
  assert.deepEqual(o.ddts, [22, 30])
  const f = (x) => F.aplicarFiltroPlan(plan, { ...F.SIN_FILTRO_PLAN, ...x }).map((p) => p.id)
  assert.deepEqual(f({}), ['a', 'b', 'c', 'd'])
  assert.deepEqual(f({ variedades: ['Valentina'] }), ['c'])
  assert.deepEqual(f({ ciclos: ['Ciclo 2'] }), ['b'])
  assert.deepEqual(f({ ciclos: ['Sin ciclo'] }), ['d'])
  assert.deepEqual(f({ ddts: [30] }), ['b'])
  assert.deepEqual(f({ categorias: ['fito|iny'] }), ['c'])
  assert.equal(F.filtrosPuestos({ ...F.SIN_FILTRO_PLAN, ddts: [1], ciclos: ['x'] }), 2)
})

test('lineasDelPlan con ciclo: solo el plan de ese ciclo', () => {
  const plan = [fp({ id: 'a', ciclo: 'Ciclo 1', fecha_plan: '2026-11-20' }), fp({ id: 'b', ciclo: 'Ciclo 2', turno_agl_id: 'T2', fecha_plan: '2026-11-21', material_id: 'M2' })]
  assert.deepEqual(A.lineasDelPlan(plan, { lote: '1002-010', fecha: '2026-11-21', ciclo: 'Ciclo 1' }).map((l) => l.material_id), ['M1'])
  assert.deepEqual(A.lineasDelPlan(plan, { lote: '1002-010', fecha: '2026-11-21' }).map((l) => l.material_id), ['M2'])
})

const base = { lote: '1002-010', categoriaClave: 'ferti|iny', temporada: '2026-27', ciclo: 'Ciclo 1', turnoAglId: null, areaMz: 10, areaLote: 10, comentario: '', sinInventario: false, fechaHora: '2026-11-20T16:00:00.000Z' }
const obj = [{ id: 'O1', nombre: 'Hongos' }]

test('envío por zona: sin estación del registro, zona y estación por producto', () => {
  const r = A.armarAplicacionLote({ ...base, zonaId: 'Z1', lineas: [{ material_id: 'M1', cantidad: 2, de_bodega: true, estacion_id: 'E1', objetivos: obj }, { material_id: 'M2', cantidad: 1, de_bodega: false, estacion_id: 'E2', objetivos: obj }] })
  assert.ok(!('error' in r))
  assert.equal('estacion_id' in r.datos, false)
  assert.equal(r.datos.zona_id, 'Z1')
  assert.equal(r.datos.lineas[0].estacion_id, 'E1')
  assert.equal('estacion_id' in r.datos.lineas[1], false)   // llegó directo: sin estación
  assert.equal(r.datos.lineas[1].de_bodega, false)
})

test('envío por zona: salió de bodega sin estación = error', () => {
  const r = A.armarAplicacionLote({ ...base, zonaId: 'Z1', lineas: [{ material_id: 'M1', cantidad: 2, de_bodega: true, objetivos: obj }] })
  assert.equal(r.error, A.ERR_SIN_ESTACION)
})

test('envío viejo (con estación): igual que antes', () => {
  const r = A.armarAplicacionLote({ ...base, estacionId: 'E1', lineas: [{ material_id: 'M1', cantidad: 2, objetivos: obj }] })
  assert.equal(r.datos.estacion_id, 'E1')
  assert.equal('zona_id' in r.datos, false)
  assert.equal(r.datos.lineas[0].de_bodega, true)
})

test('tipo de plan con el mismo nombre en dos departamentos: se agrega el departamento', () => {
  const cats = [
    { clave: 'ferti-riego|inyeccion', departamento: 'Ferti-Riego', categoria: 'Inyeccion', etiqueta: null },
    { clave: 'fito-proteccion|inyeccion', departamento: 'Fito-Proteccion', categoria: 'Inyeccion', etiqueta: null },
    { clave: 'ferti-riego|drensh', departamento: 'Ferti-Riego', categoria: 'Drensh', etiqueta: 'Drench' },
  ]
  assert.equal(F.etiquetaCategoria(cats, 'fito-proteccion|inyeccion'), 'Inyeccion · Fito-Proteccion')
  assert.equal(F.etiquetaCategoria(cats, 'ferti-riego|drensh'), 'Drench')
})

test('Sin zona: se envía zona null', () => {
  const r = A.armarAplicacionLote({ ...base, zonaId: '', lineas: [{ material_id: 'M1', cantidad: 2, de_bodega: false, objetivos: obj }] })
  assert.equal(r.datos.zona_id, null)
})
