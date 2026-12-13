/**
 * Labores Culturales: lógica pura (sin React ni red). El plan NO se guarda: se calcula = catálogo × lotes del Plan de Siembra
 * (o del Trasplante real si el lote está Terminado). Los turnos de riego no cuentan.
 *  - aplica: ¿la labor toca a este lote? (listas vacías = todas; comparación sin tildes/mayúsculas/espacios/guiones).
 *  - planDeLote: cronograma del lote (fecha = siembra + DDT, jornales necesarios, avance, estado) + lo hecho fuera de plan.
 *  - qpm / semaforo: QPM = personas ÷ mz (menor es mejor): verde ≤110 % del plan, ámbar ≤125 %, rojo más.
 * Fechas siempre 'YYYY-MM-DD' (America/Tegucigalpa), sin zonas horarias de por medio.
 */

export interface Labor { id: string; nombre: string; ddt: number; jornal_mz: number; ciclos: string[]; variedades: string[]; zonas: string[]; activo?: boolean }
/** Una parte del Plan de Siembra: UT (lote o sublote) × ciclo × variedad. Agrupada = lote para la pantalla (ver agruparLotes). */
export interface LoteTurno {
  lote: string; nombre?: string | null; variedad?: string | null; zona?: string | null
  /** UT del lote principal si esta UT es un sublote. */
  lote_padre?: string | null; padre_nombre?: string | null
  area_mz: number | null; fecha_siembra: string | null; ciclo?: string | null; puede_registrar?: boolean
  /** De dónde sale la fecha y el área: «trasplante» = real (lote Terminado en Trasplante), «plan» = Plan de Siembra. */
  origen?: 'plan' | 'trasplante'; terminado?: boolean
  /** Llave de la pantalla (lote + ciclo). */
  clave?: string
  /** UT que junta este lote agrupado (el principal y sus sublotes). */
  uts?: string[]
  /** Lote agrupado: las partes (una por UT y variedad) que lo forman. Sin esto = una sola parte. */
  partes?: LoteTurno[]
  /** Fecha de siembra descartada por caer fuera de la temporada (error de digitación del plan): se muestra para corregirla. */
  siembra_dudosa?: string | null
}
export interface RegistroLabor { id: string; ciclo?: string | null; variedad?: string | null; lote: string; labor_id: string; fecha: string; personas: number; area_mz: number; fuera_plan?: boolean; nota?: string | null; creado_por_nombre?: string | null
  /** sql/200: lo que ESTA persona puede hacer con el registro (la base lo calcula con la matriz de permisos). */
  puede_anular?: boolean; puede_corregir?: boolean; puede_eliminar?: boolean; corregido?: boolean
  /** Guardado en el teléfono, aún sin enviar (sin señal). */
  pendiente?: boolean }
export type EstadoLabor = 'completa' | 'hoy' | 'atrasada' | 'en_curso' | 'proxima'
export type Semaforo = 'verde' | 'ambar' | 'rojo' | null

export interface FilaPlan {
  labor: Labor
  fecha: string | null
  dia: string | null
  semana: number | null
  areaPlan: number
  jornalesNecesarios: number
  qpmPlan: number
  hechas: number
  pendientes: number
  personas: number
  qpmReal: number | null
  semaforo: Semaforo
  estado: EstadoLabor
  diasTrabajados: { fecha: string; personas: number; area: number; registro: RegistroLabor }[]
  fueraDePlan: boolean
}

export const norm = (t: unknown): string =>
  String(t ?? '').normalize('NFKD').toLowerCase().replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')

const enLista = (lista: string[] | null | undefined, valor: unknown): boolean => {
  if (!lista || lista.length === 0) return true
  const v = norm(valor)
  return lista.some((x) => norm(x) === v)
}

export function aplica(labor: Labor, lote: Pick<LoteTurno, 'ciclo' | 'variedad' | 'zona'>): boolean {
  if (labor.activo === false) return false
  return enLista(labor.ciclos, lote.ciclo) && enLista(labor.variedades, lote.variedad) && enLista(labor.zonas, lote.zona)
}

