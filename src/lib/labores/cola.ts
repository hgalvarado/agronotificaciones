/**
 * Labores Culturales sin señal: la cola vive en el teléfono (localStorage, por persona) y se envía sola cuando vuelve la señal.
 * Solo el REGISTRO NUEVO se puede hacer sin señal; corregir, anular y eliminar por completo piden señal (la base debe confirmar quién puede).
 */

import { guardarRegistro } from './labores'
import { agregarPorId, procesarCola, type DatosPendiente, type PendienteLabor, type RechazadoLabor } from './colaPura'

export type { PendienteLabor, RechazadoLabor, DatosPendiente }

const kCola = (u: string) => `labores:cola:${u}`
const kRech = (u: string) => `labores:rechazados:${u}`

function leer<T>(clave: string): T[] {
  try {
    const t = typeof localStorage === 'undefined' ? null : localStorage.getItem(clave)
    const v = t ? JSON.parse(t) : []
    return Array.isArray(v) ? (v as T[]) : []
  } catch { return [] }
}
function escribir(clave: string, v: unknown[]): boolean {
  try { localStorage.setItem(clave, JSON.stringify(v)); return true } catch { return false }
}

export const pendientes = (u: string) => leer<PendienteLabor>(kCola(u))
export const rechazados = (u: string) => leer<RechazadoLabor>(kRech(u))

/** -> true solo cuando el navegador confirmó la escritura (si no hay espacio, la persona debe saberlo). */
export function encolar(u: string, datos: DatosPendiente): boolean {
  return escribir(kCola(u), agregarPorId(pendientes(u), { id: datos.id, datos, creado_en: new Date().toISOString() }))
}
export const quitarPendiente = (u: string, id: string) => { escribir(kCola(u), pendientes(u).filter((x) => x.id !== id)) }
export const descartarRechazado = (u: string, id: string) => { escribir(kRech(u), rechazados(u).filter((x) => x.id !== id)) }

let enviando: Promise<number> | null = null

/** Envía lo que espera. Un solo envío a la vez. -> cuántos quedaron resueltos (enviados o rechazados). */
export function enviarCola(u: string): Promise<number> {
  if (pendientes(u).length === 0) return Promise.resolve(0)
  enviando ??= procesarCola(pendientes(u), {
    enviar: (d) => guardarRegistro(d),
    quitar: (id) => quitarPendiente(u, id),
    rechazar: (r) => { escribir(kRech(u), [...rechazados(u).filter((x) => x.id !== r.id), r]) },
  }).catch(() => 0).finally(() => { enviando = null })
  return enviando
}
