// Pruebas de las zonas oficiales (agrupación de reportes).
// Correr: node --test pruebas/unit/zona_oficial.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const { zonaOficialId, indiceDeMapa } = await import(pathToFileURL(resolve('src/lib/zonas/oficial.ts')).href)

test('sin zona_oficial_id devuelve la propia', () => {
  assert.equal(zonaOficialId({ id: 'a' }), 'a')
  assert.equal(zonaOficialId({ id: 'a', zona_oficial_id: null }), 'a')
  assert.equal(zonaOficialId({ id: 'a', zona_oficial_id: '' }), 'a')
})

test('con zona_oficial_id devuelve la oficial', () => {
  assert.equal(zonaOficialId({ id: 'a', zona_oficial_id: 'b' }), 'b')
})

test('indiceDeMapa resuelve por id y por nombre (zonas visibles)', () => {
  const { oficialDe } = indiceDeMapa(
    [
      { zona_id: '1', oficial_id: '1', oficial_nombre: 'Zona-3A' },
      { zona_id: '2', oficial_id: '1', oficial_nombre: 'Zona-3A' },
    ],
    [{ id: '2', nombre: 'Zona-2B' }],
  )
  assert.deepEqual(oficialDe('2'), { id: '1', nombre: 'Zona-3A' })
  assert.equal(oficialDe('Zona-2B').id, '1')
  assert.equal(oficialDe('nope'), null)
  assert.equal(oficialDe(null), null)
})

test('sin mapa (223 sin correr) nada se reagrupa', () => {
  const { oficialDe } = indiceDeMapa([])
  assert.equal(oficialDe('2'), null)
})

test('fusionarPorOficial suma por oficial y etapa y recalcula el %', async () => {
  const { fusionarPorOficial } = await import(pathToFileURL(resolve('src/lib/zonas/oficial.ts')).href)
  const { oficialDe } = indiceDeMapa(
    [
      { zona_id: '1', oficial_id: '1', oficial_nombre: 'Zona-3A' },
      { zona_id: '2', oficial_id: '1', oficial_nombre: 'Zona-3A' },
      { zona_id: '4', oficial_id: '4', oficial_nombre: 'Zona-2A' },
      { zona_id: '5', oficial_id: '4', oficial_nombre: 'Zona-2A' },
    ],
    [{ id: '1', nombre: 'Zona-3A' }, { id: '2', nombre: 'Zona-2B' }, { id: '4', nombre: 'Zona-2A' }, { id: '5', nombre: 'Zona-2C' }],
  )
  const filas = [
    { zona: 'Zona-3A', encargado: 'Ana', etapa: 1, area_plan: 10, mz_avance: 5, pct_avance: 50 },
    { zona: 'Zona-2B', encargado: 'Beto', etapa: 1, area_plan: 10, mz_avance: 10, pct_avance: 100 },
    { zona: 'Zona-2B', encargado: 'Beto', etapa: 2, area_plan: 4, mz_avance: 0, pct_avance: 0 },
    { zona: 'Zona-2C', encargado: 'Carla', etapa: 1, area_plan: 2, mz_avance: 1, pct_avance: 50 },
  ]
  const r = fusionarPorOficial(filas, oficialDe)
  assert.equal(r.length, 3)
  const a1 = r.find((x) => x.zona === 'Zona-3A' && x.etapa === 1)
  assert.deepEqual([a1.area_plan, a1.mz_avance, a1.pct_avance, a1.encargado], [20, 15, 75, 'Ana'])
  assert.equal(r.find((x) => x.zona === 'Zona-3A' && x.etapa === 2).pct_avance, 0)
  const b = r.find((x) => x.zona === 'Zona-2A')   // 2C -> 2A, que no tiene responsable: usa el de la vieja
  assert.equal(b.encargado, 'Carla')   // la oficial (2A) no tiene filas: los de las viejas
  assert.equal(a1.encargado, 'Ana')       // el de la oficial misma, no el de la primera fila
})

test('fusionarPorOficial sin % (sin labor) lo deja nulo', async () => {
  const { fusionarPorOficial } = await import(pathToFileURL(resolve('src/lib/zonas/oficial.ts')).href)
  const r = fusionarPorOficial([{ zona: 'X', encargado: null, etapa: 1, area_plan: 3, mz_avance: 0, pct_avance: null }], () => null)
  assert.equal(r[0].pct_avance, null)
  assert.equal(r[0].zona, 'X')
})

