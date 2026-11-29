/**
 * sql/169 · Pestañas de Campo con acceso sí/no y modo de acceso por módulo.
 *
 * Cada pestaña es una acción de la matriz (`pestana_*`). La página (servidor) arma el `AccesoCampo` y el
 * componente esconde lo que no tiene permiso. Puro: ni React ni Supabase.
 */

/** Cómo se registra en el módulo: con la estación a cargo, o por el permiso y la zona del rol. */
export type ModoAcceso = 'estacionero' | 'zona'

export type AccesoCampo = {
  /** Acciones de pestaña permitidas. null = el módulo no tiene pestañas en la matriz (antes de la 169): todas. */
  pestanas: string[] | null
  modo: ModoAcceso
}

/** Sin migración o sin datos: todo visible y el modo de siempre del módulo. */
export function accesoPorOmision(modo: ModoAcceso): AccesoCampo {
  return { pestanas: null, modo }
}

/** Pestaña del componente → acción de la matriz. Las que no están aquí no se recortan. */
export const PESTANA_ACCION = {
  fertirriego: {
    estacion: 'pestana_bodega',
    general: 'pestana_general',
    turnos: 'pestana_turnos',
    bitacora: 'pestana_bitacora',
    relevos: 'pestana_relevos',
    traslados: 'pestana_traslados',
  },
  motores: {
    hoy: 'pestana_hoy',
    motores: 'pestana_motores',
    historial: 'pestana_historial',
    tanques: 'pestana_tanques',
  },
  inyeccion: {
    historial: 'pestana_historial',
    plan: 'pestana_plan',
    lote: 'pestana_lote',
    bodega: 'pestana_bodega',
  },
} as const satisfies Record<string, Record<string, string>>

export type ModuloConPestanas = keyof typeof PESTANA_ACCION

/** ¿Se ve esta pestaña? */
export function pestanaPermitida(modulo: ModuloConPestanas, clave: string, acceso: AccesoCampo | null | undefined): boolean {
  if (!acceso || acceso.pestanas === null) return true
  const accion = (PESTANA_ACCION[modulo] as Record<string, string>)[clave]
  return !accion || acceso.pestanas.includes(accion)
}

/** Las claves visibles, en el mismo orden. */
export function filtrarPestanas<T extends string>(modulo: ModuloConPestanas, claves: readonly T[], acceso: AccesoCampo | null | undefined): T[] {
  return claves.filter((c) => pestanaPermitida(modulo, c, acceso))
}

/** La pestaña que queda elegida: la pedida si se ve; si no, la primera visible (o la pedida si no hay ninguna). */
export function pestanaValida<T extends string>(pedida: T, visibles: readonly T[]): T {
  return visibles.includes(pedida) ? pedida : (visibles[0] ?? pedida)
}

/** Las pestañas permitidas de una pantalla, a partir de sus acciones y de los permisos «pantalla:accion». */
export function pestanasDe(pantalla: string, accionesPantalla: readonly string[], permisos: Set<string>): string[] | null {
  const pestanas = accionesPantalla.filter((a) => a.startsWith('pestana_'))
  if (pestanas.length === 0) return null
  return pestanas.filter((a) => permisos.has(`${pantalla}:${a}`) || permisos.has('__sin_migracion__'))
}
