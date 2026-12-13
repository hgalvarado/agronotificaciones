/**
 * Zonas OFICIALES (solo para reportes de gerencia). Las zonas viejas siguen siendo las de lotes, estaciones, turnos y
 * registros; cada una apunta a su oficial en `zonas.zona_oficial_id` (sql/223). Nulo = la zona es su propia oficial.
 * Sin imports del proyecto (se prueba aparte).
 */

export type ZonaConOficial = { id: string; zona_oficial_id?: string | null }

/** Id de la zona por la que se AGRUPA un reporte: la oficial, o la propia si no tiene otra. */
export function zonaOficialId(zona: ZonaConOficial): string {
  return zona.zona_oficial_id || zona.id
}

export type ZonaCatalogo = { id: string; nombre: string; zona_oficial_id?: string | null; responsable?: string | null }

/** Índices para resolver zona vieja -> oficial sin consultar por fila: por id y por nombre. */
export function indiceDeZonas(zonas: ZonaCatalogo[]) {
  const porId = new Map(zonas.map((z) => [z.id, z]))
  const porNombre = new Map(zonas.map((z) => [z.nombre, z]))
  /** Zona oficial (id y nombre) de una zona vieja dada por id o por nombre; null si no se conoce. */
  const oficialDe = (idONombre: string | null | undefined): { id: string; nombre: string; responsable: string | null } | null => {
    if (!idONombre) return null
    const z = porId.get(idONombre) ?? porNombre.get(idONombre)
    if (!z) return null
    const o = porId.get(zonaOficialId(z)) ?? z
    return { id: o.id, nombre: o.nombre, responsable: o.responsable ?? null }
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
 * recalcula el % (nulo si ninguna fila lo traía: sin labor elegida). El encargado es el de la zona oficial; si no lo tiene,
 * los de las zonas viejas sin repetir. Una zona que no se reconoce queda tal cual.
 */
export function fusionarPorOficial<T extends FilaZonaEtapa>(
  filas: T[],
  oficialDe: (nombre: string | null | undefined) => { nombre: string; responsable: string | null } | null,
): FilaZonaEtapa[] {
  const grupos = new Map<string, FilaZonaEtapa & { encargados: Set<string>; conPct: boolean }>()
  for (const f of filas) {
    const o = oficialDe(f.zona)
    const zona = o?.nombre ?? f.zona
    const clave = `${zona ?? ''}\u0000${f.etapa ?? ''}`
    const g = grupos.get(clave) ?? { zona, encargado: o?.responsable ?? null, etapa: f.etapa, area_plan: 0, mz_avance: 0, pct_avance: null, encargados: new Set<string>(), conPct: false }
    g.area_plan += Number(f.area_plan) || 0
    g.mz_avance += Number(f.mz_avance) || 0
    if (f.pct_avance !== null && f.pct_avance !== undefined) g.conPct = true
    if (f.encargado) g.encargados.add(f.encargado)
    grupos.set(clave, g)
  }
  return [...grupos.values()].map(({ encargados, conPct, ...g }) => ({
    ...g,
    encargado: g.encargado ?? ([...encargados].join(', ') || null),
    pct_avance: conPct && g.area_plan > 0 ? Math.round((g.mz_avance * 10000) / g.area_plan) / 100 : null,
  }))
}
