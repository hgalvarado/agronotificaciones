/**
 * 232 · Carga por partes de Fertirriego (puro: ni React, ni red, ni IndexedDB; se prueba con node).
 *
 * El teléfono baja SIEMPRE el núcleo (últimos 14 días de movimientos, recepciones, aplicaciones y bitácora; plan de esos días hasta hoy+14
 * días). Lo demás se pide cuando la persona lo necesita y se junta con lo guardado:
 *   · un TRAMO anterior (fn_fert_historial): al llegar al final del libro o elegir una fecha vieja;
 *   · un TURNO completo (fn_fert_turno_completo): todo su plan y todas sus aplicaciones, al abrirlo.
 * El núcleo nuevo manda en su ventana; lo más viejo ya bajado se conserva hasta `VIDA_MS` (12 h). El «saldo anterior» del libro
 * (`saldos_previos`) se mantiene consistente: al sumar movimientos más viejos se les resta, y la cuenta del libro no cambia.
 */

import type { Aplicacion, BitacoraRiego, Conteo, DevolucionBodega, EstadoCampo, FilaPlan, Movimiento, MovimientoEnvase, Recepcion } from './tipos'

/** Lo viejo ya bajado se suelta pasado este tiempo (algo corregido por otra persona no queda mal en el teléfono). */
export const VIDA_MS = 12 * 3600_000
export const DIAS_TRAMO = 30
export const DIAS_TRAMO_MAX = 92

/** Día (UTC-6) de un instante (igual que `diaLocal` de motores/estado.ts). */
export function diaLocal(iso: string): string {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? new Date(t - 6 * 3600_000).toISOString().slice(0, 10) : String(iso).slice(0, 10)
}

export function sumarDias(iso: string, dias: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10)
}

/** El tramo que sigue hacia atrás: termina el día antes de lo cubierto y dura 30 días (o llega a `objetivo`, con tope de 92). */
export function siguienteTramo(cubierto: string, objetivo?: string): { desde: string; hasta: string } {
  const hasta = sumarDias(cubierto, -1)
  const normal = sumarDias(hasta, -(DIAS_TRAMO - 1))
  const elegido = objetivo && objetivo < normal ? objetivo : normal
  const tope = sumarDias(hasta, -(DIAS_TRAMO_MAX - 1))
  return { desde: elegido < tope ? tope : elegido, hasta }
}

export type TramoFert = {
  desde: string
  hasta: string
  hay_mas: boolean
  plan?: FilaPlan[]
  movimientos: Movimiento[]
  recepciones: Recepcion[]
  aplicaciones: Aplicacion[]
  bitacora_riego: BitacoraRiego[]
  conteos?: Conteo[]
  envases_movimientos?: MovimientoEnvase[]
  devoluciones_bodega?: DevolucionBodega[]
  correcciones_visibles?: { id: string; corregido_en: string }[]
  nombres?: Record<string, string>
}

export type TurnoCompleto = {
  turno_ciclo_id: string
  plan: FilaPlan[]
  aplicaciones: Aplicacion[]
  movimientos: Movimiento[]
  bitacora_riego: BitacoraRiego[]
  nombres?: Record<string, string>
}

const porMomento = <T extends { fecha_hora: string }>(a: T, b: T) => Date.parse(a.fecha_hora) - Date.parse(b.fecha_hora)
const porMovimiento = (a: Movimiento, b: Movimiento) => Date.parse(a.fecha_hora) - Date.parse(b.fecha_hora) || a.cursor - b.cursor
const claveBitacora = (b: BitacoraRiego) => `${b.turno_ciclo_id}|${String(b.fecha).slice(0, 10)}`
const clavePlan = (p: FilaPlan) => `${p.turno_ciclo_id}|${String(p.fecha).slice(0, 10)}|${p.ddt}|${p.material_id}`

function unirPor<T>(nuevos: T[], viejos: T[], clave: (x: T) => string, ordenar?: (a: T, b: T) => number): T[] {
  const claves = new Set(nuevos.map(clave))
  const r = [...nuevos, ...viejos.filter((x) => !claves.has(clave(x)))]
  return ordenar ? r.sort(ordenar) : r
}