// ---- tablero: agrupacion.ts (zona oficial, encargado oficial, usuario con alcance zonal)
// agrupacion.ts importa './tipos' sin extensión (Next lo resuelve, Node no): se prueba una copia temporal con la extensión puesta.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'agro-tablero-'))
writeFileSync(join(dir, 'tipos.ts'), readFileSync(resolve('src/lib/tablero/tipos.ts'), 'utf8'))
writeFileSync(join(dir, 'agrupacion.ts'), readFileSync(resolve('src/lib/tablero/agrupacion.ts'), 'utf8').replaceAll("'./tipos'", "'./tipos.ts'"))
const agr = await import(pathToFileURL(join(dir, 'agrupacion.ts')).href)

const fila = (o) => ({ lote_temporada_id: o.lote, ut: o.lote, lote_nombre: null, zona_id: o.z, zona: o.zn, zona_oficial_id: o.oid, zona_oficial: o.on,
  encargado: o.enc, labor_id: 'l', labor_nombre: 'Labor', categoria_labor: null, mz_avance: o.mz ?? 1, area_plan: 2, subtotal: o.g ?? 10, costo_actividad: 0, gasto_lote: 0 })

test('tablero: agrupa por zona oficial y el encargado es el de la oficial', () => {
  const filas = [
    fila({ lote: 'a', z: '2', zn: 'Zona-2B', oid: '1', on: 'Zona-3A', enc: 'Beto' }),   // la primera fila es de la vieja
    fila({ lote: 'b', z: '1', zn: 'Zona-3A', oid: '1', on: 'Zona-3A', enc: 'Ana' }),
  ]
  const arbol = agr.agrupar(filas, ['zona'])
    assert.equal(arbol.length, 1)
  assert.equal(arbol[0].etiqueta, 'Zona-3A')
  assert.equal(arbol[0].detalle, 'Ana')
  const costos = agr.costosPorZona(filas)
  assert.equal(costos.length, 1)
  assert.equal(costos[0].zona, 'Zona-3A')
  assert.equal(costos[0].encargado, 'Ana')
})

test('tablero: usuario con alcance zonal (solo ve la 2B) igual ve el grupo Zona-3A', () => {
  // el mapa viene del RPC aunque la tabla zonas esté filtrada: las filas ya traen su oficial
  const filas = [fila({ lote: 'a', z: '2', zn: 'Zona-2B', oid: '1', on: 'Zona-3A', enc: 'Beto' })]
  const arbol = agr.agrupar(filas, ['zona'])
  assert.equal(arbol[0].etiqueta, 'Zona-3A')
  assert.equal(arbol[0].detalle, 'Beto')   // la oficial no tiene filas visibles: el de las viejas
  assert.equal(agr.costosPorZona(filas)[0].encargado, 'Beto')
})

test('tablero: sin oficial cada zona es la suya', () => {
  const filas = [fila({ lote: 'a', z: '2', zn: 'Zona-2B', enc: 'Beto' }), fila({ lote: 'b', z: '1', zn: 'Zona-3A', enc: 'Ana' })]
  assert.equal(agr.agrupar(filas, ['zona']).length, 2)
})

// ---- las 7 zonas viejas -> 4 oficiales, mismo total en cada resumen gerencial
const MAPA7 = [
  ['1', 'Zona-1', '1', 'Zona-1'], ['2a', 'Zona-2A', '2a', 'Zona-2A'], ['2b', 'Zona-2B', '3a', 'Zona-3A'], ['2c', 'Zona-2C', '2a', 'Zona-2A'],
  ['3a', 'Zona-3A', '3a', 'Zona-3A'], ['3b', 'Zona-3B', '3b', 'Zona-3B'], ['3c', 'Zona-3C', '3b', 'Zona-3B'],
].map(([id, zn, oid, on]) => ({ zona_id: id, zona_nombre: zn, oficial_id: oid, oficial_nombre: on }))
const NOMBRES7 = MAPA7.map((m) => m.zona_nombre)

