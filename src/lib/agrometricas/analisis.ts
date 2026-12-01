/**
 * AgroMétricas › Análisis de extractor y savia: tipos y llamadas a la base (sql/171). Todo EN LÍNEA (la ingeniera
 * registra con señal). La base decide qué ve, guarda, edita y elimina cada persona; aquí no se mira ningún rol.
 */

import { createClient } from '@/lib/supabase/client'
import type { DdtPlan, FilaMatriz, Rango } from './analisisPuro'

export interface TipoMuestra { codigo: string; nombre: string; activo: boolean; orden: number }
export interface Elemento { codigo: string; nombre: string; unidad: string | null; orden: number; columna: Columna }
export type Columna = 'ca' | 'k' | 'na' | 'no3' | 'ph' | 'ce' | 'p'
export const COLUMNAS: Columna[] = ['ca', 'k', 'na', 'no3', 'ph', 'ce', 'p']
export interface ConfigAnalisis {
  tipos: TipoMuestra[]; elementos: Elemento[]; ddt_plan: DdtPlan[]; rangos: Rango[]; leido_at: string; puede_configurar: boolean
  /** sql/173: variedades sin análisis (nombre del catálogo) y el catálogo de variedades para elegirlas. */
  variedades_excluidas?: string[]; variedades_catalogo?: string[]
}
export interface LoteTurno { lote: string; nombre: string | null; variedad: string | null; area_mz?: number | null }
export interface TurnoAnalisis {
  id: string; turno: string; temporada: string; ciclo: string | null; fecha_siembra: string | null; area_mz: number | null
  zona_id: string | null; zona: string | null; variedad: string | null; variedades: string[]; lotes: LoteTurno[]; puede_registrar: boolean
  /** Responsable del turno (sql/173, lo publica AGL); null = no hay. */
  responsable?: string | null
}
export interface Muestra {
  id: string; tipo: string; tipo_nombre: string; turno_ciclo_id: string; turno: string; temporada: string; ciclo: string | null
  fecha_siembra: string | null; area_mz: number | null; zona_id: string | null; zona: string | null; fecha: string; ddt: number | null
  ca: number | null; k: number | null; na: number | null; no3: number | null; ph: number | null; ce: number | null; p: number | null
  observacion: string | null; origen: string; creado_en: string; creado_por_nombre: string | null; editado_en: string | null
  editado_por_nombre: string | null; variedad: string | null; variedades: string[]; lotes: LoteTurno[]; puede_editar: boolean
  responsable?: string | null
}
/** Una fila de la matriz de Seguimiento (sql/172): un turno con sus celdas por DDT plan. */
export type FilaSeguimiento = FilaMatriz
export interface Seguimiento {
  hoy: string; temporada: string | null; tipo: string | null; tipo_nombre: string | null
  tipos: { codigo: string; nombre: string }[]; filas: FilaSeguimiento[]
}
export interface FiltrosListado {
  temporada?: string; todas_las_temporadas?: boolean; zonas?: string[]; turnos?: string[]; tipos?: string[]; ddts?: number[]; variedades?: string[]
  desde?: string; hasta?: string; solo_activos?: boolean; limite?: number; pagina?: number; orden?: 'asc' | 'desc'
}

export const MSG_SIN_SENAL = 'Necesitas señal para esta pantalla.'

/** Mensaje claro: sin red → «Necesitas señal»; si no, el de la base. */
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

export const leerConfig = () => rpc<ConfigAnalisis>('fn_agm_analisis_config', { p: {} })
export const leerTurnos = () => rpc<{ temporada: string | null; turnos: TurnoAnalisis[] }>('fn_agm_analisis_turnos')
/** Una sola consulta: todos los turnos visibles × DDT plan para un tipo (zonas vacías = todas las visibles). */
export const leerSeguimiento = (tipo: string | null, zonas: string[] = []) =>
  rpc<Seguimiento>('fn_agm_analisis_seguimiento', { p: { ...(tipo ? { tipo } : {}), ...(zonas.length ? { zonas } : {}) } })
export const listarMuestras = (f: FiltrosListado) =>
  rpc<{ total: number; limite: number; pagina: number; temporada?: string | null; filas: Muestra[] }>('fn_agm_analisis_listar', { p: f })
export const guardarMuestra = (p: Record<string, unknown>) =>
  rpc<{ ya_existia: boolean; registro: Record<string, unknown> }>('fn_agm_analisis_guardar', { p })
export const editarMuestra = (p: Record<string, unknown>) =>
  rpc<{ cambio: boolean; registro: Record<string, unknown> }>('fn_agm_analisis_editar', { p })
export const eliminarMuestra = (id: string, motivo: string) =>
  rpc<{ id: string }>('fn_agm_analisis_eliminar', { p: { id, motivo } })
export const guardarConfig = (p: Record<string, unknown>) =>
  rpc<{ cambios: number; config: ConfigAnalisis }>('fn_agm_analisis_config_guardar', { p })

/** «Ciclo 1», «Ciclo-1», «1» → «1» (para comparar y mostrar). */
export const numeroCiclo = (c: string | null | undefined) => (c ?? '').replace(/\D+/g, '') || null
