/**
 * 165 · Estado liviano de campo (puro, sin red ni alias: se prueba con `node --test pruebas/unit/campo_liviano.test.mjs`).
 */

import type { EstadoCampo, Operacion } from './tipos'

/**
 * 165 · Motores, Inyección y el panel de Envíos no usan el plan ni el kardex de Fertirriego: bajan un estado LIVIANO
 * (estaciones, custodia, permisos, choferes, vehículos, saldos, sus envíos y, en Inyección, materiales). Fertirriego
 * sigue bajando todo (`undefined`).
 */
export type ModuloLiviano = 'motores' | 'inyeccion' | 'envios'

/**
 * Los registros que el estado liviano deja al día (sus efectos son saldos, custodia o catálogos que el liviano trae).
 * Si se envió cualquier otro (p. ej. una aplicación de Fertirriego que esperaba sin señal), se baja el estado completo
 * para que lo guardado de Fertirriego no quede atrás.
 */
export const TIPOS_LIVIANOS = new Set<string>([
  'aplicacion_lote',
  'motor_asignar',
  'motor_retiro',
  'motor_registro_diario',
  'motor_mantenimiento',
  'diesel_recibir',
  'diesel_devolver',
  'chofer',
  'vehiculo',
])

/** La base aún sin la 165: se usa la función completa como antes. */
export function faltaFuncion(e: { code?: string; message?: string }): boolean {
  return e.code === 'PGRST202' || e.code === '42883' || /fn_fert_estado_campo_liviano/i.test(e.message ?? '')
}

/**
 * Lo liviano se mezcla con lo guardado: lo que trae reemplaza; lo que no trae (plan, movimientos, aplicaciones…) se
 * conserva del estado completo anterior, para que Fertirriego siga funcionando sin señal en este teléfono.
 */
export function fusionarLiviano(anterior: EstadoCampo | null, liviano: Partial<EstadoCampo> & { liviano?: string }): EstadoCampo {
  const { liviano: _modulo, ...nuevo } = liviano
  void _modulo
  const base: EstadoCampo = anterior ?? {
    servidor_en: nuevo.servidor_en ?? '',
    desde: nuevo.servidor_en ?? '',
    yo: nuevo.yo ?? { id: '', nombre: '' },
    estaciones: [],
    turnos: [],
    plan: [],
    materiales: [],
    choferes: [],
    vehiculos: [],
    choferes_vehiculos: [],
    saldos: [],
    saldos_previos: [],
    movimientos: [],
    recepciones: [],
    aplicaciones: [],
    bitacora_riego: [],
    mis_operaciones: [],
  }
  return { ...base, ...nuevo }
}

/** ¿Lo que se va a enviar deja al día el estado liviano? (todo es de Motores/Inyección/choferes/vehículos) */
/** Anular algo de Motores también es liviano (no toca Fertirriego); anular una aplicación de Fertirriego no. */
const ANULA_MOTORES = new Set(['motor_registro', 'diesel_recepcion', 'diesel_devolucion', 'motor_asignacion', 'motor_mantenimiento'])

export function liviandadPosible(pendientes: Pick<Operacion, 'tipo' | 'datos'>[]): boolean {
  return pendientes.every((o) => TIPOS_LIVIANOS.has(o.tipo) || (o.tipo === 'anulacion' && ANULA_MOTORES.has(String(o.datos?.documento_tipo ?? ''))))
}
