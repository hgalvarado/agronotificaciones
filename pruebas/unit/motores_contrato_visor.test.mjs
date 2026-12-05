// 194 · PRUEBA DE CONTRATO: el teléfono (lib/motores/cuadre.ts) reproduce EXACTAMENTE lo que calcula la base en cada escenario.
// Los escenarios y los valores esperados los escribe la base: pruebas/sql/194_contrato_visor.sql → fixtures/motores_contrato_visor.json
// (regenerar cuando cambie la regla en SQL o en TS). Correr: node --test pruebas/unit/motores_contrato_visor.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const C = await import(pathToFileURL(resolve('src/lib/motores/cuadre.ts')).href)
const casos = JSON.parse(readFileSync(resolve('pruebas/unit/fixtures/motores_contrato_visor.json'), 'utf8'))

const n = (v) => (v === null || v === undefined ? null : Math.round(Number(v) * 100) / 100)
const normal = (e) => ({ ...e, devoluciones: e.devoluciones ?? [], tanques_sin_motor: e.tanques_sin_motor ?? [] })

test('hay escenarios (la base los generó)', () => {
  assert.ok(casos.length >= 12, `solo ${casos.length} escenarios`)
  for (const c of casos) assert.match(c.resultado, /^ACEPTADO/, `${c.nombre}: ${c.mensaje}`)
})

for (const c of casos) {
  test(`contrato · ${c.nombre}`, () => {
    const antes = normal(c.antes)
    const tanque = antes.tanques[0].id
    const op = { id: c.op.id, tipo: c.op.tipo, datos: c.op.datos }
    const r = C.predecir(C.libroBajado(antes), op)
    const sql = c.despues
    const e = r.explicacion
    // 1) saldo y cuadre después
    assert.equal(n(r.libro.saldos.get(tanque)), n(sql.saldo), 'saldo después')
    const cu = C.cuadreLibro(r.libro, tanque)
    assert.equal(n(cu.esperado), n(sql.esperado), 'visor esperado')
    assert.equal(n(cu.diferencia), n(sql.diferencia), 'diferencia')
    // 2) la explicación (mismas cifras que la alerta y el aviso)
    const x = sql.explicacion
    assert.equal(n(e.saldo_antes), n(x.saldo_antes), 'saldo antes')
    assert.equal(n(e.saldo_despues), n(x.saldo_despues), 'saldo después (explicación)')
    assert.equal(n(e.cambio), n(x.cambio), 'cambio')
    assert.equal(n(e.recibido), n(x.recibido ?? 0), 'recibido')
    assert.equal(n(e.dentro_visor), n(x.dentro_visor ?? 0), 'dentro del visor')
    if (!Number.isNaN(e.ajuste)) assert.equal(n(e.ajuste), n(x.ajuste), 'ajuste neto')
    assert.equal(n(e.visor), n(x.visor), 'visor')
    assert.equal(e.visor_fecha ?? null, x.visor_fecha ?? null, 'fecha del visor')
    assert.equal(n(e.diferencia), n(x.diferencia), 'diferencia (explicación)')
    // 3) el mismo texto que la base (con los datos de la base y con los del teléfono)
    assert.equal(C.textoExplicacion(C.leerExplicacion(x)), sql.texto, 'texto con los datos de la base')
    if (!Number.isNaN(e.ajuste)) {
      assert.equal(C.textoExplicacion({ ...e, tanque: x.tanque, verbo: x.verbo, autor: x.autor ?? null, a_nombre_de: x.a_nombre_de ?? null }), sql.texto, 'texto con las cifras del teléfono')
    }
    // 4) el visor inicial que se propone (hoy y mañana), con lo que baja después y con lo que predijo el teléfono
    const despues = normal(sql.estado)
    const manana = new Date(Date.parse(`${c.hoy}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    for (const [f, esperado] of [[c.hoy, sql.propuesto_hoy], [manana, sql.propuesto_manana]]) {
      assert.equal(n(C.visorInicialPropuesto(despues, tanque, f)?.visor), n(esperado), `visor propuesto ${f} (bajado)`)
      assert.equal(n(C.visorInicialPropuesto(r.libro.estado, tanque, f)?.visor), n(esperado), `visor propuesto ${f} (predicho)`)
    }
    // 5) el visor inicial que DEBÍA tener cada registro (señales VISOR_FALTA/SOBRA del Historial)
    for (const [id, v] of Object.entries(sql.esperados_ini)) {
      const reg = despues.registros.find((z) => z.id === id)
      assert.ok(reg, `registro ${id} en el estado`)
      assert.equal(n(C.visorIniEsperado(despues, reg)), n(v), `visor inicial esperado de ${reg.fecha}`)
    }
  })
}

test('S3c · corregir solo el RPM: ajuste neto 0, sin aviso de visor, la alerta no se reabre', () => {
  const s3a = casos.find((c) => c.nombre.startsWith('S3a'))
  const s3c = casos.find((c) => c.nombre.startsWith('S3c'))
  assert.equal(n(s3c.despues.ajuste_neto), 0)
  assert.deepEqual(s3c.observaciones, ['CORREGIDO'])
  assert.deepEqual(s3c.despues.alerta, s3a.despues.alerta)
})

test('S1 · recepción atrasada: queda dentro del visor de su día (orden -infinity) y el día siguiente sigue sin hueco', () => {
  const s1 = casos.find((c) => c.nombre.startsWith('S1'))
  const rec = s1.despues.estado.recepciones.find((z) => z.id === s1.op.id)
  assert.equal(rec.orden_visor, '-infinity')
  for (const v of Object.entries(s1.despues.esperados_ini)) {
    const reg = s1.despues.estado.registros.find((z) => z.id === v[0])
    assert.equal(n(v[1]), n(reg.visor_ini), `sin hueco el ${reg.fecha}`)
  }
})

test('fecha propuesta: nunca un día que ya tiene registro', () => {
  assert.equal(C.fechaPropuesta(new Set(['2026-12-03']), '2026-12-05', '2026-12-04'), '2026-12-04')
  assert.equal(C.fechaPropuesta(new Set(['2026-12-04']), '2026-12-05', '2026-12-04'), '2026-12-05')
  assert.equal(C.fechaPropuesta(new Set(['2026-12-04', '2026-12-05']), '2026-12-05', '2026-12-04'), null)
})

test('frase de la diferencia: un solo signo («faltan» = el visor marca menos que el sistema)', () => {
  assert.equal(C.fraseDiferencia(100, 90), 'faltan 10 gal')
  assert.equal(C.fraseDiferencia(61, 90), 'sobran 29 gal')
  assert.equal(C.frasePar(61, 90), 'El sistema dice 61 gal y el visor 90: sobran 29 gal.')
})
