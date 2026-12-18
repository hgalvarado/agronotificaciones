/**
 * 231 · Carga por partes del historial de Motores (puro: ni React, ni red, ni IndexedDB).
 *
 * El teléfono baja SIEMPRE el núcleo (últimos 21 días: lo que se usa a diario) y pide los tramos anteriores solo cuando
 * la persona llega al final del Historial, elige una fecha vieja o registra un día pasado. Lo pedido se junta con lo
 * guardado; el núcleo nuevo reemplaza SOLO lo de su ventana, así lo viejo ya bajado no se pierde ni se vuelve a pedir.
 */

import type { AjusteTanque, DevolucionMotor, EstadoMotores, RecepcionMotor, RegistroMotor, SenalRegistro } from './estado'

/** Día (UTC-6) de un instante; igual que `diaLocal` de estado.ts (aquí aparte para que esta librería se pruebe sola con node). */
function diaLocal(iso: string): string {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? new Date(t - 6 * 3600_000).toISOString().slice(0, 10) : iso.slice(0, 10)
}

/** Lo que devuelve fn_mot_historial (sql/231). */
export type TramoHistorial = {
  desde: string
  hasta: string
  hay_mas: boolean
  registros: RegistroMotor[]
  recepciones: RecepcionMotor[]
  devoluciones?: DevolucionMotor[]
  ajustes?: AjusteTanque[]
  senales?: SenalRegistro[]
  personas?: Record<string, string>
  motores_hist?: { equipo_id: string; codigo: string; nombre: string }[]
}

/** Los tramos anteriores se sueltan pasado este tiempo: algo viejo corregido por otra persona no queda mal en el teléfono. */
export const VIDA_TRAMOS_MS = 12 * 3600_000
/** Días que trae cada tramo al desplazarse (más corto = respuesta rápida); al elegir una fecha lejana se piden de hasta 92. */
export const DIAS_TRAMO = 30
export const DIAS_TRAMO_MAX = 92

export function sumarDias(iso: string, dias: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10)
}

/** El tramo que sigue hacia atrás desde lo cubierto: termina el día antes y dura `DIAS_TRAMO` (o llega a `objetivo`, con tope de 92). */
export function siguienteTramo(cubierto: string, objetivo?: string): { desde: string; hasta: string } {
  const hasta = sumarDias(cubierto, -1)
  const normal = sumarDias(hasta, -(DIAS_TRAMO - 1))
  const hastaObjetivo = objetivo && objetivo < normal ? objetivo : normal
  const tope = sumarDias(hasta, -(DIAS_TRAMO_MAX - 1))
  return { desde: hastaObjetivo < tope ? tope : hastaObjetivo, hasta }
}

function unir<T extends { id: string | number }>(nuevos: T[], viejos: T[], ordenar: (a: T, b: T) => number): T[] {
  const ids = new Set(nuevos.map((x) => x.id))
  return [...nuevos, ...viejos.filter((x) => !ids.has(x.id))].sort(ordenar)
}

const porFechaDesc = <T extends { fecha: string; fecha_hora: string }>(a: T, b: T) => (a.fecha === b.fecha ? b.fecha_hora.localeCompare(a.fecha_hora) : b.fecha.localeCompare(a.fecha))
const porMomentoDesc = <T extends { fecha_hora: string }>(a: T, b: T) => b.fecha_hora.localeCompare(a.fecha_hora)

function juntarTramo(base: EstadoMotores, t: Pick<TramoHistorial, 'registros' | 'recepciones' | 'devoluciones' | 'ajustes' | 'senales' | 'personas' | 'motores_hist'>): EstadoMotores {
  const clavesSenal = new Set((base.senales ?? []).map((s) => `${s.registro_id}|${s.codigo}`))
  const motoresHist = new Map([...(t.motores_hist ?? []), ...(base.motores_hist ?? [])].map((m) => [m.equipo_id, m]))
  return {
    ...base,
    registros: unir(base.registros, t.registros, porFechaDesc),
    recepciones: unir(base.recepciones, t.recepciones, porMomentoDesc),
    devoluciones: unir(base.devoluciones ?? [], t.devoluciones ?? [], porMomentoDesc),
    ajustes: unir(base.ajustes ?? [], t.ajustes ?? [], porMomentoDesc),
    senales: [...(base.senales ?? []), ...(t.senales ?? []).filter((s) => !clavesSenal.has(`${s.registro_id}|${s.codigo}`))],
    personas: { ...(t.personas ?? {}), ...(base.personas ?? {}) },
    motores_hist: [...motoresHist.values()],
  }
}

/** Suma un tramo anterior pedido a la base a lo que ya hay. */
export function fusionarTramo(estado: EstadoMotores, tramo: TramoHistorial, ahora = Date.now()): EstadoMotores {
  const previo = estado.cubierto_desde ?? estado.desde ?? tramo.desde
  // Un tramo que llega TARDE (pedido antes de que se olvidara lo viejo) dejaría un hueco entre él y lo cubierto: se descarta y se vuelve a pedir el que toca
  if (sumarDias(tramo.hasta, 1) < previo) return estado
  return {
    ...juntarTramo(estado, tramo),
    cubierto_desde: tramo.desde < previo ? tramo.desde : previo,
    hay_mas: tramo.hay_mas,
    historial_en: new Date(ahora).toISOString(),
  }
}

/**
 * Cada recarga del núcleo: lo nuevo manda en su ventana (`nuevo.desde`) y lo MÁS VIEJO ya bajado se conserva mientras
 * no haya pasado `VIDA_TRAMOS_MS`. Un guardado de antes de la 231 (sin `desde`) se trata igual: su parte vieja se conserva.
 */
export function fusionarNucleo(anterior: EstadoMotores | null, nuevo: EstadoMotores, ahora = Date.now()): EstadoMotores {
  const desde = nuevo.desde ?? nuevo.cubierto_desde ?? null
  if (!desde) return nuevo // base sin la 231: baja todo como siempre
  // la «edad» de lo viejo ya bajado: desde cuando se pidieron los tramos o, si solo fue núcleo, desde que se bajó ese núcleo
  const edadDe = anterior ? (anterior.historial_en ?? anterior.servidor_en) : undefined
  const sinVida = edadDe ? ahora - Date.parse(edadDe) > VIDA_TRAMOS_MS : false
  if (!anterior || sinVida) return { ...nuevo, cubierto_desde: desde, hay_mas: true, historial_en: undefined }
  const viejoRegistros = anterior.registros.filter((r) => r.fecha < desde)
  const viejoRecepciones = anterior.recepciones.filter((r) => diaLocal(r.fecha_hora) < desde)
  const viejoDevoluciones = (anterior.devoluciones ?? []).filter((r) => diaLocal(r.fecha_hora) < desde)
  const viejoAjustes = (anterior.ajustes ?? []).filter((r) => diaLocal(r.fecha_hora) < desde)
  const viejoSenales = (anterior.senales ?? []).filter((s) => s.fecha < desde)
  const cubiertoAnterior = anterior.cubierto_desde ?? desde
  return {
    ...juntarTramo(nuevo, { registros: viejoRegistros, recepciones: viejoRecepciones, devoluciones: viejoDevoluciones, ajustes: viejoAjustes, senales: viejoSenales, personas: anterior.personas, motores_hist: anterior.motores_hist }),
    cubierto_desde: cubiertoAnterior < desde ? cubiertoAnterior : desde,
    hay_mas: anterior.hay_mas ?? true,
    historial_en: edadDe ?? new Date(ahora).toISOString(),
  }
}
