/**
 * Cuadre del tanque en el teléfono (diseño 2026-12-04): la suma que se le muestra a quien registra ANTES de guardar.
 * Puro (sin React) para probarlo aparte. La base hace el cuadre de verdad (sql/180+); esto es la prevención.
 */

import type { DevolucionMotor, EstadoMotores, OperacionPendienteMotor, RecepcionMotor, RegistroMotor } from './estado'

export type AvisoCuadre = {
  codigo: 'FECHA_ANTERIOR_AL_VISOR' | 'DESCUADRE_PREVIO' | 'SUPERA_CAPACIDAD' | 'GALONES_ATIPICOS' | 'SALDO_NEGATIVO' | 'VISOR_INICIAL_DISTINTO' | 'IGUALA_VISOR' | 'SALDO_CAMBIO'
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

// ================================================================ ORDEN DEL VISOR (sql/194) · la ÚNICA copia en el teléfono
/**
 * Qué entradas ya están dentro del visor de un registro. La base GUARDA la decisión (`mot_visor_orden`, sql/194) y la manda en
 * `orden_visor` de cada registro y recepción ('-infinity' = recepción atrasada: ya estaba en el visor de su día). Aquí solo se
 * compara, con el MISMO predicado que `_mot_tras_visor`; lo que está en cola (sin señal) se ordena después de todo lo bajado,
 * en el orden en que se hizo, y se rotula «estimado». pruebas/unit/motores_contrato_visor.test.mjs compara contra la base.
 */
type ConOrden = { orden_visor?: string | null; recibido_en?: string | null; _orden?: number }

/** Momento con el que se compara un documento (ms; -Infinity = atrasada). */
export function ordenDe(x: ConOrden): number {
  if (typeof x._orden === 'number') return x._orden
  const o = x.orden_visor ?? x.recibido_en ?? null
  if (!o) return -Infinity   // estado viejo sin orden: como la base sin fila (lo viejo ya estaba en el visor)
  if (o === '-infinity') return -Infinity
  if (o === 'infinity') return Infinity
  if (/^-?\d+(\.\d+)?$/.test(o)) return Number(o)   // sql/194: milisegundos con fracción (precisión de microsegundos)
  const t = Date.parse(o.includes('T') ? o : o.replace(' ', 'T'))
  return Number.isFinite(t) ? t : -Infinity
}

/** ¿La entrada va DESPUÉS del visor del registro (fecha, corte)? Copia exacta de `_mot_tras_visor` (sql/194). */
export function trasVisor(dia: string, tipo: 'RECEPCION' | 'DEVOLUCION', momento: number, fecha: string, corte: number): boolean {
  if (dia > fecha) return true
  if (dia < fecha) return false
  if (tipo === 'DEVOLUCION') return true
  return momento > corte
}

/** Galones que entran (recepciones) o salen (devoluciones) DESPUÉS del visor de un registro (igual que `_mot_entradas_tras`). */
export function entradasTras(estado: Pick<EstadoMotores, 'recepciones' | 'devoluciones'>, tanqueId: string, fecha: string, corte: number, sinId?: string): number {
  let s = 0
  for (const r of estado.recepciones) {
    if (r.tanque_id !== tanqueId || r.anulado_at || (sinId !== undefined && r.id === sinId)) continue
    if (trasVisor(diaLocal(r.fecha_hora), 'RECEPCION', ordenDe(r as ConOrden), fecha, corte)) s += r.galones
  }
  for (const d of estado.devoluciones ?? []) {
    if (d.tanque_id !== tanqueId || d.anulado_at || (sinId !== undefined && d.id === sinId)) continue
    if (trasVisor(diaLocal(d.fecha_hora), 'DEVOLUCION', -Infinity, fecha, corte)) s -= d.galones
  }
  return r2(s)
}

const esHistorico = (r: Pick<RegistroMotor, 'observaciones'>) => Boolean(r.observaciones?.includes('REGISTRO_HISTORICO'))

/** Registros vigentes (no históricos) del tanque en el orden de la base (fecha, hora, visor inicial mayor primero, id). */
export function registrosDelTanque(estado: Pick<EstadoMotores, 'registros'>, tanqueId: string): RegistroMotor[] {
  return estado.registros
    .filter((x) => x.tanque_id === tanqueId && !x.anulado_at && !esHistorico(x))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.fecha_hora.localeCompare(b.fecha_hora) || b.visor_ini - a.visor_ini || a.id.localeCompare(b.id))
}

