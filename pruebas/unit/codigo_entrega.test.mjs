/**
 * El código ÚNICO de entrega (6 dígitos, 24 horas; lib/fertirriego/codigo.ts) debe dar EXACTAMENTE lo mismo que la
 * base (fn_fert_codigo_entrega, sql/226). Vectores sacados de la base de desarrollo con una llave de PRUEBA.
 * Correr: node pruebas/unit/codigo_entrega.test.mjs
 */
import { codigoEntregaEn, importarLlaveBytes, pasoEntregaDe, venceCodigoEntrega, verificarCodigoEntrega, verificarCodigo } from '../../src/lib/fertirriego/codigo.ts'

let fallas = 0
const ok = (c, m) => {
  console.log(`${c ? 'ok ' : 'FALLA'}  ${m}`)
  if (!c) fallas++
}

const bytes = Uint8Array.from({ length: 16 }, (_, i) => i + 1)
const llave = await importarLlaveBytes(bytes)
ok((await codigoEntregaEn(llave, 12345678)) === '039322', 'paso 12345678 = 039322 (igual que la base)')
ok((await codigoEntregaEn(llave, 5)) === '402920', 'paso 5 = 402920 (igual que la base)')

const yo = { perfil_id: 'yo', nombre: 'Yo', llave: await importarLlaveBytes(Uint8Array.from({ length: 16 }, () => 7)) }
const comp = { perfil_id: 'e2', nombre: 'Compañero', llave }
const entrega = Date.UTC(2026, 10, 12, 6, 5)
const cod = await codigoEntregaEn(llave, pasoEntregaDe(entrega))
ok(/^\d{6}$/.test(cod), 'son 6 dígitos')
ok((await verificarCodigoEntrega(cod, [yo, comp], 'yo', entrega + 7 * 3600_000))?.perfil_id === 'e2', 'vale 7 horas después')
ok((await verificarCodigoEntrega(cod, [yo, comp], 'yo', entrega + 23.5 * 3600_000))?.perfil_id === 'e2', 'vale casi 24 horas después')
ok((await verificarCodigoEntrega(cod, [yo, comp], 'yo', entrega + 25 * 3600_000)) === null, 'a las 25 h ya no vale')
ok((await verificarCodigoEntrega(cod, [yo, comp], 'e2', entrega)) === null, 'no se puede recibir de uno mismo')
ok((await verificarCodigoEntrega('12345', [yo, comp], 'yo', entrega)) === null, 'un código de 5 dígitos nunca pasa')
ok(venceCodigoEntrega(entrega) > entrega + 24 * 3600_000 && venceCodigoEntrega(entrega) <= entrega + 24.2 * 3600_000, 'vence a las ~24 horas')

console.log(fallas ? `=== ${fallas} FALLA(S) ===` : '=== TODAS PASARON ===')
if (fallas) process.exit(1)
