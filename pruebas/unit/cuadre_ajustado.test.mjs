// Observación CUADRE_AJUSTADO (190). Correr: node --test pruebas/unit/cuadre_ajustado.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const C = await import(pathToFileURL(resolve('src/lib/campo/cuadreAjustado.ts')).href)

test('lee tanque y galones con signo', () => {
  assert.deepEqual(C.leerCuadreAjustado('CUADRE_AJUSTADO|Tanque A|-100.00'), { tanque: 'Tanque A', gal: -100 })
  assert.deepEqual(C.leerCuadreAjustado('CUADRE_AJUSTADO|T|12.5'), { tanque: 'T', gal: 12.5 })
})
test('ignora lo que no es esa observación o viene dañado', () => {
  assert.equal(C.leerCuadreAjustado('SALDO_NEGATIVO'), null)
  assert.equal(C.leerCuadreAjustado('CUADRE_AJUSTADO'), null)
  assert.equal(C.leerCuadreAjustado('CUADRE_AJUSTADO|T|x'), null)
  assert.equal(C.leerCuadreAjustado('CUADRE_AJUSTADO||5'), null)
})
test('texto corto con signo y aviso al supervisor', () => {
  assert.match(C.textoCuadreAjustado({ tanque: 'A', gal: -100 }), /^Se ajustó el tanque A: .100 gal\. Avisamos al supervisor\.$/)
  assert.match(C.textoCuadreAjustado({ tanque: 'A', gal: 2.5 }), /\+2[.,]5 gal/)
})
