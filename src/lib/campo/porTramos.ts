/**
 * Listas largas por tramos: se pinta solo lo primero y el resto conforme la persona baja.
 * Se corta por BLOQUES enteros (un registro con varios productos no se parte). Los totales se calculan aparte, con todo.
 */

export type Bloque = { clave: string; filas: { documento_id?: string | null; clave: string }[] }
export type DiaDeBloques<B extends Bloque = Bloque> = { dia: string; bloques: B[] }

export function recortarDias<B extends Bloque>(dias: DiaDeBloques<B>[], tope: number): { visibles: DiaDeBloques<B>[]; quedan: number } {
  const visibles: DiaDeBloques<B>[] = []
  let libres = tope
  let quedan = 0
  for (const d of dias) {
    const caben = Math.max(0, Math.min(libres, d.bloques.length))
    if (caben > 0) visibles.push(caben === d.bloques.length ? d : { dia: d.dia, bloques: d.bloques.slice(0, caben) })
    libres -= caben
    quedan += d.bloques.length - caben
  }
  return { visibles, quedan }
}

/** Tope necesario para que el registro (o el día) de un enlace quede pintado, en múltiplos del tramo. */
export function topeParaDestino(dias: DiaDeBloques[], destinos: (string | undefined)[], tramo: number): number {
  const ids = destinos.filter(Boolean) as string[]
  if (ids.length === 0) return tramo
  let i = 0
  for (const d of dias) {
    for (const b of d.bloques) {
      if (ids.includes(d.dia) || b.filas.some((x) => ids.includes(x.clave) || ids.includes(x.documento_id ?? ''))) return Math.ceil((i + 1) / tramo) * tramo
      i += 1
    }
  }
  return tramo
}
