// Pruebas del menú «Campo» (fichas por permiso).
// Correr: node --test pruebas/unit/campo_fichas.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const { fichasCampo } = await import(pathToFileURL(resolve('src/lib/campo/fichas.ts')).href)

test('sin permisos no hay fichas', () => {
  assert.deepEqual(fichasCampo(() => false), [])
})

test('solo Fertirriego', () => {
  const f = fichasCampo((p) => p === 'fertirriego')
  assert.equal(f.length, 1)
  assert.equal(f[0].ruta, '/fertirriego')
})

test('ambas, en orden Fertirriego y AgroMétricas', () => {
  const f = fichasCampo((p, a) => a === 'ver' && (p === 'fertirriego' || p === 'agrometricas'))
  assert.deepEqual(f.map((x) => x.ruta), ['/fertirriego', '/agrometricas/parametros'])
})

test('solo cuenta la acción «ver»', () => {
  assert.deepEqual(fichasCampo((_p, a) => a === 'editar'), [])
})

test('Motores y combustible: ficha propia, entre Inyección y AgroMétricas', () => {
  const f = fichasCampo((p, a) => a === 'ver' && ['fertirriego', 'inyeccion', 'motores', 'agrometricas'].includes(p))
  assert.deepEqual(f.map((x) => x.ruta), ['/fertirriego', '/inyeccion', '/motores', '/agrometricas/parametros'])
  assert.equal(f[2].nombre, 'Motores y combustible')
})

test('Inyección: ficha propia, entre Fertirriego y AgroMétricas', () => {
  const f = fichasCampo((p, a) => a === 'ver' && ['fertirriego', 'inyeccion', 'agrometricas'].includes(p))
  assert.deepEqual(f.map((x) => x.ruta), ['/fertirriego', '/inyeccion', '/agrometricas/parametros'])
  assert.equal(f[1].nombre, 'Inyección')
})

test('«Ver registros» (sql/158) abre solo la ficha Registros, sin la captura', () => {
  const f = fichasCampo((p, a) => p === 'agrometricas' && a === 'ver_registros')
  assert.deepEqual(f.map((x) => x.ruta), ['/agrometricas/registros'])
})

test('Análisis de extractor y savia: pantalla propia; abre con ver, ver_resultados, registrar, configurar o mi_agenda (sin ficha aparte)', () => {
  for (const accion of ['ver', 'ver_resultados', 'registrar', 'configurar', 'mi_agenda']) {
    const f = fichasCampo((p, a) => p === 'agrometricas_analisis' && a === accion)
    assert.deepEqual(f.map((x) => x.ruta), ['/agrometricas/analisis'], accion)
  }
})
