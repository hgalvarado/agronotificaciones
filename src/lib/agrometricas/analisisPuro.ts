/**
 * AgroMétricas › Análisis de extractor y savia: lógica pura (sin React ni red). La misma lógica vive en AGL
 * (`backend/agrometricas_analisis_puro.py`) con los mismos casos de prueba.
 *  - rangoPara: el tramo de referencia de un tipo × elemento para un DDT (si dos tramos se tocan, manda el de ddt_desde mayor).
 *  - evaluar: dentro / bajo / alto (desviación en % respecto al límite más cercano, 1 decimal) / sin_referencia / no_medido.
 *  - ddtPlanDe: los DDT programados de una variedad (los suyos o, si no tiene, los de '*').
 *  - lecturaAgronomica: frases cortas por turno (fuera de rango, tendencia en las 3 últimas, N seguidas fuera).
 */

export interface Rango { tipo: string; elemento: string; ddt_desde: number; ddt_hasta: number; minimo: number | null; maximo: number | null }
export interface DdtPlan { variedad: string; ddt: number }
export type Estado = 'dentro' | 'bajo' | 'alto' | 'sin_referencia' | 'no_medido'
export interface Evaluacion { estado: Estado; desviacionPct: number | null }
export interface PuntoSerie { ddt: number; elemento: string; estado: string; valor: number | null }

/** Elementos y la columna de la muestra que los guarda (catálogo fijo de la base). */
export const ELEMENTOS: { codigo: string; columna: 'ca' | 'k' | 'na' | 'no3' | 'ph' | 'ce' | 'p'; nombre: string }[] = [
  { codigo: 'CA', columna: 'ca', nombre: 'Ca' },
  { codigo: 'K', columna: 'k', nombre: 'K' },
  { codigo: 'NA', columna: 'na', nombre: 'Na' },
  { codigo: 'NO3', columna: 'no3', nombre: 'NO3' },
  { codigo: 'PH', columna: 'ph', nombre: 'pH' },
  { codigo: 'CE', columna: 'ce', nombre: 'CE' },
  { codigo: 'P', columna: 'p', nombre: 'P' },
]

const igual = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').trim().toUpperCase() === (b ?? '').trim().toUpperCase()

const redondear1 = (n: number) => Math.round(n * 10) / 10

/** Tramo que aplica a ese DDT; con dos tramos que se tocan (0–30 y 30–61), el DDT 30 usa el de ddt_desde mayor. */
export function rangoPara(rangos: Rango[], tipo: string, elemento: string, ddt: number | null | undefined): Rango | null {
  if (ddt === null || ddt === undefined || !Number.isFinite(ddt)) return null
  let mejor: Rango | null = null
  for (const r of rangos) {
    if (!igual(r.tipo, tipo) || !igual(r.elemento, elemento)) continue
    if (ddt < Number(r.ddt_desde) || ddt > Number(r.ddt_hasta)) continue
    if (!mejor || Number(r.ddt_desde) > Number(mejor.ddt_desde)) mejor = r
  }
  return mejor
}

/** Evalúa un valor contra su tramo. Vacío = «no medido»; sin tramo = «sin referencia» (nunca «fuera de rango»). */
export function evaluar(valor: number | null | undefined, rango: Rango | null): Evaluacion {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) return { estado: 'no_medido', desviacionPct: null }
  if (!rango) return { estado: 'sin_referencia', desviacionPct: null }
  const min = rango.minimo === null || rango.minimo === undefined ? null : Number(rango.minimo)
  const max = rango.maximo === null || rango.maximo === undefined ? null : Number(rango.maximo)
  if (min !== null && valor < min) return { estado: 'bajo', desviacionPct: min === 0 ? null : redondear1(((valor - min) / min) * 100) }
  if (max !== null && valor > max) return { estado: 'alto', desviacionPct: max === 0 ? null : redondear1(((valor - max) / max) * 100) }
  return { estado: 'dentro', desviacionPct: null }
}

/** Formateadores es-HN (Intl), el mismo formato de números de toda la app («1,600», «6.7»). */
const FORMATOS = new Map<string, Intl.NumberFormat>()
const formato = (min: number, max: number) => {
  const k = `${min}|${max}`
  let f = FORMATOS.get(k)
  if (!f) { f = new Intl.NumberFormat('es-HN', { minimumFractionDigits: min, maximumFractionDigits: max }); FORMATOS.set(k, f) }
  return f
}

