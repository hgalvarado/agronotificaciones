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
