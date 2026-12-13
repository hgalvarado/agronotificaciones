import type { FilaMapaOficial } from './oficial'

type ClienteRpc = { rpc: (fn: string) => PromiseLike<{ data: unknown; error: unknown }> }

/** Lee `fn_mapa_zona_oficial()`. Si falla (la sql/223 aún no está en esa base) devuelve [] y todo agrupa por la zona misma. */
export async function leerMapaOficial(supabase: ClienteRpc): Promise<FilaMapaOficial[]> {
  try {
    const { data, error } = await supabase.rpc('fn_mapa_zona_oficial')
    return error ? [] : ((data as FilaMapaOficial[] | null) ?? [])
  } catch {
    return []
  }
}

const CLAVE = 'agro.mapa_zona_oficial'
const VIGENCIA_MS = 10 * 60 * 1000
let enMemoria: { t: number; mapa: FilaMapaOficial[] } | null = null
let pendiente: Promise<FilaMapaOficial[]> | null = null

/**
 * Para el teléfono/navegador: UNA llamada cada 10 min (memoria + localStorage para trabajar sin señal). Si falla y hay una
 * copia guardada, usa esa; si no, [] (agrupa por la zona misma).
 */
export function mapaOficialCacheado(supabase: ClienteRpc): Promise<FilaMapaOficial[]> {
  if (enMemoria && Date.now() - enMemoria.t < VIGENCIA_MS) return Promise.resolve(enMemoria.mapa)
  if (pendiente) return pendiente
  pendiente = (async () => {
    const mapa = await leerMapaOficial(supabase)
    try {
      if (mapa.length > 0) {
        enMemoria = { t: Date.now(), mapa }
        localStorage.setItem(CLAVE, JSON.stringify(mapa))
        return mapa
      }
      const guardado = localStorage.getItem(CLAVE)
      if (guardado) return JSON.parse(guardado) as FilaMapaOficial[]
    } catch {
      /* sin localStorage: se sigue sin copia */
    }
    return mapa
  })().finally(() => {
    pendiente = null
  })
  return pendiente
}
