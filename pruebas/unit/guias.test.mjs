import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Cada globito: una frase corta (la gente lee poco) y cada paso de cada formulario tiene su guía.
const src = readFileSync('src/lib/ayuda/guias.ts', 'utf8')

test('guías: cada globito es una frase corta', () => {
  const textos = [...src.matchAll(/texto: '([^']+)'/g)].map((m) => m[1])
  assert.ok(textos.length >= 10)
  for (const t of textos) assert.ok(t.length >= 8 && t.length <= 45, `globito fuera de rango (${t.length}): ${t}`)
})

test('guías: los pasos de los formularios existen en la guía', () => {
  const pasos = { recibir: ['quien', 'que', 'envases', 'revisa'], aplicar: ['ddt', 'productos', 'horas', 'revisa'], contar: ['productos', 'envases', 'revisa'] }
  for (const [id, lista] of Object.entries(pasos)) {
    const bloque = src.slice(src.indexOf(`  ${id}: {`))
    for (const p of lista) assert.ok(new RegExp(`\\b${p}: \\[`).test(bloque), `falta ${id}.${p}`)
  }
})
