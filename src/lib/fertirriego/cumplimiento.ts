/**
 * Cumplimiento de cada aplicación contra el PLAN publicado por AGL (sql/197). Puro: ni React ni red; solo tipos y
 * `ddt.ts`, así que corre sin conexión con lo que el teléfono ya bajó (plan, turnos, aplicaciones, cola).
 *
 * Reglas (UNA sola fuente de cada número; el SQL de la 197 las lee de la configuración y una prueba de contrato las
 * compara: `pruebas/unit/fertirriego_cumplimiento.test.mjs`):
 *   - DDT real = día de la aplicación − fecha de siembra del turno (`ddtReal`).
 *   - A tiempo = misma fecha que la del plan; DENTRO de rango = hasta TOLERANCIA_DDT_DIAS de diferencia (misma tolerancia
 *     que ya usa Inyección y AGL: `lib/inyeccion/cumplimiento.ts` → TOLERANCIA_DIAS = 1).
 *   - Producto: |real − plan| hasta TOLERANCIA_PCT % del plan = «ok» (verde; es `fert_configuracion.tolerancia_plan_pct`,
 *     el mismo 5 % de los comparativos); hasta CERCA_PCT % = «cerca» (ámbar); más = «fuera» (rojo).
 *     Plan > 0 y nada aplicado = «no_aplicado» (rojo); aplicado sin estar en el plan = «extra» (ámbar).
 *   - Indicador: ✕ fuera (DDT fuera de rango o algún producto fuera/no aplicado) · ⚠ revisar (cerca o extra) · ✓ cumple.
 *   - «Ya aplicado» (pendientes) = hay una aplicación vigente del turno con ese producto cuya fecha del plan es la del
 *     plan (o, sin fecha del plan y sin ser «extra», se hizo ese mismo día): es `fechaPlanDe` de ddt.ts y
 *     `_fert_pendientes` de la base.
 */

import { aplicacionesDelTurno, ddtReal, ddtsDelTurno, diasEntre, fechaPlanDe, tarjetasDelTurno, type AplicacionVista, type TarjetaDdt } from './ddt'
import type { EstadoCampo, Operacion } from './tipos'

/** Días que se aceptan alrededor del DDT del plan (= TOLERANCIA_DIAS de Inyección; = fert_configuracion.tolerancia_ddt_dias). */
export const TOLERANCIA_DDT_DIAS = 1
/** % que se acepta entre plan y aplicado (= fert_configuracion.tolerancia_plan_pct). */
export const TOLERANCIA_PCT = 5
/** Hasta aquí es «cerca» (ámbar): 3 veces la tolerancia. */
export const CERCA_PCT = TOLERANCIA_PCT * 3
/** Pendientes: cuántos días atrás se mira el plan (= alertas_config.aplicacion_ventana_dias). */
export const VENTANA_PENDIENTES_DIAS = 7
/** Pendientes: desde cuántos días de atraso la alerta es «alta» (= alertas_config.aplicacion_atraso_alta_dias). */
export const ATRASO_ALTA_DIAS = 3
/** Una estación solo reclama pendientes si tuvo alguna aplicación en estos días (= _fert_pendientes). */
export const EN_USO_DIAS = 30

export type EstadoProducto = 'ok' | 'cerca' | 'fuera' | 'no_aplicado' | 'extra'
export type Indicador = 'cumple' | 'revisar' | 'fuera'

export type ComparaProducto = {
  material_id: string
  plan: number
  real: number
  dif: number
  /** % contra el plan (null si no hay plan). */
  pct: number | null
  estado: EstadoProducto
}

export type Cumplimiento = {
  /** true = no hay plan contra qué comparar (el motivo va en `motivo`). */
  sinPlan: boolean
  motivo: string | null
  ddtPlan: number | null
  fechaPlan: string | null
  ddtReal: number | null
  /** Días de la aplicación contra la fecha del plan (+ tarde, − temprano); null sin plan. */
  dias: number | null
  dentro: boolean
  /** «a tiempo» · «+2 d» · «−1 d» */
  textoDias: string
  /** «DDT 24 · a tiempo» */
  chip: string
  indicador: Indicador
  productos: ComparaProducto[]
  /** Otras aplicaciones del mismo DDT del plan (suman al comparativo). */
  otras: number
}

