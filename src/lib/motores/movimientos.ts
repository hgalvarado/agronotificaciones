/**
 * Movimientos de Motores (sql/198), sin React: UNA sola forma de armar los eventos del historial de la estación y del
 * «Historial de movimientos» de un tanque, y de filtrarlos por motor, tanque y tipo.
 *  · Registro diario = consumo del motor (sus horas, galones y rpm).
 *  · Recepción y devolución: van al MOTOR que estaba instalado en ese tanque cuando se hicieron (`motor_equipo_id`, lo calcula
 *    la base con `_mot_motor_en`); null = no había motor (solo del tanque).
 *  · Movimientos del motor (instalar, retirar, cambio de tanque…).
 * Los ajustes del tanque contra el visor NO son eventos: se ven como avisos vigentes (`avisosAjusteVisibles`).
 */

import type { AsignacionMotor, AvisoAjuste, DevolucionMotor, EstadoMotores, MantenimientoHist, MantenimientoMotor, RecepcionMotor, RegistroMotor } from './estado'

/** Día en Honduras (UTC-6), como `diaLocal` de estado.ts (aquí sin importar valores para poder probarlo con node --test). */
function diaLocal(iso: string): string {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? new Date(t - 6 * 3600_000).toISOString().slice(0, 10) : iso.slice(0, 10)
}

export type TipoEvento = 'registro' | 'recepcion' | 'devolucion' | 'movimiento' | 'mantenimiento'

/**
 * «Tipos de acción» del historial de Motores (filtro): registros diarios, mantenimiento programado, fallas o arreglos, recepciones de
 * combustible, devoluciones de diésel y movimientos de motor (instalar, mover, retirar, al taller, de vuelta, cambio de tanque).
 */
export type CategoriaEvento = 'registro' | 'mant_programado' | 'falla' | 'recepcion' | 'devolucion' | 'movimiento'
export const CATEGORIAS_EVENTO: { valor: CategoriaEvento; etiqueta: string }[] = [
  { valor: 'registro', etiqueta: 'Registros diarios' },
  { valor: 'mant_programado', etiqueta: 'Mantenimiento programado' },
  { valor: 'falla', etiqueta: 'Fallas o arreglos' },
  { valor: 'recepcion', etiqueta: 'Recepción de combustible' },
  { valor: 'devolucion', etiqueta: 'Devolución de diésel' },
  { valor: 'movimiento', etiqueta: 'Mover o retirar motores' },
]
export function categoriaDe(ev: { tipo: TipoEvento; ref?: unknown }): CategoriaEvento {
  if (ev.tipo === 'mantenimiento') return (ev.ref as { tipo?: string } | undefined)?.tipo === 'PREVENTIVO' ? 'mant_programado' : 'falla'
  return ev.tipo
}

export type EventoBase =
  | { tipo: 'registro'; clave: string; dia: string; ts: string; motorId: string | null; tanqueId: string | null; anulado: boolean; galones: number; ref: RegistroMotor }
  | { tipo: 'recepcion'; clave: string; dia: string; ts: string; motorId: string | null; tanqueId: string | null; anulado: boolean; galones: number; ref: RecepcionMotor }
  | { tipo: 'devolucion'; clave: string; dia: string; ts: string; motorId: string | null; tanqueId: string | null; anulado: boolean; galones: number; ref: DevolucionMotor }
  | { tipo: 'mantenimiento'; clave: string; dia: string; ts: string; motorId: string | null; tanqueId: string | null; anulado: boolean; galones: number; ref: MantenimientoHist }
  | { tipo: 'movimiento'; clave: string; dia: string; ts: string; motorId: string | null; tanqueId: string | null; anulado: boolean; galones: number; ref: AsignacionMotor }

type Fuente = Pick<EstadoMotores, 'registros' | 'recepciones' | 'devoluciones' | 'asignaciones'> & { mantenimientos?: MantenimientoMotor[]; mantenimientos_hist?: MantenimientoHist[]; motores?: { equipo_id: string; estacion_id: string | null }[] }

