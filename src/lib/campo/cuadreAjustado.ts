/**
 * Observación que la base le devuelve a quien registró cuando el sistema igualó su tanque al visor (sql/190, números de sql/193):
 *   nuevo (193): `CUADRE_AJUSTADO|<tanque>|<cambio>|<antes>|<después>|<dd/mm/aaaa del visor>|<gal ya en el visor>`
 *   viejo (190): `CUADRE_AJUSTADO|<tanque>|<ajuste>`
 * Los números son los MISMOS de la alerta del supervisor (`_mot_cuadre_explicacion`). Puro (sin imports) para probarlo aparte;
 * el texto usa las mismas frases que `fraseCambio`/`fraseDentroVisor` de lib/motores/cuadre.ts (la prueba unitaria lo compara).
 */

export type CuadreAjustado = {
  tanque: string
  /** nuevo: cuánto cambió el tanque; viejo: el ajuste */
  gal: number
  antes?: number
  despues?: number
  visorFecha?: string
  dentro?: number
}

const num = (n: number) => String(Math.round(n * 100) / 100)

/** Lee la observación (null si no es esa o viene dañada). */
export function leerCuadreAjustado(o: string): CuadreAjustado | null {
  if (!o.startsWith('CUADRE_AJUSTADO|')) return null
  const p = o.split('|')
  const tanque = p[1]
  const gal = Number(p[2])
  if (!tanque || p[2] === undefined || p[2] === '' || !Number.isFinite(gal)) return null
  if (p.length < 6) return { tanque, gal }
  const antes = Number(p[3])
  const despues = Number(p[4])
  const dentro = Number(p[6] ?? 0)
  if (!Number.isFinite(antes) || !Number.isFinite(despues)) return { tanque, gal }
  return { tanque, gal, antes, despues, visorFecha: p[5] || undefined, dentro: Number.isFinite(dentro) ? dentro : 0 }
}

/** Texto corto del aviso al autor: «Tanque A: pasa de 71 a 100 gal (+29). Tus 20 gal ya estaban dentro del visor del 03/12/2026. Avisamos al supervisor.» */
export function textoCuadreAjustado(c: CuadreAjustado): string {
  if (c.antes === undefined || c.despues === undefined) {
    return `Se ajustó el tanque ${c.tanque}: ${c.gal < 0 ? '−' : '+'}${num(Math.abs(c.gal))} gal. Avisamos al supervisor.`
  }
  const cambio = Math.abs(c.gal) < 0.005
    ? `sigue en ${num(c.despues)} gal`
    : `pasa de ${num(c.antes)} a ${num(c.despues)} gal (${c.gal > 0 ? '+' : '−'}${num(Math.abs(c.gal))})`
  const dentro = (c.dentro ?? 0) > 0.005
    ? ` Tus ${num(c.dentro ?? 0)} gal ya estaban dentro del visor${c.visorFecha ? ` del ${c.visorFecha}` : ''}.`
    : ''
  return `${c.tanque}: ${cambio}.${dentro} Avisamos al supervisor.`
}