const num = (v: unknown) => Number(v ?? 0) || 0
const redondear = (n: number) => Math.round(n * 10000) / 10000

export function textoDiasDif(dias: number | null): string {
  if (dias === null) return ''
  if (dias === 0) return 'a tiempo'
  return dias > 0 ? `+${dias} d` : `−${Math.abs(dias)} d`
}

/** Estado de un producto: plan contra real. */
export function estadoProducto(plan: number, real: number): { estado: EstadoProducto; pct: number | null } {
  if (plan <= 0) return { estado: real > 0 ? 'extra' : 'ok', pct: null }
  if (real <= 0) return { estado: 'no_aplicado', pct: -100 }
  const pct = ((real - plan) / plan) * 100
  const a = Math.abs(pct)
  // 1e-9: 5 % exacto es «ok» aunque el decimal binario se pase por una milésima
  return { estado: a <= TOLERANCIA_PCT + 1e-9 ? 'ok' : a <= CERCA_PCT + 1e-9 ? 'cerca' : 'fuera', pct: Math.round(pct * 10) / 10 }
}

/**
 * Compara UNA aplicación con el DDT del plan al que pertenece. `tarjeta` es la del DDT (suma de las aplicaciones de ese
 * DDT); null si la aplicación no pertenece a ningún DDT del plan (extra, sin DDT o turno sin plan).
 */
export function compararAplicacion(a: AplicacionVista, tarjeta: TarjetaDdt | null, fechaSiembra: string | null | undefined, hayPlanTurno: boolean): Cumplimiento {
  const real = a.ddt_real ?? ddtReal(fechaSiembra, a.fecha)
  if (!tarjeta || tarjeta.tipo !== 'plan' || !tarjeta.fechaPlan) {
    const motivo = a.extra ? 'Aplicación extra' : !hayPlanTurno ? 'El turno no tiene plan publicado' : 'No se ligó a un DDT del plan'
    return { sinPlan: true, motivo, ddtPlan: null, fechaPlan: null, ddtReal: real, dias: null, dentro: false, textoDias: '', chip: real !== null ? `DDT ${real} · sin plan` : 'Sin plan', indicador: 'revisar', productos: [], otras: 0 }
  }
  const dias = diasEntre(tarjeta.fechaPlan, a.fecha)
  const dentro = Math.abs(dias) <= TOLERANCIA_DDT_DIAS
  const productos: ComparaProducto[] = tarjeta.productos.map((p) => {
    const r = redondear(p.real + p.pendiente)
    const { estado, pct } = estadoProducto(p.plan, r)
    return { material_id: p.material_id, plan: p.plan, real: r, dif: redondear(r - p.plan), pct, estado }
  })
  const rojo = productos.some((p) => p.estado === 'fuera' || p.estado === 'no_aplicado')
  const ambar = productos.some((p) => p.estado === 'cerca' || p.estado === 'extra')
  const indicador: Indicador = !dentro || rojo ? 'fuera' : ambar ? 'revisar' : 'cumple'
  const textoDias = textoDiasDif(dias)
  const ddtMostrar = real ?? tarjeta.ddtPlan
  return {
    sinPlan: false,
    motivo: null,
    ddtPlan: tarjeta.ddtPlan,
    fechaPlan: tarjeta.fechaPlan,
    ddtReal: real,
    dias,
    dentro,
    textoDias,
    chip: `DDT ${ddtMostrar ?? '—'} · ${textoDias}`,
    indicador,
    productos,
    otras: Math.max(0, tarjeta.aplicaciones.length - 1),
  }
}

