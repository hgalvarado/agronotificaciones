/** 190: observación `CUADRE_AJUSTADO|<tanque>|<gal>` que la base le devuelve a quien registró. Puro (sin imports) para probarlo aparte. */

/** `CUADRE_AJUSTADO|<tanque>|<gal>` → `{ tanque, gal }` (null si no es esa observación o viene dañada). */
export function leerCuadreAjustado(o: string): { tanque: string; gal: number } | null {
  if (!o.startsWith('CUADRE_AJUSTADO|')) return null
  const [, tanque, g] = o.split('|')
  const gal = Number(g)
  return tanque && Number.isFinite(gal) ? { tanque, gal } : null
}

/** Texto corto del aviso al autor: «Se ajustó el tanque X: -100 gal. Avisamos al supervisor.» */
export function textoCuadreAjustado(c: { tanque: string; gal: number }): string {
  const n = Math.abs(c.gal).toLocaleString('es-HN', { maximumFractionDigits: 2 })
  return `Se ajustó el tanque ${c.tanque}: ${c.gal < 0 ? '−' : '+'}${n} gal. Avisamos al supervisor.`
}