/** Resta (o suma, con signo −1) lo que valen estos movimientos al saldo anterior del libro. */
function ajustarPrevios(previos: EstadoCampo['saldos_previos'], movs: Movimiento[], signo: 1 | -1): EstadoCampo['saldos_previos'] {
  if (movs.length === 0) return previos
  const m = new Map(previos.map((p) => [`${p.estacion_id}|${p.material_id}`, Number(p.saldo) || 0]))
  for (const x of movs) {
    const k = `${x.estacion_id}|${x.material_id}`
    m.set(k, (m.get(k) ?? 0) + signo * (Number(x.cantidad) || 0))
  }
  return [...m.entries()].map(([k, saldo]) => {
    const [estacion_id, material_id] = k.split('|')
    return { estacion_id, material_id, saldo: Math.round(saldo * 10000) / 10000 }
  })
}

/** Suma un tramo anterior (fn_fert_historial) a lo que ya hay. */
export function fusionarTramo(estado: EstadoCampo, t: TramoFert, ahora = Date.now()): EstadoCampo {
  const previo = estado.cubierto_desde ?? diaLocal(estado.desde)
  // Un tramo que llega TARDE (pedido antes de que se olvidara lo viejo) dejaría un hueco entre él y lo cubierto: se descarta y se vuelve a pedir el que toca
  if (sumarDias(t.hasta, 1) < previo) return estado
  const ids = new Set(estado.movimientos.map((m) => m.id))
  const nuevosMov = t.movimientos.filter((m) => !ids.has(m.id))
  return {
    ...estado,
    plan: t.plan?.length ? unirPor(estado.plan, t.plan, clavePlan, (a, b) => String(a.fecha).localeCompare(String(b.fecha))) : estado.plan,
    movimientos: [...estado.movimientos, ...nuevosMov].sort(porMovimiento),
    // si un movimiento ya llegó con un turno completo y ahora entra al libro, deja de estar aparte
    movimientos_doc: estado.movimientos_doc ? estado.movimientos_doc.filter((m) => !nuevosMov.some((n) => n.id === m.id)) : estado.movimientos_doc,
    saldos_previos: ajustarPrevios(estado.saldos_previos, nuevosMov, -1),
    recepciones: unirPor(estado.recepciones, t.recepciones, (x) => x.id, porMomento),
    aplicaciones: unirPor(estado.aplicaciones, t.aplicaciones, (x) => x.id, porMomento),
    bitacora_riego: unirPor(estado.bitacora_riego, t.bitacora_riego, claveBitacora),
    conteos: estado.conteos || t.conteos ? unirPor(estado.conteos ?? [], t.conteos ?? [], (x) => x.id, porMomento) : estado.conteos,
    envases_movimientos: estado.envases_movimientos || t.envases_movimientos ? unirPor(estado.envases_movimientos ?? [], t.envases_movimientos ?? [], (x) => x.id, porMomento) : estado.envases_movimientos,
    devoluciones_bodega: estado.devoluciones_bodega || t.devoluciones_bodega ? unirPor(estado.devoluciones_bodega ?? [], t.devoluciones_bodega ?? [], (x) => x.id, porMomento) : estado.devoluciones_bodega,
    correcciones: estado.correcciones && t.correcciones_visibles
      ? { ...estado.correcciones, visibles: unirPor(estado.correcciones.visibles, t.correcciones_visibles as unknown as typeof estado.correcciones.visibles, (x) => x.id) }
      : estado.correcciones,
    nombres: { ...(t.nombres ?? {}), ...(estado.nombres ?? {}) },
    cubierto_desde: t.desde < previo ? t.desde : previo,
    hay_mas: t.hay_mas,
    historial_en: new Date(ahora).toISOString(),
  }
}

/** Suma un turno completo (fn_fert_turno_completo): todo su plan, sus aplicaciones, los movimientos de sus documentos y su bitácora. */
export function fusionarTurno(estado: EstadoCampo, d: TurnoCompleto, ahora = Date.now()): EstadoCampo {
  const idsMov = new Set(estado.movimientos.map((m) => m.id))
  const doc = new Map((estado.movimientos_doc ?? []).map((m) => [m.id, m]))
  for (const m of d.movimientos) if (!idsMov.has(m.id)) doc.set(m.id, m)
  return {
    ...estado,
    plan: [...estado.plan.filter((p) => p.turno_ciclo_id !== d.turno_ciclo_id), ...d.plan],
    aplicaciones: unirPor(d.aplicaciones, estado.aplicaciones, (x) => x.id, porMomento),
    bitacora_riego: unirPor(d.bitacora_riego, estado.bitacora_riego, claveBitacora),
    movimientos_doc: [...doc.values()].sort(porMovimiento),
    nombres: { ...(d.nombres ?? {}), ...(estado.nombres ?? {}) },
    turnos_completos: { ...(estado.turnos_completos ?? {}), [d.turno_ciclo_id]: new Date(ahora).toISOString() },
  }
}