/**
 * Número del módulo de análisis en es-HN, igual que el resto de la app (tablas, referencias, desviaciones, gráficas e
 * informe): hasta `dec` decimales sin ceros de más («1,600», «6.7», «0.35»); `min` fija decimales mínimos. '—' si no hay.
 */
export function numAnalisis(v: number | null | undefined, dec = 3, min = 0): string {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—'
  return formato(min, Math.max(min, dec)).format(Number(v))
}

/** «dentro», «bajo −4.6 %», «alto +20.0 %», «sin referencia», «no medido». */
export function textoDesviacion(e: Evaluacion): string {
  if (e.estado === 'dentro') return 'dentro'
  if (e.estado === 'sin_referencia') return 'sin referencia'
  if (e.estado === 'no_medido') return 'no medido'
  if (e.desviacionPct === null) return e.estado
  const n = numAnalisis(Math.abs(e.desviacionPct), 1, 1)
  return `${e.estado} ${e.desviacionPct < 0 ? '−' : '+'}${n} %`
}

/** «300–1000», «≥ 300», «≤ 7» o «—». */
export function textoRango(r: Rango | null): string {
  if (!r) return '—'
  const f = (n: number) => numAnalisis(n)
  if (r.minimo !== null && r.maximo !== null) return `${f(r.minimo)}–${f(r.maximo)}`
  if (r.minimo !== null) return `≥ ${f(r.minimo)}`
  if (r.maximo !== null) return `≤ ${f(r.maximo)}`
  return '—'
}

/** DDT programados de la variedad (sin distinguir mayúsculas); si no tiene plan propio, los de '*'. Ordenados, sin repetir. */
export function ddtPlanDe(plan: DdtPlan[], variedad: string | null | undefined): number[] {
  const propios = variedad ? plan.filter((p) => igual(p.variedad, variedad)) : []
  const usar = propios.length ? propios : plan.filter((p) => p.variedad === '*')
  return [...new Set(usar.map((p) => Number(p.ddt)))].sort((a, b) => a - b)
}

/** Número escrito con coma o punto; vacío → null; otra cosa → NaN (para avisar). */
/** DDT del plan estándar: el plan de todas las variedades («*») nunca queda vacío (sql/173). */
export const PLAN_ESTANDAR = [24, 29, 35, 41, 45, 49, 55]
export const DDT_MIN = 1
export const DDT_MAX = 200

/** ¿DDT válido para el plan? Entero de 1 a 200 (ni vacío ni 0). Misma regla que la sql/173 y AGL (validar_config). */
export function ddtValido(texto: string | number | null | undefined): number | null {
  const t = String(texto ?? '').trim()
  if (!/^\d+$/.test(t)) return null
  const n = Number(t)
  return n >= DDT_MIN && n <= DDT_MAX ? n : null
}

/** Quitar un DDT del plan: si el plan general («*») queda vacío vuelve al estándar. -> {ddts, repuesto}. */
export function quitarDdt(ddts: number[], d: number, variedad: string): { ddts: number[]; repuesto: boolean } {
  const resto = ddts.filter((x) => x !== d)
  if (!resto.length && variedad === '*') return { ddts: [...PLAN_ESTANDAR], repuesto: true }
  return { ddts: resto, repuesto: false }
}

export function numeroDe(texto: string | null | undefined): number | null {
  const t = (texto ?? '').trim()
  if (!t) return null
  if (!/^-?\d+([.,]\d+)?$/.test(t)) return NaN
  return Number(t.replace(',', '.'))
}

/** Lunes (ISO, UTC-6 ya resuelto: recibe 'AAAA-MM-DD') de la semana de esa fecha. */
export function lunesDe(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number)
  const f = new Date(Date.UTC(a, m - 1, d))
  const dia = (f.getUTCDay() + 6) % 7   // lunes = 0
  f.setUTCDate(f.getUTCDate() - dia)
  return f.toISOString().slice(0, 10)
}

const lista = (ns: number[]) => (ns.length <= 1 ? String(ns[0]) : `${ns.slice(0, -1).join(', ')} y ${ns[ns.length - 1]}`)

