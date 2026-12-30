'use client'

/**
 * Persistencia del módulo de desinfección desde el navegador.
 *
 * Sólo lee y escribe: no valida —eso es `calculo.ts`— y no decide quién
 * puede hacer qué —eso es RLS, y su reflejo en pantalla es
 * `canExecuteAction`—.
 *
 * **Guardar una ejecución no es una sola sentencia, y conviene saberlo.**
 * La migración 59 no dejó una función que guarde cabecera y detalle de un
 * golpe, así que aquí van tres pasos encadenados. El orden no es casual:
 * primero la cabecera, después se AÑADE o se corrige lo que cuelga, y
 * sólo al final se borra lo que sobró. Si algo revienta a mitad, lo peor
 * que queda es un renglón de más —visible, corregible— y nunca un dato
 * capturado que desapareció.
 */

import { createClient } from '@/lib/supabase/client'
import { leerTodo } from '@/lib/supabase/paginar'
import { detalleDeError, mensajeDeError } from '@/lib/errores'
import { aNumero, aNumeroCero, idsSobrantes, lecturasParaGuardar, puestoDe } from './calculo'
import type {
  CatalogosDesinfeccion,
  EntradaEjecucion,
  EntradaLogistica,
  EntradaPlan,
  FilaCosto,
  FilaEjecucion,
  FilaLogistica,
  FilaLoteRegado,
  FilaPersonal,
  FilaPlan,
  FilaProducto,
  LecturaTensiometro,
  LineaLote,
  LineaPersonal,
  LineaProducto,
  ObjetivoControl,
} from './tipos'
import type { FilaInforme } from './informe'

export type Resultado = {
  ok: boolean
  mensaje: string
  /** El `[code] message` crudo de Postgres, para el supervisor. */
  detalle?: string | null
}

export const AVISO_SIN_MIGRACION =
  'El módulo de desinfección de suelo todavía no está instalado. Corre las migraciones 59 y 60 en el SQL Editor de Supabase.'

export function faltaMigracion(mensaje: string | null | undefined): boolean {
  const t = (mensaje ?? '').toLowerCase()
  return t.includes('does not exist') || t.includes('schema cache')
}

/**
 * Lo que devuelve una lectura: los datos, y por qué no hay si no los hay.
 *
 * `codigo` es el de Postgres o PostgREST. Va aparte del mensaje porque
 * es lo único con lo que la pantalla puede distinguir «falta la vista»
 * de «no tienes permiso»: sin él, cualquier fallo encendía el aviso de
 * «corre las migraciones» y mandaba a la persona a ejecutar SQL que ya
 * tenía puesto.
 */
export type Lectura<T> = { datos: T[]; error: string | null; codigo?: string | null }

/* ================================================================== */
/* PLAN                                                                */
/* ================================================================== */

export async function leerPlan(temporadaId: string | null): Promise<Lectura<FilaPlan>> {
  return leerTodo<FilaPlan>((desde, hasta) => {
    let q = createClient()
      .from('v_desinfeccion_plan')
      .select('*')
      .order('fecha_aplicacion', { ascending: true })
      .order('lote_nomenclatura', { ascending: true })
      .order('id', { ascending: true })
      .range(desde, hasta)
    if (temporadaId) q = q.eq('temporada_id', temporadaId)
    return q
  })
}

/** Qué columna de la tabla hay detrás de cada columna de la cuadrícula. */
const CAMPOS_PLAN: Record<string, string> = {
  lote_nomenclatura: 'lote_temporada_id',
  ciclo: 'ciclo',
  fecha_siembra_congelada: 'fecha_siembra_congelada',
  dias_aplicacion: 'dias_aplicacion',
  dias_preriego: 'dias_preriego',
  variedad_nombre: 'variedad_id',
  producto_nombre: 'producto_id',
  dosis_mz: 'dosis_mz',
  area_planificada_mz: 'area_planificada_mz',
  costo_litro: 'costo_litro',
  comentarios: 'comentarios',
}

const NUMERICOS_PLAN = new Set([
  'ciclo',
  'dias_aplicacion',
  'dosis_mz',
  'area_planificada_mz',
  'costo_litro',
])

/**
 * Numéricos donde VACÍO ES NULO y no cero.
 *
 * `dias_preriego` es el caso (migración 75): «todavía no se planificó el
 * preriego» y «se preriega el mismo día que se aplica» son dos cosas
 * distintas, y la segunda se escribe con un cero. Mandarlo a cero al
 * borrar la celda inventaría una fecha de preriego igual a la de
 * aplicación, que es lo que la columna generada enseñaría acto seguido.
 */
const NUMERICOS_NULABLES_PLAN = new Set(['dias_preriego'])

export function campoPlan(columna: string): string | null {
  return CAMPOS_PLAN[columna] ?? null
}

export async function editarCampoPlan(
  id: string,
  columna: string,
  valor: unknown,
): Promise<Resultado> {
  const campo = campoPlan(columna)
  if (!campo) return { ok: false, mensaje: 'Esa columna no se edita.' }

  const texto = valor === null || valor === undefined ? '' : String(valor)
  const dato = NUMERICOS_NULABLES_PLAN.has(campo)
    ? texto.trim() === ''
      ? null
      : (aNumero(texto) ?? null)
    : NUMERICOS_PLAN.has(campo)
      ? (aNumero(texto) ?? 0)
      : texto.trim() === ''
        ? null
        : texto.trim()

  const { error } = await createClient()
    .from('desinfeccion_plan')
    .update({ [campo]: dato })
    .eq('id', id)

  if (error)
    return {
      ok: false,
      mensaje: mensajeDeError(error, 'No se pudo guardar el cambio.'),
      detalle: detalleDeError(error),
    }
  return { ok: true, mensaje: '' }
}

