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
/** Mismo formato de número en toda la ventana y en la base (`_mot_num_txt`): sin «.00» ni separador de miles. */
const gal = (n: number) => `${r2(n)} gal`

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
  /** la misma explicación que guarda la base en la alerta (sql/193) */
  explicacion: ExplicacionCuadre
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
  // Regla de la base (sql/180/186): con registro de un día POSTERIOR el tanque se iguala al visor (la recepción no suma);
  // si no, solo se suma.
  const realinea = Boolean(a.ultimoRegistroFecha && a.fecha < a.ultimoRegistroFecha)
  const esperado = a.esperadoAntes ?? null
  const e = explicarRecepcion({ saldoAntes: a.saldoAntes, galones: a.galones, realinea, esperado, visorFecha: a.ultimoRegistroFecha })
  const antes = e.saldo_antes
  const despues = e.saldo_despues
  const avisos: AvisoCuadre[] = []
  if (realinea) {
    avisos.push({ codigo: 'FECHA_ANTERIOR_AL_VISOR', texto: `${fraseDentroVisor(e)} El tanque se iguala a ese visor.` })
  } else if (esperado !== null && Math.abs(a.saldoAntes - esperado) > 0.005) {
    const dif = r2(a.saldoAntes - esperado)
    avisos.push({
      codigo: 'DESCUADRE_PREVIO',
      texto: `El tanque no cuadra con el visor: ${dif < 0 ? 'faltan' : 'sobran'} ${gal(Math.abs(dif))}. Se avisará a tu supervisor.`,
    })
  }
  if (a.capacidad && despues > a.capacidad + 0.005) {
    avisos.push({ codigo: 'SUPERA_CAPACIDAD', texto: `Quedarían ${gal(despues)} y el tanque es de ${gal(a.capacidad)}.` })
  }
  const mayor = a.recientes.length ? Math.max(...a.recientes) : 0
  if (mayor > 0 && a.galones > 2 * mayor) {
    avisos.push({ codigo: 'GALONES_ATIPICOS', texto: `${gal(a.galones)} es mucho más que lo recibido antes (máximo ${gal(mayor)}).` })
  }
  const cambio = Math.abs(e.cambio) < 0.005 ? '' : ` (${e.cambio > 0 ? '+' : '−'}${numTxt(Math.abs(e.cambio))})`
  return {
    antes,
    despues,
    suma: !realinea,
    titulo: realinea ? `El tanque ${fraseCambio(e)}` : `Recibes ${gal(a.galones)} y tenías ${gal(antes)}`,
    lineas: [
      { texto: 'Tenías', valor: gal(antes) },
      { texto: 'Recibes', valor: realinea ? `${gal(a.galones)} (ya en el visor)` : `+ ${gal(a.galones)}` },
      { texto: 'Quedarán', valor: `${gal(despues)}${cambio}` },
    ],
    avisos,
    explicacion: e,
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

// ---------------------------------------------------------------- explicación única del cuadre (sql/193)
/**
 * UNA sola explicación del cuadre del tanque (sql/193). La base la arma en `_mot_cuadre_explicacion` y la guarda en la alerta
 * (`alertas.datos`) y en el aviso al autor (CUADRE_AJUSTADO); la ventana «Revisa antes de guardar» la calcula aquí con la MISMA
 * fórmula. Cifra titular: cuánto cambió el tanque (después − antes). El ajuste contable queda solo en el detalle.
 * pruebas/unit/motores_cuadre_explicacion.test.mjs usa los números de pruebas/sql/193.
 */

export type OperacionCuadre =
  | 'recepcion' | 'correccion_recepcion' | 'registro_diario' | 'correccion_registro' | 'devolucion' | 'anulacion'
  | 'cambio_tanque' | 'mantenimiento' | 'retiro' | 'alinear' | 'otra'

export type ExplicacionCuadre = {
  operacion?: OperacionCuadre
  verbo?: string
  /** quien guardó (null = Sistema) */
  autor?: string | null
  /** si guardó a nombre de otra persona */
  a_nombre_de?: string | null
  tanque?: string
  saldo_antes: number
  saldo_despues: number
  /** después − antes (la cifra titular) */
  cambio: number
  /** lo que la operación declaró que entra (devolución en negativo) */
  recibido?: number
  /** galones de esa entrada que el visor ya incluía (no se suman) */
  dentro_visor?: number
  /** lo que el sistema asentó para igualar al visor */
  ajuste: number
  visor?: number | null
  /** AAAA-MM-DD del último visor */
  visor_fecha?: string | null
  /** lo que queda sin cuadrar después de la operación */
  diferencia?: number
}

/** Igual que `_mot_num_txt` de la base: sin «.00» y sin separador de miles (1234.5). */
export const numTxt = (n: number) => String(r2(n))
const conSigno = (n: number) => `${n > 0 ? '+' : '−'}${numTxt(Math.abs(n))}`
/** AAAA-MM-DD → dd/mm/aaaa (vacío si no hay). */
export const dm = (iso?: string | null) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '')

/**
 * Recepción, como la base (sql/180/186/193): si su día es ANTERIOR al último visor, el visor ya la incluye y el tanque se iguala
 * al visor (después = visor); si no, se suma. ajuste = cambio − recibido.
 */
