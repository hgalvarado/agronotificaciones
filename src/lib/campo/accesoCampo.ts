import { createClient } from '@/lib/supabase/server'
import { getPermisos } from '@/lib/auth'
import { accesoPorOmision, pestanasDe, type AccesoCampo, type ModoAcceso } from './pestanas'

/**
 * sql/169 · Lo que la página de un módulo de Campo le pasa al teléfono: qué pestañas ve y cómo se registra.
 * Una sola lectura pequeña de `pantallas`. Sin la 169 (columna inexistente) cae al comportamiento de antes.
 */
export async function getAccesoCampo(pantalla: string, modoPorOmision: ModoAcceso): Promise<AccesoCampo> {
  const supabase = await createClient()
  const [permisos, { data, error }] = await Promise.all([
    getPermisos(),
    supabase.from('pantallas').select('acciones, modo_acceso').eq('codigo', pantalla).maybeSingle(),
  ])
  if (error || !data) return accesoPorOmision(modoPorOmision)
  const fila = data as { acciones: string[] | null; modo_acceso: string | null }
  const modo: ModoAcceso = fila.modo_acceso === 'zona' || fila.modo_acceso === 'estacionero' ? fila.modo_acceso : modoPorOmision
  return { pestanas: pestanasDe(pantalla, fila.acciones ?? [], permisos), modo }
}