/** Todos los eventos de una estación, del más reciente al más viejo (día del hecho, luego hora del hecho). */
export function eventosEstacion(estado: Fuente, estacionId: string): EventoBase[] {
  const lista: EventoBase[] = []
  for (const r of estado.registros) {
    if (r.estacion_id !== estacionId) continue
    lista.push({ tipo: 'registro', clave: `r${r.id}`, dia: r.fecha, ts: r.fecha_hora, motorId: r.equipo_id, tanqueId: r.tanque_id, anulado: Boolean(r.anulado_at), galones: -r.gastado_gal, ref: r })
  }
  for (const x of estado.recepciones) {
    if (x.estacion_id !== estacionId) continue
    lista.push({ tipo: 'recepcion', clave: `d${x.id}`, dia: diaLocal(x.fecha_hora), ts: x.fecha_hora, motorId: x.motor_equipo_id ?? null, tanqueId: x.tanque_id, anulado: Boolean(x.anulado_at), galones: x.galones, ref: x })
  }
  for (const x of estado.devoluciones ?? []) {
    if (x.estacion_id !== estacionId) continue
    lista.push({ tipo: 'devolucion', clave: `v${x.id}`, dia: diaLocal(x.fecha_hora), ts: x.fecha_hora, motorId: x.motor_equipo_id ?? null, tanqueId: x.tanque_id, anulado: Boolean(x.anulado_at), galones: -x.galones, ref: x })
  }
  // sql/204: todos los mantenimientos del motor. Sin la 204 (datos viejos) solo llega el último: se muestra ese.
  const mants: MantenimientoHist[] = estado.mantenimientos_hist ?? (estado.mantenimientos ?? []).map((m) => ({ ...m, registrado_por: null, anulado_at: null, motivo_anulacion: null }))
  const aqui = new Set((estado.motores ?? []).filter((m) => m.estacion_id === estacionId).map((m) => m.equipo_id))
  // lo hecho a un motor mientras está fuera de toda estación (taller) se ve desde cualquiera: si no, no habría dónde verlo ni anularlo
  const fuera = new Set((estado.motores ?? []).filter((m) => !m.estacion_id).map((m) => m.equipo_id))
  for (const m of mants) {
    if (m.estacion_id !== estacionId && !(m.estacion_id === null && (aqui.has(m.equipo_id) || fuera.has(m.equipo_id)))) continue
    lista.push({ tipo: 'mantenimiento', clave: `t${m.id}`, dia: diaLocal(m.fecha_hora), ts: m.fecha_hora, motorId: m.equipo_id, tanqueId: null, anulado: Boolean(m.anulado_at), galones: 0, ref: m })
  }
  for (const a of estado.asignaciones) {
    if (a.estacion_origen !== estacionId && a.estacion_destino !== estacionId) continue
    lista.push({
      tipo: 'movimiento',
      clave: `m${a.id}`,
      dia: diaLocal(a.fecha_hora),
      ts: a.fecha_hora,
      // un cambio de tanque toca a DOS motores (el que lo pierde y el que lo recibe): se ve con cualquier filtro de motor
      motorId: a.tipo === 'CAMBIO_TANQUE' ? null : a.equipo_id,
      tanqueId: a.tanque_id,
      anulado: Boolean(a.anulado_at),
      galones: 0,
      ref: a,
    })
  }
  return lista.sort((x, y) => y.dia.localeCompare(x.dia) || y.ts.localeCompare(x.ts))
}

export type FiltroEventos = {
  /** Motores elegidos (vacío = todos). Con motor elegido solo se ve lo de ESE motor (lo de «solo tanque» no). */
  motores?: string[]
  /** Solo lo de este tanque (consumos de sus motores, entradas, salidas y movimientos que lo tocan). */
  tanque?: string | null
  tipos?: TipoEvento[]
}

export function filtrarEventos<E extends Pick<EventoBase, 'tipo' | 'motorId' | 'tanqueId'>>(eventos: E[], f: FiltroEventos): E[] {
  const sel = new Set(f.motores ?? [])
  const tipos = f.tipos && f.tipos.length > 0 ? new Set(f.tipos) : null
  return eventos.filter((e) => {
    if (tipos && !tipos.has(e.tipo)) return false
    if (f.tanque && e.tanqueId !== f.tanque) return false
    if (sel.size > 0) {
      // el cambio de tanque (motorId null, tipo movimiento) toca a dos motores: se ve con cualquiera
      if (e.motorId === null ? e.tipo !== 'movimiento' : !sel.has(e.motorId)) return false
    }
    return true
  })
}

/** Avisos de ajuste visibles: de la estación (o del tanque) y sin los descartados en este teléfono que aún no subieron. */
export function avisosAjusteVisibles(avisos: AvisoAjuste[] | undefined, f: { estacionId?: string; tanqueId?: string }, descartadosLocales: ReadonlyMap<string, number>): AvisoAjuste[] {
  return (avisos ?? []).filter((a) => {
    if (f.estacionId && a.estacion_id !== f.estacionId) return false
    if (f.tanqueId && a.tanque_id !== f.tanqueId) return false
    const v = descartadosLocales.get(a.clave)
    return v === undefined || Math.abs(v - a.cantidad) > 0.005
  })
}

/** «Ajuste de +58 gal · 05/12 · Tololar · se igualó al visor» (fecha en Honduras). */
export function textoAvisoAjuste(a: Pick<AvisoAjuste, 'cantidad' | 'fecha_hora' | 'tanque'>): string {
  const n = Math.abs(a.cantidad)
  const num = Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '')
  const d = diaLocal(a.fecha_hora)
  return `Ajuste de ${a.cantidad > 0 ? '+' : '−'}${num} gal · ${d.slice(8, 10)}/${d.slice(5, 7)} · ${a.tanque} · se igualó al visor`
}
