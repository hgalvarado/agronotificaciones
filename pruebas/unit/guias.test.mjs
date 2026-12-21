import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Cada paso de cada guía tiene un texto corto; cada formulario con guía usa un paso que existe en la guía.
const src = readFileSync('src/lib/ayuda/guias.ts', 'utf8')

test('guías: cada paso tiene texto y no es largo', () => {
  const textos = [...src.matchAll(/texto: '([^']+)'/g)].map((m) => m[1])
  assert.ok(textos.length >= 10)
  for (const t of textos) assert.ok(t.length > 20 && t.length < 220, `texto fuera de rango: ${t}`)
})

test('guías: los pasos de los formularios existen en la guía', () => {
  const pasos = { recibir: ['quien', 'que', 'envases', 'revisa'], aplicar: ['ddt', 'productos', 'horas', 'revisa'], contar: ['productos', 'envases', 'revisa'] }
  for (const [id, lista] of Object.entries(pasos)) {
    const bloque = src.slice(src.indexOf(`  ${id}: {`))
    for (const p of lista) assert.ok(new RegExp(`\\b${p}: \\{`).test(bloque), `falta ${id}.${p}`)
  }
})
