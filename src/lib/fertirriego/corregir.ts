/**
 * «Corregir» un registro de Fertirriego (sql/170). Pura: sin React ni red (se prueba con node --test).
 *
 *   - Qué tipos se corrigen y cómo se llena el MISMO formulario con el registro original.
 *   - Correcciones silenciosas (las hizo el administrador): el original y su anulación no se muestran en ninguna vista.
 *   - Correcciones visibles: insignia «Corregido» y la lista antes → después.
 *   - La llamada a fn_fert_corregir (siempre en línea: no pasa por la cola sin señal).
 */

import type { Aplicacion, BitacoraRiego, Conteo, EstadoCampo, Operacion, Recepcion } from './tipos'

export type TipoCorregible = 'aplicacion' | 'aplicacion_historica' | 'recepcion' | 'conteo' | 'bitacora' | 'aplicacion_lote'

/** Lo que manda la base (fn_fert_estado_campo · correcciones.visibles). */
export type CorreccionVisible = {
  id: string
  tipo: TipoCorregible
  estacion_id: string
  documento_original: string
  documento_nuevo: string
  motivo: string
  campos: string[]
  antes: Record<string, unknown>
  despues: Record<string, unknown>
  corregido_por: string
  corregido_por_nombre: string | null
  corregido_en: string
}

export type CorreccionesEstado = { ocultos: string[]; visibles: CorreccionVisible[] }

/** Tipos de documento (como los usa la Bitácora) que se corrigen. */
export function esCorregible(documentoTipo: string): boolean {
  return documentoTipo === 'aplicacion' || documentoTipo === 'recepcion' || documentoTipo === 'conteo'
}

export const MOTIVO_MINIMO = 10
/** El administrador puede escribir un motivo corto (o ninguno). */
export const MOTIVO_MINIMO_ADMIN = 3
export const MOTIVO_MAXIMO = 500

/** Letras del motivo (sin espacios, números ni signos): el mínimo se cuenta en letras, igual que la base (`_letras`, sql/189). */
export function contarLetras(texto: string): number {
  return (texto.match(/\p{L}/gu) ?? []).length
}

/** null si el motivo sirve; si no, el aviso. */
export function validarMotivo(motivo: string, minimo: number = MOTIVO_MINIMO): string | null {
  const m = motivo.trim()
  if (contarLetras(m) < minimo) return `Escribe el motivo de la corrección (mínimo ${minimo} letras).`
  if (m.length > MOTIVO_MAXIMO) return `El motivo es muy largo (máximo ${MOTIVO_MAXIMO} letras).`
  return null
}

const correccionesDe = (estado: { correcciones?: CorreccionesEstado | null }): CorreccionesEstado => ({
  ocultos: estado.correcciones?.ocultos ?? [],
  visibles: estado.correcciones?.visibles ?? [],
})

/**
 * Quita del estado lo que el administrador corrigió en silencio (el original y su anulación): como si siempre hubiera
 * sido el corregido. El original y su anulación suman cero, así el saldo del kardex no cambia.
 */
export function ocultarCorregidos<T extends Partial<EstadoCampo> & { correcciones?: CorreccionesEstado | null }>(estado: T): T {
  const ocultos = new Set(correccionesDe(estado).ocultos)
  if (ocultos.size === 0) return estado
  const fuera = <X>(lista: X[] | undefined | null, id: (x: X) => string | null | undefined): X[] | undefined | null =>
    lista ? lista.filter((x) => !ocultos.has(id(x) ?? '')) : lista
  return {
    ...estado,
    movimientos: fuera(estado.movimientos, (m) => m.documento_id),
    movimientos_doc: fuera(estado.movimientos_doc, (m) => m.documento_id),
    recepciones: fuera(estado.recepciones, (r) => r.id),
    aplicaciones: fuera(estado.aplicaciones, (a) => a.id),
    conteos: fuera(estado.conteos, (c) => c.id),
    envases_movimientos: fuera(estado.envases_movimientos, (m) => m.documento_id),
    mis_operaciones: fuera(estado.mis_operaciones as { id: string }[] | undefined, (o) => o.id),
  } as T
}

