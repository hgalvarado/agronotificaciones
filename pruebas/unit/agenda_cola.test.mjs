import { test } from 'node:test'
import assert from 'node:assert/strict'
import { vaciarCola } from '../../src/lib/agrometricas/colaAgenda.ts'

const p = (ddt, fecha = '2026-12-23') => ({ turno: 't', ddt, fecha, nota: null })

function arnes(inicial, responder) {
  let cola = { ...inicial }
  const enviados = [], guardados = [], rechazos = [], fallos = []
  return {
    cola: () => cola, poner: (k, v) => { cola = { ...cola, [k]: v } }, enviados, guardados, rechazos, fallos,
    correr: () => vaciarCola({
      leer: () => ({ ...cola }), guardar: (c) => { cola = c },
      enviar: async (x) => { enviados.push(x); return responder(x, enviados.length) },
      guardado: (k) => guardados.push(k), rechazado: (m) => rechazos.push(m), fallo: (m) => fallos.push(m),
    }),
  }
}

test('lo marcado mientras se envía sale en la misma pasada', async () => {
  const a = arnes({ 't:1': p(1) }, (_, n) => { if (n === 1) a.poner('t:2', p(2)); return { error: null } })
  await a.correr()
  assert.deepEqual(a.guardados, ['t:1', 't:2'])
  assert.deepEqual(a.cola(), {})
})

test('si se vuelve a tocar durante el envío, se manda lo más nuevo', async () => {
  const a = arnes({ 't:1': p(1, null) }, (_, n) => { if (n === 1) a.poner('t:1', p(1)); return { error: null } })
  await a.correr()
  assert.deepEqual(a.enviados.map((x) => x.fecha), [null, '2026-12-23'])
  assert.deepEqual(a.cola(), {})
})

for (const [nombre, code] of [['sin señal', undefined], ['sesión vencida o sin permiso', '42501']]) {
  test(`${nombre}: no se borra nada`, async () => {
    const a = arnes({ 't:1': p(1), 't:2': p(2) }, () => ({ error: { code, message: 'x' } }))
    await a.correr()
    assert.equal(Object.keys(a.cola()).length, 2)
    assert.equal(a.enviados.length, 1)
    assert.deepEqual(a.fallos, ['x'])
  })
}

test('un dato que nunca va a entrar se quita, se avisa y sigue con las demás', async () => {
  const a = arnes({ 't:1': p(1), 't:2': p(2) }, (x) => ({ error: x.ddt === 1 ? { code: '22023', message: 'DDT no válido' } : null }))
  await a.correr()
  assert.deepEqual(a.rechazos, ['DDT no válido'])
  assert.deepEqual(a.guardados, ['t:2'])
  assert.deepEqual(a.cola(), {})
})
