/**
 * Freno al ABRIR una pantalla de campo (saturación del 2026-12-28).
 *
 * Cada cambio de Fertirriego ↔ Motores ↔ Inyección volvía a armar el resumen completo en la base. Ahora se anota en el
 * teléfono cuándo se bajó cada resumen: si fue hace poco (y hay copia guardada) se muestra la copia. Tras un fallo se
 * espera antes de insistir. No frena el botón «Actualizar» ni los envíos.
 */

/** Al abrir, lo bajado hace menos de esto no se repite (cubre el ir y venir entre módulos; recargar tras un rato sí baja). */
export const MIN_ABRIR_MS = 75_000

export type Almacenito = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

type Marca = { bien: number; hasta: number; fallos: number }

const CUALES = ['fert', 'liviano:motores', 'liviano:inyeccion', 'liviano:envios', 'motores', 'inyeccion']
const llave = (usuario: string, cual: string) => `bajada:${usuario}:${cual}`

function leer(a: Almacenito | null | undefined, usuario: string, cual: string): Marca {
  try {
    const m = JSON.parse(a?.getItem(llave(usuario, cual)) ?? 'null') as Marca | null
    if (m && typeof m.bien === 'number') return m
  } catch {
    /* sin marca: se baja */
  }
  return { bien: 0, hasta: 0, fallos: 0 }
}

function guardar(a: Almacenito | null | undefined, usuario: string, cual: string, m: Marca): void {
  try {
    a?.setItem(llave(usuario, cual), JSON.stringify(m))
  } catch {
    /* sin espacio: se baja como antes */
  }
}

/** ¿Hay que pedirlo a la base al abrir? Solo se llama cuando YA hay una copia guardada. */
export function tocaAlAbrir(a: Almacenito | null | undefined, usuario: string, cual: string, ahora: number): boolean {
  const m = leer(a, usuario, cual)
  if (ahora < m.hasta) return false
  return !m.bien || ahora - m.bien >= MIN_ABRIR_MS
}

/** Cuánto falta para poder volver a intentar tras un fallo (0 = nada). Quien abre dentro de esa espera programa la bajada. */
export function esperaRestante(a: Almacenito | null | undefined, usuario: string, cual: string, ahora: number): number {
  return Math.max(0, leer(a, usuario, cual).hasta - ahora)
}

export function ultimaBien(a: Almacenito | null | undefined, usuario: string, cual: string): number {
  return leer(a, usuario, cual).bien
}

export function anotarBien(a: Almacenito | null | undefined, usuario: string, cual: string, ahora: number): void {
  guardar(a, usuario, cual, { bien: ahora, hasta: 0, fallos: 0 })
}

export function anotarFalla(a: Almacenito | null | undefined, usuario: string, cual: string, ahora: number): void {
  const m = leer(a, usuario, cual)
  const fallos = m.fallos + 1
  guardar(a, usuario, cual, { bien: m.bien, fallos, hasta: ahora + 30_000 * Math.min(fallos, 4) })
}

/** Se envió algo desde este teléfono: todos sus resúmenes quedan viejos. */
export function olvidarBajadas(a: Almacenito | null | undefined, usuario: string): void {
  try {
    for (const c of CUALES) a?.removeItem(llave(usuario, c))
  } catch {
    /* nada */
  }
}

export function almacenito(): Almacenito | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}