/** La corrección visible que dejó este documento (es el corregido), si hay. */
export function correccionDelNuevo(estado: { correcciones?: CorreccionesEstado | null }, documentoId: string): CorreccionVisible | null {
  return correccionesDe(estado).visibles.find((c) => c.documento_nuevo === documentoId) ?? null
}

/** La corrección visible que reemplazó a este documento (es el original anulado), si hay. */
export function correccionDelOriginal(estado: { correcciones?: CorreccionesEstado | null }, documentoId: string): CorreccionVisible | null {
  return correccionesDe(estado).visibles.find((c) => c.documento_original === documentoId) ?? null
}

/** La corrección visible más reciente de las horas de un turno y día (las horas no tienen id propio en el teléfono). */
export function correccionDeHoras(estado: { correcciones?: CorreccionesEstado | null }, turnoId: string, fecha: string): CorreccionVisible | null {
  const lista = correccionesDe(estado).visibles.filter(
    (c) => c.tipo === 'bitacora' && c.despues?.turno_ciclo_id === turnoId && String(c.despues?.fecha ?? '') === fecha
  )
  return lista.length ? lista[lista.length - 1] : null
}

/** Ids de documentos corregidos (para la insignia «Corregido» en la Bitácora). */
export function idsCorregidos(estado: { correcciones?: CorreccionesEstado | null }): Set<string> {
  return new Set(correccionesDe(estado).visibles.map((c) => c.documento_nuevo))
}

const NOMBRE_CAMPO: Record<string, string> = {
  fecha: 'Día',
  fecha_hora: 'Fecha y hora',
  turno_ciclo_id: 'Turno',
  ddt_plan: 'DDT del plan',
  fecha_plan: 'Día del plan',
  extra: 'Extra',
  ejecutor_id: 'Ejecutó',
  ejecutor2_id: 'Segundo estacionero',
  comentario: 'Comentario',
  lineas: 'Productos',
  chofer_id: 'Chofer',
  vehiculo_id: 'Vehículo',
  documento: 'Documento',
  lugar: 'Lugar',
  turnos: 'Turnos',
  envases: 'Envases',
  envases_ajuste: 'Envases',
  horas_fertilizacion: 'Horas de fertilización',
  horas_riego: 'Horas de riego',
  hora_inicio: 'Hora de inicio',
  hora_fin: 'Hora de fin',
  ppm_cloro_cabezal: 'Cloro en cabezal (ppm)',
  ppm_cloro_campo: 'Cloro en cinta (ppm)',
  pct_fertilizacion: '% de fertilización',
}

export type Resolutor = {
  material?: (id: string) => string | undefined
  persona?: (id: string) => string | null | undefined
  turno?: (id: string) => string | undefined
  chofer?: (id: string) => string | undefined
  vehiculo?: (id: string) => string | undefined
  envase?: (id: string) => string | undefined
}

const vacio = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)

function numero(v: unknown): string {
  const n = Number(v)
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : String(v)
}

