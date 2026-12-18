/**
 * 232/231 · Cuando algo cambia en una fecha ANTERIOR a la ventana que baja siempre el teléfono (registrar un día viejo,
 * anular o corregir un registro viejo), lo que el teléfono ya había bajado de ese tramo quedó desactualizado y el resumen
 * nuevo tampoco lo trae. Estas dos funciones (puras: sin React ni red; se prueban con node) deciden hasta dónde hay que
 * olvidar lo viejo y volver a pedirlo. Sin imports a propósito: los arneses de prueba copian el archivo suelto.
 */

/** Día (UTC-6) de un instante ISO. */
function diaDe(iso: string): string | null {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? new Date(t - 6 * 3600_000).toISOString().slice(0, 10) : null
}

/** El día de calendario de lo que se registró: `fecha` (aaaa-mm-dd) o, si no hay, el día de `fecha_hora`. null si no se puede saber. */
export function diaDeOperacion(datos: Record<string, unknown> | null | undefined): string | null {
  if (!datos) return null
  const f = datos.fecha
  if (typeof f === 'string' && /^\d{4}-\d{2}-\d{2}/.test(f)) return f.slice(0, 10)
  const fh = datos.fecha_hora
  if (typeof fh === 'string') return diaDe(fh)
  return null
}

/**
 * ¿Hasta qué día hay que volver a pedir lo anterior? `null` = nada que refrescar.
 *   ventana  · primer día del resumen que baja siempre (lo de ahí en adelante ya viene fresco)
 *   cubierto · hasta dónde había bajado el teléfono por tramos (null si solo tenía la ventana)
 *   fechas   · días de lo que se acaba de registrar
 *   sinFecha · cambió algo viejo pero no se sabe de qué día (anulación, corrección): se vuelve a pedir lo que ya se tenía
 */
export function hastaDondeRefrescar(a: { ventana: string; cubierto: string | null; fechas: string[]; sinFecha: boolean }): string | null {
  const viejas = a.fechas.filter((f) => f < a.ventana)
  const hayCache = a.cubierto !== null && a.cubierto < a.ventana
  if (viejas.length === 0 && !(a.sinFecha && hayCache)) return null
  const candidatos = [...viejas, ...(hayCache ? [a.cubierto as string] : [])]
  return candidatos.reduce((m, f) => (f < m ? f : m))
}
