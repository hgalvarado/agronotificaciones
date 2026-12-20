// Dictado por voz: lo que se habla debe quedar bien escrito (lib/voz/dictado.ts, reglas puras).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const { limpiarFrase, unirDictado, mensajeErrorDictado } = await import(pathToFileURL(resolve('src/lib/voz/dictado.ts')).href)

test('limpiarFrase: mayúscula inicial, punto final y sin espacios de sobra', () => {
  assert.equal(limpiarFrase('  cambié   la banda del motor '), 'Cambié la banda del motor.')
  assert.equal(limpiarFrase('había una fuga de aceite.'), 'Había una fuga de aceite.')
  assert.equal(limpiarFrase('¿se apagó el motor?'), '¿Se apagó el motor?')
  assert.equal(limpiarFrase(''), '')
  assert.equal(limpiarFrase('   '), '')
})

test('limpiarFrase: quita muletillas sueltas al principio o al final, no las que son parte de la frase', () => {
  assert.equal(limpiarFrase('eh cambié el filtro'), 'Cambié el filtro.')
  assert.equal(limpiarFrase('cambié el filtro eh'), 'Cambié el filtro.')
  assert.equal(limpiarFrase('eh'), '')
  assert.equal(limpiarFrase('este motor tiene una fuga'), 'Este motor tiene una fuga.')
})

test('limpiarFrase: la puntuación hablada se vuelve puntuación', () => {
  assert.equal(limpiarFrase('cambié la banda coma el filtro y el aceite'), 'Cambié la banda, el filtro y el aceite.')
  assert.equal(limpiarFrase('quedó funcionando punto'), 'Quedó funcionando.')
})

test('unirDictado: varias frases quedan en un texto corrido con mayúsculas y puntos', () => {
  let t = ''
  t = unirDictado(t, 'se rompió la banda')
  t = unirDictado(t, 'la cambié por una nueva')
  t = unirDictado(t, '')
  assert.equal(t, 'Se rompió la banda. La cambié por una nueva.')
  // si la persona editó con el teclado y dejó sin punto, se cierra antes de seguir
  assert.equal(unirDictado('Cambié la banda', 'y revisé el aceite'), 'Cambié la banda. Y revisé el aceite.')
})

test('mensajeErrorDictado: todos los errores salen en castellano de campo', () => {
  for (const c of ['not-allowed', 'no-speech', 'audio-capture', 'network', 'language-not-supported', 'otro']) assert.ok(mensajeErrorDictado(c).length > 20)
  assert.match(mensajeErrorDictado('network'), /señal/)
})

test('extraerDictado: cada frase final se escribe UNA sola vez aunque el navegador repita la lista completa', async () => {
  const { extraerDictado } = await import(pathToFileURL(resolve('src/lib/voz/dictado.ts')).href)
  const r = (t, f) => ({ isFinal: f, 0: { transcript: t } })
  const vistos = new Set()
  let o = extraerDictado([r('hola', false)], vistos)
  assert.deepEqual(o, { nuevas: [], parcial: 'hola' })
  o = extraerDictado([r('hola probando', true)], vistos)
  assert.deepEqual(o.nuevas, ['hola probando'])
  // Chrome en Android vuelve a entregar desde la primera: no debe duplicarse lo ya escrito
  o = extraerDictado([r('hola probando', true), r('cambié la banda', true)], vistos)
  assert.deepEqual(o.nuevas, ['cambié la banda'])
  o = extraerDictado([r('hola probando', true), r('cambié la banda', true), r('y revisé', false)], vistos)
  assert.deepEqual(o, { nuevas: [], parcial: 'y revisé' })
})
