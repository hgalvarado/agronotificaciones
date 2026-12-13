/**
 * Ficha de turno (proyecto «Campo: ciclos y UX», 2026-12-13): el mismo turno puede existir en dos ciclos con el MISMO código
 * (T1002-T36 en Ciclo 1 y en Ciclo 2). Todo lugar que elige o lista un turno usa estas reglas: el ciclo SIEMPRE va a la vista
 * (palabra + color propio: Ciclo 1 azul, Ciclo 2 violeta), con la fecha de siembra, y el ciclo en curso va primero.
 * Lógica pura (sin React) para poder probarla con node.
 */

type TurnoFicha = { id?: string; turno: string; ciclo: string | null; fecha_siembra: string | null }

const DIAS_SIEMBRA_LEJANA = 7

/** Número del ciclo («Ciclo 2», «Ciclo-2», «2» → 2); null si no se entiende. */
export function numeroDeCiclo(ciclo: string | null | undefined): number | null {
  const m = /(\d+)\s*$/.exec(String(ciclo ?? '').trim())
  return m ? Number(m[1]) : null
}

/** «Ciclo 2» normalizado; sin dato = «Sin ciclo». */
export function textoCiclo(ciclo: string | null | undefined): string {
  const n = numeroDeCiclo(ciclo)
  if (n !== null) return `Ciclo ${n}`
  return String(ciclo ?? '').trim() || 'Sin ciclo'
}

/** Color del ciclo (tonos que ya existen y tienen versión oscura): 1 azul, 2 violeta, otro gris. */
export function tonoDeCiclo(ciclo: string | null | undefined): 'azul' | 'violeta' | 'gris' {
  const n = numeroDeCiclo(ciclo)
  return n === 1 ? 'azul' : n === 2 ? 'violeta' : 'gris'
}

/** «21/01» de una fecha ISO; vacío si no hay. */
export function diaMes(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''))
  return m ? `${m[3]}/${m[2]}` : ''
}

function diasEntre(desdeIso: string, hastaIso: string): number {
  const a = Date.parse(`${desdeIso.slice(0, 10)}T00:00:00Z`)
  const b = Date.parse(`${hastaIso.slice(0, 10)}T00:00:00Z`)
  return Math.round((b - a) / 86400000)
}

/**
 * Ciclo en curso de una lista de turnos: el del turno con siembra más reciente que ya pasó (≤ hoy); si todos siembran
 * en el futuro, el de la siembra más próxima; sin fechas, el ciclo de menor número.
 */
export function cicloEnCurso(turnos: TurnoFicha[], hoy: string): string | null {
  const con = turnos.filter((t) => t.ciclo)
  if (!con.length) return null
  const pasadas = con.filter((t) => t.fecha_siembra && t.fecha_siembra.slice(0, 10) <= hoy)
  if (pasadas.length) return textoCiclo([...pasadas].sort((a, b) => String(b.fecha_siembra).localeCompare(String(a.fecha_siembra)))[0].ciclo)
  const futuras = con.filter((t) => t.fecha_siembra)
  if (futuras.length) return textoCiclo([...futuras].sort((a, b) => String(a.fecha_siembra).localeCompare(String(b.fecha_siembra)))[0].ciclo)
  return textoCiclo([...con].sort((a, b) => (numeroDeCiclo(a.ciclo) ?? 99) - (numeroDeCiclo(b.ciclo) ?? 99))[0].ciclo)
}

/** Turnos ordenados: ciclo en curso primero, luego por ciclo y por código (los pares C1/C2 quedan juntos). */
export function ordenarTurnos<T extends TurnoFicha>(turnos: T[], hoy: string): T[] {
  const curso = cicloEnCurso(turnos, hoy)
  return [...turnos].sort((a, b) => {
    const ea = textoCiclo(a.ciclo) === curso ? 0 : 1
    const eb = textoCiclo(b.ciclo) === curso ? 0 : 1
    return ea - eb || (numeroDeCiclo(a.ciclo) ?? 99) - (numeroDeCiclo(b.ciclo) ?? 99) || a.turno.localeCompare(b.turno, 'es', { numeric: true })
  })
}

/**
 * Aviso antes de registrar sobre un turno que NO es el del ciclo en curso o cuya siembra está lejos.
 * -> texto corto («Este turno es del Ciclo 2 (siembra 21/01). ¿Es el que aplicaste?») o null si no hay nada raro.
 */
export function avisoDeTurno(turno: TurnoFicha, turnos: TurnoFicha[], hoy: string): string | null {
  const curso = cicloEnCurso(turnos, hoy)
  const ciclo = textoCiclo(turno.ciclo)
  const siembra = diaMes(turno.fecha_siembra)
  const lejana = Boolean(turno.fecha_siembra) && diasEntre(hoy, String(turno.fecha_siembra)) > DIAS_SIEMBRA_LEJANA
  const otroCiclo = Boolean(curso) && ciclo !== curso && new Set(turnos.map((t) => textoCiclo(t.ciclo))).size > 1
  if (!otroCiclo && !lejana) return null
  return `Este turno es del ${ciclo}${siembra ? ` (siembra ${siembra})` : ''}. ¿Es el que aplicaste?`
}
