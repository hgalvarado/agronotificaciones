// 193 · UNA sola explicación del cuadre: la ventana (TS) usa la MISMA fórmula que la base (SQL). Los números son los de
// pruebas/sql/193_cuadre_unico_y_orden.sql (casos 4 y 5) y 188_hook.sql (c). Los textos esperados son los que devuelve
// `_mot_cuadre_texto` en la base de desarrollo para esos mismos datos.
// Correr: node --test pruebas/unit/motores_cuadre_explicacion.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const cargar = (p) => import(pathToFileURL(resolve(p)).href)
const C = await cargar('src/lib/motores/cuadre.ts')
const A = await cargar('src/lib/campo/cuadreAjustado.ts')
const R = await cargar('src/lib/campo/rechazosGuardados.ts')
const F = await cargar('src/lib/campo/fechaHecho.ts')

test('caso 4 (SQL 193): 71 con visor 100, recibe 20 con fecha anterior → 100 (+29), 20 ya en el visor, ajuste +9', () => {
  const e = C.explicarRecepcion({ saldoAntes: 71, galones: 20, realinea: true, esperado: 100, visorFecha: '2026-12-03' })
  assert.deepEqual(
    { antes: e.saldo_antes, despues: e.saldo_despues, cambio: e.cambio, recibido: e.recibido, dentro: e.dentro_visor, ajuste: e.ajuste, dif: e.diferencia },
    { antes: 71, despues: 100, cambio: 29, recibido: 20, dentro: 20, ajuste: 9, dif: 0 }
  )
  assert.equal(
    C.textoExplicacion({ ...e, tanque: 'Tanque A', autor: 'Juan Pérez' }),
    'Tanque A: 71 → 100 gal (+29). Igualado al visor del 03/12/2026. 20 gal ya estaban en el visor. Recepción de Juan Pérez.'
  )
})

test('caso 5 (SQL 193/194): 87 con visor 100, recibe 10 de hoy → 97 (+10), sin ajuste, sobran 13 en el visor', () => {
  const e = C.explicarRecepcion({ saldoAntes: 87, galones: 10, realinea: false, esperado: 100 })
  assert.deepEqual({ despues: e.saldo_despues, cambio: e.cambio, ajuste: e.ajuste, visor: e.visor, dif: e.diferencia, dentro: e.dentro_visor }, { despues: 97, cambio: 10, ajuste: 0, visor: 110, dif: -13, dentro: 0 })
  assert.equal(C.textoExplicacion({ ...e, tanque: 'Tanque A', autor: 'Juan Pérez' }), 'Tanque A: el sistema dice 97 gal y según el visor debería haber 110 (sobran 13 gal). Recepción de Juan Pérez.')
})

test('caso Espino (SQL 188_hook c): tanque cuadrado, recibe 100 con fecha anterior → sigue en 100, ajuste −100', () => {
  const e = C.explicarRecepcion({ saldoAntes: 100, galones: 100, realinea: true, esperado: 100, visorFecha: '2026-12-03' })
  assert.deepEqual({ cambio: e.cambio, ajuste: e.ajuste, dentro: e.dentro_visor }, { cambio: 0, ajuste: -100, dentro: 100 })
  assert.equal(C.fraseCambio(e), 'sigue en 100 gal')
})

test('la ventana muestra UNA cifra titular y la frase clara (ya no «Se suma al tanque: No»)', () => {
  const r = C.resumenRecepcion({ saldoAntes: 51, galones: 20, fecha: '2026-12-02', ultimoRegistroFecha: '2026-12-03', capacidad: 300, recientes: [], esperadoAntes: 187 })
  assert.equal(r.titulo, 'El tanque pasa de 51 a 187 gal (+136)')
  assert.deepEqual(r.lineas.map((l) => [l.texto, l.valor]).map(([t]) => t), ['Tenías', 'Recibes', 'Igualar al visor', 'Quedarán'])
  assert.match(r.lineas[1].valor, /ya en el visor/)
  assert.equal(r.lineas[2].valor, '+ 136 gal')   // 51 + 136 = 187: suma a la vista
  assert.equal(r.lineas[3].valor, '187 gal')
  assert.ok(!r.lineas.some((l) => l.texto === 'Se suma al tanque'))
  const fecha = r.avisos.find((a) => a.codigo === 'FECHA_ANTERIOR_AL_VISOR')
  assert.equal(fecha.texto, 'Tus 20 gal ya estaban dentro del visor del 03/12/2026. El tanque se iguala a ese visor. Se avisará a tu supervisor.')
  assert.ok(!r.avisos.some((a) => /136 gal de menos|116/.test(a.texto)), 'sin otras cifras que confundan')
  assert.equal(r.explicacion.ajuste, 116)   // el ajuste existe, pero solo en el detalle
})