export function explicarRecepcion(a: {
  saldoAntes: number
  galones: number
  /** true: la fecha es anterior al último visor */
  realinea: boolean
  /** lo que dice el visor ANTES de esta recepción (null sin registro diario) */
  esperado: number | null
  visorFecha?: string | null
  tanque?: string
}): ExplicacionCuadre {
  const antes = r2(a.saldoAntes)
  const despues = a.realinea ? r2(a.esperado ?? a.saldoAntes) : r2(a.saldoAntes + a.galones)
  const cambio = r2(despues - antes)
  const visorDespues = a.esperado === null ? null : r2(a.realinea ? a.esperado : a.esperado + a.galones)
  return {
    operacion: 'recepcion',
    verbo: 'Recepción',
    tanque: a.tanque,
    saldo_antes: antes,
    saldo_despues: despues,
    cambio,
    recibido: r2(a.galones),
    dentro_visor: a.realinea ? r2(a.galones) : 0,
    ajuste: r2(cambio - a.galones),
    visor: visorDespues,
    visor_fecha: a.visorFecha ?? null,
    diferencia: visorDespues === null ? 0 : r2(despues - visorDespues),
  }
}

/** Frase titular: «pasa de 51 a 187 gal (+136)» o «sigue en 100 gal». */
export function fraseCambio(e: Pick<ExplicacionCuadre, 'saldo_antes' | 'saldo_despues' | 'cambio'>): string {
  return Math.abs(e.cambio) < 0.005
    ? `sigue en ${numTxt(e.saldo_despues)} gal`
    : `pasa de ${numTxt(e.saldo_antes)} a ${numTxt(e.saldo_despues)} gal (${conSigno(e.cambio)})`
}

/** «Tus 20 gal ya estaban dentro del visor del 03/12.» (vacío si nada quedó dentro del visor). */
export function fraseDentroVisor(e: Pick<ExplicacionCuadre, 'dentro_visor' | 'visor_fecha'>, tus = true): string {
  const d = e.dentro_visor ?? 0
  if (d <= 0.005) return ''
  const f = dm(e.visor_fecha)
  return `${tus ? 'Tus' : 'Los'} ${numTxt(d)} gal ya estaban dentro del visor${f ? ` del ${f}` : ''}.`
}

/** Nombre de quien originó: la persona, o «Sistema» solo si no hay autor. */
export function autorTxt(autor?: string | null): string {
  return autor?.trim() || 'Sistema'
}

/** Texto corto (mismo que arma la base en `_mot_cuadre_texto`), para mostrar si no hay cuerpo. */
export function textoExplicacion(e: ExplicacionCuadre): string {
  const t = e.tanque ?? 'Tanque'
  const quien = `${e.verbo ?? 'Operación'} de ${autorTxt(e.autor)}${e.a_nombre_de ? ` (a nombre de ${e.a_nombre_de})` : ''}.`
  if (Math.abs(e.ajuste) > 0.005) {
    const cab = Math.abs(e.cambio) < 0.005
      ? `${t}: sigue en ${numTxt(e.saldo_despues)} gal.`
      : `${t}: ${numTxt(e.saldo_antes)} → ${numTxt(e.saldo_despues)} gal (${conSigno(e.cambio)}).`
    const f = dm(e.visor_fecha)
    const vis = f ? ` Igualado al visor del ${f}.` : ' Igualado al visor.'
    const dentro = (e.dentro_visor ?? 0) > 0.005 ? ` ${numTxt(e.dentro_visor ?? 0)} gal ya estaban en el visor.` : ''
    return `${cab}${vis}${dentro} ${quien}`
  }
  const dif = e.diferencia ?? 0
  return `${t}: tiene ${numTxt(e.saldo_despues)} gal y el visor dice ${numTxt(e.visor ?? 0)} (${dif < 0 ? 'faltan' : 'sobran'} ${numTxt(Math.abs(dif))} gal). ${quien}`
}

/** Lee `alertas.datos` (o null si no es una explicación válida). */
export function leerExplicacion(x: unknown): ExplicacionCuadre | null {
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  const n = (k: string) => (o[k] === undefined || o[k] === null ? undefined : Number(o[k]))
  const antes = n('saldo_antes')
  const despues = n('saldo_despues')
  const cambio = n('cambio')
  if (![antes, despues, cambio].every((v) => typeof v === 'number' && Number.isFinite(v))) return null
  return {
    operacion: o.operacion as OperacionCuadre | undefined,
    verbo: typeof o.verbo === 'string' ? o.verbo : undefined,
    autor: typeof o.autor === 'string' ? o.autor : null,
    a_nombre_de: typeof o.a_nombre_de === 'string' ? o.a_nombre_de : null,
    tanque: typeof o.tanque === 'string' ? o.tanque : undefined,
    saldo_antes: antes as number,
    saldo_despues: despues as number,
    cambio: cambio as number,
    recibido: n('recibido'),
    dentro_visor: n('dentro_visor'),
    ajuste: n('ajuste') ?? 0,
    visor: n('visor') ?? null,
    visor_fecha: typeof o.visor_fecha === 'string' ? o.visor_fecha : null,
    diferencia: n('diferencia'),
  }
}
