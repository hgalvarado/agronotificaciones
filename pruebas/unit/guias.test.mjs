import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Guías con globitos: frases cortas (la gente lee poco), formularios que usan una guía que existe y botones señalados que existen en el código.
const src = readFileSync('src/lib/ayuda/guias.ts', 'utf8')
function archivos(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? archivos(p) : /\.tsx?$/.test(n) ? [p] : []
  })
}
const todos = archivos('src/components').map((p) => [p, readFileSync(p, 'utf8')])

test('guías: cada globito es una frase corta', () => {
  const textos = [...src.matchAll(/texto: '([^']+)'/g)].map((m) => m[1])
  assert.ok(textos.length >= 30)
  for (const t of textos) assert.ok(t.length >= 8 && t.length <= 45, `globito fuera de rango (${t.length}): ${t}`)
})

test('guías: los formularios usan guías que existen', () => {
  const ids = new Set([...src.matchAll(/^  ([a-z_]+): \{$/gm)].map((m) => m[1]))
  const usados = new Set()
  for (const [, t] of todos) {
    for (const m of t.matchAll(/guia[=:] ?\{\{? ?id: '([a-z_]+)'/g)) usados.add(m[1])
    for (const m of t.matchAll(/<GuiaPaso id="([a-z_]+)"/g)) usados.add(m[1])
  }
  assert.ok(usados.size >= 8)
  for (const u of usados) assert.ok(ids.has(u), `falta la guía «${u}»`)
})

test('guías: los pasos de los asistentes de Fertirriego existen', () => {
  const pasos = { recibir: ['quien', 'que', 'envases', 'revisa'], aplicar: ['ddt', 'productos', 'horas', 'revisa'], contar: ['productos', 'envases', 'revisa'] }
  for (const [id, lista] of Object.entries(pasos)) {
    const bloque = src.slice(src.indexOf(`  ${id}: {`))
    for (const p of lista) assert.ok(new RegExp(`\\b${p}: \\[`).test(bloque), `falta ${id}.${p}`)
  }
})

test('guías: cada botón o campo señalado existe en el código (si se renombra, esta prueba avisa)', () => {
  const sel = new Set([...src.matchAll(/objetivo: '\[(data-[a-z-]+)/g)].map((m) => m[1]))
  const texto = todos.map(([, t]) => t).join('\n')
  for (const s of sel) assert.ok(texto.includes(s), `ningún componente tiene ${s}`)
})

test('guías: Inyección queda fuera (se rediseña aparte)', () => {
  assert.ok(!/inyeccion|Inyecci/i.test(src.replace(/\/\*\*[\s\S]*?\*\//, '')))
})
