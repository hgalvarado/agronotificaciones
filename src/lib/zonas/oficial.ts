/**
 * Zonas OFICIALES (solo para reportes de gerencia). Las zonas viejas siguen siendo las de lotes, estaciones, turnos y
 * registros; cada una apunta a su oficial en `zonas.zona_oficial_id` (sql/223). Nulo = la zona es su propia oficial.
 * El mapa sale de `fn_mapa_zona_oficial()` (sin filtro de zonas): quien solo ve la 2B igual ve el grupo «Zona-3A».
 * Sin imports del proyecto (se prueba aparte).
 */

export type ZonaConOficial = { id: string; zona_oficial_id?: string | null }

/** Id de la zona por la que se AGRUPA un reporte: la oficial, o la propia si no tiene otra. */
export function zonaOficialId(zona: ZonaConOficial): string {
  return zona.zona_oficial_id || zona.id
}

/** Una fila de `fn_mapa_zona_oficial()`. */
export type FilaMapaOficial = { zona_id: string; oficial_id: string; oficial_nombre: string }
export type OficialDe = { id: string; nombre: string }

/**
 * Resolvedor zona vieja -> oficial a partir del mapa del RPC (una llamada por carga, cero consultas por fila).
 * `zonasVisibles` (id, nombre) solo sirve para resolver por NOMBRE (el avance del plan trae nombres, no ids).
 * Sin mapa (la 223 aún no está) devuelve siempre null: el reporte agrupa por la zona misma, como antes.
 */
export function indiceDeMapa(mapa: FilaMapaOficial[], zonasVisibles: { id: string; nombre: string }[] = []) {
  const porId = new Map(mapa.map((m) => [m.zona_id, { id: m.oficial_id, nombre: m.oficial_nombre }]))
  const idPorNombre = new Map(zonasVisibles.map((z) => [z.nombre, z.id]))
  const oficialDe = (idONombre: string | null | undefined): OficialDe | null => {
    if (!idONombre) return null
    return porId.get(idONombre) ?? porId.get(idPorNombre.get(idONombre) ?? '') ?? null
  }
  return { oficialDe }
}

export type FilaZonaEtapa = {
  zona: string | null
  encargado: string | null
  etapa: number | null
  area_plan: number
  mz_avance: number
  pct_avance: number | null
}

/**
 * Junta las filas «zona vieja × etapa» (fn_avance_por_zona_etapa) por «zona oficial × etapa»: suma plan y avance y
 * recalcula el % (nulo si ninguna fila lo traía: sin labor elegida). El encargado es el de la zona OFICIAL (la fila cuya
 * zona es la oficial misma); si esa zona no tiene filas, los encargados de las zonas viejas sin repetir.
 */
export function fusionarPorOficial<T extends FilaZonaEtapa>(
  filas: T[],
  oficialDe: (nombre: string | null | undefined) => { nombre: string } | null,
): FilaZonaEtapa[] {
  type G = FilaZonaEtapa & { encargados: Set<string>; propio: string | null; conPct: boolean }
  const grupos = new Map<string, G>()
  for (const f of filas) {
    const o = oficialDe(f.zona)
    const zona = o?.nombre ?? f.zona
    const clave = `${zona ?? ''}\u0000${f.etapa ?? ''}`
    const g: G = grupos.get(clave) ?? { zona, encargado: null, etapa: f.etapa, area_plan: 0, mz_avance: 0, pct_avance: null, encargados: new Set<string>(), propio: null, conPct: false }
    g.area_plan += Number(f.area_plan) || 0
    g.mz_avance += Number(f.mz_avance) || 0
    if (f.pct_avance !== null && f.pct_avance !== undefined) g.conPct = true
    if (f.encargado) {
      g.encargados.add(f.encargado)
      if (f.zona === zona) g.propio = f.encargado
    }
    grupos.set(clave, g)
  }
  return [...grupos.values()].map(({ encargados, propio, conPct, ...g }) => ({
    ...g,
    encargado: propio ?? ([...encargados].join(', ') || null),
    pct_avance: conPct && g.area_plan > 0 ? Math.round((g.mz_avance * 10000) / g.area_plan) / 100 : null,
  }))
}
