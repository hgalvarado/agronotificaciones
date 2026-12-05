/**
 * Cuadre del tanque en el teléfono (diseño 2026-12-04): la suma que se le muestra a quien registra ANTES de guardar.
 * Puro (sin React) para probarlo aparte. La base hace el cuadre de verdad (sql/180+); esto es la prevención.
 */

import type { EstadoMotores } from './estado'

export type AvisoCuadre = {
  codigo: 'FECHA_ANTERIOR_AL_VISOR' | 'SUPERA_CAPACIDAD' | 'GALONES_ATIPICOS' | 'SALDO_NEGATIVO' | 'VISOR_INICIAL_DISTINTO'
  texto: string
}

const r2 = (n: number) => Math.round(n * 100) / 100
const dmy = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso)
const gal = (n: number) => `${r2(n).toLocaleString('es-HN', { maximumFractionDigits: 2 })} gal`

/** Administrador o rol con «Registrar sin alertas de cuadre»: no ven la ventana ni disparan la alerta (decisión 2026-12-04). */
export function exentoDeAlertasCuadre(estado: EstadoMotores | null | undefined): boolean {
  const p = estado?.permisos
  return p?.es_admin === true || p?.motor_sin_alerta_cuadre === true
}

/** Último día con registro vigente (no anulado) del tanque, o null. */
export function ultimoRegistroTanque(estado: EstadoMotores, tanqueId: string): string | null {
  let ultimo: string | null = null
  for (const r of estado.registros) if (r.tanque_id === tanqueId && !r.anulado_at && (!ultimo || r.fecha > ultimo)) ultimo = r.fecha
  return ultimo
}

/** Galones de las últimas 10 recepciones vigentes del tanque (para detectar cantidades atípicas). */
export function recepcionesRecientes(estado: EstadoMotores, tanqueId: string): number[] {
  return estado.recepciones.filter((x) => x.tanque_id === tanqueId && !x.anulado_at).slice(0, 10).map((x) => x.galones)
}

export function resumenRecepcion(a: {
  saldoAntes: number
  galones: number
  /** AAAA-MM-DD del día de la recepción. */
  fecha: string
  ultimoRegistroFecha: string | null
  capacidad: number | null
  recientes: number[]
}): { antes: number; despues: number; avisos: AvisoCuadre[] } {
  let despues = r2(a.saldoAntes + a.galones)
  const avisos: AvisoCuadre[] = []
  if (a.ultimoRegistroFecha && a.fecha <= a.ultimoRegistroFecha) {
    despues = r2(a.saldoAntes)   // la base realinea con el visor: esa fecha ya está incluida y el saldo no sube
    avisos.push({
      codigo: 'FECHA_ANTERIOR_AL_VISOR',
      texto: `El visor del ${dmy(a.ultimoRegistroFecha)} ya incluye esta fecha: el saldo del tanque debería seguir en ${gal(a.saldoAntes)}.`,
    })
  }
  if (a.capacidad && despues > a.capacidad + 0.005) {
    avisos.push({ codigo: 'SUPERA_CAPACIDAD', texto: `Quedarían ${gal(despues)} y el tanque es de ${gal(a.capacidad)}.` })
  }
  const mayor = a.recientes.length ? Math.max(...a.recientes) : 0
  if (mayor > 0 && a.galones > 2 * mayor) {
    avisos.push({ codigo: 'GALONES_ATIPICOS', texto: `${gal(a.galones)} es mucho más que lo recibido antes (máximo ${gal(mayor)}).` })
  }
  return { antes: r2(a.saldoAntes), despues, avisos }
}

export function resumenDevolucion(a: { saldoAntes: number; galones: number }): { antes: number; despues: number; avisos: AvisoCuadre[] } {
  const despues = r2(a.saldoAntes - a.galones)
  const avisos: AvisoCuadre[] = despues < -0.005 ? [{ codigo: 'SALDO_NEGATIVO', texto: `El tanque quedaría en ${gal(despues)}.` }] : []
  return { antes: r2(a.saldoAntes), despues, avisos }
}

/** Registro diario: visor inicial + recibido − visor final = gastado. Avisa si el inicial no sigue al final anterior. */
export function resumenRegistro(a: { visorIni: number; recibido: number; visorFin: number; visorEsperado: number | null }): {
  gastado: number
  avisos: AvisoCuadre[]
} {
  const gastado = r2(a.visorIni + a.recibido - a.visorFin)
  const avisos: AvisoCuadre[] = []
  if (a.visorEsperado !== null && Math.abs(a.visorIni - a.visorEsperado) > 0.005) {
    avisos.push({
      codigo: 'VISOR_INICIAL_DISTINTO',
      texto: `El visor inicial (${gal(a.visorIni)}) no sigue al final anterior: debería ser ${gal(a.visorEsperado)}.`,
    })
  }
  return { gastado, avisos }
}

export const textoGalones = gal
