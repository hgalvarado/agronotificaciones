// Pruebas de las operaciones puras del árbol del diseñador de menú. Correr: node --test pruebas/unit/arbol_menu.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { soltarNodo, agregarPantallas, FIN_RAIZ, finDe } = await import(pathToFileURL(resolve('src/lib/navegacion/arbolMenu.ts')).href)

const p = (uid, destino = uid) => ({ tipo: 'pantalla', uid, destino })
const g = (uid, ...hijos) => ({ tipo: 'grupo', uid, etiqueta: uid, hijos })
const forma = (ns) => ns.map((n) => (n.tipo === 'grupo' ? `${n.uid}[${n.hijos.map((h) => h.uid).join(',')}]` : n.uid)).join(' ')

test('una pantalla suelta se suelta sobre otra y queda justo antes', () => {
  assert.equal(forma(soltarNodo([p('a'), p('b'), p('c')], 'c', 'a')), 'c a b')
})

test('pantalla de un grupo sobre una suelta: sale del grupo y queda antes de ella', () => {
  assert.equal(forma(soltarNodo([g('G', p('a'), p('b')), p('c')], 'a', 'c')), 'G[b] a c')
})

test('pantalla suelta sobre la cabecera de un grupo: entra al final del grupo', () => {
  assert.equal(forma(soltarNodo([p('a'), g('G', p('b'))], 'a', 'G')), 'G[b,a]')
})

test('pantalla sobre otra dentro de un grupo: se inserta antes, en ese grupo', () => {
  assert.equal(forma(soltarNodo([p('a'), g('G', p('b'), p('c'))], 'a', 'c')), 'G[b,a,c]')
})

test('pantalla al final de un grupo o al final del menú con las zonas de fin', () => {
  assert.equal(forma(soltarNodo([g('G', p('a'), p('b')), p('c')], 'a', finDe('G'))), 'G[b,a] c')
  assert.equal(forma(soltarNodo([g('G', p('a')), p('c')], 'a', FIN_RAIZ)), 'G[] c a')
})

test('un grupo se reordena entre los de arriba y nunca entra en otro grupo', () => {
  assert.equal(forma(soltarNodo([g('G1', p('a')), g('G2', p('b'))], 'G2', 'G1')), 'G2[b] G1[a]')
  assert.equal(forma(soltarNodo([g('G1', p('a')), g('G2', p('b'))], 'G1', 'b')), 'G1[a] G2[b]')
  assert.equal(forma(soltarNodo([g('G1', p('a')), g('G2', p('b'))], 'G1', FIN_RAIZ)), 'G2[b] G1[a]')
})

test('soltar sobre sí mismo o sobre algo que no existe no cambia nada', () => {
  const ns = [p('a'), g('G', p('b'))]
  assert.equal(soltarNodo(ns, 'a', 'a'), ns)
  assert.equal(soltarNodo(ns, 'a', 'zzz'), ns)
  assert.equal(soltarNodo(ns, 'zzz', 'a'), ns)
})

test('soltar una pantalla sobre su propio grupo vacío o el último de su grupo no la pierde', () => {
  assert.equal(forma(soltarNodo([g('G', p('a'))], 'a', 'G')), 'G[a]')
  assert.equal(forma(soltarNodo([g('G', p('a'), p('b'))], 'a', finDe('G'))), 'G[b,a]')
})

test('agregarPantallas: varias de una vez al final del grupo o del menú, sin repetir las que ya están', () => {
  const ns = [p('a', 'x'), g('G', p('b', 'y'))]
  let n = 0
  const nuevoUid = () => `n${++n}`
  assert.equal(forma(agregarPantallas(ns, ['y', 'z', 'w'], 'G', nuevoUid)), 'a G[b,n1,n2]')
  assert.deepEqual(agregarPantallas(ns, ['z'], null, nuevoUid).at(-1).destino, 'z')
  assert.equal(agregarPantallas(ns, ['x', 'y'], null, nuevoUid), ns)
})

test('agregarPantallas: un grupo que ya no existe manda las pantallas al final del menú', () => {
  const ns = [p('a', 'x')]
  assert.equal(forma(agregarPantallas(ns, ['z'], 'NOEXISTE', () => 'n1')), 'a n1')
})
