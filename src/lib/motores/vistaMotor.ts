/**
 * Lo que la pantalla necesita de un motor de la estación, ya calculado sin red: saldo del tanque, horas para el mantenimiento
 * (con las estimadas aparte) y los semáforos con «qué toca ahora». Une estado.ts (lo bajado + lo pendiente) y senales.ts (las reglas).
 */

import type { EstadoMotores, MotorEstacion, OperacionPendienteMotor } from './estado'
import { cuadreLibro, fraseDiferencia, libroConCola, saldoLibro, type Libro } from './cuadre'
import { ayudaLocal, fechaUltimaLocal, horasMantDetalle, type AyudaLocal } from './senales'

export type VistaMotor = {
  motor: MotorEstacion
  saldo: number | null
  horas: number
  estimadas: number
  fechaUltima: string | null
  ayuda: AyudaLocal
}

/** Texto corto del descuadre del tanque: «Revisar: no cuadra con el visor (sobran 29 gal)». null si cuadra. */
export function avisoCuadreTanque(libro: Libro, tanqueId: string): string | null {
  const c = cuadreLibro(libro, tanqueId)
  if (c.esperado === null || Math.abs(c.diferencia) <= 0.005) return null
  return `Revisar: no cuadra con el visor (${fraseDiferencia(c.saldo, c.esperado)}).`
}

export function vistaMotor(motor: MotorEstacion, estado: EstadoMotores, pendientes: OperacionPendienteMotor[], hoy: string, libroDado?: Libro | null): VistaMotor {
  const libro = libroDado ?? (motor.tanque ? libroConCola(estado, pendientes) : null)
  const saldo = motor.tanque && libro ? saldoLibro(libro, motor.tanque.id) : null
  const { horas, estimadas } = horasMantDetalle(motor, estado.registros, pendientes)
  const fechaUltima = fechaUltimaLocal(motor, pendientes)
  const avisoCuadre = motor.tanque && libro ? avisoCuadreTanque(libro, motor.tanque.id) : null
  return { motor, saldo, horas, estimadas, fechaUltima, ayuda: ayudaLocal({ motor, saldoTanque: saldo, horasDesdeMant: horas, horasEstimadas: estimadas, fechaUltima, hoy, avisoCuadre }) }
}