/** Cumplimiento de cada aplicación de la estación, por id de aplicación (servidor o pendiente de enviar). */
export function cumplimientoPorAplicacion(estado: Pick<EstadoCampo, 'turnos' | 'plan' | 'aplicaciones'>, cola: Operacion[], estacionId: string): Map<string, Cumplimiento> {
  const salida = new Map<string, Cumplimiento>()
  for (const t of estado.turnos) {
    if (t.estacion_id !== estacionId) continue
    const apls = aplicacionesDelTurno(estado.aplicaciones, cola, t.id, t.fecha_siembra)
    if (apls.length === 0) continue
    const ddts = ddtsDelTurno(estado.plan, t.id)
    const tarjetas = tarjetasDelTurno(ddts, apls)
    const fechas = new Set(ddts.map((d) => d.fecha))
    for (const a of apls) {
      const f = fechaPlanDe(a, fechas)
      const tarjeta = f ? (tarjetas.find((x) => x.tipo === 'plan' && x.fechaPlan === f) ?? null) : null
      salida.set(a.id, compararAplicacion(a, tarjeta, t.fecha_siembra, ddts.length > 0))
    }
  }
  return salida
}

export type Pendiente = {
  turno_ciclo_id: string
  turno: string
  fecha_plan: string
  ddt: number
  material_id: string
  plan: number
  /** Días desde la fecha del plan (0 = toca hoy). */
  atraso: number
  alta: boolean
}

/**
 * Lo del plan que ya tocaba y no se ha aplicado: fecha del plan entre hoy − ventana y hoy, cantidad > 0, sin aplicación
 * vigente (servidor o por enviar) del turno con ese producto en ese DDT. Es la misma cuenta que `_fert_pendientes`.
 */
export function pendientesDelPlan(estado: Pick<EstadoCampo, 'turnos' | 'plan' | 'aplicaciones' | 'en_uso'>, cola: Operacion[], estacionId: string, hoy: string, ventana = VENTANA_PENDIENTES_DIAS): Pendiente[] {
  const salida: Pendiente[] = []
  // Estación «en uso»: alguna aplicación vigente en los últimos EN_USO_DIAS (si nadie la usa, no hay nada que reclamar)
  // 232: el servidor dice qué estaciones están en uso (el teléfono ya no baja 30 días de aplicaciones); sin ese dato se deduce como antes
  const enUso =
    (estado.en_uso ? estado.en_uso.includes(estacionId) : false) ||
    estado.aplicaciones.some((a) => a.estacion_id === estacionId && !a.anulado_at && diasEntre(String(a.fecha).slice(0, 10), hoy) <= EN_USO_DIAS) ||
    cola.some((o) => o.estado_local === 'PENDIENTE' && (o.tipo === 'aplicacion' || o.tipo === 'aplicacion_historica') && o.datos.estacion_id === estacionId)
  if (!enUso) return salida
  for (const t of estado.turnos) {
    if (t.estacion_id !== estacionId || !t.activo) continue
    const apls = aplicacionesDelTurno(estado.aplicaciones, cola, t.id, t.fecha_siembra)
    const ddts = ddtsDelTurno(estado.plan, t.id)
    const fechas = new Set(ddts.map((d) => d.fecha))
    const hechos = new Set<string>()
    for (const a of apls) {
      const f = fechaPlanDe(a, fechas)
      if (!f) continue
      for (const [m, c] of a.lineas) if (c > 0) hechos.add(`${f}|${m}`)
    }
    for (const d of ddts) {
      const atraso = diasEntre(d.fecha, hoy)
      if (atraso < 0 || atraso > ventana) continue
      for (const [m, c] of d.productos) {
        if (num(c) <= 0 || hechos.has(`${d.fecha}|${m}`)) continue
        salida.push({ turno_ciclo_id: t.id, turno: t.turno, fecha_plan: d.fecha, ddt: d.ddt, material_id: m, plan: c, atraso, alta: atraso >= ATRASO_ALTA_DIAS })
      }
    }
  }
  return salida.sort((a, b) => b.atraso - a.atraso || a.turno.localeCompare(b.turno, 'es', { numeric: true }) || a.ddt - b.ddt)
}

/** «faltó aplicar hace 2 días» / «toca aplicar hoy» (mismo texto que la alerta de la base). */
export function textoAtraso(atraso: number): string {
  if (atraso <= 0) return 'toca aplicar hoy'
  return `faltó aplicar hace ${atraso} ${atraso === 1 ? 'día' : 'días'}`
}
