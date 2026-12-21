/**
 * Guías por PASO con globitos flotantes que señalan un botón o campo (nada de párrafos: pensado para quien lee poco).
 * Cada globito: un icono y UNA frase corta (máx. ~45 letras). `objetivo` = selector CSS de lo que se señala; si ese elemento no está
 * en pantalla (por ejemplo por permisos) el globito se salta solo. Texto puro: pesa unos KB, viaja con la app y funciona sin señal.
 */

export type Burbuja = { objetivo: string; texto: string }

const SIGUIENTE = '[data-siguiente]'
const GUARDAR = '[data-guardar-registro]'
const AGREGAR = '[data-agregar-linea]'

export const GUIAS: Record<string, Record<string, Burbuja[]>> = {
  recibir: {
    quien: [
      { objetivo: '[data-selector-chofer]', texto: '👤 Elige quién trajo el producto' },
      { objetivo: '[data-selector-vehiculo]', texto: '🚚 Y en qué vehículo vino' },
    ],
    que: [
      { objetivo: '[data-cantidad]', texto: '🔢 Escribe cuánto llegó de cada uno' },
      { objetivo: AGREGAR, texto: '➕ ¿Llegó otro? Búscalo aquí' },
    ],
    envases: [{ objetivo: '[data-sin-envases]', texto: '📦 ¿No hubo envases? Déjalo así' }],
    revisa: [{ objetivo: GUARDAR, texto: '✅ Si todo está bien, toca Guardar' }],
  },
  aplicar: {
    ddt: [
      { objetivo: '[data-selector-turno]', texto: '🌱 Elige el turno que vas a regar' },
      { objetivo: '[data-ddts]', texto: '📅 Y el día del plan' },
    ],
    productos: [
      { objetivo: '[data-aplicado]', texto: '🔢 Escribe lo que echaste al tanque' },
      { objetivo: AGREGAR, texto: '➕ ¿Echaste otro? Agrégalo aquí' },
    ],
    horas: [{ objetivo: '[data-k="paso"]', texto: '⏱ Anota las horas de riego' }],
    revisa: [{ objetivo: GUARDAR, texto: '✅ Si todo está bien, toca Guardar' }],
  },
  contar: {
    productos: [{ objetivo: '[data-conteo-material]', texto: '🔢 Escribe lo que hay en la bodega' }],
    envases: [{ objetivo: '[data-conteo-envases]', texto: '📦 Cuenta los envases' }],
    revisa: [{ objetivo: GUARDAR, texto: '✅ Si todo está bien, toca Guardar' }],
  },
}

export { SIGUIENTE }

export function burbujasDe(id: string, paso: string): Burbuja[] {
  return GUIAS[id]?.[paso] ?? []
}
