/**
 * Subturnos por lote (sql/259): AGL marca un turno y sus lecturas se llevan por lote. El turno NO se divide: solo cambia
 * el nombre con que se muestran (T1003-T11-ST3). Lógica pura (pruebas/unit/agrometricas_subturnos.test.mjs).
 */

/** Un lote de un turno marcado, como lo entrega fn_agm_mis_turnos. */
export type LoteSub = { lote: string; sub: string; nombre: string | null; variedad: string | null; area_mz: number | null }

export const nombreSub = (turno: string, sub?: string | null) => (sub ? `${turno}-${sub}` : turno)

type ConTurno = { turno: string; turno_base?: string; sub?: string | null; lote?: string | null }

/** Nombra cada registro con su subturno y guarda el turno principal en `turno_base`. */
export function conSubturno<T extends ConTurno>(registros: T[]): T[] {
  return registros.map((r) => (r.turno_base ? r : { ...r, turno: nombreSub(r.turno, r.sub ?? r.lote), turno_base: r.turno }))
}

/** ¿El registro cumple la selección de turnos? Elegir el turno principal incluye sus subturnos. */
export const esDeTurno = (seleccion: string[], r: ConTurno) =>
  !seleccion.length || seleccion.includes(r.turno) || (r.turno_base != null && seleccion.includes(r.turno_base))

/** Una fila por turno y día: las horas de riego son del turno y no se suman una vez por cada subturno. */
export function unaPorTurnoYDia<T extends ConTurno & { fecha: string }>(registros: T[]): T[] {
  return [...new Map(registros.map((r) => [`${r.turno_base ?? r.turno}|${r.fecha}`, r])).values()]
}

/** Cambia cada turno principal elegido por los nombres de sus subturnos presentes (para tablas que comparan por nombre). */
export function turnosElegidos(seleccion: string[], registros: ConTurno[]): string[] {
  return seleccion.flatMap((s) => {
    const hijos = [...new Set(registros.filter((r) => r.turno_base === s).map((r) => r.turno))]
    return hijos.length ? hijos : [s]
  })
}