/**
 * Lectura corta de un turno. `serie` = una fila por muestra × elemento (estado de `evaluar`). Frases:
 *  - «Ca alto en DDT 28 y 35.» / «pH bajo en DDT 41.» (por elemento y sentido)
 *  - «Ca: 3 muestras seguidas fuera de rango.» (racha al final, 2 o más)
 *  - «K sube en las últimas 3 muestras.» / «baja» (3 últimas medidas, estrictamente)
 *  - Sin nada que decir y con algo medido: «Todo dentro de rango.»
 */
export function lecturaAgronomica(serie: PuntoSerie[], nombres: Record<string, string> = {}): string[] {
  const porElemento = new Map<string, PuntoSerie[]>()
  for (const p of serie) {
    const k = p.elemento.toUpperCase()
    if (!porElemento.has(k)) porElemento.set(k, [])
    porElemento.get(k)!.push(p)
  }
  const orden = [...porElemento.keys()].sort((a, b) => {
    const ia = ELEMENTOS.findIndex((e) => e.codigo === a), ib = ELEMENTOS.findIndex((e) => e.codigo === b)
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b)
  })
  let medidos = 0
  let sinRef = 0
  const fuera: Record<'alto' | 'bajo', string[]> = { alto: [], bajo: [] }
  const tendencias: string[] = []
  for (const el of orden) {
    const nombre = nombres[el] ?? ELEMENTOS.find((e) => e.codigo === el)?.nombre ?? el
    const pts = porElemento.get(el)!.filter((p) => p.valor !== null && p.valor !== undefined && p.estado !== 'no_medido')
      .sort((a, b) => a.ddt - b.ddt)
    medidos += pts.filter((p) => p.estado === 'dentro').length
    sinRef += pts.filter((p) => p.estado === 'sin_referencia').length
    for (const sentido of ['alto', 'bajo'] as const) {
      const ddts = pts.filter((p) => p.estado === sentido).map((p) => p.ddt)
      if (ddts.length) fuera[sentido].push(`${nombre} en DDT ${lista(ddts)}`)
    }
    if (pts.length >= 3) {
      const [a, b, c] = pts.slice(-3).map((p) => p.valor as number)
      if (a < b && b < c) tendencias.push(`${nombre} sube`)
      else if (a > b && b > c) tendencias.push(`${nombre} baja`)
    }
  }
  const frases: string[] = []
  if (fuera.alto.length) frases.push(`Alto: ${fuera.alto.join('; ')}.`)
  if (fuera.bajo.length) frases.push(`Bajo: ${fuera.bajo.join('; ')}.`)
  if (tendencias.length) frases.push(`Tendencia (3 últimas): ${tendencias.join(', ')}.`)
  if (!frases.length && medidos) frases.push('Todo dentro de rango.')
  else if (!frases.length && sinRef) frases.push('Sin referencia para comparar.')
  return frases
}

// ---------------------------------------------------------------- avisos de revisión (solo pantalla)

/** Un valor de extractor 4 veces por encima del máximo suele ser savia mal registrada o un punto decimal corrido. */
export const VECES_DUDOSA = 4
const COLUMNAS_VALOR = ['ca', 'k', 'na', 'no3', 'ph', 'ce', 'p'] as const

export function capturaDudosa(m: MuestraVista, rangos: Rango[]): boolean {
  if (!igual(m.tipo, 'EXTRACTOR')) return false
  return COLUMNAS_VALOR.some((c) => {
    const max = rangoPara(rangos, m.tipo, c.toUpperCase(), m.ddt)?.maximo
    return max !== null && max !== undefined && m[c] !== null && Number(m[c]) > Number(max) * VECES_DUDOSA
  })
}

