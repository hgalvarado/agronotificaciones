/**
 * Labores Culturales: llamadas a la base (sql/199). En línea (como Análisis): sin señal, «Necesitas señal».
 * La base decide qué ve, registra y anula cada persona (por zona); aquí no se mira ningún rol.
 */

import { createClient } from '@/lib/supabase/client'
import type { Labor, LoteTurno, RegistroLabor } from './laboresPura'

export interface EstadoLabores {
  hoy: string
  temporada: string | null
  catalogo: Labor[]
  lotes: LoteTurno[]
  registros: RegistroLabor[]
  /** sql/200: permisos globales de la persona (los botones se ocultan si no tiene ninguno). */
  permisos?: { anular?: boolean; corregir?: boolean; eliminar_completo?: boolean; es_admin?: boolean }
  /** sql/201: ventana de la temporada; una siembra fuera de ella es un error de digitación del plan. */
  temporada_inicio?: string | null
  temporada_fin?: string | null
}

export const MSG_SIN_SENAL = 'Necesitas señal para esta pantalla.'

export function mensajeError(e: unknown): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return MSG_SIN_SENAL
  const m = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : ''
  if (!m || /failed to fetch|network|load failed/i.test(m)) return MSG_SIN_SENAL
  return m
}

/** Error de una llamada: `red` = no llegó a la base (sin señal), se puede reintentar; `codigo` = el de Postgres si lo hay. */
export type ErrorLabores = Error & { red: boolean; codigo?: string }

const esRed = (m: string) => !m || /failed to fetch|network|load failed|fetch/i.test(m)

export const huboFalloDeRed = (e: unknown): boolean => Boolean(e && typeof e === 'object' && (e as { red?: boolean }).red)

async function rpc<T>(nombre: string, args?: Record<string, unknown>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw Object.assign(new Error(MSG_SIN_SENAL), { red: true })
  let res
  try {
    res = await createClient().rpc(nombre, args ?? {})
  } catch (e) {
    throw Object.assign(new Error(MSG_SIN_SENAL), { red: esRed(e instanceof Error ? e.message : ''), codigo: undefined })
  }
  const { data, error } = res
  if (error) {
    const crudo = (error as { message?: string }).message ?? ''
    throw Object.assign(new Error(mensajeError(error)), { red: esRed(crudo), codigo: (error as { code?: string }).code })
  }
  return data as T
}

/** El catálogo llega con `codigo`; en pantalla se usa `id` (= código). */
type LaborCruda = Omit<Labor, 'id'> & { id?: string; codigo?: string }

export async function leerEstado(): Promise<EstadoLabores> {
  const e = await rpc<Omit<EstadoLabores, 'catalogo'> & { catalogo: LaborCruda[] }>('fn_lab_estado')
  return {
    ...e,
    catalogo: (e.catalogo ?? []).map((l) => ({ ...l, id: l.id ?? l.codigo ?? '', ciclos: l.ciclos ?? [], variedades: l.variedades ?? [], zonas: l.zonas ?? [] })),
    lotes: e.lotes ?? [],
    registros: e.registros ?? [],
  }
}

export const guardarRegistro = (p: NuevoRegistro) =>
  rpc<{ ya_existia?: boolean }>('fn_lab_guardar', { p })

export const corregirRegistro = (p: { id: string; nuevo_id: string; fecha: string; personas: number; area_mz: number; labor_id?: string; nota?: string; motivo?: string }) =>
  rpc<{ ya_existia?: boolean }>('fn_lab_corregir', { p })

export const eliminarCompleto = (id: string, motivo: string) => rpc<{ id: string }>('fn_lab_eliminar_completo', { p: { id, motivo } })

export const anularRegistro = (id: string, motivo: string) => rpc<{ id: string }>('fn_lab_anular', { p: { id, motivo } })

export type NuevoRegistro = { id: string; ciclo: string; variedad?: string | null; lote: string; labor_id: string; fecha: string; personas: number; area_mz: number; nota?: string }

// ---- carga inmediata: lo último bueno queda en el teléfono (por persona) y se muestra al abrir mientras se actualiza ----
const clavaCache = (u: string) => `labores:estado2:${u}`

export function leerCache(usuarioId: string): EstadoLabores | null {
  try {
    const t = typeof localStorage === 'undefined' ? null : localStorage.getItem(clavaCache(usuarioId))
    const e = t ? (JSON.parse(t) as EstadoLabores) : null
    return e && Array.isArray(e.lotes) && Array.isArray(e.catalogo) && Array.isArray(e.registros) ? e : null
  } catch {
    return null
  }
}

export function guardarCache(usuarioId: string, e: EstadoLabores): void {
  try { localStorage.setItem(clavaCache(usuarioId), JSON.stringify(e)) } catch { /* sin espacio o sin almacenamiento: no pasa nada */ }
}
