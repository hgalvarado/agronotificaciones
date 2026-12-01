// «Usuario (AGL)» (sql/174): normalización, validación y freno de intentos.
// Correr: node --test pruebas/unit/usuario_alias.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const alias = await import(pathToFileURL(resolve('src/lib/usuarios/alias.ts')).href)
const { FrenoIntentos } = await import(pathToFileURL(resolve('src/lib/auth/frenoIntentos.ts')).href)

test('normalizar: recorta y pasa a minúsculas; null/undefined = vacío', () => {
  assert.equal(alias.normalizarUsuario('  PEstrella '), 'pestrella')
  assert.equal(alias.normalizarUsuario(null), '')
  assert.equal(alias.normalizarUsuario(undefined), '')
})

test('esCorreo: basta la «@»', () => {
  assert.equal(alias.esCorreo('pedroestrella@agl.com'), true)
  assert.equal(alias.esCorreo('pestrella'), false)
  assert.equal(alias.esCorreo(''), false)
})

test('problemaUsuario: válidos', () => {
  for (const v of ['', '   ', 'pestrella', 'PEstrella', 'a.b_c-1', 'abc', 'a'.repeat(40), 'juan.perez2']) {
    assert.equal(alias.problemaUsuario(v), null, v)
  }
})

test('problemaUsuario: inválidos con su motivo', () => {
  assert.match(alias.problemaUsuario('ab'), /Mínimo 3/)
  assert.match(alias.problemaUsuario('a'.repeat(41)), /Máximo 40/)
  assert.match(alias.problemaUsuario('pedro@agl.com'), /@/)
  assert.match(alias.problemaUsuario('pedro estrella'), /espacios/)
  assert.match(alias.problemaUsuario('peña'), /Solo letras/)
  assert.match(alias.problemaUsuario('josé'), /Solo letras/)
  assert.match(alias.problemaUsuario('a/b'), /Solo letras/)
})

test('misma regla que la base: PATRON_USUARIO', () => {
  assert.equal(alias.PATRON_USUARIO.source, '^[a-z0-9._-]{3,40}$')
})

test('usuarioParaGuardar: minúsculas, vacío = null, lanza si no vale', () => {
  assert.equal(alias.usuarioParaGuardar(' PEstrella '), 'pestrella')
  assert.equal(alias.usuarioParaGuardar(''), null)
  assert.equal(alias.usuarioParaGuardar(undefined), null)
  assert.throws(() => alias.usuarioParaGuardar('pe'))
  assert.throws(() => alias.usuarioParaGuardar('p@x'))
})

test('mensajeUsuarioDuplicado: traduce solo los errores de la 174', () => {
  assert.equal(
    alias.mensajeUsuarioDuplicado({ code: '23505', message: 'duplicate key value violates unique constraint "perfiles_usuario_unico"' }),
    'Ese usuario ya lo usa otra persona.'
  )
  assert.match(alias.mensajeUsuarioDuplicado({ code: '23514', message: 'violates check constraint "perfiles_usuario_formato"' }), /formato/)
  assert.equal(alias.mensajeUsuarioDuplicado({ code: '23505', message: 'perfiles_pkey' }), null)
  assert.equal(alias.mensajeUsuarioDuplicado(null), null)
})

test('freno: bloquea al llegar al máximo dentro de la ventana y se libera después', () => {
  const f = new FrenoIntentos({ maxFallas: 3, ventanaMs: 1000 })
  assert.equal(f.bloqueado('ip|u', 0), false)
  f.registrarFalla('ip|u', 0)
  f.registrarFalla('ip|u', 100)
  assert.equal(f.bloqueado('ip|u', 200), false)
  f.registrarFalla('ip|u', 200)
  assert.equal(f.bloqueado('ip|u', 300), true)
  assert.equal(f.bloqueado('otra', 300), false)
  // Pasada la ventana de las primeras fallas, se libera
  assert.equal(f.bloqueado('ip|u', 1150), false)
})

test('freno: limpiar borra las fallas; el tope de claves no deja crecer la memoria', () => {
  const f = new FrenoIntentos({ maxFallas: 1, ventanaMs: 1000 }, 2)
  f.registrarFalla('a', 0)
  assert.equal(f.bloqueado('a', 1), true)
  f.limpiar('a')
  assert.equal(f.bloqueado('a', 1), false)
  f.registrarFalla('x', 0)
  f.registrarFalla('y', 0)
  f.registrarFalla('z', 0) // se olvida la más vieja (x)
  assert.equal(f.bloqueado('x', 1), false)
  assert.equal(f.bloqueado('z', 1), true)
})