export async function guardarPlan(e: EntradaPlan): Promise<Resultado> {
  const fila = {
    temporada_id: e.temporadaId,
    lote_temporada_id: e.loteTemporadaId,
    ciclo: Math.trunc(aNumeroCero(e.ciclo)) || 1,
    fecha_siembra_congelada: e.fechaSiembraCongelada,
    // El turno de AGL del que salió la siembra (104). Vacío = escrita a mano.
    turno_id: e.turnoId || null,
    dias_aplicacion: Math.trunc(aNumeroCero(e.diasAplicacion)),
    // Vacío en NULO y no en cero (migración 75): «no se ha planificado el
    // preriego» y «se preriega el mismo día que se aplica» son dos cosas
    // distintas, y la segunda se escribe con un cero.
    dias_preriego:
      (e.diasPreriego ?? '').trim() === '' ? null : Math.trunc(aNumeroCero(e.diasPreriego)),
    variedad_id: e.variedadId || null,
    producto_id: e.productoId || null,
    dosis_mz: aNumeroCero(e.dosisMz),
    area_planificada_mz: aNumeroCero(e.areaPlanificadaMz),
    // `costo_origen` + `moneda` es lo que se escribió; `costo_litro` lo
    // pone el disparador ya en lempiras (migración 67). Mandar los tres
    // sería dejar que el navegador decida la conversión, que es justo lo
    // que no puede hacer: la tasa vive en la base.
    costo_origen: aNumero(e.costoLitro),
    moneda: e.moneda,
    comentarios: e.comentarios.trim() || null,
  }

  const cliente = createClient()
  const { error } = e.id
    ? await cliente.from('desinfeccion_plan').update(fila).eq('id', e.id)
    : await cliente.from('desinfeccion_plan').insert(fila)

  if (error)
    return {
      ok: false,
      mensaje: mensajeDeError(error, 'No se pudo guardar el plan.'),
      detalle: detalleDeError(error),
    }
  return { ok: true, mensaje: e.id ? 'Plan guardado.' : 'Plan creado.' }
}

export async function eliminarPlanes(ids: string[]): Promise<Resultado> {
  if (ids.length === 0) return { ok: true, mensaje: '' }
  const { error } = await createClient().from('desinfeccion_plan').delete().in('id', ids)
  if (error)
    return {
      ok: false,
      mensaje: mensajeDeError(error, 'No se pudo eliminar.'),
      detalle: detalleDeError(error),
    }
  return { ok: true, mensaje: `${ids.length} línea(s) de plan eliminadas.` }
}

/**
 * Vuelve a copiar la fecha de siembra de AGL sobre el plan.
 *
 * La `fecha_siembra_congelada` se copia a propósito al planificar (ver la
 * migración 59): si la siembra se mueve, el plan no se mueve solo, porque
 * ya se compró el producto y ya se cuadró la cuadrilla. Pero a veces la
 * siembra se movió de verdad y hay que re-planificar — y eso es una
 * DECISIÓN, no un automatismo. Este botón es esa decisión, tomada a mano
 * sobre las líneas que se eligen.
 *
 * Desde la 104 la siembra vive en AGL (Trasplante se retiró de aquí) y se
 * lee del TURNO con el que se planificó la línea (`turno_id`). Las líneas
 * sin turno, o cuyo turno no tiene fecha publicada, se cuentan y se dicen:
 * lo que no puede pasar es que el botón diga «listo» sin haber cambiado nada.
 */
export async function sincronizarSiembra(
  filas: {
    id: string
    temporada_id: string
    ciclo: number
    turno_id: string | null
    fecha_siembra_congelada: string
  }[],
): Promise<Resultado & { cambiadas: number; sinSiembra: number }> {
  if (filas.length === 0) {
    return { ok: true, mensaje: '', cambiadas: 0, sinSiembra: 0 }
  }

  const cliente = createClient()

  // Una consulta por temporada y ciclo: la siembra del ciclo 1 y la del 2
  // son fechas distintas y mezclarlas movería el plan al día equivocado.
  const grupos = new Map<string, { temporada: string; ciclo: number; turnos: Set<string> }>()
  for (const f of filas) {
    if (!f.turno_id) continue
    const k = `${f.temporada_id}|${f.ciclo}`
    const g = grupos.get(k) ?? { temporada: f.temporada_id, ciclo: f.ciclo, turnos: new Set<string>() }
    g.turnos.add(f.turno_id)
    grupos.set(k, g)
  }
  const fechas = new Map<string, string>()
  for (const [k, g] of grupos) {
    const mapa = await siembrasAgl(g.temporada, g.ciclo, [...g.turnos])
    for (const [turno, dato] of mapa) fechas.set(`${k}|${turno}`, dato.fecha)
  }

  let cambiadas = 0
  let sinSiembra = 0
  let sinTurno = 0
  for (const f of filas) {
    if (!f.turno_id) {
      sinTurno++
      continue
    }
    const agl = fechas.get(`${f.temporada_id}|${f.ciclo}|${f.turno_id}`)
    if (!agl) {
      sinSiembra++
      continue
    }
    if (agl === f.fecha_siembra_congelada) continue

    const { error: e } = await cliente
      .from('desinfeccion_plan')
      .update({ fecha_siembra_congelada: agl })
      .eq('id', f.id)
    if (e) {
      return {
        ok: false,
        mensaje: mensajeDeError(e, 'No se pudo actualizar la fecha de siembra.'),
        cambiadas,
        sinSiembra,
      }
    }
    cambiadas++
  }

  const partes = [`${cambiadas} línea(s) actualizadas`]
  if (sinTurno > 0) partes.push(`${sinTurno} sin turno (edítalas y elige el turno de AGL)`)
  if (sinSiembra > 0) partes.push(`${sinSiembra} cuyo turno no tiene fecha de siembra publicada desde AGL`)
  return { ok: true, mensaje: `${partes.join('; ')}.`, cambiadas, sinSiembra: sinSiembra + sinTurno }
}

/* ================================================================== */
/* EJECUCIÓN                                                           */
/* ================================================================== */

