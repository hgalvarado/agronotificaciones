import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { TEMAS } from '../../src/lib/asistente/temas.ts'
import { armarIndice, claveDuda, responder } from '../../src/lib/asistente/buscar.ts'

const indice = armarIndice(TEMAS)
const casos = readFileSync(new URL('./fixtures/asistente_frases.txt', import.meta.url), 'utf8')
  .split(/\r?\n/).filter((l) => l && !l.startsWith('#')).map((l) => l.split('|'))

export function medir() {
  const m = { directas: 0, ofrecidas: 0, noSupo: [], equivocadas: [], inventadas: [], dudaDeNada: [] }
  for (const [esperado, frase] of casos) {
    const r = responder(indice, frase)
    if (esperado === '-') {
      if (r.tipo === 'seguro') m.inventadas.push(`${frase} → ${r.tema.id}`)
      else if (r.tipo === 'duda') m.dudaDeNada.push(frase)
    } else if (r.tipo === 'seguro') {
      if (r.tema.id === esperado) m.directas++
      else m.equivocadas.push(`${frase} → ${r.tema.id} (era ${esperado})`)
    } else if (r.tipo === 'duda' && r.opciones.some((t) => t.id === esperado)) m.ofrecidas++
    else m.noSupo.push(`${frase} (era ${esperado}) ${r.tipo === 'duda' ? r.opciones.map((t) => t.id) : 'no_se'}`)
  }
  return m
}

test('contesta lo que sabe y casi nunca se equivoca', () => {
  const m = medir()
  const sabidas = casos.filter(([e]) => e !== '-').length
  console.log(`preguntas ${sabidas}: directas ${m.directas}, ofrecidas ${m.ofrecidas}, sin acertar ${m.noSupo.length}, equivocadas ${m.equivocadas.length}`)
  console.log(`ajenas ${casos.length - sabidas}: inventadas ${m.inventadas.length}, ofreció opciones ${m.dudaDeNada.length}`)
  if (process.env.VER) console.log(m)
  assert.ok((m.directas + m.ofrecidas) / sabidas >= 0.9, 'aciertos bajo 90 %')
  assert.ok(m.equivocadas.length <= 3, m.equivocadas.join('\n'))
  assert.ok(m.inventadas.length <= 1, m.inventadas.join('\n'))
})

test('las preguntas del usuario se contestan directo', () => {
  const casos = [
    ['como hago una recepcion', 'recibir'], ['como aplico un producto', 'aplicar'], ['como anulo un registro', 'anular'],
    ['como elimino un dato', 'anular'], ['como lo cambio', 'corregir'], ['donde va lo de inyeccion', 'iny-donde'],
    ['donde va lo de los parametristas', 'parametros'], ['quien va meter los turnos', 'producto-falta'], ['donde cambio la fecha', 'fecha'],
  ]
  const fallan = casos.flatMap(([q, id]) => {
    const r = responder(indice, q)
    return r.tipo === 'seguro' && r.tema.id === id ? [] : [`${q}: ${r.tipo} ${r.tipo === 'seguro' ? r.tema.id : r.tipo === 'duda' ? r.opciones.map((t) => t.id) : ''}`]
  })
  assert.deepEqual(fallan, [])
  const aqui = (q, m, p) => responder(indice, q, m, p).tema?.id
  assert.equal(aqui('para que sirve esta pantalla', 'fertirriego', 'bitacora'), 'bitacora')
  assert.equal(aqui('como me meto aqui', 'motores'), 'mot-pantallas')
  assert.equal(aqui('que es esto', undefined), 'que-es')
})

test('toda pregunta del asistente se encuentra a sí misma', () => {
  for (const t of TEMAS) {
    const r = responder(indice, t.pregunta)
    const ids = r.tipo === 'seguro' ? [r.tema.id] : r.tipo === 'duda' ? r.opciones.map((x) => x.id) : []
    assert.ok(ids.includes(t.id), `${t.id}: ${ids}`)
  }
})

test('lo que respondió el administrador le gana a la respuesta fija', () => {
  const fija = TEMAS.find((t) => t.id === 'recibir')
  const con = armarIndice([...TEMAS, { id: 'a:1', modulo: 'general', pregunta: fija.pregunta, otras: [], pasos: ['Así.'] }])
  assert.equal(responder(con, fija.pregunta).tema?.id, 'a:1')
})

test('los botones citados entre «» existen en las pantallas', () => {
  const codigo = fuentes('src').join('\n')
  const delNavegador = ['Instalar aplicación', 'Agregar a la pantalla principal']
  const faltan = []
  for (const t of TEMAS)
    for (const p of t.pasos)
      for (const [, cita] of p.matchAll(/«([^»]+)»/g)) {
        const texto = cita.replace(/^A cargo.*/, 'A cargo')
        if (!delNavegador.includes(cita) && !codigo.includes(texto)) faltan.push(`${t.id}: «${cita}»`)
      }
  assert.deepEqual(faltan, [])
})

test('las preguntas iguales dichas distinto comparten clave', () => {
  assert.equal(claveDuda('¿Cuánto me pagan?'), claveDuda('cuanto me pagan'))
})

function fuentes(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === 'asistente' ? [] : fuentes(`${dir}/${e.name}`)) : e.name.endsWith('.tsx') || e.name.endsWith('.ts') ? [readFileSync(`${dir}/${e.name}`, 'utf8')] : [])
}

test('lo que se cita existe: rutas, pestañas, botones e ids', () => {
  const codigo = fuentes('src').join('\n')
  assert.equal(new Set(TEMAS.map((t) => t.id)).size, TEMAS.length, 'ids repetidos')
  for (const t of TEMAS) {
    if (t.ir) assert.ok(existsSync(`src/app/(app)${t.ir}/page.tsx`) || t.ir === '/plan/APS', `${t.id}: ruta ${t.ir}`)
    for (const s of [...(t.abrir ?? []), t.senalar].filter(Boolean)) {
      const [, atributo, valor] = s.match(/\[(data-[a-z-]+)(?:="([^"]+)")?\]/)
      if (atributo === 'data-pestana') assert.ok(codigo.includes(`'${valor}'`), `${t.id}: pestaña ${valor}`)
      else if (atributo === 'data-accion') assert.ok(codigo.includes(`accion="${valor}"`) || codigo.includes(`data-accion="${valor}"`), `${t.id}: botón ${valor}`)
      else if (atributo === 'data-pestanas' || atributo === 'data-segmentos') assert.ok(codigo.includes(`datos="${valor}"`) || codigo.includes(`data="${valor}"`), `${t.id}: ${s}`)
      else assert.ok(codigo.includes(atributo), `${t.id}: ${s}`)
    }
  }
})
