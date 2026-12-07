/**
 * Labores Culturales: lógica pura (sin React ni red). El plan NO se guarda: se calcula = catálogo × lotes del turno.
 *  - aplica: ¿la labor toca a este lote? (listas vacías = todas; comparación sin tildes/mayúsculas/espacios/guiones).
 *  - planDeLote: cronograma del lote (fecha = siembra + DDT, jornales necesarios, avance, estado) + lo hecho fuera de plan.
 *  - qpm / semaforo: QPM = personas ÷ mz (menor es mejor): verde ≤110 % del plan, ámbar ≤125 %, rojo más.
 * Fechas siempre 'YYYY-MM-DD' (America/Tegucigalpa), sin zonas horarias de por medio.
 */

export interface Labor { id: string; nombre: string; ddt: number; jornal_mz: number; ciclos: string[]; variedades: string[]; zonas: string[]; activo?: boolean }
export interface LoteTurno {
  turno_ciclo_id: string; turno?: string; lote: string; nombre?: string | null; variedad?: string | null; zona?: string | null
  area_mz: number | null; fecha_siembra: string | null; ciclo?: string | null; puede_registrar?: boolean
}
export interface RegistroLabor { id: string; turno_ciclo_id: string; lote: string; labor_id: string; fecha: string; personas: number; area_mz: number; fuera_plan?: boolean; nota?: string | null; creado_por_nombre?: string | null
  /** sql/200: lo que ESTA persona puede hacer con el registro (la base lo calcula con la matriz de permisos). */
  puede_anular?: boolean; puede_corregir?: boolean; puede_eliminar?: boolean; corregido?: boolean }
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

/** Cronograma del lote: una fila por labor del catálogo que le toca, más lo registrado que no estaba en su plan. */
export function planDeLote(lote: LoteTurno, catalogo: Labor[], registros: RegistroLabor[], hoy: string): FilaPlan[] {
  const area = lote.area_mz ?? 0
  const propios = registros.filter((r) => r.turno_ciclo_id === lote.turno_ciclo_id && r.lote === lote.lote)
  const porLabor = new Map<string, RegistroLabor[]>()
  for (const r of propios) porLabor.set(r.labor_id, [...(porLabor.get(r.labor_id) ?? []), r])

  const armar = (labor: Labor, enPlan: boolean): FilaPlan => {
    const rs = (porLabor.get(labor.id) ?? []).slice().sort((a, b) => a.fecha.localeCompare(b.fecha))
    const fecha = lote.fecha_siembra ? sumarDiasIso(lote.fecha_siembra, labor.ddt) : null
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

  const enPlan = catalogo.filter((l) => aplica(l, lote)).map((l) => armar(l, true))
  const ids = new Set(enPlan.map((f) => f.labor.id))
  const extra = [...porLabor.keys()].filter((id) => !ids.has(id))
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
