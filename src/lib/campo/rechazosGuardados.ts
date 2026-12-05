/**
 * Avisos de «No se aceptó» que sobreviven a recargar la página (antes solo vivían en memoria y se perdían).
 * Puro (el almacenamiento se pasa de fuera) para probarlo aparte. Por persona, con tope y caducidad.
 */

export type Rechazo = { id: string; resumen: string; mensaje: string }
type Guardado = Rechazo & { en: number }

export const TOPE_RECHAZOS = 20
export const CADUCIDAD_RECHAZOS_MS = 7 * 24 * 60 * 60 * 1000
const clave = (usuarioId: string) => `campo-rechazos:${usuarioId}`

type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Lee los rechazos vigentes (descarta lo caducado o dañado). */
export function leerRechazos(almacen: Almacen, usuarioId: string, ahora = Date.now()): Rechazo[] {
  try {
    const crudo = almacen.getItem(clave(usuarioId))
    if (!crudo) return []
    const lista = JSON.parse(crudo) as Guardado[]
    if (!Array.isArray(lista)) return []
    return lista
      .filter((x) => x && typeof x.id === 'string' && typeof x.resumen === 'string' && typeof x.mensaje === 'string' && ahora - Number(x.en) < CADUCIDAD_RECHAZOS_MS)
      .slice(-TOPE_RECHAZOS)
      .map(({ id, resumen, mensaje }) => ({ id, resumen, mensaje }))
  } catch {
    return []
  }
}

/** Guarda la lista (con tope; los más nuevos ganan). Lista vacía = borra la clave. Nunca lanza. */
export function guardarRechazos(almacen: Almacen, usuarioId: string, lista: Rechazo[], ahora = Date.now()): void {
  try {
    if (lista.length === 0) {
      almacen.removeItem(clave(usuarioId))
      return
    }
    // conserva la hora en que se vio por primera vez cada aviso
    let previos = new Map<string, number>()
    try {
      const crudo = almacen.getItem(clave(usuarioId))
      if (crudo) previos = new Map((JSON.parse(crudo) as Guardado[]).map((x) => [x.id, Number(x.en)]))
    } catch {
      /* se reescribe limpio */
    }
    const nuevos: Guardado[] = lista.slice(-TOPE_RECHAZOS).map((r) => ({ ...r, en: previos.get(r.id) ?? ahora }))
    almacen.setItem(clave(usuarioId), JSON.stringify(nuevos))
  } catch {
    /* sin almacenamiento o lleno: el aviso sigue en memoria */
  }
}
