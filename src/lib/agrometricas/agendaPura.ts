/**
 * «Mi agenda» de análisis de extractor y savia: cálculos puros (sin React ni red).
 * Un análisis = un turno en un DDT. La fecha que toca es siembra + DDT. Solo la persona marca lo hecho.
 */

export interface TurnoAgenda {
  id: string; turno: string; ciclo: string | null; zona: string; responsable: string | null
  siembra: string; variedad: string | null; lotes: string[]; ddts: number[]
}
export interface Marca { fecha: string | null; nota: string | null }
export interface EstadoAgenda { hoy: string; desde: string; horas: string[]; turnos: TurnoAgenda[]; marcas: Record<string, Marca> }
export interface Item { clave: string; t: TurnoAgenda; ddt: number; fecha: string }
/** `antes`: tocaba antes de que empezara su bitácora (no cuenta como atrasado). */
export type EstadoItem = 'hecho' | 'atrasado' | 'hoy' | 'pronto' | 'despues' | 'antes'

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)
export const sumar = (iso: string, n: number) => { const d = utc(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
export const restar = (a: string, b: string) => Math.round((utc(a).getTime() - utc(b).getTime()) / 86400000)
export const lunesDe = (iso: string) => sumar(iso, -((utc(iso).getUTCDay() + 6) % 7))
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
export const corta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
export const larga = (iso: string) => `${DIAS[utc(iso).getUTCDay()]} ${utc(iso).getUTCDate()} ${MESES[utc(iso).getUTCMonth()]}`
export const relativo = (fecha: string, hoy: string) => {
  const d = restar(fecha, hoy)
  return d === 0 ? 'hoy' : d === 1 ? 'mañana' : d === -1 ? 'ayer' : d > 1 ? `en ${d} días` : `hace ${-d} días`
}

export const porTurno = (a: Item, b: Item) => a.t.zona.localeCompare(b.t.zona) || a.t.turno.localeCompare(b.t.turno, 'es', { numeric: true })

export function armarItems(turnos: TurnoAgenda[]): Item[] {
  return turnos
    .flatMap((t) => t.ddts.map((ddt) => ({ clave: `${t.id}:${ddt}`, t, ddt, fecha: sumar(t.siembra, ddt) })))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || porTurno(a, b))
}

export function estadoDe(i: Item, hecho: boolean, hoy: string, desde: string): EstadoItem {
  if (hecho) return 'hecho'
  if (i.fecha < hoy) return i.fecha < desde ? 'antes' : 'atrasado'
  if (i.fecha === hoy) return 'hoy'
  return i.fecha <= sumar(hoy, 2) ? 'pronto' : 'despues'
}

/** Un grupo por zona y responsable (una zona puede tener turnos con otro responsable). */
export function porZona(xs: Item[]): { zona: string; responsable: string; items: Item[] }[] {
  const m = new Map<string, { zona: string; responsable: string; items: Item[] }>()
  for (const x of [...xs].sort(porTurno)) {
    const responsable = x.t.responsable ?? 'Sin responsable'
    const g = m.get(`${x.t.zona}|${responsable}`) ?? { zona: x.t.zona, responsable, items: [] }
    g.items.push(x)
    m.set(`${x.t.zona}|${responsable}`, g)
  }
  return [...m.values()]
}

/** «Ciclo 2» -> «C2 · » para las casillas. */
export const cicloCorto = (ciclo: string | null) => (ciclo ? `${ciclo.replace(/^ciclo[\s-]*/i, 'C')} · ` : '')

/** El mismo texto que arma la base (sql/251 `_agm_agenda_resumen`). null = nada que avisar. */
export function textoAviso(items: Item[], hecho: (i: Item) => boolean, hoy: string, desde: string): { titulo: string; cuerpo: string } | null {
  const pend = items.filter((i) => !hecho(i))
  const del = (n: number) => pend.filter((i) => i.fecha === sumar(hoy, n))
  const atrasados = pend.filter((i) => i.fecha < hoy && i.fecha >= desde).length
  if (!del(0).length && !del(1).length && !del(2).length && !atrasados) return null
  const zonas = [...new Set(del(0).map((i) => i.t.zona))].sort().map((z) => `${z}: ${del(0).filter((i) => i.t.zona === z).length}`).join('  ·  ')
  return {
    titulo: (del(0).length ? `Hoy ${del(0).length} análisis` : 'Hoy sin análisis') + (atrasados ? ` · ${atrasados} atrasados` : ''),
    cuerpo: [zonas, `Mañana ${del(1).length}  ·  Pasado mañana ${del(2).length}`].filter(Boolean).join('\n'),
  }
}