test('indiceDeMapa: el nombre de la zona vieja se resuelve con el propio mapa', () => {
  const { oficialDe } = indiceDeMapa(MAPA7)
  assert.equal(oficialDe('Zona-2B').nombre, 'Zona-3A')
  assert.equal(oficialDe('Zona-2C').nombre, 'Zona-2A')
  assert.equal(oficialDe('Zona-3C').nombre, 'Zona-3B')
})

test('rotación por zona: 7 zonas -> 4 grupos, mismos totales, % recalculado', async () => {
  const { fusionarRotacionPorOficial } = await import(pathToFileURL(resolve('src/lib/zonas/oficial.ts')).href)
  const { oficialDe } = indiceDeMapa(MAPA7)
  const filas = NOMBRES7.map((zona, i) => ({ zona, encargado: `E${i}`, area_plan: 10 + i, area_real: 5 + i, pct: null, lotes: 1 + i, costo_total: 100 * (i + 1) }))
  const r = fusionarRotacionPorOficial(filas, oficialDe)
  assert.equal(r.length, 4)
  const suma = (k, xs) => xs.reduce((a, x) => a + x[k], 0)
  for (const k of ['area_plan', 'area_real', 'lotes', 'costo_total']) assert.equal(suma(k, r), suma(k, filas), k)
  const a3 = r.find((x) => x.zona === 'Zona-3A')   // 2B + 3A
  assert.equal(a3.area_plan, 12 + 14)
  assert.equal(a3.encargado, 'E4')                 // el de la oficial misma (3A), no el de 2B
  assert.equal(a3.pct, Math.round(((7 + 9) / 26) * 1000) / 10)
})

test('plan por zona y etapa: 7 zonas -> 4 grupos, mismos totales', async () => {
  const { fusionarPorOficial } = await import(pathToFileURL(resolve('src/lib/zonas/oficial.ts')).href)
  const { oficialDe } = indiceDeMapa(MAPA7)
  const filas = NOMBRES7.map((zona, i) => ({ zona, encargado: `E${i}`, etapa: 1, area_plan: 10, mz_avance: i, pct_avance: 0 }))
  const r = fusionarPorOficial(filas, oficialDe)
  assert.equal(new Set(r.map((x) => x.zona)).size, 4)
  assert.equal(r.reduce((a, x) => a + x.area_plan, 0), 70)
  assert.equal(r.reduce((a, x) => a + x.mz_avance, 0), 21)
})

test('tablero: 7 zonas -> 4 grupos, mismo total de manzanas y gasto', () => {
  const filas = MAPA7.map((m, i) => fila({ lote: `l${i}`, z: m.zona_id, zn: m.zona_nombre, oid: m.oficial_id, on: m.oficial_nombre, enc: `E${i}`, mz: i + 1, g: 10 }))
  const arbol = agr.agrupar(filas, ['zona'])
  assert.equal(arbol.length, 4)
  assert.equal(arbol.reduce((a, n) => a + n.totales.mz, 0), 28)
  assert.equal(agr.costosPorZona(filas).reduce((a, z) => a + z.gasto, 0), 70)
})

test('labores «Cómo va cada zona»: 2B/2C/3C -> 4 grupos, mismos lotes y atrasadas', async () => {
  const { resumenGlobal } = await import(pathToFileURL(resolve('src/lib/labores/laboresPura.ts')).href)
  const { oficialDe } = indiceDeMapa(MAPA7)
  const catalogo = [{ id: 'A', nombre: 'A', ddt: 3, jornal_mz: 0.8, ciclos: [], variedades: [], zonas: [] }]
  const lotes = NOMBRES7.map((zona, i) => ({ lote: `1001-${i}`, ciclo: 'Ciclo 1', variedad: 'V', zona, area_mz: 10, fecha_siembra: '2026-12-01' }))
  const base = resumenGlobal(lotes, catalogo, [], '2026-12-10')
  const of = resumenGlobal(lotes, catalogo, [], '2026-12-10', (z) => oficialDe(z)?.nombre ?? z ?? 'Sin zona')
  assert.equal(base.porZona.length, 7)
  assert.equal(of.porZona.length, 4)
  for (const k of ['lotes', 'atrasadas', 'hoy']) assert.equal(of.porZona.reduce((a, z) => a + z[k], 0), base.porZona.reduce((a, z) => a + z[k], 0), k)
  assert.equal(of.lotes, base.lotes)
  assert.ok(base.atrasadas > 0, 'el caso tiene atrasadas')
})