/** Lo que el laboratorio debe revisar antes de enviar: observación contraria a los números, captura dudosa y repetidos. */
export function avisosRevision<M extends MuestraVista>(grupo: GrupoTurno<M>, rangos: Rango[]): string[] {
  const avisos: string[] = []
  for (const t of grupo.tipos) {
    for (const m of t.muestras) {
      const estados = new Set(COLUMNAS_VALOR.map((c) => evaluar(m[c], rangoPara(rangos, m.tipo, c.toUpperCase(), m.ddt)).estado))
      const medido = estados.has('dentro') || estados.has('alto') || estados.has('bajo')
      const texto = (m.observacion ?? '').replace(/[*_]/g, '').toLowerCase()
      if (capturaDudosa(m, rangos)) avisos.push(`${t.tipo_nombre} DDT ${m.ddt}: captura dudosa, revisar los valores.`)
      else if (medido && ((texto.includes('por encima') && !estados.has('alto')) || (texto.includes('por debajo') && !estados.has('bajo'))))
        avisos.push(`${t.tipo_nombre} DDT ${m.ddt}: la observación no coincide con los números.`)
    }
    const ddts = t.muestras.map((m) => m.ddt)
    for (const d of new Set(ddts)) {
      const n = ddts.filter((x) => x === d).length
      if (d !== null && n > 1) avisos.push(`${t.tipo_nombre} DDT ${d}: hay ${n} registros del mismo día de cultivo.`)
    }
  }
  return avisos
}

// ---------------------------------------------------------------- vista de resultados e informe

/** Lo mínimo de una muestra que usan la vista y el informe (la forma de fn_agm_analisis_listar). */
export interface MuestraVista {
  id: string; tipo: string; tipo_nombre: string; turno_ciclo_id: string; turno: string; temporada: string; ciclo: string | null
  area_mz: number | null; zona_id: string | null; zona: string | null; fecha: string; ddt: number | null
  ca: number | null; k: number | null; na: number | null; no3: number | null; ph: number | null; ce: number | null; p: number | null
  observacion: string | null; creado_por_nombre: string | null; variedad: string | null; variedades: string[]
  lotes: { lote: string; nombre: string | null; variedad: string | null }[]
  /** Responsable del TURNO (turnos_ciclo.responsable, lo publica AGL desde /TR02); null = no hay (se muestra «—»). */
  responsable?: string | null
}
export interface GrupoTipo<M extends MuestraVista = MuestraVista> { tipo: string; tipo_nombre: string; muestras: M[] }
export interface GrupoTurno<M extends MuestraVista = MuestraVista> {
  turno_ciclo_id: string; turno: string; temporada: string; ciclo: string | null; zona: string | null; area_mz: number | null
  variedades: string[]; lotes: MuestraVista['lotes']; responsable: string | null; tipos: GrupoTipo<M>[]
}

/** Agrupa por turno (orden por zona y turno) y dentro por tipo; muestras por DDT y fecha. */
export function agruparPorTurno<M extends MuestraVista>(muestras: M[]): GrupoTurno<M>[] {
  const mapa = new Map<string, GrupoTurno<M>>()
  for (const m of muestras) {
    let g = mapa.get(m.turno_ciclo_id)
    if (!g) {
      g = { turno_ciclo_id: m.turno_ciclo_id, turno: m.turno, temporada: m.temporada, ciclo: m.ciclo, zona: m.zona, area_mz: m.area_mz,
        variedades: m.variedades ?? [], lotes: m.lotes ?? [], responsable: null, tipos: [] }
      mapa.set(m.turno_ciclo_id, g)
    }
    // Responsable del TURNO (no quien registró la muestra): si falta queda null y se muestra «—».
    if (!g.responsable && m.responsable) g.responsable = m.responsable
    let t = g.tipos.find((x) => x.tipo === m.tipo)
    if (!t) { t = { tipo: m.tipo, tipo_nombre: m.tipo_nombre, muestras: [] }; g.tipos.push(t) }
    t.muestras.push(m)
  }
  const grupos = [...mapa.values()]
  for (const g of grupos) {
    g.tipos.sort((a, b) => a.tipo_nombre.localeCompare(b.tipo_nombre))
    for (const t of g.tipos) t.muestras.sort((a, b) => (a.ddt ?? 9999) - (b.ddt ?? 9999) || a.fecha.localeCompare(b.fecha))
  }
  return grupos.sort((a, b) => (a.zona ?? '').localeCompare(b.zona ?? '') || a.turno.localeCompare(b.turno))
}

