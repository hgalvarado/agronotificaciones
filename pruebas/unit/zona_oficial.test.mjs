// Pruebas de las zonas oficiales (agrupación de reportes).
// Correr: node --test pruebas/unit/zona_oficial.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const { zonaOficialId, indiceDeZonas } = await import(pathToFileURL(resolve('src/lib/zonas/oficial.ts')).href)

test('sin zona_oficial_id devuelve la propia', () => {
  assert.equal(zonaOficialId({ id: 'a' }), 'a')
  assert.equal(zonaOficialId({ id: 'a', zona_oficial_id: null }), 'a')
  assert.equal(zonaOficialId({ id: 'a', zona_oficial_id: '' }), 'a')
})

test('con zona_oficial_id devuelve la oficial', () => {
  assert.equal(zonaOficialId({ id: 'a', zona_oficial_id: 'b' }), 'b')
})

test('indiceDeZonas resuelve por id y por nombre', () => {
  const { oficialDe } = indiceDeZonas([
    { id: '1', nombre: 'Zona-3A', responsable: 'Ana' },
    { id: '2', nombre: 'Zona-2B', zona_oficial_id: '1' },
    { id: '3', nombre: 'Zona-1' },
  ])
  assert.deepEqual(oficialDe('2'), { id: '1', nombre: 'Zona-3A', responsable: 'Ana' })
  assert.equal(oficialDe('Zona-2B').id, '1')
  assert.equal(oficialDe('3').nombre, 'Zona-1')
  assert.equal(oficialDe('nope'), null)
  assert.equal(oficialDe(null), null)
})

test('fusionarPorOficial suma por oficial y etapa y recalcula el %', async () => {
  const { fusionarPorOficial } = await import(pathToFileURL(resolve('src/lib/zonas/oficial.ts')).href)
  const { oficialDe } = indiceDeZonas([
    { id: '1', nombre: 'Zona-3A', responsable: 'Ana' },
    { id: '2', nombre: 'Zona-2B', zona_oficial_id: '1', responsable: 'Beto' },
    { id: '4', nombre: 'Zona-2A' },
    { id: '5', nombre: 'Zona-2C', zona_oficial_id: '4', responsable: 'Carla' },
  ])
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
  assert.equal(b.encargado, 'Carla')
})

test('fusionarPorOficial sin % (sin labor) lo deja nulo', async () => {
  const { fusionarPorOficial } = await import(pathToFileURL(resolve('src/lib/zonas/oficial.ts')).href)
  const r = fusionarPorOficial([{ zona: 'X', encargado: null, etapa: 1, area_plan: 3, mz_avance: 0, pct_avance: null }], () => null)
  assert.equal(r[0].pct_avance, null)
  assert.equal(r[0].zona, 'X')
})