const MS_DIA = 86_400_000
const aMs = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
export const sumarDiasIso = (iso: string, d: number): string => new Date(aMs(iso) + d * MS_DIA).toISOString().slice(0, 10)
export const diasEntre = (desde: string, hasta: string): number => Math.round((aMs(hasta) - aMs(desde)) / MS_DIA)

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
export const nombreDia = (iso: string): string => DIAS[new Date(aMs(iso)).getUTCDay()]

/** Semana ISO (lunes a domingo). */
export function semanaIso(iso: string): number {
  const d = new Date(aMs(iso))
  const dia = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dia)
  const inicio = Date.UTC(d.getUTCFullYear(), 0, 1)
  return Math.ceil(((d.getTime() - inicio) / MS_DIA + 1) / 7)
}

const redondear = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d

/** «día 10 desde la siembra», «7 días antes de la siembra», «el día de la siembra»: sin la sigla DDT para quien no la usa. */
export const textoDdt = (ddt: number): string =>
  ddt === 0 ? 'el día de la siembra' : ddt > 0 ? `día ${ddt} desde la siembra` : `${-ddt} día${ddt === -1 ? '' : 's'} antes de la siembra`

export const qpm = (personas: number, area: number): number | null => (area > 0 ? redondear(personas / area) : null)

export function semaforo(real: number | null, plan: number): Semaforo {
  if (real === null || !(plan > 0)) return null
  const r = real / plan
  return r <= 1.1 ? 'verde' : r <= 1.25 ? 'ambar' : 'rojo'
}

/** Frase corta para quien casi no lee: qué significa el QPM del día. */
export function fraseQpm(real: number | null, plan: number): string {
  const s = semaforo(real, plan)
  if (s === null) return ''
  return s === 'verde' ? 'Bien: gente justa' : s === 'ambar' ? 'Algo más de gente de la prevista' : 'Mucha más gente de la prevista'
}

const TOL = 0.005

/** Fechas de siembra que caen fuera de la temporada (p. ej. 2026-01-05 en la 2026-27) son errores de digitación: no se usan. */
export function validarSiembras(lotes: LoteTurno[], inicio?: string | null, fin?: string | null): LoteTurno[] {
  if (!inicio && !fin) return lotes
  return lotes.map((l) => {
    const f = l.fecha_siembra
    if (!f || ((!inicio || f >= inicio) && (!fin || f <= fin))) return l
    return { ...l, fecha_siembra: null, siembra_dudosa: f }
  })
}

/**
 * Lotes para la pantalla (por lote, nunca por turno). Con sublotes: cada UT por separado. Sin sublotes (lo normal): el lote
 * principal junta el área de sus sublotes (UT con «Lote Padre»). En los dos casos las variedades de una UT van juntas.
 */
export function agruparLotes(lotes: LoteTurno[], conSublotes: boolean): LoteTurno[] {
  const grupos = new Map<string, LoteTurno[]>()
  for (const l of lotes) {
    const principal = conSublotes ? l.lote : (l.lote_padre || l.lote)
    const k = `${principal}|${l.ciclo ?? ''}`
    grupos.set(k, [...(grupos.get(k) ?? []), l])
  }
  return [...grupos.entries()].map(([clave, partes]) => {
    const codigo = clave.slice(0, clave.lastIndexOf('|'))
    const propia = partes.find((p) => p.lote === codigo)
    const nombre = propia?.nombre ?? partes.find((p) => p.padre_nombre && (p.lote_padre || p.lote) === codigo)?.padre_nombre ?? partes[0].nombre
    const uts = [...new Set(partes.map((p) => p.lote))]
    const base = { clave, lote: codigo, nombre, uts, partes, origen: partes.every((p) => p.origen === 'trasplante') ? 'trasplante' as const : 'plan' as const }
    const primera = partes[0]
    const variedades = [...new Set(partes.map((p) => p.variedad).filter(Boolean) as string[])]
    const fechas = partes.map((p) => p.fecha_siembra).filter(Boolean) as string[]
    const dudosa = partes.map((p) => p.siembra_dudosa).filter(Boolean) as string[]
    return {
      ...primera, ...base, variedad: variedades.join(', ') || null,
      area_mz: redondear(partes.reduce((s, p) => s + Number(p.area_mz ?? 0), 0), 4),
      fecha_siembra: fechas.sort()[0] ?? null,
      siembra_dudosa: fechas.length === 0 && dudosa.length ? dudosa.sort()[0] : null,
      puede_registrar: partes.some((p) => p.puede_registrar !== false),
      terminado: partes.every((p) => p.terminado),
    }
  })
}