/** ¿Ya se bajó el turno completo (y no ha caducado)? */
export function turnoCompleto(estado: EstadoCampo | null, turnoId: string, ahora = Date.now()): boolean {
  const t = estado?.turnos_completos?.[turnoId]
  return Boolean(t) && ahora - Date.parse(String(t)) <= VIDA_MS
}

/** Todos los movimientos conocidos de un documento: los del libro y los que llegaron con un turno completo. */
export function movimientosConocidos(estado: Pick<EstadoCampo, 'movimientos' | 'movimientos_doc'>): Movimiento[] {
  const doc = estado.movimientos_doc
  if (!doc || doc.length === 0) return estado.movimientos
  const ids = new Set(estado.movimientos.map((m) => m.id))
  return [...estado.movimientos, ...doc.filter((m) => !ids.has(m.id))]
}

/**
 * ¿Hay en lo guardado un registro que ya fue corregido pero que aquí sigue como vigente? Pasa con lo anterior a la ventana: el núcleo
 * solo avisa que se corrigió (y se oculta), pero el corregido no viene en él. Esa copia no sirve: se suelta y se vuelve a pedir.
 * Al volver a pedirla el original llega anulado, así que no se repite.
 * Solo cuenta lo anterior a `antesDe` (inicio de la ventana): lo reciente ya lo reemplaza el núcleo.
 */
export function hayCopiaVieja(guardado: EstadoCampo | null, corregidos: EstadoCampo['correcciones'] = guardado?.correcciones, antesDe = '9999-12-31'): boolean {
  return turnosConCopiaVieja(guardado, corregidos, antesDe) !== null
}

/** `null` = no hay copia vieja. Si la hay, los turnos afectados (puede venir vacío: recepción, conteo o devolución). */
export function turnosConCopiaVieja(guardado: EstadoCampo | null, corregidos: EstadoCampo['correcciones'], antesDe: string): string[] | null {
  const ids = new Set([...(corregidos?.ocultos ?? []), ...(corregidos?.visibles ?? []).map((c) => c.documento_original)])
  if (!guardado || ids.size === 0) return null
  const vieja = (d: { id: string; anulado_at?: string | null; fecha_hora: string }) => !d.anulado_at && ids.has(d.id) && diaLocal(d.fecha_hora) < antesDe
  const aplicaciones = (guardado.aplicaciones ?? []).filter(vieja)
  const otros = [guardado.recepciones, guardado.conteos, guardado.devoluciones_bodega].some((l) => (l ?? []).some(vieja))
  return aplicaciones.length > 0 || otros ? [...new Set(aplicaciones.map((a) => a.turno_ciclo_id))] : null
}

/**
 * Cada bajada del núcleo: lo nuevo manda en su ventana y lo MÁS VIEJO ya bajado se conserva mientras no haya caducado.
 * Un guardado de antes de la 232 (sin `plan_desde`) se suelta: era el estado completo viejo (4.5 MB) y se vuelve a pedir por partes.
 */