export async function leerEjecuciones(temporadaId: string | null): Promise<Lectura<FilaEjecucion>> {
  return leerTodo<FilaEjecucion>((desde, hasta) => {
    let q = createClient()
      .from('v_desinfeccion_ejecucion')
      .select('*')
      .order('fecha_aplicacion', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(desde, hasta)
    if (temporadaId) q = q.eq('temporada_id', temporadaId)
    return q
  })
}

export async function leerLotesRegados(
  temporadaId: string | null,
): Promise<Lectura<FilaLoteRegado>> {
  return leerTodo<FilaLoteRegado>((desde, hasta) => {
    let q = createClient()
      .from('v_desinfeccion_lotes')
      .select('*')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(desde, hasta)
    if (temporadaId) q = q.eq('temporada_id', temporadaId)
    return q
  })
}

export async function leerPersonal(temporadaId: string | null): Promise<Lectura<FilaPersonal>> {
  return leerTodo<FilaPersonal>((desde, hasta) => {
    let q = createClient()
      .from('v_desinfeccion_personal')
      .select('*')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(desde, hasta)
    if (temporadaId) q = q.eq('temporada_id', temporadaId)
    return q
  })
}

/**
 * Lo que cuelga de UNA ejecución, para abrir el formulario.
 *
 * Se pide por ejecución y no se reutiliza lo que ya está en pantalla
 * porque la cuadrícula sólo trae el resumen —manzanas y costo sumados—,
 * y el formulario necesita renglón por renglón.
 */
export async function leerDetalle(ejecucionId: string): Promise<{
  lotes: FilaLoteRegado[]
  personal: FilaPersonal[]
  productos: FilaProducto[]
  error: string | null
}> {
  const cliente = createClient()
  const [l, p, q] = await Promise.all([
    cliente
      .from('v_desinfeccion_lotes')
      .select('*')
      .eq('ejecucion_id', ejecucionId)
      .order('created_at', { ascending: true }),
    cliente
      .from('v_desinfeccion_personal')
      .select('*')
      .eq('ejecucion_id', ejecucionId)
      .order('created_at', { ascending: true }),
    cliente
      .from('v_desinfeccion_productos')
      .select('*')
      .eq('ejecucion_id', ejecucionId)
      .order('created_at', { ascending: true }),
  ])

  const error = l.error?.message ?? p.error?.message ?? q.error?.message ?? null
  return {
    lotes: (l.data as FilaLoteRegado[] | null) ?? [],
    personal: (p.data as FilaPersonal[] | null) ?? [],
    productos: (q.data as FilaProducto[] | null) ?? [],
    error,
  }
}

/**
 * La ejecución de un turno y un ciclo, si ya existe.
 *
 * Es el ACTIVADOR del formulario: se eligen turno y ciclo y o se abre la
 * que ya hay o se empieza una. Sin esto, capturar el preriego el lunes y
 * la aplicación el jueves crearía dos turnos distintos —y el costo se
 * partiría en dos sin que nadie lo notara—. La llave única de la 60 es lo
 * que garantiza que esta búsqueda devuelva una o ninguna.
 */
export async function buscarEjecucion(
  temporadaId: string,
  turnoId: string,
  ciclo: number,
): Promise<{ fila: FilaEjecucion | null; error: string | null }> {
  if (!temporadaId || !turnoId) return { fila: null, error: null }
  const { data, error } = await createClient()
    .from('v_desinfeccion_ejecucion')
    .select('*')
    .eq('temporada_id', temporadaId)
    .eq('turno_id', turnoId)
    .eq('ciclo', ciclo)
    .maybeSingle()

  if (error) return { fila: null, error: error.message }
  return { fila: (data as FilaEjecucion | null) ?? null, error: null }
}

/**
 * La siembra de los turnos, tal como la publicó AGL (migración 104).
 *
 * Trasplante y Turnos de riego viven en AGL; «Publicar a campo» sube cada
 * turno de la temporada con su ciclo y su fecha de siembra a
 * `turnos_ciclo`. Se lee por `fn_desinfeccion_siembras_agl` porque esa tabla
 * sólo la ven estacioneros y AGL: la función exige un permiso de
 * Desinfección.
 *
 * Si un turno tiene varias fechas en la misma temporada y ciclo, la base
 * elige la primera en o después de `referencia` (la desinfección va ANTES
 * de trasplantar) y, si todas son anteriores, la última; `candidatos` dice
 * cuántas había. Un turno sin fecha publicada simplemente no viene en el
 * mapa: la pantalla lo dice.
 */
export type SiembraAgl = {
  turnoId: string
  turnoCodigo: string
  fecha: string
  aglId: string | null
  areaMz: number | null
  candidatos: number
}

export async function siembrasAgl(
  temporadaId: string,
  ciclo: number | null,
  turnos: string[] | null = null,
  referencia: string | null = null,
): Promise<Map<string, SiembraAgl>> {
  const salida = new Map<string, SiembraAgl>()
  if (!temporadaId || (turnos !== null && turnos.length === 0)) return salida

  const { data, error } = await createClient().rpc('fn_desinfeccion_siembras_agl', {
    p_temporada_id: temporadaId,
    p_ciclo: ciclo,
    p_turnos: turnos,
    p_referencia: referencia || null,
  })
  if (error) return salida

  type Cruda = {
    turno_id: string
    turno_codigo: string
    fecha_siembra: string | null
    agl_id: string | null
    area_mz: number | null
    candidatos: number | null
  }
  for (const f of (data as Cruda[] | null) ?? []) {
    if (!f.fecha_siembra) continue
    salida.set(f.turno_id, {
      turnoId: f.turno_id,
      turnoCodigo: f.turno_codigo,
      fecha: f.fecha_siembra,
      aglId: f.agl_id,
      areaMz: f.area_mz === null ? null : Number(f.area_mz),
      candidatos: Number(f.candidatos ?? 1),
    })
  }
  return salida
}

function filaEjecucion(e: EntradaEjecucion, lecturas: LecturaTensiometro[]) {
  return {
    temporada_id: e.temporadaId,
    turno_id: e.turnoId,
    ciclo: Math.trunc(aNumeroCero(e.ciclo)) || 1,
    estado: e.estado,

    fecha_preriego: e.fechaPreriego || null,
    hora_inicio_preriego: e.horaInicioPreriego || null,
    hora_fin_preriego: e.horaFinPreriego || null,
    obs_preriego: e.obsPreriego.trim() || null,

    fecha_lecturas: e.fechaLecturas || null,
    lecturas_tensiometro: lecturasParaGuardar(lecturas),

    fecha_aplicacion: e.fechaAplicacion || null,
    fecha_lavado: e.fechaLavado || null,
    estacion_riego_id: e.estacionRiegoId || null,
    equipo_aplicacion: e.equipoAplicacion || null,
    // Vacío en NULO y no en cadena vacía: el disparador de la 75 exige
    // detalle cuando el equipo es «Otros», y una cadena de espacios
    // pasaría por «escrito» en el camino.
    equipo_aplicacion_otro:
      e.equipoAplicacion === 'Otros' ? e.equipoAplicacionOtro.trim() || null : null,
    caudal_agua: aNumeroCero(e.caudalAgua) || 20,
    inicio_presurizacion: e.inicioPresurizacion || null,
    fin_presurizacion: e.finPresurizacion || null,
    hora_inicio_iny: e.horaInicioIny || null,
    hora_fin_iny: e.horaFinIny || null,
    hora_inicio_lavado: e.horaInicioLavado || null,
    hora_fin_lavado: e.horaFinLavado || null,
    // Ninguna de las CUATRO horas va aquí: desde la 62 `horas_preriego`,
    // `horas_presurizacion`, `horas_inyeccion`, `horas_lavado` y
    // `total_horas_riego` son columnas generadas, y mandarlas sería un
    // error de Postgres, no un número ignorado.
    ce_antes: aNumero(e.ceAntes),
    ce_durante: aNumero(e.ceDurante),
    ce_despues: aNumero(e.ceDespues),
    calibracion_entrada: aNumero(e.calibracionEntrada),
    calibracion_salida: aNumero(e.calibracionSalida),
    calibracion_campo: aNumero(e.calibracionCampo),
  }
}

/**
 * Guarda la ejecución entera: cabecera, lotes regados y cuadrilla.
 *
 * Tres pasos, en este orden y no en otro:
 *
 *   1. La cabecera. Sin ella no hay de qué colgar lo demás.
 *   2. Lo que cuelga: se corrige lo que ya estaba y se añade lo nuevo.
 *   3. Y AL FINAL se borra lo que se quitó.
 *
 * Borrar primero sería más corto de escribir y mucho peor: una
 * desconexión a mitad dejaría el turno sin los lotes que sí tenía. Así,
 * lo peor que puede quedar es un renglón de más, que se ve y se corrige.
 */
export async function guardarEjecucion(
  e: EntradaEjecucion,
  lecturas: LecturaTensiometro[],
  lotes: LineaLote[],
  personal: LineaPersonal[],
  productos: LineaProducto[] = [],
): Promise<Resultado> {
  const cliente = createClient()
  const fila = filaEjecucion(e, lecturas)

  let ejecucionId = e.id
  if (ejecucionId) {
    const { error } = await cliente
      .from('desinfeccion_ejecucion')
      .update(fila)
      .eq('id', ejecucionId)
    if (error) {
      return {
        ok: false,
        mensaje: mensajeDeError(error, 'No se pudo guardar la ejecución.'),
        detalle: detalleDeError(error),
      }
    }
  } else {
    const { data, error } = await cliente
      .from('desinfeccion_ejecucion')
      .insert(fila)
      .select('id')
      .single()
    if (error || !data) {
      return {
        ok: false,
        mensaje: mensajeDeError(error, 'No se pudo crear la ejecución.'),
        detalle: detalleDeError(error),
      }
    }
    ejecucionId = (data as { id: string }).id
  }

  // Los identificadores que quedan VIVOS después de guardar: los que ya
  // existían más los que se acaban de crear. Hay que quedarse con los
  // nuevos sí o sí — comparar el borrado contra los identificadores del
  // formulario borraría justo lo que se acaba de insertar, porque un
  // renglón nuevo todavía no tiene identificador.
  const vivosLotes: string[] = []
  const vivosPersonal: string[] = []
  const vivosProductos: string[] = []

  /* ----------------------------- Lotes ----------------------------- */
  const lotesValidos = lotes.filter((l) => l.loteTemporadaId !== '')
  for (const l of lotesValidos) {
    const datos = {
      ejecucion_id: ejecucionId,
      lote_temporada_id: l.loteTemporadaId,
      mz_cubiertas: aNumeroCero(l.mzCubiertas),
    }
    if (l.id) {
      const { error } = await cliente
        .from('desinfeccion_ejecucion_lotes')
        .update(datos)
        .eq('id', l.id)
      if (error) {
        return {
          ok: false,
          mensaje: mensajeDeError(error, 'La ejecución se guardó, pero un lote regado no.'),
          detalle: detalleDeError(error),
        }
      }
      vivosLotes.push(l.id)
    } else {
      const { data, error } = await cliente
        .from('desinfeccion_ejecucion_lotes')
        .insert(datos)
        .select('id')
        .single()
      if (error || !data) {
        return {
          ok: false,
          mensaje: mensajeDeError(error, 'La ejecución se guardó, pero un lote regado no.'),
          detalle: detalleDeError(error),
        }
      }
      vivosLotes.push((data as { id: string }).id)
    }
  }

  /* ---------------------------- Personal --------------------------- */
  const personalValido = personal
  for (const p of personalValido) {
    const datos = {
      ejecucion_id: ejecucionId,
      fase: p.fase,
      puesto_texto: puestoDe(p) || null,
      operador_id: p.operadorId || null,
      // **Sin truncar** (migración 74). `Math.trunc` convertía 0.33 en 0
      // y el `|| 1` lo subía a 1: un estacionero repartido entre tres
      // turnos acababa cobrando tres jornales enteros, y el número que
      // se guardaba no era el que se había escrito.
      cantidad_personas: aNumeroCero(p.cantidadPersonas) || 1,
      horas_extras: aNumeroCero(p.horasExtras),
      jornada_tipo: p.jornadaTipo,
      // Vacío = que la base ponga el mínimo vigente. Mandar cero diría
      // que esa cuadrilla trabajó gratis, que es otra cosa.
      salario_base_manual: aNumero(p.salario),
    }
    if (p.id) {
      const { error } = await cliente.from('desinfeccion_personal').update(datos).eq('id', p.id)
      if (error) {
        return {
          ok: false,
          mensaje: mensajeDeError(error, 'La ejecución se guardó, pero un renglón de personal no.'),
          detalle: detalleDeError(error),
        }
      }
      vivosPersonal.push(p.id)
    } else {
      const { data, error } = await cliente
        .from('desinfeccion_personal')
        .insert(datos)
        .select('id')
        .single()
      if (error || !data) {
        return {
          ok: false,
          mensaje: mensajeDeError(error, 'La ejecución se guardó, pero un renglón de personal no.'),
          detalle: detalleDeError(error),
        }
      }
      vivosPersonal.push((data as { id: string }).id)
    }
  }

  /* ---------------------------- Químicos --------------------------- */
  const productosValidos = productos.filter((q) => q.productoId !== '')
  for (const q of productosValidos) {
    const esLavado = (q.fase ?? '3_Aplicacion') === '4_Lavado'
    const datos = {
      ejecucion_id: ejecucionId,
      fase: q.fase ?? '3_Aplicacion',
      producto_id: q.productoId,
      total_litros: aNumeroCero(q.totalLitros),
      // Cero = que lo tome del historial de precios del catálogo, que es
      // lo normal. Escrito, manda lo escrito (migración 61).
      costo_litro: aNumeroCero(q.costoLitro),
      // El lavado de cinta no lleva control de envase: se enjuaga con lo
      // que haya abierto. Se manda en cero y en nulo a propósito, para
      // que un renglón que cambie de fase no arrastre los de antes.
      cantidad_envases: esLavado ? 0 : Math.trunc(aNumeroCero(q.cantidadEnvases)),
      tipo_envase: esLavado ? null : q.tipoEnvase.trim() || null,
      // Vacío NO se manda: así el disparador de la 71 puede heredar lo
      // que dice la etiqueta del producto. Mandar un arreglo vacío sería
      // afirmar «no se aplicó contra nada», que es otra cosa.
      //
      // En el LAVADO sí se manda vacío, y es lo correcto: no se enjuaga
      // «contra nematodos». El disparador de la 74 lo vacía igual, pero
      // mandarlo aquí evita que un renglón movido de fase conserve en
      // pantalla unos objetivos que la base ya tiró.
      ...(esLavado
        ? { objetivos_control: [] as string[] }
        : q.objetivosControl.length > 0
          ? { objetivos_control: q.objetivosControl }
          : {}),
    }
    if (q.id) {
      const { error } = await cliente
        .from('desinfeccion_ejecucion_productos')
        .update(datos)
        .eq('id', q.id)
      if (error) {
        return {
          ok: false,
          mensaje: mensajeDeError(error, 'La ejecución se guardó, pero un químico no.'),
          detalle: detalleDeError(error),
        }
      }
      vivosProductos.push(q.id)
    } else {
      const { data, error } = await cliente
        .from('desinfeccion_ejecucion_productos')
        .insert(datos)
        .select('id')
        .single()
      if (error || !data) {
        return {
          ok: false,
          mensaje: mensajeDeError(error, 'La ejecución se guardó, pero un químico no.'),
          detalle: detalleDeError(error),
        }
      }
      vivosProductos.push((data as { id: string }).id)
    }
  }

  /* --------------------- Y al final, lo que sobró ------------------- */
  const borrado = await borrarSobrantes(ejecucionId, vivosLotes, vivosPersonal, vivosProductos)
  if (!borrado.ok) return borrado

  return { ok: true, mensaje: e.id ? 'Ejecución guardada.' : 'Ejecución creada.' }
}

/**
 * Quita de la base los renglones que ya no están.
 *
 * Recibe los identificadores VIVOS —no las líneas del formulario— por el
 * fallo que explica `idsSobrantes`: un renglón recién insertado no tiene
 * identificador en el formulario, y compararlo contra él lo borraría
 * inmediatamente después de crearlo.
 */
async function borrarSobrantes(
  ejecucionId: string,
  vivosLotes: string[],
  vivosPersonal: string[],
  vivosProductos: string[],
): Promise<Resultado> {
  const cliente = createClient()
  const {
    lotes: antes,
    personal: antesP,
    productos: antesQ,
    error,
  } = await leerDetalle(ejecucionId)
  if (error) {
    // Lo guardado ya está bien; lo único que no se pudo es limpiar.
    return { ok: false, mensaje: `Se guardó, pero no se pudo revisar lo anterior: ${error}` }
  }

  const sobranLotes = idsSobrantes(antes, vivosLotes)
  const sobranPersonal = idsSobrantes(antesP, vivosPersonal)
  const sobranProductos = idsSobrantes(antesQ, vivosProductos)

  if (sobranLotes.length > 0) {
    const { error: e } = await cliente
      .from('desinfeccion_ejecucion_lotes')
      .delete()
      .in('id', sobranLotes)
    if (e)
      return {
        ok: false,
        mensaje: mensajeDeError(e, 'No se pudo quitar un lote.'),
        detalle: detalleDeError(e),
      }
  }
  if (sobranPersonal.length > 0) {
    const { error: e } = await cliente
      .from('desinfeccion_personal')
      .delete()
      .in('id', sobranPersonal)
    if (e)
      return {
        ok: false,
        mensaje: mensajeDeError(e, 'No se pudo quitar un renglón de personal.'),
        detalle: detalleDeError(e),
      }
  }
  if (sobranProductos.length > 0) {
    const { error: e } = await cliente
      .from('desinfeccion_ejecucion_productos')
      .delete()
      .in('id', sobranProductos)
    if (e)
      return {
        ok: false,
        mensaje: mensajeDeError(e, 'No se pudo quitar un químico.'),
        detalle: detalleDeError(e),
      }
  }
  return { ok: true, mensaje: '' }
}

/**
 * Qué columna de la tabla hay detrás de cada columna de la cuadrícula.
 *
 * Sólo están las que se corrigen de pasada. Lo demás —lecturas, lotes
 * regados, cuadrilla— se edita en el formulario: una celda no puede
 * guardar una lista.
 */
const CAMPOS_EJECUCION: Record<string, string> = {
  estado: 'estado',
  ciclo: 'ciclo',
  fecha_preriego: 'fecha_preriego',
  fecha_lecturas: 'fecha_lecturas',
  fecha_aplicacion: 'fecha_aplicacion',
  estacion_riego_nombre: 'estacion_riego_id',
  ce_antes: 'ce_antes',
  ce_durante: 'ce_durante',
  ce_despues: 'ce_despues',
  obs_preriego: 'obs_preriego',
}

// Las CINCO columnas de horas quedan FUERA a propósito: desde la 62
// `horas_preriego`, `horas_presurizacion`, `horas_inyeccion`,
// `horas_lavado` y `total_horas_riego` son generadas. Dejarlas editables
// en la celda sería ofrecer un campo que la base rechaza siempre.
const NUMERICOS_EJECUCION = new Set(['ciclo', 'ce_antes', 'ce_durante', 'ce_despues'])

export function campoEjecucion(columna: string): string | null {
  return CAMPOS_EJECUCION[columna] ?? null
}

export async function editarCampoEjecucion(
  id: string,
  columna: string,
  valor: unknown,
): Promise<Resultado> {
  const campo = campoEjecucion(columna)
  if (!campo) return { ok: false, mensaje: 'Esa columna no se edita.' }

  const texto = valor === null || valor === undefined ? '' : String(valor)
  const dato = NUMERICOS_EJECUCION.has(campo)
    ? aNumero(texto)
    : texto.trim() === ''
      ? null
      : texto.trim()

  const { error } = await createClient()
    .from('desinfeccion_ejecucion')
    .update({ [campo]: dato })
    .eq('id', id)

  if (error)
    return {
      ok: false,
      mensaje: mensajeDeError(error, 'No se pudo guardar el cambio.'),
      detalle: detalleDeError(error),
    }
  return { ok: true, mensaje: '' }
}

export async function cambiarFase(ids: string[], estado: string): Promise<Resultado> {
  if (ids.length === 0) return { ok: true, mensaje: '' }
  const { error } = await createClient()
    .from('desinfeccion_ejecucion')
    .update({ estado })
    .in('id', ids)
  if (error)
    return {
      ok: false,
      mensaje: mensajeDeError(error, 'No se pudo cambiar la fase.'),
      detalle: detalleDeError(error),
    }
  return { ok: true, mensaje: `${ids.length} ejecución(es) actualizadas.` }
}

export async function eliminarEjecuciones(ids: string[]): Promise<Resultado> {
  if (ids.length === 0) return { ok: true, mensaje: '' }
  const { error } = await createClient().from('desinfeccion_ejecucion').delete().in('id', ids)
  if (error)
    return {
      ok: false,
      mensaje: mensajeDeError(error, 'No se pudo eliminar.'),
      detalle: detalleDeError(error),
    }
  return { ok: true, mensaje: `${ids.length} ejecución(es) eliminadas.` }
}

/* ================================================================== */
/* LOGÍSTICA                                                           */
/* ================================================================== */

export async function leerLogistica(temporadaId: string | null): Promise<Lectura<FilaLogistica>> {
  return leerTodo<FilaLogistica>((desde, hasta) => {
    let q = createClient()
      .from('v_desinfeccion_logistica')
      .select('*')
      .order('fecha', { ascending: false })
      .order('id', { ascending: true })
      .range(desde, hasta)
    if (temporadaId) q = q.eq('temporada_id', temporadaId)
    return q
  })
}

const CAMPOS_LOGISTICA: Record<string, string> = {
  fecha: 'fecha',
  ciclo: 'ciclo',
  zona_nombre: 'zona_id',
  equipo_nombre: 'equipo_id',
  implemento_nombre: 'implemento_id',
  operador_nombre: 'operador_id',
  horas_trabajo: 'horas_trabajo',
  costo_hora_equipo: 'costo_hora_equipo',
  costo_hora_implemento: 'costo_hora_implemento',
  salario_operador: 'salario_operador',
  comentarios: 'comentarios',
}

const NUMERICOS_LOGISTICA = new Set([
  'horas_trabajo',
  'ciclo',
  'costo_hora_equipo',
  'costo_hora_implemento',
  'salario_operador',
])

export function campoLogistica(columna: string): string | null {
  return CAMPOS_LOGISTICA[columna] ?? null
}

export async function editarCampoLogistica(
  id: string,
  columna: string,
  valor: unknown,
): Promise<Resultado> {
  const campo = campoLogistica(columna)
  if (!campo) return { ok: false, mensaje: 'Esa columna no se edita.' }

  const texto = valor === null || valor === undefined ? '' : String(valor)
  const dato = NUMERICOS_LOGISTICA.has(campo)
    ? aNumero(texto)
    : texto.trim() === ''
      ? null
      : texto.trim()

  const { error } = await createClient()
    .from('desinfeccion_logistica')
    .update({ [campo]: dato })
    .eq('id', id)

  if (error)
    return {
      ok: false,
      mensaje: mensajeDeError(error, 'No se pudo guardar el cambio.'),
      detalle: detalleDeError(error),
    }
  return { ok: true, mensaje: '' }
}

export async function guardarLogistica(e: EntradaLogistica): Promise<Resultado> {
  const fila = {
    temporada_id: e.temporadaId,
    zona_id: e.zonaId,
    ciclo: aNumeroCero(e.ciclo) || 1,
    tipo_cargo: e.tipoCargo,
    fecha: e.fecha,
    equipo_id: e.equipoId,
    implemento_id: e.implementoId || null,
    operador_id: e.operadorId || null,
    horas_trabajo: aNumeroCero(e.horasTrabajo),
    // Vacío = que lo ponga el disparador desde `tarifas_equipo`. Mandar
    // cero sería decirle «este acarreo no costó nada», que es distinto.
    costo_hora_equipo: aNumeroCero(e.costoHoraEquipo),
    costo_hora_implemento: aNumeroCero(e.costoHoraImplemento),
    salario_operador: e.operadorId ? aNumeroCero(e.salarioOperador) : 0,
    comentarios: e.comentarios.trim() || null,
  }

  const cliente = createClient()
  const guardado = e.id
    ? await cliente.from('desinfeccion_logistica').update(fila).eq('id', e.id).select('id').single()
    : await cliente.from('desinfeccion_logistica').insert(fila).select('id').single()

  if (guardado.error)
    return {
      ok: false,
      mensaje: mensajeDeError(guardado.error, 'No se pudo guardar el acarreo.'),
      detalle: detalleDeError(guardado.error),
    }

  // Los lotes marcados se reescriben enteros: es una lista corta y
  // conciliarla a mano abre la puerta a dejar un lote colgado cobrando.
  const id = guardado.data?.id as string | undefined
  if (id) {
    const problema = await sincronizarLotesLogistica(
      id,
      e.tipoCargo === 'lote' ? e.lotesIds : [],
    )
    if (problema) return problema
  }

  return { ok: true, mensaje: e.id ? 'Acarreo guardado.' : 'Acarreo registrado.' }
}

/**
 * Deja la lista de lotes cargados exactamente como dice la entrada.
 *
 * Borra y vuelve a escribir. Con `tipo_cargo = 'zona'` la lista queda
 * vacía: si al cambiar de tipo se dejaran los lotes escritos, el día que
 * alguien lo devolviera a «lote» reaparecerían cargos que nadie pidió.
 */
async function sincronizarLotesLogistica(
  logisticaId: string,
  lotesIds: string[],
): Promise<Resultado | null> {
  const cliente = createClient()

  const borrado = await cliente
    .from('desinfeccion_logistica_lotes')
    .delete()
    .eq('logistica_id', logisticaId)
  if (borrado.error)
    return {
      ok: false,
      mensaje: mensajeDeError(borrado.error, 'No se pudieron actualizar los lotes del acarreo.'),
      detalle: detalleDeError(borrado.error),
    }

  if (lotesIds.length === 0) return null

  const escrito = await cliente.from('desinfeccion_logistica_lotes').insert(
    lotesIds.map((loteTemporadaId) => ({
      logistica_id: logisticaId,
      lote_temporada_id: loteTemporadaId,
    })),
  )
  if (escrito.error)
    return {
      ok: false,
      mensaje: mensajeDeError(escrito.error, 'No se pudieron guardar los lotes del acarreo.'),
      detalle: detalleDeError(escrito.error),
    }

  return null
}

/**
 * La tarifa por hora del equipo en una fecha, para adelantarla en la
 * pantalla. Va por `fn_tarifa_equipo_dia` —definer— porque
 * `tarifas_equipo` está detrás del permiso `tarifas`, que el que captura
 * acarreos no tiene por qué tener.
 */
export async function tarifaEquipo(equipoId: string, fecha: string): Promise<number | null> {
  if (!equipoId || !fecha) return null
  const { data, error } = await createClient().rpc('fn_tarifa_equipo_dia', {
    p_equipo_id: equipoId,
    p_fecha: fecha,
  })
  if (error) return null
  return aNumero(String(data ?? ''))
}

export async function eliminarLogistica(ids: string[]): Promise<Resultado> {
  if (ids.length === 0) return { ok: true, mensaje: '' }
  const { error } = await createClient().from('desinfeccion_logistica').delete().in('id', ids)
  if (error)
    return {
      ok: false,
      mensaje: mensajeDeError(error, 'No se pudo eliminar.'),
      detalle: detalleDeError(error),
    }
  return { ok: true, mensaje: `${ids.length} acarreo(s) eliminados.` }
}

/* ================================================================== */
/* COSTOS                                                              */
/* ================================================================== */

/**
 * El costo por lote, ya prorrateado por la vista.
 *
 * La vista no tiene columna `id` —su llave es el lote— y la cuadrícula
 * necesita una, así que se le pega aquí. Es la única fila por lote, así
 * que no hay forma de que dos compartan identificador.
 */
export async function leerCostos(
  temporadaId: string | null,
): Promise<Lectura<FilaCosto & { id: string }>> {
  const { datos, error, codigo } = await leerTodo<FilaCosto>((desde, hasta) => {
    let q = createClient()
      .from('v_desinfeccion_costos')
      .select('*')
      .order('lote_nomenclatura', { ascending: true })
      .order('lote_temporada_id', { ascending: true })
      .range(desde, hasta)
    if (temporadaId) q = q.eq('temporada_id', temporadaId)
    return q
  })
  return { datos: datos.map((d) => ({ ...d, id: d.lote_temporada_id })), error, codigo }
}

/**
 * El informe ejecutivo: el flujo entero de cada lote y ciclo.
 *
 * Una sola consulta a `v_desinfeccion_informe_ejecutivo`, que ya trae
 * los tiempos, la agronomía, el dinero y las desviaciones. La reja la
 * pone la vista sobre `desinfeccion_reporte`, así que aquí no se filtra
 * por permiso: lo que no se puede ver, la base no lo manda.
 */
export async function leerInforme(
  temporadaId: string | null,
  zonaId: string | null = null,
): Promise<Lectura<FilaInforme & { id: string }>> {
  const { datos, error, codigo } = await leerTodo<FilaInforme>((desde, hasta) => {
    let q = createClient()
      .from('v_desinfeccion_informe_ejecutivo')
      .select('*')
      .order('lote_nomenclatura', { ascending: true })
      .order('ciclo', { ascending: true })
      .range(desde, hasta)
    if (temporadaId) q = q.eq('temporada_id', temporadaId)
    if (zonaId) q = q.eq('zona_id', zonaId)
    return q
  })
  // La cuadrícula identifica por `id`, y aquí la fila es el lote EN UN
  // CICLO: los dos ciclos del mismo lote son dos campañas distintas.
  return {
    datos: datos.map((d) => ({ ...d, id: `${d.lote_temporada_id}|${d.ciclo}` })),
    error,
    codigo,
  }
}

/* ================================================================== */
/* TARIFAS                                                             */
/* ================================================================== */

/**
 * La tarifa de la JORNADA de un puesto en una fecha.
 *
 * Va por `fn_tarifa_puesto` y no por un `select` a `tarifas_puesto`
 * porque esa tabla se lee con el permiso de Costos o de Tarifas, y quien
 * captura en campo no suele tenerlo. La función es `security definer` y
 * está concedida a `authenticated` justamente para esto: para que la
 * vista previa del costo salga sin abrirle la tabla de salarios a nadie.
 */
export async function tarifaPuesto(puestoId: string, fecha: string): Promise<number | null> {
  if (!puestoId || !fecha) return null
  const { data, error } = await createClient().rpc('fn_tarifa_puesto', {
    p_puesto_id: puestoId,
    p_fecha: fecha,
  })
  if (error) return null
  const n = Number(data)
  return Number.isFinite(n) ? n : null
}

/* ================================================================== */
/* CATÁLOGO DE LOTES                                                   */
/* ================================================================== */

/**
 * Los lotes de una temporada, con su zona.
 *
 * Se piden desde el navegador y no desde la página porque dependen de la
 * temporada que se esté mirando, y ésa se cambia sin recargar.
 */
/**
 * Los lotes de la temporada, con lo que les queda por desinfectar.
 *
 * Va por `fn_lotes_desinfeccion` (migración 61) y no por un `select` a
 * `lotes_temporada` porque las manzanas planeadas salen del plan de
 * trasplante y las ejecutadas de lo ya desinfectado: dos tablas más que
 * el navegador tendría que cruzar a mano.
 *
 * `ejecucionId` excluye el turno que se está editando: sin eso, corregir
 * 9.99 a 10.00 parecería que ya no queda nada por hacer.
 */
/**
 * Los lotes que esta persona puede elegir, YA recortados por zona.
 *
 * La pantalla es un argumento y no una suposición: Planificación y
 * Ejecución son dos permisos distintos desde la 66 y pueden tener
 * alcances distintos. El recorte lo hace la BASE (migración 67): esta
 * función se llama por RPC y filtrar sólo en React sería poner la puerta
 * donde nadie la va a usar para entrar.
 *
 * `ciclo` recorta el área al ciclo que se está capturando (migración
 * 72). Sin él, un lote planificado en el ciclo 1 y otra vez en el 2
 * llegaba con las manzanas de los dos sumadas, y esas manzanas son el
 * divisor con el que se reparte el químico: un área inflada es una
 * dosis mal calculada. `null` —la pestaña, que enseña el catálogo de la
 * temporada entera— sigue sumándolos a propósito.
 */
export async function leerLotes(
  temporadaId: string,
  ejecucionId: string | null = null,
  pantalla: 'desinfeccion_plan' | 'desinfeccion_ejecucion' = 'desinfeccion_ejecucion',
  ciclo: number | null = null,
): Promise<CatalogosDesinfeccion['lotes']> {
  if (!temporadaId) return []
  const { data, error } = await createClient().rpc('fn_lotes_desinfeccion', {
    p_temporada_id: temporadaId,
    p_ejecucion_id: ejecucionId || null,
    p_pantalla: pantalla,
    p_ciclo: ciclo && ciclo > 0 ? ciclo : null,
  })
  if (error) return []

  type Cruda = {
    lote_temporada_id: string
    nomenclatura: string
    lote_nombre: string | null
    zona_id: string | null
    area_neta: number
    mz_planeadas: number
    mz_ejecutadas: number
    mz_restantes: number
  }

  return ((data as Cruda[] | null) ?? []).map((d) => ({
    lote_temporada_id: d.lote_temporada_id,
    nomenclatura: d.nomenclatura,
    nombre: d.lote_nombre,
    zona_id: d.zona_id,
    area_neta: Number(d.area_neta ?? 0),
    mz_planeadas: Number(d.mz_planeadas ?? 0),
    mz_ejecutadas: Number(d.mz_ejecutadas ?? 0),
    mz_restantes: Number(d.mz_restantes ?? 0),
  }))
}

/** Los jornales del catálogo, para refrescar el selector tras crear uno. */
export async function leerJornales(): Promise<CatalogosDesinfeccion['operadores']> {
  const { data } = await createClient()
    .from('operadores')
    .select('id, codigo, nombre, es_jornal')
    .eq('activo', true)
    .order('nombre')
  return (data as CatalogosDesinfeccion['operadores'] | null) ?? []
}

/**
 * El salario mínimo vigente de una fecha, por jornada.
 *
 * Es lo que el formulario propone en cada renglón de cuadrilla. Va por
 * `fn_salario_minimo_dia` —definer— porque `tarifas_puesto` se lee con
 * el permiso de Costos o de Tarifas, que quien captura en campo no suele
 * tener.
 */
export async function salarioMinimo(fecha: string): Promise<number | null> {
  if (!fecha) return null
  const { data, error } = await createClient().rpc('fn_salario_minimo_dia', { p_fecha: fecha })
  if (error) return null
  const n = Number(data)
  return Number.isFinite(n) && n > 0 ? n : null
}

/**
 * El precio vigente de un químico en una fecha, YA EN LEMPIRAS.
 *
 * Sale de `fn_precio_material` (migración 61), que es la misma función
 * que usa el disparador al guardar: si la pantalla calculara el precio
 * por su cuenta, el número que se ve mientras se teclea y el que queda
 * guardado podrían discrepar, y nadie sabría cuál creer.
 *
 * Es definer porque `historial_precios_materiales` se administra con el
 * permiso de catálogos, que quien captura en campo no suele tener.
 *
 * `null` cuando no hay precio para esa fecha —o cuando el precio está en
 * dólares y falta la tasa de cambio del día—: el formulario deja el
 * costo como estaba en vez de proponer un cero que parece un dato.
 */
export type PrecioMaterial = {
  precio: number | null
  /**
   * Por qué NO hay precio, cuando no lo hay.
   *
   * Esto es el arreglo del «no reacciona». Antes la pantalla se quedaba
   * muda: elegías el químico y el costo seguía en blanco, sin decir si
   * es que el material no tiene precios, si es que ninguno cubre esa
   * fecha, o si es que está en dólares y falta la tasa de la temporada.
   * Tres causas distintas con tres arreglos distintos, y la misma celda
   * vacía para las tres. Un hueco explicado es una tarea; un hueco mudo
   * es una llamada de teléfono.
   */
  motivo: 'sin_precio' | 'fuera_de_vigencia' | 'sin_tasa' | null
}

export async function precioMaterial(
  materialId: string,
  fecha: string,
  temporadaId?: string | null,
): Promise<PrecioMaterial> {
  if (!materialId || !fecha) return { precio: null, motivo: null }
  const { data, error } = await createClient().rpc('fn_precio_material_detalle', {
    p_material_id: materialId,
    p_fecha: fecha,
    p_temporada_id: temporadaId || null,
  })
  if (error) return { precio: null, motivo: null }

  type Cruda = { precio: number | null; moneda: string | null; motivo: string | null }
  const fila = ((data as Cruda[] | null) ?? [])[0]
  if (!fila) return { precio: null, motivo: 'sin_precio' }

  const n = Number(fila.precio)
  return {
    precio: Number.isFinite(n) && n > 0 ? n : null,
    motivo: (fila.motivo as PrecioMaterial['motivo']) ?? null,
  }
}

/** El hueco, dicho para quien está capturando en el campo. */
export function textoMotivoPrecio(motivo: PrecioMaterial['motivo']): string | null {
  switch (motivo) {
    case 'sin_precio':
      return 'Ese químico no tiene precios cargados. Se ponen en Catálogos → Materiales → Precios.'
    case 'fuera_de_vigencia':
      return 'Ese químico tiene precios, pero ninguno cubre la fecha de aplicación.'
    case 'sin_tasa':
      return 'El precio está en dólares y la temporada no tiene tasa de cambio. Se escribe en AGL (Base de datos › Temporadas) y se publica a campo.'
    default:
      return null
  }
}

/**
 * Da de alta un jornal sin salir del selector.
 *
 * Es la regla de la casa —todo selector de catálogo deja crear— puesta
 * donde hace falta: a media captura, ir a Catálogos y volver es perder
 * lo que ya se llevaba escrito. Nace marcado como jornal, que es lo que
 * lo hace aparecer en este mismo selector la próxima vez.
 */
export async function crearJornal(nombre: string): Promise<{ id: string } | { error: string }> {
  const limpio = nombre.trim()
  if (limpio === '') return { error: 'Escribe el nombre.' }

  const { data, error } = await createClient()
    .from('operadores')
    .insert({ nombre: limpio, es_jornal: true, activo: true })
    .select('id')
    .single()

  if (error || !data) {
    return { error: mensajeDeError(error, 'No se pudo crear el jornal.') }
  }
  return { id: (data as { id: string }).id }
}

/* ================================================================== */
/* OBJETIVOS DE CONTROL                                                */
/* ================================================================== */

/**
 * El catálogo de objetivos de control, para el selector de la fase 3.
 *
 * Desde la 75 son una lista cerrada y no texto libre: «Nematodos» y
 * «nematodos» eran dos objetivos distintos en el informe, que es la
 * deuda que la 71 dejó anotada.
 *
 * Sólo los ACTIVOS: un objetivo desactivado se dejó de usar a propósito,
 * y seguir ofreciéndolo invita a volver a elegirlo.
 */
export async function leerObjetivosControl(): Promise<ObjetivoControl[]> {
  const { data, error } = await createClient()
    .from('objetivos_control')
    .select('id, codigo, nombre, grupo')
    .eq('activo', true)
    .order('nombre')
  if (error) return []
  return (data as ObjetivoControl[] | null) ?? []
}

/**
 * Da de alta un objetivo nuevo desde la captura.
 *
 * Existe por lo mismo que `crearJornal`: una lista cerrada sin alta
 * in-situ obliga a quien captura a abandonar el formulario a medio
 * llenar, irse a Catálogos y volver a empezar. En la práctica eso no se
 * hace — se elige lo más parecido, y el dato queda mal.
 *
 * Devuelve el NOMBRE y no el identificador: la columna sigue siendo
 * `text[]` y lo que se guarda es lo que se lee.
 */
export async function crearObjetivoControl(
  nombre: string
): Promise<{ nombre: string } | { error: string }> {
  const limpio = nombre.trim()
  if (limpio === '') return { error: 'Escribe el objetivo de control.' }

  const { error } = await createClient()
    .from('objetivos_control')
    .insert({ nombre: limpio, grupo: 'General', activo: true })
    .select('id')
    .single()

  if (error) {
    // El nombre es único sin distinguir mayúsculas: si ya existe, no es
    // un fallo —es que ya está— y se devuelve para marcarlo igual.
    if ((error as { code?: string }).code === '23505') return { nombre: limpio }
    return { error: mensajeDeError(error, 'No se pudo crear el objetivo de control.') }
  }
  return { nombre: limpio }
}