const partesDe = (l: LoteTurno): LoteTurno[] => (l.partes && l.partes.length ? l.partes : [l])

/** Parte del lote a la que se anota lo hecho de una labor: la primera a la que le toca (por fecha), si no la primera. */
export function parteParaRegistrar(lote: LoteTurno, laborId: string, catalogo: Labor[]): LoteTurno {
  const partes = partesDe(lote)
  const labor = catalogo.find((l) => l.id === laborId)
  const tocan = labor ? partes.filter((p) => aplica(labor, p)) : []
  return (tocan.sort((a, b) => (a.fecha_siembra ?? '9999').localeCompare(b.fecha_siembra ?? '9999'))[0]) ?? partes.find((p) => p.puede_registrar !== false) ?? partes[0]
}

/** Cronograma del lote: una fila por labor del catálogo que le toca, más lo registrado que no estaba en su plan. */
export function planDeLote(lote: LoteTurno, catalogo: Labor[], registros: RegistroLabor[], hoy: string): FilaPlan[] {
  const partes = partesDe(lote)
  const uts = new Set(partes.map((p) => p.lote))
  const propios = registros.filter((r) => uts.has(r.lote) && (r.ciclo ?? null) === (lote.ciclo ?? null))
  const porLabor = new Map<string, RegistroLabor[]>()
  for (const r of propios) porLabor.set(r.labor_id, [...(porLabor.get(r.labor_id) ?? []), r])

  /** Qué parte del lote le toca a la labor: su área y su fecha (la más temprana). Sin partes que apliquen = no está en el plan. */
  const alcance = (labor: Labor) => {
    const tocan = partes.filter((p) => aplica(labor, p))
    const fechas = tocan.filter((p) => p.fecha_siembra).map((p) => sumarDiasIso(p.fecha_siembra as string, labor.ddt)).sort()
    return { aplica: tocan.length > 0, area: redondear(tocan.reduce((s, p) => s + Number(p.area_mz ?? 0), 0), 4), fecha: fechas[0] ?? null }
  }

  const armar = (labor: Labor, enPlan: boolean): FilaPlan => {
    const a = enPlan ? alcance(labor) : { area: 0, fecha: null as string | null }
    const area = a.area
    const rs = (porLabor.get(labor.id) ?? []).slice().sort((x, y) => x.fecha.localeCompare(y.fecha))
    const fecha = a.fecha
    const hechas = redondear(rs.reduce((s, r) => s + Number(r.area_mz), 0))
    const personas = rs.reduce((s, r) => s + Number(r.personas), 0)
    const completa = enPlan ? area > 0 && hechas >= area - TOL : hechas > 0
    const real = qpm(personas, hechas)
    let estado: EstadoLabor = 'proxima'
    if (completa) estado = 'completa'
    else if (hechas > 0) estado = 'en_curso'
    else if (fecha && fecha === hoy) estado = 'hoy'
    else if (fecha && fecha < hoy) estado = 'atrasada'
    if (estado === 'proxima' && fecha && fecha <= hoy) estado = 'hoy'
    return {
      labor, fecha, dia: fecha ? nombreDia(fecha) : null, semana: fecha ? semanaIso(fecha) : null,
      areaPlan: area, jornalesNecesarios: redondear(labor.jornal_mz * area, 1), qpmPlan: labor.jornal_mz,
      hechas, pendientes: enPlan ? Math.max(0, redondear(area - hechas)) : 0, personas, qpmReal: real,
      semaforo: semaforo(real, labor.jornal_mz), estado,
      diasTrabajados: rs.map((r) => ({ fecha: r.fecha, personas: Number(r.personas), area: Number(r.area_mz), registro: r })),
      fueraDePlan: !enPlan,
    }
  }

  const enPlan = catalogo.filter((l) => alcance(l).aplica).map((l) => armar(l, true))
  const enIds = new Set(enPlan.map((f) => f.labor.id))
  const extra = [...porLabor.keys()].filter((id) => !enIds.has(id))
    .map((id) => catalogo.find((l) => l.id === id)).filter((l): l is Labor => Boolean(l)).map((l) => armar(l, false))
  return [...enPlan.sort((a, b) => (a.fecha ?? '9999').localeCompare(b.fecha ?? '9999') || a.labor.nombre.localeCompare(b.labor.nombre)), ...extra]
}