export function fusionarNucleo(anterior: EstadoCampo | null, nuevo: EstadoCampo, ahora = Date.now()): EstadoCampo {
  if (!nuevo.plan_desde) return nuevo // base sin la 232: baja todo como siempre
  const desdeDia = diaLocal(nuevo.desde)
  const base: EstadoCampo = { ...nuevo, cubierto_desde: desdeDia, hay_mas: true, historial_en: undefined, turnos_completos: {}, movimientos_doc: [] }
  if (!anterior || !anterior.plan_desde || hayCopiaVieja(anterior, nuevo.correcciones, desdeDia)) return base

  const edadDe = anterior.historial_en ?? anterior.servidor_en
  const tramosVivos = Boolean(edadDe) && ahora - Date.parse(edadDe) <= VIDA_MS
  const turnosNuevos = new Set(nuevo.turnos.map((t) => t.id))
  const completos: Record<string, string> = {}
  for (const [id, cuando] of Object.entries(anterior.turnos_completos ?? {})) {
    if (turnosNuevos.has(id) && ahora - Date.parse(cuando) <= VIDA_MS) completos[id] = cuando
  }
  const viejo = (iso: string) => diaLocal(iso) < desdeDia
  const deTurno = (id: string) => completos[id] !== undefined

  const movViejos = tramosVivos ? anterior.movimientos.filter((m) => viejo(m.fecha_hora)) : []
  const aplViejas = anterior.aplicaciones.filter((a) => viejo(a.fecha_hora) && (tramosVivos || deTurno(a.turno_ciclo_id)))
  const bitViejas = anterior.bitacora_riego.filter((b) => String(b.fecha).slice(0, 10) < desdeDia && (tramosVivos || deTurno(b.turno_ciclo_id)))
  const planViejo = anterior.plan.filter((p) => {
    const f = String(p.fecha).slice(0, 10)
    if (f >= nuevo.plan_desde! && f <= nuevo.plan_hasta!) return false // lo de la ventana viene del núcleo nuevo
    return deTurno(p.turno_ciclo_id) || (tramosVivos && f < nuevo.plan_desde!) // un turno completo, o el plan de un tramo anterior ya bajado
  })
  const aplIds = new Set(aplViejas.map((a) => a.id))
  const docViejos = (anterior.movimientos_doc ?? []).filter((m) => aplIds.has(m.documento_id) || (m.turno_ciclo_id !== null && deTurno(m.turno_ciclo_id)))
  const recViejas = tramosVivos ? anterior.recepciones.filter((r) => viejo(r.fecha_hora)) : []
  const conViejos = tramosVivos ? (anterior.conteos ?? []).filter((c) => viejo(c.fecha_hora)) : []
  const envViejos = tramosVivos ? (anterior.envases_movimientos ?? []).filter((e) => viejo(e.fecha_hora)) : []
  const devViejas = tramosVivos ? (anterior.devoluciones_bodega ?? []).filter((d) => viejo(d.fecha_hora)) : []

  const idsNuevos = new Set(nuevo.movimientos.map((m) => m.id))
  const movAgregar = movViejos.filter((m) => !idsNuevos.has(m.id))
  const hayAlgo = movViejos.length + aplViejas.length + recViejas.length > 0 || Object.keys(completos).length > 0
  return {
    ...nuevo,
    movimientos: [...nuevo.movimientos, ...movAgregar].sort(porMovimiento),
    saldos_previos: ajustarPrevios(nuevo.saldos_previos, movAgregar, -1),
    recepciones: unirPor(nuevo.recepciones, recViejas, (x) => x.id, porMomento),
    aplicaciones: unirPor(nuevo.aplicaciones, aplViejas, (x) => x.id, porMomento),
    bitacora_riego: unirPor(nuevo.bitacora_riego, bitViejas, claveBitacora),
    conteos: nuevo.conteos || conViejos.length ? unirPor(nuevo.conteos ?? [], conViejos, (x) => x.id, porMomento) : nuevo.conteos,
    envases_movimientos: nuevo.envases_movimientos || envViejos.length ? unirPor(nuevo.envases_movimientos ?? [], envViejos, (x) => x.id, porMomento) : nuevo.envases_movimientos,
    devoluciones_bodega: nuevo.devoluciones_bodega || devViejas.length ? unirPor(nuevo.devoluciones_bodega ?? [], devViejas, (x) => x.id, porMomento) : nuevo.devoluciones_bodega,
    plan: unirPor(nuevo.plan, planViejo, clavePlan, (a, b) => String(a.fecha).localeCompare(String(b.fecha))),
    movimientos_doc: docViejos.filter((m) => !idsNuevos.has(m.id)),
    nombres: { ...(anterior.nombres ?? {}), ...(nuevo.nombres ?? {}) },
    turnos_completos: completos,
    cubierto_desde: tramosVivos ? (anterior.cubierto_desde && anterior.cubierto_desde < desdeDia ? anterior.cubierto_desde : desdeDia) : desdeDia,
    hay_mas: tramosVivos ? (anterior.hay_mas ?? true) : true,
    historial_en: hayAlgo ? edadDe : undefined,
  }
}
