// Pruebas del vigilante de versión de acceso (cuándo consultar y cómo comparar). Correr: node --test pruebas/unit/vigilante_version.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { crearVigilanteVersion } = await import(pathToFileURL(resolve('src/lib/navegacion/vigilanteVersion.ts')).href)

const c = (ahora, motivo = 'ruta', extra = {}) => ({ ahora, visible: true, enLinea: true, motivo, ...extra })

test('sin versión inicial (la función no está instalada) nunca consulta', () => {
  const v = crearVigilanteVersion(null)
  for (const motivo of ['ruta', 'foco', 'reloj']) assert.equal(v.debeConsultar(c(1_000_000, motivo)), false)
})

test('con la pestaña oculta o sin red no consulta', () => {
  const v = crearVigilanteVersion(5)
  assert.equal(v.debeConsultar(c(1_000_000, 'foco', { visible: false })), false)
  assert.equal(v.debeConsultar(c(1_000_000, 'foco', { enLinea: false })), false)
  assert.equal(v.debeConsultar(c(1_000_000, 'foco')), true) // no quedó «en curso» por las negativas
})

test('el reloj consulta cada 30 s, ni un ms antes', () => {
  const v = crearVigilanteVersion(5, { desde: 0 })
  assert.equal(v.debeConsultar(c(29_999, 'reloj')), false)
  assert.equal(v.debeConsultar(c(30_000, 'reloj')), true)
})

test('ruta y foco respetan 5 s entre consultas (anti-ráfaga al navegar)', () => {
  const v = crearVigilanteVersion(5, { desde: 0 })
  assert.equal(v.debeConsultar(c(4_999, 'ruta')), false)
  assert.equal(v.debeConsultar(c(5_000, 'ruta')), true)
  v.resultado(5, 5_000)
  assert.equal(v.debeConsultar(c(9_999, 'foco')), false)
  assert.equal(v.debeConsultar(c(10_000, 'foco')), true)
})

test('igual y cambio: el cambio se avisa una vez y la versión conocida se actualiza', () => {
  const v = crearVigilanteVersion(7, { desde: 0 })
  assert.equal(v.debeConsultar(c(6_000)), true)
  assert.equal(v.resultado(7, 6_000), 'igual')
  assert.equal(v.debeConsultar(c(12_000)), true)
  assert.equal(v.resultado(8, 12_000), 'cambio')
  assert.equal(v.conocida(), 8)
  assert.equal(v.debeConsultar(c(18_000)), true)
  assert.equal(v.resultado(8, 18_000), 'igual')
})

test('un fallo duplica la espera por cada fallo seguido, con tope, y un acierto la reinicia', () => {
  const v = crearVigilanteVersion(5, { desde: 0 })
  assert.equal(v.debeConsultar(c(5_000)), true)
  assert.equal(v.resultado(null, 5_000), 'fallo')
  assert.equal(v.debeConsultar(c(14_999)), false) // 5 000 × 2^1 = 10 000 desde el fallo
  assert.equal(v.debeConsultar(c(15_000)), true)
  assert.equal(v.resultado(null, 15_000), 'fallo')
  assert.equal(v.debeConsultar(c(34_999)), false) // 5 000 × 2^2 = 20 000
  assert.equal(v.debeConsultar(c(35_000)), true)
  v.resultado(5, 35_000)
  assert.equal(v.debeConsultar(c(40_000)), true) // acierto: vuelve a 5 s
  let t = 40_000
  for (let i = 0; i < 12; i++) {
    v.resultado(null, t)
    t += 300_000
    assert.equal(v.debeConsultar(c(t)), true, 'nunca espera más del tope (300 s)')
  }
})

test('el reloj, tras un fallo, no consulta antes que su periodo', () => {
  const v = crearVigilanteVersion(5, { desde: 0 })
  assert.equal(v.debeConsultar(c(30_000, 'reloj')), true)
  v.resultado(null, 30_000)
  assert.equal(v.debeConsultar(c(59_999, 'reloj')), false)
  assert.equal(v.debeConsultar(c(60_000, 'reloj')), true)
})

test('sincronizar cambia la versión conocida; sincronizar(null) apaga', () => {
  const v = crearVigilanteVersion(5, { desde: 0 })
  v.sincronizar(12)
  assert.equal(v.conocida(), 12)
  assert.equal(v.debeConsultar(c(6_000)), true)
  v.resultado(12, 6_000)
  v.sincronizar(null)
  assert.equal(v.conocida(), null)
  assert.equal(v.debeConsultar(c(1_000_000)), false)
})

test('no se solapa: mientras una consulta sigue en curso, ninguna otra va', () => {
  const v = crearVigilanteVersion(5, { desde: 0 })
  assert.equal(v.debeConsultar(c(6_000)), true)
  assert.equal(v.debeConsultar(c(1_000_000, 'foco')), false)
  v.resultado(5, 1_000_001)
  assert.equal(v.debeConsultar(c(1_006_001, 'foco')), true)
})

test('al crearlo con `desde` no consulta de inmediato (el layout acaba de leer la versión)', () => {
  const v = crearVigilanteVersion(5, { desde: 1_000 })
  assert.equal(v.debeConsultar(c(2_000, 'ruta')), false)
  assert.equal(v.debeConsultar(c(6_000, 'ruta')), true)
})
