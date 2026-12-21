/**
 * Inyección POR ZONA (sql/166): la zona es lo principal (lotes, plan, historial); la estación solo se elige por producto
 * cuando salió de una bodega. Cuentas puras: ni React, ni IndexedDB, ni red.
 */

import type { Estacion, Persona } from '@/lib/fertirriego/tipos'
import type { FilaPlanInyeccion } from './aplicarLote'
import type { AplicacionInyeccion } from './estado'
import { normLote, type LoteCatalogo } from './lotes'

/** Estación (bodega) para «¿De qué estación salió?» (fn_iny_estado_campo → `estaciones`, sql/166). */
export type EstacionInyeccion = {
  id: string
  nombre: string
  zona_id: string | null
  zona: string | null
  prueba?: boolean
  /** sql/238: el administrador la marcó «sin negativos»: la base no deja que un producto quede por debajo de 0. */
  sin_negativos?: boolean
  /** sql/238: puede autorizar un saldo negativo (con causa) en esta estación. */
  autorizar_saldo?: boolean
  /** Saldo del servidor por producto (material_id → cantidad). */
  saldos?: Record<string, number>
}

export type ZonaInyeccion = { id: string; nombre: string }

/** Id de «Sin zona» (lotes o estaciones sin zona asignada). */
export const SIN_ZONA = ''
const nombreZona = (z: string | null | undefined) => (z && z.trim() ? z.trim() : 'Sin zona')

/** Las zonas de la persona: las de sus lotes y sus estaciones, sin repetir, por nombre. */
export function zonasDisponibles(lotes: LoteCatalogo[], estaciones: { zona_id: string | null; zona: string | null }[]): ZonaInyeccion[] {
  const m = new Map<string, string>()
  for (const x of [...lotes, ...estaciones]) {
    const id = x.zona_id ?? SIN_ZONA
    if (!m.has(id) || m.get(id) === 'Sin zona') m.set(id, nombreZona(x.zona))
  }
  // «Sin zona» va al final: nunca debe salir elegida por omisión si hay zonas reales
  return [...m.entries()].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => Number(a.id === SIN_ZONA) - Number(b.id === SIN_ZONA) || a.nombre.localeCompare(b.nombre, 'es', { numeric: true }))
}

/** Lote normalizado → zona (del catálogo del teléfono). */
export function mapaZonaLote(lotes: LoteCatalogo[]): Map<string, string> {
  const m = new Map<string, string>()
  for (const l of lotes) {
    const k = normLote(l.nomenclatura)
    // con varias temporadas, la activa manda
    if (!m.has(k) || l.activa) m.set(k, l.zona_id ?? SIN_ZONA)
  }
  return m
}

/** Zona de un lote; null si el lote no está en el catálogo del teléfono. */
export function zonaDeLote(lotes: LoteCatalogo[], lote: string): string | null {
  return mapaZonaLote(lotes).get(normLote(lote)) ?? null
}

/** Las estaciones de una zona (por nombre). */
export function estacionesDeZona<T extends { zona_id: string | null; nombre: string }>(estaciones: T[], zonaId: string): T[] {
  return estaciones.filter((e) => (e.zona_id ?? SIN_ZONA) === zonaId).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }))
}

/**
 * El plan de una zona (categorías activas): las líneas cuyo lote es de la zona. Si el lote no está en el catálogo del
 * teléfono, cuenta la zona de la estación del plan; si tampoco hay, se muestra (mejor visible que perdido).
 */
export function planDeZona(
  plan: FilaPlanInyeccion[],
  lotes: LoteCatalogo[],
  estaciones: { id: string; zona_id: string | null }[],
  zonaId: string,
  activas: Set<string>
): FilaPlanInyeccion[] {
  const zl = mapaZonaLote(lotes)
  const ze = new Map(estaciones.map((e) => [e.id, e.zona_id ?? SIN_ZONA]))
  return plan.filter((p) => {
    if (!activas.has(p.categoria_clave)) return false
    const z = zl.get(normLote(p.lote)) ?? (p.estacion_id ? ze.get(p.estacion_id) : undefined)
    return z === undefined || z === zonaId
  })
}