/** Último registro vigente del tanque (como `_mot_ultimo_registro`: fecha, hora e id descendentes). */
export function ultimoDelTanque(estado: Pick<EstadoMotores, 'registros'>, tanqueId: string): RegistroMotor | null {
  let u: RegistroMotor | null = null
  for (const x of estado.registros) {
    if (x.tanque_id !== tanqueId || x.anulado_at || esHistorico(x)) continue
    if (!u || x.fecha > u.fecha || (x.fecha === u.fecha && (x.fecha_hora > u.fecha_hora || (x.fecha_hora === u.fecha_hora && x.id > u.id)))) u = x
  }
  return u
}

/**
 * Lo que el visor dice que debe haber en el tanque (como `_mot_esperado_tanque`): visor final del último registro + entradas
 * después de su visor. null sin registro diario vigente.
 */
export function esperadoTanque(estado: Pick<EstadoMotores, 'registros' | 'recepciones' | 'devoluciones'>, tanqueId: string): number | null {
  const r = ultimoDelTanque(estado, tanqueId)
  if (!r) return null
  return r2(r.visor_fin + entradasTras(estado, tanqueId, r.fecha, ordenDe(r as ConOrden)))
}

/**
 * Visor inicial que DEBÍA tener un registro: el final del registro anterior del mismo tanque + lo que entró después de aquel visor
 * y antes de este (como `_mot_senales` VISOR_FALTA/SOBRA, sql/194). null si no hay anterior.
 */
export function visorIniEsperado(estado: Pick<EstadoMotores, 'registros' | 'recepciones' | 'devoluciones'>, registro: Pick<RegistroMotor, 'id' | 'tanque_id' | 'fecha' | 'fecha_hora' | 'visor_ini'> & ConOrden): number | null {
  const lista = registrosDelTanque(estado, registro.tanque_id).filter((x) => x.id !== registro.id)
  const clave = (x: Pick<RegistroMotor, 'fecha' | 'fecha_hora' | 'visor_ini' | 'id'>) => [x.fecha, x.fecha_hora, -x.visor_ini, x.id] as const
  const k = clave(registro)
  let prev: RegistroMotor | null = null
  for (const x of lista) {
    const c = clave(x)
    const antes = c[0] < k[0] || (c[0] === k[0] && (c[1] < k[1] || (c[1] === k[1] && (c[2] < k[2] || (c[2] === k[2] && c[3] < k[3])))))
    if (antes) prev = x
  }
  if (!prev) return null
  return r2(prev.visor_fin + entradasTras(estado, registro.tanque_id, prev.fecha, ordenDe(prev as ConOrden))
    - entradasTras(estado, registro.tanque_id, registro.fecha, ordenDe(registro)))
}

/** Visor inicial que se propone para un registro NUEVO del tanque en `fecha` (se guarda ahora: después de todo lo bajado). */
export function visorInicialPropuesto(estado: Pick<EstadoMotores, 'registros' | 'recepciones' | 'devoluciones'>, tanqueId: string, fecha: string): { visor: number; desde: string } | null {
  const lista = registrosDelTanque(estado, tanqueId).filter((x) => x.fecha <= fecha)
  const prev = lista[lista.length - 1]
  if (!prev) return null
  return {
    visor: r2(prev.visor_fin + entradasTras(estado, tanqueId, prev.fecha, ordenDe(prev as ConOrden)) - entradasTras(estado, tanqueId, fecha, Infinity)),
    desde: prev.fecha,
  }
}

