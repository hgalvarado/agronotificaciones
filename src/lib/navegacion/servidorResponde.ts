/**
 * ¿El servidor contesta AHORA? `navigator.onLine` no basta en el campo: con señal débil dice «en línea» y las
 * peticiones fallan. Y si el refresco del layout (`router.refresh()`) falla, Next 16 recarga la página entera del
 * navegador (sin su modo offline) y se pierde lo que la persona escribía. Por eso, antes de un refresco que estuvo
 * diferido se sondea con la consulta más barata (la versión de acceso) y un tope de 5 s.
 * `postgrest-js` devuelve `status: 0` cuando la red falla (o el sondeo se agota); cualquier respuesta HTTP, aunque
 * sea un error de la base, prueba que el servidor está al alcance.
 */
import type { createClient } from '@/lib/supabase/client'

const TOPE_SONDEO_MS = 5_000

export async function servidorResponde(supabase: ReturnType<typeof createClient>, ms = TOPE_SONDEO_MS): Promise<boolean> {
  try {
    const consulta = supabase.rpc('fn_mi_version_acceso')
    const senal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : null
    const { status } = await (senal ? consulta.abortSignal(senal) : consulta)
    return status !== 0
  } catch {
    return false
  }
}
