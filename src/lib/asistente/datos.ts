/**
 * Lo que el asistente guarda y pide (267): lo aprendido del administrador (copia en el teléfono, solo baja si cambió) y la cola de
 * preguntas sin respuesta (si no hay señal se envían después; el id evita contarlas dos veces).
 */
import { createClient } from '@/lib/supabase/client'
import { claveDuda } from './buscar'

export type Aprendida = { id: string; pregunta: string; respuesta: string }
export type MiDuda = { id: string; pregunta: string; estado: 'pendiente' | 'respondida' | 'descartada'; respuesta: string | null }
export type Aprendido = { huella?: string; aprendidas: Aprendida[]; mias: MiDuda[] }

const VACIO: Aprendido = { aprendidas: [], mias: [] }
const copia = (u: string) => `asistente:copia:${u}`
const cola = (u: string) => `asistente:cola:${u}`

type Pendiente = { p_id: string; p_clave: string; p_pregunta: string; p_pantalla: string; p_motivo: 'sin_respuesta' | 'no_sirvio' }

function leer<T>(clave: string, porDefecto: T): T {
  try {
    return JSON.parse(localStorage.getItem(clave) ?? '') as T
  } catch {
    return porDefecto
  }
}

function guardar(clave: string, v: unknown) {
  try {
    localStorage.setItem(clave, JSON.stringify(v))
  } catch {
    // sin espacio: no es grave
  }
}

export const aprendidoGuardado = (usuarioId: string): Aprendido => leer(copia(usuarioId), VACIO)

export async function bajarAprendido(usuarioId: string): Promise<Aprendido> {
  const antes = aprendidoGuardado(usuarioId)
  const { data, error } = await createClient().rpc('fn_asistente_bajar', { p_huella: antes.huella ?? null })
  if (error || !data || (data as { sin_cambios?: boolean }).sin_cambios) return antes
  guardar(copia(usuarioId), data)
  return data as Aprendido
}

let enviando = false

export async function enviarPendientes(usuarioId: string): Promise<void> {
  if (enviando) return
  enviando = true
  try {
    for (const p of leer<Pendiente[]>(cola(usuarioId), [])) {
      const { error } = await createClient().rpc('fn_asistente_preguntar', p)
      if (error) return // sin señal o sin la migración: queda en el teléfono
      guardar(cola(usuarioId), leer<Pendiente[]>(cola(usuarioId), []).filter((x) => x.p_id !== p.p_id))
    }
  } finally {
    enviando = false
  }
}

export function avisarDuda(usuarioId: string, texto: string, pantalla: string, motivo: Pendiente['p_motivo']) {
  const pendientes = leer<Pendiente[]>(cola(usuarioId), [])
  guardar(cola(usuarioId), [...pendientes, { p_id: crypto.randomUUID(), p_clave: claveDuda(texto), p_pregunta: texto, p_pantalla: pantalla, p_motivo: motivo }].slice(-20))
  return enviarPendientes(usuarioId)
}