/** Serie de un elemento para la gráfica (x = DDT) y la banda de referencia en esos mismos DDT (solo con mínimo y máximo). */
export function serieElemento(muestras: MuestraVista[], columna: string, codigo: string, tipo: string, rangos: Rango[]) {
  const puntos: { x: number; y: number; fecha: string; fuera: boolean }[] = []
  const banda: { x: number; min: number; max: number }[] = []
  for (const m of muestras) {
    const y = (m as unknown as Record<string, number | null>)[columna]
    if (m.ddt === null || y === null || y === undefined) continue
    const r = rangoPara(rangos, tipo, codigo, m.ddt)
    const e = evaluar(Number(y), r)
    puntos.push({ x: m.ddt, y: Number(y), fecha: m.fecha, fuera: e.estado === 'alto' || e.estado === 'bajo' })
    if (r && r.minimo !== null && r.maximo !== null && !banda.some((b) => b.x === m.ddt)) banda.push({ x: m.ddt, min: Number(r.minimo), max: Number(r.maximo) })
  }
  return { puntos, banda }
}

/** Filtros de Resultados (todos listas: vacío = todos). Se pasan al informe por la dirección. Sin temporada: el módulo
 *  trabaja SIEMPRE con la temporada activa (sql/173; la base la pone en fn_agm_analisis_listar; el histórico vive en AGL). */
export interface FiltrosResultados { zonas: string[]; turnos: string[]; ddts: string[]; variedades: string[]; tipos: string[] }
export const FILTROS_RESULTADOS_VACIOS: FiltrosResultados = { zonas: [], turnos: [], ddts: [], variedades: [], tipos: [] }
const CLAVES_FILTRO: (keyof FiltrosResultados)[] = ['zonas', 'turnos', 'ddts', 'variedades', 'tipos']

/** Lo que se manda a fn_agm_analisis_listar. */
export function paramsListar(f: FiltrosResultados, pagina = 0, limite = 1000): Record<string, unknown> {
  const p: Record<string, unknown> = { pagina, limite, orden: 'asc' }
  if (f.zonas.length) p.zonas = f.zonas
  if (f.turnos.length) p.turnos = f.turnos
  if (f.tipos.length) p.tipos = f.tipos
  if (f.variedades.length) p.variedades = f.variedades
  const ddts = f.ddts.map(Number).filter((n) => Number.isInteger(n))
  if (ddts.length) p.ddts = ddts
  return p
}

export function urlInformeAnalisis(f: FiltrosResultados): string {
  const q = new URLSearchParams()
  for (const k of CLAVES_FILTRO) for (const v of f[k]) q.append(k, v)
  const s = q.toString()
  return `/agrometricas/analisis/informe${s ? `?${s}` : ''}`
}

export function filtrosDeUrlAnalisis(sp: Record<string, string | string[] | undefined>): FiltrosResultados {
  const f: FiltrosResultados = { ...FILTROS_RESULTADOS_VACIOS }
  for (const k of CLAVES_FILTRO) {
    const v = sp[k]
    f[k] = (Array.isArray(v) ? v : v ? [v] : []).map((x) => x.trim()).filter(Boolean)
  }
  return f
}

// ---------------------------------------------------------------- seguimiento en matriz (sql/172)

/**
 * Estado de una celda turno × DDT plan (misma regla en la base y en AGL `estado_celda`):
 *  - hecho: hay muestra de ese tipo a ±3 días del DDT plan;
 *  - pendiente: sin muestra y la ventana ya pasó (fecha plan + 3 < hoy);
 *  - toca: sin muestra y hoy está dentro de fecha plan ± 3 (toca esta semana);
 *  - futuro: sin muestra y aún no llega, o sin fecha plan (turno sin siembra).
 */
export type EstadoCelda = 'hecho' | 'pendiente' | 'toca' | 'futuro'
export const VENTANA_HECHO = 3

/** Días de `desde` a `hasta` (ISO 'AAAA-MM-DD'; ya en UTC-6). */
export function diasEntre(desde: string, hasta: string): number {
  const d = (iso: string) => { const [a, m, x] = iso.slice(0, 10).split('-').map(Number); return Date.UTC(a, m - 1, x) }
  return Math.round((d(hasta) - d(desde)) / 86400000)
}

export function estadoCelda(fechaPlan: string | null | undefined, hoy: string, hayMuestra: boolean): EstadoCelda {
  if (hayMuestra) return 'hecho'
  if (!fechaPlan) return 'futuro'
  const faltan = diasEntre(hoy, fechaPlan)   // negativo = ya pasó
  if (faltan < -VENTANA_HECHO) return 'pendiente'
  if (faltan <= VENTANA_HECHO) return 'toca'
  return 'futuro'
}

