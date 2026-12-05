/**
 * Cuadre del tanque en el teléfono (diseño 2026-12-04): la suma que se le muestra a quien registra ANTES de guardar.
 * Puro (sin React) para probarlo aparte. La base hace el cuadre de verdad (sql/180+); esto es la prevención.
 */

import type { EstadoMotores, RegistroMotor } from './estado'

export type AvisoCuadre = {
  codigo: 'FECHA_ANTERIOR_AL_VISOR' | 'DESCUADRE_PREVIO' | 'SUPERA_CAPACIDAD' | 'GALONES_ATIPICOS' | 'SALDO_NEGATIVO' | 'VISOR_INICIAL_DISTINTO'
  texto: string
}

/** Día (AAAA-MM-DD) en hora de Honduras (UTC-6); igual que `diaLocal` de estado.ts (aquí solo tipos se importan, para poder probarlo aparte). */
const diaLocal = (iso: string) => {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? new Date(t - 6 * 3600_000).toISOString().slice(0, 10) : iso.slice(0, 10)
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

/**
 * Lo que el visor dice que debe haber en el tanque (misma regla que `_mot_esperado_tanque`, sql/188): visor final del último
 * registro vigente (no histórico) + recepciones y devoluciones posteriores (las del MISMO día solo si llegaron DESPUÉS del
 * registro; las devoluciones del mismo día siempre). null si el tanque no tiene registro diario vigente. Los suministros de
 * bodega no bajan al teléfono: con ellos la cuenta local puede diferir y la base manda.
 */
export function esperadoTanque(estado: EstadoMotores, tanqueId: string): number | null {
  let r: RegistroMotor | null = null
  for (const x of estado.registros) {
    if (x.tanque_id !== tanqueId || x.anulado_at || x.observaciones?.includes('REGISTRO_HISTORICO')) continue
    if (!r || x.fecha > r.fecha || (x.fecha === r.fecha && x.fecha_hora > r.fecha_hora)) r = x
  }
  if (!r) return null
  let total = r.visor_fin
  for (const rec of estado.recepciones) {
    if (rec.tanque_id !== tanqueId || rec.anulado_at) continue
    const dia = diaLocal(rec.fecha_hora)
    const despuesDelRegistro = !rec.recibido_en || !r.recibido_en || rec.recibido_en > r.recibido_en
    if (dia > r.fecha || (dia === r.fecha && despuesDelRegistro)) total += rec.galones
  }
  for (const dev of estado.devoluciones ?? []) {
    if (dev.tanque_id !== tanqueId || dev.anulado_at) continue
    if (diaLocal(dev.fecha_hora) >= r.fecha) total -= dev.galones
  }
  return r2(total)
}

export type ResumenRecepcion = {
  antes: number
  despues: number
  /** false: la fecha cae antes del último visor; la base no lo suma al tanque (lo iguala al visor). */
  suma: boolean
  titulo: string
  lineas: { texto: string; valor: string }[]
  avisos: AvisoCuadre[]
}

export function resumenRecepcion(a: {
  saldoAntes: number
  galones: number
  /** AAAA-MM-DD del día de la recepción. */
  fecha: string
  ultimoRegistroFecha: string | null
  capacidad: number | null
  recientes: number[]
  /** Lo que dice el visor hoy (esperadoTanque); null si no hay registro diario. */
  esperadoAntes?: number | null
}): ResumenRecepcion {
  const antes = r2(a.saldoAntes)
  const realinea = Boolean(a.ultimoRegistroFecha && a.fecha < a.ultimoRegistroFecha)
  const esperado = a.esperadoAntes ?? null
  // Regla de la base (sql/180/186): con registro de un día POSTERIOR el tanque se iguala al visor (la recepción no suma);
  // si no, solo se suma.
  const despues = realinea ? r2(esperado ?? a.saldoAntes) : r2(a.saldoAntes + a.galones)
  const avisos: AvisoCuadre[] = []
  if (realinea && a.ultimoRegistroFecha) {
    avisos.push({
      codigo: 'FECHA_ANTERIOR_AL_VISOR',
      texto: `Esta fecha es anterior al último visor (${dmy(a.ultimoRegistroFecha)}): ese visor ya incluye este combustible, por eso no se suma al tanque.`,
    })
  }
  if (esperado !== null && Math.abs(a.saldoAntes - esperado) > 0.005) {
    const dif = r2(a.saldoAntes - esperado)
    avisos.push({
      codigo: 'DESCUADRE_PREVIO',
      texto: `Ojo: el tanque ya tenía ${gal(Math.abs(dif))} ${dif > 0 ? 'de más' : 'de menos'} frente al visor. ${realinea ? 'Al guardar se igualará al visor.' : 'Se avisará a tu supervisor.'}`,
    })
  }
  if (a.capacidad && despues > a.capacidad + 0.005) {
    avisos.push({ codigo: 'SUPERA_CAPACIDAD', texto: `Quedarían ${gal(despues)} y el tanque es de ${gal(a.capacidad)}.` })
  }
  const mayor = a.recientes.length ? Math.max(...a.recientes) : 0
  if (mayor > 0 && a.galones > 2 * mayor) {
    avisos.push({ codigo: 'GALONES_ATIPICOS', texto: `${gal(a.galones)} es mucho más que lo recibido antes (máximo ${gal(mayor)}).` })
  }
  return {
    antes,
    despues,
    suma: !realinea,
    titulo: realinea ? 'Este combustible no se suma al tanque' : `Recibes ${gal(a.galones)} y tenías ${gal(antes)}`,
    lineas: [
      { texto: 'Tenías', valor: gal(antes) },
      realinea ? { texto: 'Se suma al tanque', valor: 'No' } : { texto: 'Recibes', valor: `+ ${gal(a.galones)}` },
      { texto: 'Quedarán', valor: gal(despues) },
    ],
    avisos,
  }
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