/** Fechas (AAAA-MM-DD) que el motor ya tiene registradas: vigentes bajadas + en cola. */
export function fechasRegistradas(estado: Pick<EstadoMotores, 'registros'>, equipoId: string, pendientes: OperacionPendienteMotor[] = []): Set<string> {
  const s = new Set<string>()
  for (const r of estado.registros) if (r.equipo_id === equipoId && !r.anulado_at) s.add(r.fecha)
  for (const o of pendientes) {
    if (o.estado_local !== 'PENDIENTE' || o.tipo !== 'motor_registro_diario' || o.datos.equipo_id !== equipoId || o.datos.corrige_id) continue
    const f = String(o.datos.fecha ?? '')
    if (f) s.add(f)
  }
  return s
}

/** Fecha que propone «Registrar día»: ayer si no está registrado; si no, hoy; null si los dos ya tienen registro. */
export function fechaPropuesta(ya: Set<string>, hoy: string, ayer: string): string | null {
  if (!ya.has(ayer)) return ayer
  if (!ya.has(hoy)) return hoy
  return null
}

// ---------------------------------------------------------------- el libro del teléfono (bajado + lo que está en cola)
/** Estado de Motores con los saldos por tanque: lo bajado y, encima, lo que está en cola aplicado con las reglas de la base. */
export type Libro = { estado: EstadoMotores; saldos: Map<string, number>; estimado: boolean }

