/**
 * Informe para imprimir de «Registros de parámetros» (pedido 2026-11-29): lógica PURA, sin React, sin red y sin imports (corre
 * con `node --test`). Los filtros viajan en la dirección (/agrometricas/registros/informe?...); el servidor pide a la base
 * fn_agm_mis_registros (la base decide qué ve cada quien) y aquí se agrupa por turno, se arman las series por FECHA y los
 * resúmenes. Fechas AAAA-MM-DD (jornada en America/Tegucigalpa).
 */

/** Los mismos filtros de la pantalla (FiltrosRegistros en registrosPura). Listas vacías = «todos». */
export interface FiltrosInforme {
  temporada: string[]
  zona: string[]
  turno: string[]
  lotes: string[]
  desde: string
  hasta: string
  texto: string
}

type Fila = Record<string, unknown> & { fecha: string; turno: string }

const LISTAS = ['temporada', 'zona', 'turno', 'lotes'] as const
const FECHA = /^\d{4}-\d{2}-\d{2}$/

/** Dirección del informe con los filtros de la pantalla (listas repetidas: ?turno=A&turno=B). */
export function urlInforme(f: FiltrosInforme): string {
  const q = new URLSearchParams()
  for (const k of LISTAS) for (const v of f[k]) if (v) q.append(k, v)
  if (f.desde) q.set('desde', f.desde)
  if (f.hasta) q.set('hasta', f.hasta)
  if (f.texto.trim()) q.set('texto', f.texto.trim())
  const s = q.toString()
  return `/agrometricas/registros/informe${s ? `?${s}` : ''}`
}

/** Filtros desde los searchParams de Next (valor suelto o lista). Fechas inválidas se ignoran; un rango al revés se voltea. */
export function filtrosDeUrl(sp: Record<string, string | string[] | undefined>): FiltrosInforme {
  const lista = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => x.trim()).filter(Boolean)
  const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? ''
  let desde = uno(sp.desde), hasta = uno(sp.hasta)
  if (!FECHA.test(desde)) desde = ''
  if (!FECHA.test(hasta)) hasta = ''
  if (desde && hasta && desde > hasta) [desde, hasta] = [hasta, desde]
  return {
    temporada: [...new Set(lista(sp.temporada))], zona: [...new Set(lista(sp.zona))],
    turno: [...new Set(lista(sp.turno))], lotes: [...new Set(lista(sp.lotes))],
    desde, hasta, texto: uno(sp.texto).slice(0, 100),
  }
}

/** Número de una celda; null si está vacía o no es número. */
export function num(fila: Record<string, unknown>, campo: string): number | null {
  const v = fila[campo]
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Días desde 1970 de una fecha AAAA-MM-DD (eje X de las gráficas). */
export function diaNumero(fecha: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha)
  return m ? Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000) : NaN
}

/** «15/11» de un número de día. */
export function etiquetaDiaCorta(dia: number): string {
  const d = new Date(dia * 86_400_000)
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export interface TurnoInforme<T extends Fila = Fila> { turno: string; filas: T[] }

/** Agrupa por turno (alfabético); dentro, por fecha ascendente (así se lee el papel: de lo viejo a lo nuevo). */
export function porTurno<T extends Fila>(filas: T[]): TurnoInforme<T>[] {
  const m = new Map<string, T[]>()
  for (const f of filas) {
    const l = m.get(f.turno)
    if (l) l.push(f)
    else m.set(f.turno, [f])
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    .map(([turno, l]) => ({ turno, filas: l.slice().sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0)) }))
}

export interface PuntoFecha { x: number; y: number; fecha: string; fuera: boolean }
export interface SerieFecha { campo: string; etiqueta: string; puntos: PuntoFecha[] }

/** Series por fecha de un turno: una por campo con datos. Si un día tiene dos registros, cada uno es un punto. */
export function seriesPorFecha(filas: Fila[], campos: { clave: string; etiqueta: string }[]): SerieFecha[] {
  const out: SerieFecha[] = []
  for (const c of campos) {
    const puntos: PuntoFecha[] = []
    for (const f of filas) {
      const y = num(f, c.clave)
      const x = diaNumero(f.fecha)
      if (y === null || !Number.isFinite(x)) continue
      const fuera = Array.isArray(f.fuera_rango) && (f.fuera_rango as unknown[]).includes(c.clave)
      puntos.push({ x, y, fecha: f.fecha, fuera })
    }
    if (puntos.length) out.push({ campo: c.clave, etiqueta: c.etiqueta, puntos: puntos.sort((a, b) => a.x - b.x) })
  }
  return out
}

export interface Estadistica { n: number; min: number | null; prom: number | null; max: number | null; suma: number | null }

/** n, mínimo, promedio, máximo y suma de un campo (null si no hay datos). */
export function estadistica(filas: Record<string, unknown>[], campo: string): Estadistica {
  const v = filas.map((f) => num(f, campo)).filter((x): x is number => x !== null)
  if (!v.length) return { n: 0, min: null, prom: null, max: null, suma: null }
  const suma = v.reduce((a, b) => a + b, 0)
  return { n: v.length, min: Math.min(...v), prom: suma / v.length, max: Math.max(...v), suma }
}

/** Escala de una gráfica: caja, rango con colchón y 3 marcas en Y; en X primera, del medio y última fecha. */
export interface EscalaFecha {
  cx: (x: number) => number
  cy: (y: number) => number
  ticksY: number[]
  ticksX: number[]
}
export function escalaFecha(series: SerieFecha[], caja: { ancho: number; alto: number; izq: number; der: number; arr: number; aba: number }): EscalaFecha | null {
  const xs = series.flatMap((s) => s.puntos.map((p) => p.x))
  const ys = series.flatMap((s) => s.puntos.map((p) => p.y))
  if (!xs.length) return null
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  if (x0 === x1) { x0 -= 1; x1 += 1 }
  if (y0 === y1) { y0 = y0 === 0 ? 0 : y0 * 0.9; y1 = y1 === 0 ? 1 : y1 * 1.1 }
  if (y0 > y1) [y0, y1] = [y1, y0]
  const colchon = (y1 - y0) * 0.08
  y0 = y0 >= 0 && y0 - colchon < 0 ? 0 : y0 - colchon
  y1 += colchon
  const w = caja.ancho - caja.izq - caja.der, h = caja.alto - caja.arr - caja.aba
  const r = (n: number) => Math.round(n * 10) / 10
  return {
    cx: (x) => r(caja.izq + ((x - x0) / (x1 - x0)) * w),
    cy: (y) => r(caja.arr + (1 - (y - y0) / (y1 - y0)) * h),
    ticksY: [y0, (y0 + y1) / 2, y1],
    ticksX: [...new Set([Math.min(...xs), Math.round((Math.min(...xs) + Math.max(...xs)) / 2), Math.max(...xs)])],
  }
}

/** Número corto para ejes y tablas: hasta `dec` decimales, sin ceros de más. '—' si no hay. */
export function fmt(v: number | null | undefined, dec = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  const f = 10 ** dec
  return String(Math.round(v * f) / f)
}
