/**
 * Freno al VOLVER a la pantalla (egress de Supabase, 2026-12-21).
 *
 * Cada vez que alguien cambiaba de pestaña o volvía a la app, Fertirriego / Motores / Inyección bajaban su resumen de
 * nuevo (hasta 2.4 MB en el administrador). Ahora, al volver, solo se vuelve a pedir si pasó un mínimo desde la última
 * bajada. Esto NO frena nada que la persona pida (botón «Actualizar», fin de un envío, cola pendiente): solo el
 * automático de «volví a la pantalla».
 */

/** Mínimo entre dos bajadas automáticas al volver a la pantalla. */
export const MIN_VUELTA_MS = 180_000
/** Igual, para quien ve muchas estaciones (administrador, jefes): su resumen pesa varios MB. */
export const MIN_VUELTA_GRANDE_MS = 600_000
/** A partir de cuántas estaciones el resumen se considera grande. */
export const ESTACIONES_GRANDE = 4

/** ¿Toca volver a pedir el resumen al volver a la pantalla? `ultima` = instante (ms) de la última bajada buena; 0 = nunca. */
export function tocaAlVolver(ultima: number, ahora: number, estaciones = 0): boolean {
  if (!ultima) return true
  const minimo = estaciones >= ESTACIONES_GRANDE ? MIN_VUELTA_GRANDE_MS : MIN_VUELTA_MS
  return ahora - ultima >= minimo
}