const nnum = (v: unknown): number => {
  const n = Number(String(v ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

function saldoBajado(estado: EstadoMotores, tanqueId: string): number {
  return (
    estado.tanques?.find((t) => t.id === tanqueId)?.saldo_gal ??
    estado.motores.find((m) => m.tanque?.id === tanqueId)?.tanque?.saldo_gal ??
    estado.tanques_sin_motor.find((t) => t.id === tanqueId)?.saldo_gal ??
    0
  )
}

export function libroBajado(estado: EstadoMotores): Libro {
  const saldos = new Map<string, number>()
  const ids = new Set<string>([
    ...(estado.tanques ?? []).map((t) => t.id),
    ...estado.motores.flatMap((m) => (m.tanque ? [m.tanque.id] : [])),
    ...estado.tanques_sin_motor.map((t) => t.id),
  ])
  for (const id of ids) saldos.set(id, saldoBajado(estado, id))
  return { estado, saldos, estimado: false }
}

export const saldoLibro = (l: Libro, tanqueId: string): number => r2(l.saldos.get(tanqueId) ?? saldoBajado(l.estado, tanqueId))

/** Cuadre del tanque en el libro: {saldo, esperado, diferencia = sistema − visor} (como `_mot_cuadre_tanque`). */
export function cuadreLibro(l: Libro, tanqueId: string): { saldo: number; esperado: number | null; diferencia: number; visorFecha: string | null } {
  const saldo = saldoLibro(l, tanqueId)
  // sin nada en cola, manda el cuadre que calculó la base (sql/194); con cola, la misma regla aquí (estimado)
  const deBase = l.estimado ? null : l.estado.tanques?.find((t) => t.id === tanqueId)?.cuadre
  if (deBase) return { saldo, esperado: deBase.esperado, diferencia: Math.abs(deBase.diferencia) <= 0.005 ? 0 : deBase.diferencia, visorFecha: deBase.visor_fecha ?? null }
  const esperado = esperadoTanque(l.estado, tanqueId)
  let diferencia = esperado === null ? 0 : r2(saldo - esperado)
  if (Math.abs(diferencia) <= 0.005) diferencia = 0
  return { saldo, esperado, diferencia, visorFecha: ultimoDelTanque(l.estado, tanqueId)?.fecha ?? null }
}

/** Una operación del teléfono, ya armada (los mismos `datos` que se envían). */
export type OpMotor = { id: string; tipo: string; datos: Record<string, unknown>; _orden?: number }

function tanqueDeDatos(estado: EstadoMotores, d: Record<string, unknown>): string | null {
  if (d.tanque_id) return String(d.tanque_id)
  if (d.equipo_id) return estado.motores.find((m) => m.equipo_id === d.equipo_id)?.tanque?.id ?? null
  const l = (estado.tanques ?? []).filter((t) => t.estacion_id === d.estacion_id)
  return l.length === 1 ? l[0].id : null
}

const hayRegistroPosterior = (estado: EstadoMotores, tanqueId: string, dia: string, antesDe = Infinity) =>
  estado.registros.some((z) => z.tanque_id === tanqueId && !z.anulado_at && !esHistorico(z) && z.fecha > dia && ordenDe(z as ConOrden) < antesDe)

/**
 * Aplica UNA operación al libro con las reglas de la base (sql/180/184/186/193/194) y devuelve el libro nuevo y la explicación
 * con los mismos campos que `_mot_cuadre_explicacion` (cifras que verá la alerta y el aviso). `realinea` = la base iguala el
 * tanque al visor (registro diario, correcciones, anulaciones y entradas de un día ya cubierto por un registro posterior).
 */
export function predecir(l: Libro, op: OpMotor): { libro: Libro; tanqueId: string | null; explicacion: ExplicacionCuadre | null } {
  const e0 = l.estado
  const d = op.datos
  const orden = op._orden ?? Infinity
  let tanque: string | null = null
  let registros = e0.registros
  let recepciones = e0.recepciones
  let devoluciones = e0.devoluciones ?? []
  let mover = 0           // lo que la operación asienta antes del realineo
  let entra = 0           // entradas de la operación (recepción +, devolución −)
  let realinea = false
  let nuevaEntrada: string | null = null
  let operacion: OperacionCuadre = 'otra'

  if (op.tipo === 'diesel_recibir') {
    tanque = tanqueDeDatos(e0, d)
    if (!tanque) return { libro: l, tanqueId: null, explicacion: null }
    const g = nnum(d.galones)
    const fh = String(d.fecha_hora ?? '')
    const dia = diaLocal(fh)
    const corrId = d.corrige_id ? String(d.corrige_id) : null
    const vieja = corrId ? e0.recepciones.find((x) => x.id === corrId) : undefined
    let o: number
    if (vieja) {
      const ov = ordenDe(vieja as ConOrden)
      const mismoDia = diaLocal(vieja.fecha_hora) === dia
      // la corrección hereda el orden del original; si cambia la fecha se vuelve a decidir si es atrasada (como el disparador de la 194)
      const guardado = Number.isFinite(ov) ? ov : ordenDe({ recibido_en: vieja.recibido_en })
      o = mismoDia ? ov : hayRegistroPosterior(e0, tanque, dia, guardado) ? -Infinity : guardado
      recepciones = recepciones.map((x) => (x.id === corrId ? { ...x, anulado_at: x.anulado_at ?? 'cola' } : x))
      mover -= vieja.galones
      realinea = true
      operacion = 'correccion_recepcion'
    } else {
      o = hayRegistroPosterior(e0, tanque, dia, orden) ? -Infinity : orden
      realinea = hayRegistroPosterior(e0, tanque, dia)
      operacion = 'recepcion'
    }
    const nueva = { id: op.id, tanque_id: tanque, estacion_id: String(d.estacion_id ?? ''), galones: g, chofer_id: null, vehiculo_id: null, fecha_hora: fh, comentario: null, registrado_por: null, anulado_at: null, motivo_anulacion: null, _orden: o } as RecepcionMotor & ConOrden
    recepciones = [nueva, ...recepciones]
    mover += g
    entra = g
    nuevaEntrada = op.id
  } else if (op.tipo === 'diesel_devolver') {
    tanque = tanqueDeDatos(e0, d)
    if (!tanque) return { libro: l, tanqueId: null, explicacion: null }
    const g = nnum(d.galones)
    const fh = String(d.fecha_hora ?? '')
    devoluciones = [{ id: op.id, tanque_id: tanque, galones: g, fecha_hora: fh, anulado_at: null } as DevolucionMotor, ...devoluciones]
    mover -= g
    entra = -g
    realinea = hayRegistroPosterior(e0, tanque, diaLocal(fh))
    operacion = 'devolucion'
  } else if (op.tipo === 'motor_registro_diario') {
    tanque = tanqueDeDatos(e0, d)
    if (!tanque) return { libro: l, tanqueId: null, explicacion: null }
    const corrId = d.corrige_id ? String(d.corrige_id) : null
    const viejo = corrId ? e0.registros.find((x) => x.id === corrId) : undefined
    const vi = nnum(d.visor_ini)
    const vf = nnum(d.visor_fin)
    const gast = d.gastado_local !== undefined ? nnum(d.gastado_local) : Math.max(vi - vf, 0)
    const hist = d.historica === true
    const nuevo = {
      id: op.id, equipo_id: String(d.equipo_id ?? ''), estacion_id: String(d.estacion_id ?? ''), tanque_id: tanque, fecha: String(d.fecha ?? ''),
      fecha_hora: String(d.fecha_hora ?? ''), horo_ini: nnum(d.horo_ini), horo_fin: nnum(d.horo_fin), horas: Math.max(nnum(d.horo_fin) - nnum(d.horo_ini), 0),
      visor_ini: vi, visor_fin: vf, recibido_gal: 0, gastado_gal: gast, rendimiento_gal_h: null, rpm: null, horo_cambiado: false, visor_cambiado: false,
      comentario: null, caudal_ini: null, caudal_fin: null, operador: null, dif_visor_gal: null, horas_estimadas: null, rend_ref_gal_h: null,
      registrado_por: null, anulado_at: null, motivo_anulacion: null, observaciones: hist ? ['REGISTRO_HISTORICO'] : null,
      _orden: viejo ? ordenDe(viejo as ConOrden) : orden,
    } as RegistroMotor & ConOrden
    registros = [nuevo, ...registros.map((x) => (x.id === corrId ? { ...x, anulado_at: x.anulado_at ?? 'cola' } : x))]
    if (hist) {
      operacion = 'registro_diario'
    } else {
      mover -= gast
      if (viejo) mover += viejo.gastado_gal
      realinea = true
      operacion = viejo ? 'correccion_registro' : 'registro_diario'
    }
  } else if (op.tipo === 'anulacion') {
    const docId = String(d.documento_id ?? '')
    const tipoDoc = String(d.documento_tipo ?? '')
    if (tipoDoc === 'motor_registro') {
      const x = e0.registros.find((z) => z.id === docId)
      if (!x) return { libro: l, tanqueId: null, explicacion: null }
      tanque = x.tanque_id
      registros = registros.map((z) => (z.id === docId ? { ...z, anulado_at: 'cola' } : z))
      if (!esHistorico(x)) {
        mover += x.gastado_gal   // el ajuste del registro también se devuelve; la base realinea después
        realinea = true
      }
    } else if (tipoDoc === 'diesel_recepcion') {
      const x = e0.recepciones.find((z) => z.id === docId)
      if (!x?.tanque_id) return { libro: l, tanqueId: null, explicacion: null }
      tanque = x.tanque_id
      recepciones = recepciones.map((z) => (z.id === docId ? { ...z, anulado_at: 'cola' } : z))
      mover -= x.galones
      realinea = true
    } else if (tipoDoc === 'diesel_devolucion') {
      const x = (e0.devoluciones ?? []).find((z) => z.id === docId)
      if (!x) return { libro: l, tanqueId: null, explicacion: null }
      tanque = x.tanque_id
      devoluciones = devoluciones.map((z) => (z.id === docId ? { ...z, anulado_at: 'cola' } : z))
      mover += x.galones
      realinea = hayRegistroPosterior(e0, tanque, diaLocal(x.fecha_hora))
    } else {
      return { libro: l, tanqueId: null, explicacion: null }
    }
    operacion = 'anulacion'
  } else {
    return { libro: l, tanqueId: null, explicacion: null }
  }

  const estado: EstadoMotores = { ...e0, registros, recepciones, devoluciones }
  const antes = saldoLibro(l, tanque)
  let despues = r2(antes + mover)
  const esp = esperadoTanque(estado, tanque)
  if (realinea && esp !== null) despues = esp
  const saldos = new Map(l.saldos)
  saldos.set(tanque, despues)
  const libro: Libro = { estado, saldos, estimado: true }   // una predicción siempre es estimada
  const cambio = r2(despues - antes)
  // ajuste NETO (como `_mot_ajuste_neto`): lo que cambió el tanque que no explican las entradas ni el consumo
  const ajuste = operacion === 'anulacion' && op.datos.documento_tipo === 'motor_registro' ? NaN : r2(cambio - mover)
  const ult = ultimoDelTanque(estado, tanque)
  let dentro = 0
  if (ult && entra > 0 && nuevaEntrada) {
    const corte = ordenDe(ult as ConOrden)
    const tras = r2(entradasTras(estado, tanque, ult.fecha, corte) - entradasTras(estado, tanque, ult.fecha, corte, nuevaEntrada))
    dentro = Math.max(r2(entra - tras), 0)
  }
  const c = cuadreLibro(libro, tanque)
  return {
    libro,
    tanqueId: tanque,
    explicacion: {
      operacion,
      verbo: VERBO[operacion],
      tanque: undefined,
      saldo_antes: antes,
      saldo_despues: despues,
      cambio,
      recibido: r2(entra),
      dentro_visor: dentro,
      ajuste,
      visor: c.esperado,
      visor_fecha: c.visorFecha,
      diferencia: c.diferencia,
    },
  }
}

const VERBO: Record<OperacionCuadre, string> = {
  recepcion: 'Recepción', correccion_recepcion: 'Corrección de recepción', registro_diario: 'Registro del día',
  correccion_registro: 'Corrección del registro', devolucion: 'Devolución', anulacion: 'Anulación', cambio_tanque: 'Cambio de tanque',
  mantenimiento: 'Mantenimiento', retiro: 'Retiro del motor', alinear: 'Alinear con el visor', otra: 'Operación',
}

/** El libro con lo que está en cola aplicado en orden (cada operación en cola va después de todo lo bajado). */
export function libroConCola(estado: EstadoMotores, pendientes: OperacionPendienteMotor[]): Libro {
  let l = libroBajado(estado)
  const cola = pendientes.filter((o) => o.estado_local === 'PENDIENTE')
  cola.forEach((o, i) => {
    l = predecir(l, { id: o.id, tipo: o.tipo, datos: o.datos, _orden: 1e15 + i }).libro
  })
  return l
}

/** Saldo del tanque contando lo pendiente de enviar, con las reglas de la base (sql/194). */
export function saldoTanqueLocal(tanqueId: string, estado: EstadoMotores, pendientes: OperacionPendienteMotor[]): number {
  return saldoLibro(libroConCola(estado, pendientes), tanqueId)
}

// ---------------------------------------------------------------- una sola frase de la diferencia (signo único)
/** «faltan N gal» si según el visor hay MENOS que lo que dice el sistema; «sobran N gal» si hay MÁS (= `_mot_frase_dif`). */
export function fraseDiferencia(sistema: number, visor: number): string {
  return `${visor < sistema ? 'faltan' : 'sobran'} ${numTxt(Math.abs(r2(visor - sistema)))} gal`
}
/** «El sistema dice 61 gal y el visor 90: sobran 29 gal.» */
export function frasePar(sistema: number, visor: number): string {
  return `El sistema dice ${numTxt(sistema)} gal y el visor ${numTxt(visor)}: ${fraseDiferencia(sistema, visor)}.`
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
  // Atajo para pruebas sin estado: la misma regla que `predecir` (con registro de un día POSTERIOR la recepción ya está en el visor)
  const realinea = Boolean(a.ultimoRegistroFecha && a.fecha < a.ultimoRegistroFecha)
  const e = explicarRecepcion({ saldoAntes: a.saldoAntes, galones: a.galones, realinea, esperado: a.esperadoAntes ?? null, visorFecha: a.ultimoRegistroFecha })
  return ventanaRecepcion(e, { galones: a.galones, capacidad: a.capacidad, recientes: a.recientes })
}

/** ¿La base avisará al supervisor? (misma condición que `_mot_verificar_cuadre`: ajuste neto o diferencia sin cuadrar). */
export function avisaraSupervisor(e: Pick<ExplicacionCuadre, 'ajuste' | 'diferencia'>): boolean {
  return (Number.isFinite(e.ajuste) && Math.abs(e.ajuste) >= 0.005) || Math.abs(e.diferencia ?? 0) > 0.005
}

/** Línea «Igualar al visor ±N» (lo que el sistema suma o resta para cuadrar; con ella la cuenta suma a la vista). */
function lineaIgualar(x: number): { texto: string; valor: string }[] {
  return Math.abs(x) >= 0.005 ? [{ texto: 'Igualar al visor', valor: `${x > 0 ? '+' : '−'} ${gal(Math.abs(x))}` }] : []
}

/** Ventana «Revisa antes de guardar» de una recepción, desde la explicación (la misma que guardará la base). */
export function ventanaRecepcion(e: ExplicacionCuadre, a: { galones: number; capacidad: number | null; recientes: number[] }): ResumenRecepcion {
  const antes = e.saldo_antes
  const despues = e.saldo_despues
  const dentro = (e.dentro_visor ?? 0) > 0.005
  const suma = !dentro
  const igualar = r2(despues - antes - (suma ? a.galones : 0))
  const avisos: AvisoCuadre[] = []
  const sup = avisaraSupervisor(e) ? ' Se avisará a tu supervisor.' : ''
  if (dentro) {
    avisos.push({ codigo: 'FECHA_ANTERIOR_AL_VISOR', texto: `${fraseDentroVisor(e)} El tanque se iguala a ese visor.${sup}` })
  } else if (e.visor !== null && e.visor !== undefined && Math.abs(e.diferencia ?? 0) > 0.005) {
    avisos.push({ codigo: 'DESCUADRE_PREVIO', texto: `${frasePar(despues, e.visor)}${sup}` })
  } else if (sup) {
    avisos.push({ codigo: 'DESCUADRE_PREVIO', texto: `El tanque se iguala al visor.${sup}` })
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
    suma,
    titulo: dentro ? `El tanque ${fraseCambio(e)}` : `Recibes ${gal(a.galones)} y tenías ${gal(antes)}`,
    lineas: [
      { texto: 'Tenías', valor: gal(antes) },
      { texto: 'Recibes', valor: dentro ? `${gal(a.galones)} · ya en el visor` : `+ ${gal(a.galones)}` },
      ...lineaIgualar(igualar),
      { texto: 'Quedarán', valor: gal(despues) },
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

/** Ventana de una devolución desde la explicación: Tenías − Devuelves (± Igualar al visor) = Quedarán. */
export function ventanaDevolucion(e: ExplicacionCuadre, galones: number): { titulo: string; lineas: { texto: string; valor: string }[]; avisos: AvisoCuadre[] } {
  const igualar = r2(e.saldo_despues - e.saldo_antes + galones)
  const avisos: AvisoCuadre[] = e.saldo_despues < -0.005 ? [{ codigo: 'SALDO_NEGATIVO', texto: `El tanque quedaría en ${gal(e.saldo_despues)}.` }] : []
  if (avisaraSupervisor(e)) avisos.push({ codigo: 'DESCUADRE_PREVIO', texto: `${e.visor !== null && e.visor !== undefined && Math.abs(e.diferencia ?? 0) > 0.005 ? frasePar(e.saldo_despues, e.visor) : 'El tanque se iguala al visor.'} Se avisará a tu supervisor.` })
  return {
    titulo: `Devuelves ${gal(galones)} y tenías ${gal(e.saldo_antes)}`,
    lineas: [{ texto: 'Tenías', valor: gal(e.saldo_antes) }, { texto: 'Devuelves', valor: `− ${gal(galones)}` }, ...lineaIgualar(igualar), { texto: 'Quedan', valor: gal(e.saldo_despues) }],
    avisos,
  }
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

/** Lo que la base hará con el TANQUE al guardar un registro diario (F6: la ventana lo dice, no solo el gastado). */
export function avisoTanqueRegistro(e: ExplicacionCuadre, gastado: number): AvisoCuadre | null {
  const igualar = r2(e.saldo_despues - e.saldo_antes + gastado)
  if (Math.abs(igualar) < 0.005) return null
  const sistema = r2(e.saldo_antes)
  return {
    codigo: 'IGUALA_VISOR',
    texto: `Tanque: ${numTxt(e.saldo_antes)} → ${numTxt(e.saldo_despues)} gal. El sistema se iguala al visor (${igualar > 0 ? 'sobran' : 'faltan'} ${numTxt(Math.abs(igualar))} gal; tenía ${numTxt(sistema)}).${avisaraSupervisor(e) ? ' Se avisará a tu supervisor.' : ''}`,
  }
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
  // copia exacta de `_mot_cuadre_texto` (sql/194), con el mismo recorte a 140 (se quitan partes enteras)
  const t = e.tanque ?? 'Tanque'
  const quien = `${e.verbo ?? 'Operación'} de ${autorTxt(e.autor)}${e.a_nombre_de ? ` (a nombre de ${e.a_nombre_de})` : ''}`
  let cab: string
  let vis = ''
  let dentro = ''
  if (Math.abs(e.ajuste) >= 0.005) {
    cab = Math.abs(e.cambio) < 0.005
      ? `${t}: sigue en ${numTxt(e.saldo_despues)} gal.`
      : `${t}: ${numTxt(e.saldo_antes)} → ${numTxt(e.saldo_despues)} gal (${conSigno(e.cambio)}).`
    const f = dm(e.visor_fecha)
    vis = f ? ` Igualado al visor del ${f}.` : ' Igualado al visor.'
    if ((e.dentro_visor ?? 0) > 0) dentro = ` ${numTxt(e.dentro_visor ?? 0)} gal ya estaban en el visor.`
  } else {
    cab = `${t}: el sistema dice ${numTxt(e.saldo_despues)} gal y según el visor debería haber ${numTxt(e.visor ?? 0)} (${fraseDiferencia(e.saldo_despues, e.visor ?? 0)}).`
  }
  const largo = (x: string) => [...x].length
  let txt = `${cab}${vis}${dentro} ${quien}.`
  if (largo(txt) > 140) txt = `${cab}${vis} ${quien}.`
  if (largo(txt) > 140) txt = `${cab} ${quien}.`
  if (largo(txt) > 140) txt = cab
  if (largo(txt) > 140) txt = `${[...txt].slice(0, 139).join('')}…`
  return txt
}

/** UN solo texto de una alerta de cuadre (lista, ventana flotante y push dicen lo mismo): de `datos`; si es vieja, su cuerpo. */
export function textoAlerta(a: { datos?: unknown; cuerpo?: string | null }): string {
  const e = leerExplicacion(a.datos)
  return e ? textoExplicacion(e) : (a.cuerpo ?? '')
}

/** ¿La alerta la causó esta persona? (`datos.autor_id`, sql/193). Quien la causó no la atiende ni ve «Revisar urgente». */
export function esAutorAlerta(a: { datos?: unknown }, yoId: string | null | undefined): boolean {
  const d = a.datos as Record<string, unknown> | null | undefined
  return Boolean(yoId && d && typeof d === 'object' && d.autor_id === yoId)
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