/** Un valor del antes/después en texto corto. */
export function textoValor(campo: string, v: unknown, r: Resolutor = {}): string {
  if (vacio(v)) return '—'
  if (campo === 'lineas' && Array.isArray(v)) {
    return (v as { material_id: string; cantidad?: unknown; cantidad_real?: unknown }[])
      .map((l) => `${r.material?.(l.material_id) ?? 'Producto'} ${numero(l.cantidad ?? l.cantidad_real)}`)
      .join(', ')
  }
  if ((campo === 'envases' || campo === 'envases_ajuste') && Array.isArray(v)) {
    return (v as { envase_id: string; recibidos?: number; entregados?: number; ajuste?: number }[])
      .map((e) => {
        const n = r.envase?.(e.envase_id) ?? 'Envase'
        if (e.ajuste !== undefined) return `${n} ${e.ajuste > 0 ? '+' : ''}${e.ajuste}`
        return `${n} +${e.recibidos ?? 0}/−${e.entregados ?? 0}`
      })
      .join(', ')
  }
  if (campo === 'turnos' && Array.isArray(v)) return (v as string[]).map((t) => r.turno?.(t) ?? t).join(', ')
  if (campo === 'turno_ciclo_id') return r.turno?.(String(v)) ?? String(v)
  if (campo === 'ejecutor_id' || campo === 'ejecutor2_id') return r.persona?.(String(v)) ?? 'Persona'
  if (campo === 'chofer_id') return r.chofer?.(String(v)) ?? 'Chofer'
  if (campo === 'vehiculo_id') return r.vehiculo?.(String(v)) ?? 'Vehículo'
  if (campo === 'extra') return v ? 'Sí' : 'No'
  if (typeof v === 'number') return numero(v)
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return v.slice(0, 16).replace('T', ' ')
  return String(v)
}

export type Cambio = { campo: string; etiqueta: string; antes: string; despues: string }

/** Lo que cambió (antes → después), en el orden de la base (`campos`) o, si no viene, comparando. */
export function cambiosDe(c: Pick<CorreccionVisible, 'antes' | 'despues'> & { campos?: string[] | null }, r: Resolutor = {}): Cambio[] {
  const claves =
    c.campos && c.campos.length
      ? c.campos
      : [...new Set([...Object.keys(c.antes ?? {}), ...Object.keys(c.despues ?? {})])].filter(
          (k) => JSON.stringify(c.antes?.[k] ?? null) !== JSON.stringify(c.despues?.[k] ?? null)
        )
  return claves
    .filter((k) => k !== 'estacion_id')
    .map((k) => ({
      campo: k,
      etiqueta: NOMBRE_CAMPO[k] ?? k,
      antes: textoValor(k, c.antes?.[k], r),
      despues: textoValor(k, c.despues?.[k], r),
    }))
    .filter((x) => x.antes !== x.despues)
}

// ---------------------------------------------------------------- el formulario lleno con el original

const texto = (v: unknown) => (v === null || v === undefined ? '' : String(v))

/** Datos iniciales de FormAplicacion (misma forma que su borrador). `clave` = generador de claves de línea. */
export function inicialAplicacion(a: Aplicacion, clave: () => string) {
  return {
    turno: a.turno_ciclo_id,
    fecha: a.fecha,
    ejecutor2: a.ejecutor2_id ?? '',
    editadas: (a.lineas ?? []).map((l) => ({ clave: clave(), material_id: l.material_id, cantidad: texto(l.cantidad) })),
    eleccion: a.extra ? 'extra' : a.fecha_plan ? `plan:${a.fecha_plan}` : null,
  }
}

/** «Registro inicial del proceso · x» → «x» (la base vuelve a poner el prefijo a lo histórico). */
export function comentarioSinPrefijo(comentario: string | null | undefined): string | null {
  if (!comentario) return null
  const c = comentario.replace(/^Registro inicial del proceso( · )?/, '').trim()
  return c || null
}

/** Datos iniciales de FormRecepcion. `aLocal` = ISO → «AAAA-MM-DDTHH:mm» en hora de Honduras. */
export function inicialRecepcion(r: Recepcion, lineas: { material_id: string; cantidad: number }[], clave: () => string, aLocal: (iso: string) => string) {
  const envases: Record<string, { recibidos: string; entregados: string }> = {}
  for (const e of r.envases ?? []) {
    envases[e.envase_id] = { recibidos: e.recibidos ? String(e.recibidos) : '', entregados: e.entregados ? String(e.entregados) : '' }
  }
  return {
    fechaHora: aLocal(r.fecha_hora),
    chofer: r.chofer_id ?? '',
    vehiculo: r.vehiculo_id ?? '',
    documento: r.documento ?? '',
    turnos: r.turnos ?? [],
    comentario: r.comentario ?? '',
    lineas: lineas.length
      ? lineas.map((l) => ({ clave: clave(), material_id: l.material_id, cantidad: texto(l.cantidad) }))
      : [{ clave: clave(), material_id: '', cantidad: '' }],
    nuevos: [] as Operacion[],
    choferesAqui: [],
    vehiculosAqui: [],
    envases,
    envasesAqui: [],
  }
}

