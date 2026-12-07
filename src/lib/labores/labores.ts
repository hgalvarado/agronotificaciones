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
}

export const MSG_SIN_SENAL = 'Necesitas señal para esta pantalla.'

export function mensajeError(e: unknown): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return MSG_SIN_SENAL
  const m = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : ''
  if (!m || /failed to fetch|network|load failed/i.test(m)) return MSG_SIN_SENAL
  return m
}

async function rpc<T>(nombre: string, args?: Record<string, unknown>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error(MSG_SIN_SENAL)
  const { data, error } = await createClient().rpc(nombre, args ?? {})
  if (error) throw new Error(mensajeError(error))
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

export const guardarRegistro = (p: { id: string; turno_ciclo_id: string; lote: string; labor_id: string; fecha: string; personas: number; area_mz: number; nota?: string }) =>
  rpc<{ ya_existia?: boolean }>('fn_lab_guardar', { p })

export const anularRegistro = (id: string, motivo: string) => rpc<{ id: string }>('fn_lab_anular', { p: { id, motivo } })