const PESO: Record<EstadoLabor, number> = { atrasada: 0, hoy: 1, en_curso: 2, proxima: 3, completa: 4 }

/** Lo que importa primero: atrasadas, de hoy, en curso; luego lo que viene; al final lo completo. */
export const ordenPrioridad = (filas: FilaPlan[]): FilaPlan[] =>
  filas.slice().sort((a, b) => PESO[a.estado] - PESO[b.estado] || (a.fecha ?? '9999').localeCompare(b.fecha ?? '9999'))

/** Resumen del lote para la lista inicial: cuántas atrasadas y cuántas para hoy. */
export function resumenLote(filas: FilaPlan[]) {
  const c = (e: EstadoLabor) => filas.filter((f) => f.estado === e && !f.fueraDePlan).length
  return { atrasadas: c('atrasada'), hoy: c('hoy'), enCurso: c('en_curso'), completas: c('completa'), total: filas.filter((f) => !f.fueraDePlan).length }
}

/** Demanda de gente por semana (jornales de lo que falta) para todos los lotes dados. */
export function demandaSemanal(lotes: LoteTurno[], catalogo: Labor[], registros: RegistroLabor[], hoy: string): { semana: number; jornales: number }[] {
  const m = new Map<number, number>()
  for (const l of lotes) {
    for (const f of planDeLote(l, catalogo, registros, hoy)) {
      if (f.fueraDePlan || f.semana === null || f.estado === 'completa') continue
      m.set(f.semana, (m.get(f.semana) ?? 0) + f.labor.jornal_mz * f.pendientes)
    }
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([semana, j]) => ({ semana, jornales: redondear(j, 1) }))
}

/** Un número escrito con coma o punto («1,5»); null si no es válido. */
export function numeroDe(t: string): number | null {
  const n = Number(String(t).trim().replace(',', '.'))
  return t.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null
}

// ---------------------------------------------------------------- resumen para decidir

export const lunesDe = (iso: string): string => sumarDiasIso(iso, -((new Date(aMs(iso)).getUTCDay() + 6) % 7))

export interface ResumenZona { zona: string; lotes: number; cumplimiento: number | null; atrasadas: number; hoy: number }
export interface ResumenLaborQpm { id: string; nombre: string; hechas: number; personas: number; qpmReal: number | null; qpmPlan: number; semaforo: Semaforo; razon: number | null }
export interface ResumenSemana { desde: string; semana: number; necesarios: number; usados: number }
export interface ResumenGlobal {
  lotes: number; atrasadas: number; hoy: number; enCurso: number
  /** Manzanas hechas ÷ manzanas que ya tocaban (labores con fecha ≤ hoy). null = aún no toca nada. */
  cumplimiento: number | null
  qpmReal: number | null; qpmPlan: number | null; semaforoQpm: Semaforo
  porZona: ResumenZona[]
  porLabor: ResumenLaborQpm[]
  semanas: ResumenSemana[]
}