/**
 * Datos iniciales de FormConteo. Los envases contados se proponen con el saldo de hoy (que ya incluye el ajuste del
 * conteo original): si no se tocan, el conteo corregido deja el mismo ajuste.
 */
export function inicialConteo(c: Conteo, envasesDelConteo: string[], saldosEnvases?: Map<string, number>) {
  const contado: Record<string, string> = {}
  for (const l of c.lineas ?? []) contado[l.material_id] = texto(l.cantidad_real)
  const envases: Record<string, string> = {}
  for (const id of envasesDelConteo) envases[id] = String(saldosEnvases?.get(id) ?? '')
  return { extra: (c.lineas ?? []).map((l) => l.material_id), contado, envases }
}

/** Datos iniciales de las horas (FormBitacora usa `actual`). */
export function inicialBitacora(b: BitacoraRiego) {
  return { turno: b.turno_ciclo_id, fecha: b.fecha }
}

/**
 * Lo del original que el formulario no tiene y debe quedar igual (se pone encima de lo que arma el formulario):
 * comentario de la aplicación, hora y comentario del conteo, lugar de la recepción.
 */
export function fijosDe(
  tipo: TipoCorregible,
  doc: { comentario?: string | null; fecha_hora?: string | null; lugar?: string | null }
): Record<string, unknown> {
  if (tipo === 'aplicacion') return { comentario: doc.comentario ?? null }
  if (tipo === 'aplicacion_historica') return { comentario: comentarioSinPrefijo(doc.comentario) }
  if (tipo === 'conteo') return { fecha_hora: doc.fecha_hora, comentario: doc.comentario ?? null }
  if (tipo === 'recepcion') return { lugar: doc.lugar ?? null }
  return {}
}

export type LlamadaCorregir = { p_tipo: TipoCorregible; p_documento: string | null; p_datos: Record<string, unknown>; p_motivo: string; p_id: string }

/**
 * La llamada a fn_fert_corregir con lo que armó el formulario. De las operaciones que devuelve el formulario se toma
 * la del tipo corregido; si trae productos nuevos u otra operación, se avisa (se crean aparte, con el registro normal).
 */
export function armarCorreccion(
  ops: Pick<Operacion, 'id' | 'tipo' | 'datos' | 'ubicacion'>[],
  p: { tipo: TipoCorregible; documentoId: string | null; motivo: string; fijos?: Record<string, unknown>; extra?: Record<string, unknown>; motivoOpcional?: boolean }
): LlamadaCorregir | string {
  const m = p.motivoOpcional ? (p.motivo.trim() ? validarMotivo(p.motivo, MOTIVO_MINIMO_ADMIN) : null) : validarMotivo(p.motivo)
  if (m) return m
  const tipoOp = p.tipo
  const principal = ops.filter((o) => o.tipo === tipoOp)
  if (principal.length !== 1) return 'No se pudo armar la corrección. Vuelve a abrirla.'
  if (ops.some((o) => o.tipo !== tipoOp)) return 'Para usar un producto, chofer o vehículo nuevo, créalo primero con un registro normal y vuelve a corregir.'
  const op = principal[0]
  const datos: Record<string, unknown> = { ...op.datos, ...(p.fijos ?? {}), ...(p.extra ?? {}) }
  if (op.ubicacion) datos._ubicacion = op.ubicacion
  return { p_tipo: tipoOp, p_documento: p.documentoId, p_datos: datos, p_motivo: p.motivo.trim(), p_id: op.id }
}