/** DDT de hoy (hoy − siembra); sin siembra → null. */
export function ddtActual(siembra: string | null | undefined, hoy: string): number | null {
  return siembra ? diasEntre(siembra, hoy) : null
}

/** El DDT plan más cercano al DDT actual (empate: el que viene). Sin DDT actual o sin columnas → null. */
export function columnaCercana(ddts: number[], actual: number | null | undefined): number | null {
  if (actual === null || actual === undefined || !ddts.length) return null
  let mejor: number | null = null
  for (const d of ddts) {
    if (mejor === null) { mejor = d; continue }
    const a = Math.abs(d - actual), b = Math.abs(mejor - actual)
    if (a < b || (a === b && d > mejor)) mejor = d
  }
  return mejor
}

export interface CeldaMatriz {
  ddt: number; fecha_plan: string | null; estado: EstadoCelda; muestra_id: string | null; fecha_muestra: string | null
  ddt_muestra: number | null; valores?: Record<string, number> | null
}
export interface FilaMatriz {
  turno_ciclo_id: string; agl_id?: string | null; turno: string; ciclo: string | null; zona_id: string | null; zona: string | null
  fecha_siembra: string | null; lotes: string[]; variedad: string | null; ddt_actual: number | null; puede_registrar: boolean
  responsable?: string | null
  celdas: CeldaMatriz[]
}
export interface GrupoZona<F extends FilaMatriz = FilaMatriz> { zona: string; filas: F[]; hechos: number; total: number; pendientes: number }
export interface GrupoCiclo<F extends FilaMatriz = FilaMatriz> { ciclo: string; zonas: GrupoZona<F>[]; hechos: number; total: number; pendientes: number }

/** Columnas = unión ordenada de los DDT plan de las filas. */
export function columnasDdt(filas: { celdas: { ddt: number }[] }[]): number[] {
  return [...new Set(filas.flatMap((f) => f.celdas.map((c) => Number(c.ddt))))].sort((a, b) => a - b)
}

const numCiclo = (c: string) => { const n = c.replace(/\D+/g, ''); return n ? Number(n) : Number.MAX_SAFE_INTEGER }
function contar(filas: FilaMatriz[]) {
  let hechos = 0, total = 0, pendientes = 0
  for (const f of filas) for (const c of f.celdas) { total++; if (c.estado === 'hecho') hechos++; if (c.estado === 'pendiente') pendientes++ }
  return { hechos, total, pendientes }
}

/**
 * Agrupa por Ciclo → Zona con contadores (hechos / total de celdas del plan, y pendientes). Filas por fecha de siembra
 * y turno (sin siembra al final). `soloPendientes`: deja solo los turnos con alguna celda «pendiente».
 */
export function agruparMatriz<F extends FilaMatriz>(filas: F[], soloPendientes = false): GrupoCiclo<F>[] {
  const usar = soloPendientes ? filas.filter((f) => f.celdas.some((c) => c.estado === 'pendiente')) : filas
  const ciclos = new Map<string, Map<string, F[]>>()
  for (const f of usar) {
    const c = f.ciclo ?? 'Sin ciclo', z = f.zona ?? 'Sin zona'
    if (!ciclos.has(c)) ciclos.set(c, new Map())
    const zs = ciclos.get(c)!
    if (!zs.has(z)) zs.set(z, [])
    zs.get(z)!.push(f)
  }
  const orden = (a: F, b: F) => (a.fecha_siembra ?? '9999').localeCompare(b.fecha_siembra ?? '9999') || a.turno.localeCompare(b.turno)
  return [...ciclos.entries()]
    .sort((a, b) => numCiclo(a[0]) - numCiclo(b[0]) || a[0].localeCompare(b[0]))
    .map(([ciclo, zs]) => {
      const zonas = [...zs.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([zona, fs]) => {
        const lista = fs.slice().sort(orden)
        return { zona, filas: lista, ...contar(lista) }
      })
      return { ciclo, zonas, ...contar(zonas.flatMap((z) => z.filas)) }
    })
}