/** Todo lo que un jefe necesita para decidir, de una sola pasada sobre los lotes dados (ya filtrados por zona, etc.). */
export function resumenGlobal(lotes: LoteTurno[], catalogo: Labor[], registros: RegistroLabor[], hoy: string,
  zonaDe: (zona: string | null | undefined) => string = (z) => z ?? 'Sin zona'): ResumenGlobal {
  let atrasadas = 0, hoyN = 0, enCurso = 0
  let debidas = 0, hechasDebidas = 0
  let personasT = 0, hechasT = 0, jornalPlanPonderado = 0
  const zonas = new Map<string, { lotes: number; debidas: number; hechas: number; atrasadas: number; hoy: number }>()
  const labores = new Map<string, { nombre: string; hechas: number; personas: number; plan: number }>()
  const semanas = new Map<string, { necesarios: number; usados: number }>()
  const sem = (iso: string) => { const k = lunesDe(iso); const v = semanas.get(k) ?? { necesarios: 0, usados: 0 }; semanas.set(k, v); return v }

  for (const l of lotes) {
    // «Cómo va cada zona» agrupa por la zona OFICIAL (zonaDe); lo demás del lote sigue con su zona
    const claveZona = zonaDe(l.zona)
    const z = zonas.get(claveZona) ?? { lotes: 0, debidas: 0, hechas: 0, atrasadas: 0, hoy: 0 }
    zonas.set(claveZona, z)
    z.lotes += 1
    for (const f of planDeLote(l, catalogo, registros, hoy)) {
      if (!f.fueraDePlan) {
        if (f.estado === 'atrasada') { atrasadas += 1; z.atrasadas += 1 }
        if (f.estado === 'hoy') { hoyN += 1; z.hoy += 1 }
        if (f.estado === 'en_curso') enCurso += 1
        if (f.fecha && f.fecha <= hoy) {
          debidas += f.areaPlan; z.debidas += f.areaPlan
          const h = Math.min(f.hechas, f.areaPlan); hechasDebidas += h; z.hechas += h
        }
        if (f.fecha) sem(f.fecha).necesarios += f.qpmPlan * f.areaPlan   // lo que pide el plan esa semana (también en semanas pasadas)
      }
      if (f.hechas > 0) {
        personasT += f.personas; hechasT += f.hechas; jornalPlanPonderado += f.qpmPlan * f.hechas
        const a = labores.get(f.labor.id) ?? { nombre: f.labor.nombre, hechas: 0, personas: 0, plan: f.qpmPlan }
        a.hechas += f.hechas; a.personas += f.personas; labores.set(f.labor.id, a)
      }
      for (const d of f.diasTrabajados) sem(d.fecha).usados += d.personas
    }
  }
  const pct = (h: number, d: number) => (d > 0 ? Math.round((h / d) * 1000) / 10 : null)
  const qpmReal = qpm(personasT, hechasT)
  const qpmPlan = hechasT > 0 ? redondear(jornalPlanPonderado / hechasT) : null
  return {
    lotes: lotes.length, atrasadas, hoy: hoyN, enCurso, cumplimiento: pct(hechasDebidas, debidas),
    qpmReal, qpmPlan, semaforoQpm: qpmPlan ? semaforo(qpmReal, qpmPlan) : null,
    porZona: [...zonas.entries()].map(([zona, v]) => ({ zona, lotes: v.lotes, cumplimiento: pct(v.hechas, v.debidas), atrasadas: v.atrasadas, hoy: v.hoy }))
      .sort((a, b) => b.atrasadas - a.atrasadas || a.zona.localeCompare(b.zona)),
    porLabor: [...labores.entries()].map(([id, v]) => {
      const real = qpm(v.personas, v.hechas)
      return { id, nombre: v.nombre, hechas: redondear(v.hechas), personas: v.personas, qpmReal: real, qpmPlan: v.plan, semaforo: semaforo(real, v.plan), razon: real !== null && v.plan > 0 ? redondear(real / v.plan) : null }
    }).sort((a, b) => (b.razon ?? 0) - (a.razon ?? 0)),
    semanas: [...semanas.entries()].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([desde, v]) => ({ desde, semana: semanaIso(desde), necesarios: redondear(v.necesarios, 1), usados: redondear(v.usados, 1) })),
  }
}