test('aviso ámbar al autor: formato nuevo con los mismos números y las mismas frases; el viejo se sigue leyendo', () => {
  const c = A.leerCuadreAjustado('CUADRE_AJUSTADO|Tanque A|29.00|71.00|100.00|03/12/2026|20.00')
  assert.deepEqual(c, { tanque: 'Tanque A', gal: 29, antes: 71, despues: 100, visorFecha: '03/12/2026', dentro: 20 })
  const e = C.explicarRecepcion({ saldoAntes: 71, galones: 20, realinea: true, esperado: 100, visorFecha: '2026-12-03' })
  assert.equal(A.textoCuadreAjustado(c), `Tanque A: ${C.fraseCambio(e)}. ${C.fraseDentroVisor(e)} Avisamos al supervisor.`)
  assert.equal(A.textoCuadreAjustado(A.leerCuadreAjustado('CUADRE_AJUSTADO|T|0.00|80.00|80.00|03/12/2026|100.00')), 'T: sigue en 80 gal. Tus 100 gal ya estaban dentro del visor del 03/12/2026. Avisamos al supervisor.')
  assert.deepEqual(A.leerCuadreAjustado('CUADRE_AJUSTADO|Tanque A|-100.00'), { tanque: 'Tanque A', gal: -100 })
  assert.equal(A.leerCuadreAjustado('CUADRE_AJUSTADO|T|x|1|2|3|4'), null)
})

test('autor: «Sistema» solo si no hay persona', () => {
  assert.equal(C.autorTxt('Ana'), 'Ana')
  assert.equal(C.autorTxt(null), 'Sistema')
  assert.equal(C.autorTxt('  '), 'Sistema')
})

test('leerExplicacion: acepta los datos de la alerta y rechaza basura', () => {
  const e = C.leerExplicacion({ saldo_antes: '71', saldo_despues: 100, cambio: 29, ajuste: 9, autor: 'Ana', visor_fecha: '2026-12-03' })
  assert.equal(e.saldo_antes, 71)
  assert.equal(e.autor, 'Ana')
  assert.equal(C.leerExplicacion({ cuerpo: 'x' }), null)
  assert.equal(C.leerExplicacion(null), null)
})

test('esperadoTanque: una recepción corregida conserva el momento de su original (el estado lo manda en recibido_en)', () => {
  const estado = {
    registros: [{ tanque_id: 'T', fecha: '2026-12-03', fecha_hora: '2026-12-03T23:00:00Z', visor_fin: 75, anulado_at: null, observaciones: null, recibido_en: '2026-12-04T01:00:00Z' }],
    // la recepción se corrigió DESPUÉS (hoy), pero su original se guardó tras el registro: sigue contando
    recepciones: [{ tanque_id: 'T', galones: 25, fecha_hora: '2026-12-03T20:00:00Z', anulado_at: null, recibido_en: '2026-12-04T02:00:00Z' }],
    devoluciones: [],
  }
  assert.equal(C.esperadoTanque(estado, 'T'), 100)
})

test('rechazos: se quitan al reintentar/descartar (llave = id del envío) y no se duplican', () => {
  const lista = [{ id: 'a', resumen: 'A', mensaje: 'm' }, { id: 'b', resumen: 'B', mensaje: 'm' }]
  const cola = [{ id: 'a', estado_local: 'RECHAZADO' }, { id: 'b', estado_local: 'PENDIENTE' }]
  assert.deepEqual(R.podarRechazos(lista, cola).map((x) => x.id), ['a'])
  const igual = lista.slice(0, 1)
  assert.equal(R.podarRechazos(igual, cola), igual, 'misma lista si nada cambia')
  assert.deepEqual(R.juntarRechazos(lista, [{ id: 'a', resumen: 'A', mensaje: 'nuevo' }]).map((x) => `${x.id}:${x.mensaje}`), ['b:m', 'a:nuevo'])
  assert.deepEqual(R.podarRechazos(lista, []), [])
})

test('fecha del hecho en Envíos: dd/mm/aaaa (hora de Honduras), la del dato y no la de guardado', () => {
  assert.equal(F.fechaDelHecho({ datos: { fecha_hora: '2026-12-03T20:00:00Z' }, creado_en: '2026-12-05T01:00:00Z' }), '03/12/2026 14:00')
  assert.equal(F.fechaDelHecho({ datos: { fecha: '2026-12-02' }, creado_en: '2026-12-05T01:00:00Z' }), '02/12/2026')
  assert.equal(F.fechaDelHecho({ datos: {}, creado_en: '2026-12-05T01:00:00Z' }), '04/12/2026 19:00')
})