/** Zona de una aplicación: la suya (166); si es vieja, la de su estación; si no, la de su lote. */
export function zonaDeAplicacion(
  a: Pick<AplicacionInyeccion, 'lote' | 'estacion_id' | 'zona_id'>,
  zl: Map<string, string>,
  ze: Map<string, string>
): string | null {
  if (a.zona_id) return a.zona_id
  if (a.estacion_id && ze.has(a.estacion_id)) return ze.get(a.estacion_id)!
  return zl.get(normLote(a.lote)) ?? null
}

/** Las aplicaciones de una zona, la más reciente primero (anuladas incluidas). */
export function historialDeZona(
  aplicaciones: AplicacionInyeccion[],
  lotes: LoteCatalogo[],
  estaciones: { id: string; zona_id: string | null }[],
  zonaId: string
): AplicacionInyeccion[] {
  const zl = mapaZonaLote(lotes)
  const ze = new Map(estaciones.map((e) => [e.id, e.zona_id ?? SIN_ZONA]))
  return aplicaciones
    .filter((a) => (zonaDeAplicacion(a, zl, ze) ?? zonaId) === zonaId)
    .sort((a, b) => b.fecha_hora.localeCompare(a.fecha_hora))
}

/** Los ciclos que se ofrecen para un lote: los de su plan; si no tiene, los del plan de la zona. Nunca texto libre. */
export function ciclosParaLote(plan: FilaPlanInyeccion[], lote: string): string[] {
  const orden = (xs: string[]) => [...new Set(xs)].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
  const delLote = plan.filter((p) => normLote(p.lote) === normLote(lote) && p.ciclo).map((p) => p.ciclo as string)
  if (delLote.length) return orden(delLote)
  return orden(plan.filter((p) => p.ciclo).map((p) => p.ciclo as string))
}

/** «¿Salió de la bodega?» Sí: la estación por defecto de un producto (la preferida si es de la zona; si la zona tiene una sola, esa). */
export function estacionPorDefecto(estacionesZona: { id: string }[], preferida: string | null | undefined): string {
  if (preferida && estacionesZona.some((e) => e.id === preferida)) return preferida
  return estacionesZona.length === 1 ? estacionesZona[0].id : ''
}

/**
 * El «marco» de los formularios de Inyección por zona: la zona hace de encabezado y la persona registra a su nombre (no
 * hay custodia de una estación). Los permisos son los de Inyección; la base los vuelve a comprobar (sql/166).
 */
export function marcoDeZona(zona: ZonaInyeccion, yo: Persona, permisos: { registrar: boolean; anular: boolean; corregir?: boolean }): Estacion {
  return {
    id: `zona:${zona.id || 'sin'}`,
    nombre: zona.nombre,
    zona_id: zona.id || null,
    zona: zona.nombre,
    custodio_id: yo.id,
    custodio: yo.nombre,
    custodia_estado: 'ACTIVA',
    custodia_desde: null,
    permisos: {
      recibir: false,
      aplicar: permisos.registrar,
      contar: false,
      relevo: false,
      trasladar: false,
      autorizar_traslado: false,
      anular: permisos.anular,
      corregir: permisos.corregir ?? false,
      en_nombre_de: false,
      administrar: false,
      gestionar_choferes: false,
    },
    personas: [],
  }
}

/** La zona que se abre: la guardada si existe; si no, la de la estación que usa en Campo; si no, la primera. */
export function zonaInicial(zonas: ZonaInyeccion[], guardada: string | null, zonaEstacion: string | null | undefined): ZonaInyeccion | null {
  return (
    (guardada !== null ? zonas.find((z) => z.id === guardada) : undefined) ??
    (zonaEstacion !== undefined ? zonas.find((z) => z.id === (zonaEstacion ?? SIN_ZONA)) : undefined) ??
    zonas[0] ??
    null
  )
}
