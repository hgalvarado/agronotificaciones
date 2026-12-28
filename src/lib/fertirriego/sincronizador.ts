/**
 * Envía lo registrado en el teléfono y baja el estado nuevo (Etapa B).
 *
 * - Cada registro lleva su UUID: si la señal se cae a mitad del envío y se reenvía, la base responde «ya existía»
 *   y no duplica nada (sql/91).
 * - «inmediato» = se envía dentro de los 2 minutos de registrarlo (había señal). Así la base rechaza en el acto lo
 *   imposible (saldo negativo, estación ajena); lo que llega tarde se acepta y se marca para revisar.
 * - Los aceptados salen de la cola (ya están en lo que se bajó); los rechazados se quedan para que la persona los
 *   vea y decida.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { ahoraIso } from '@/lib/fechas/zona'
import type { AlmacenLocal } from './almacenLocal'
import { registrarFallaSync } from '@/lib/errores/registrador'
import { CLAVE_BODEGA_GENERAL } from './bodegaGeneral'
import { leerCuadreAjustado, textoCuadreAjustado } from '@/lib/campo/cuadreAjustado'
import { importarLlave, type LlavePersona } from './codigo'
import type { EstadoCampo, Operacion } from './tipos'
import { faltaFuncion, fusionarLiviano, liviandadPosible, type ModuloLiviano } from './liviano'
import { diaLocal, fusionarNucleo, hayCopiaVieja, turnosConCopiaVieja } from './porPartes'
import { diaDeOperacion, hastaDondeRefrescar } from '@/lib/campo/refrescoViejo'
import { estaOcupado, pedirCondicional } from '@/lib/campo/condicional'

export type { ModuloLiviano } from './liviano'

const LOTE = 50
const INMEDIATO_MS = 120_000

export type ResultadoSincronizacion = {
  enviados: number
  rechazados: number
  estado: EstadoCampo | null
  sinRed: boolean
  error: string | null
  /** 263: la base estaba llena; se vuelve a intentar sola. */
  ocupado?: boolean
  /** Los que la base rechazó en ESTA sincronización (la persona debe verlo, no solo «1 con error»). */
  nuevosRechazos: { id: string; resumen: string; mensaje: string }[]
  /** 190: avisos informativos para quien registró (el sistema ajustó su tanque). Una vez por operación. */
  nuevosAvisos: { id: string; texto: string }[]
  /**
   * 232: lo registrado/corregido en una fecha ANTERIOR a la ventana dejó viejo lo que el teléfono tenía de ese tramo: el estado
   * se armó SIN lo viejo y la pantalla debe volver a pedir los tramos hasta esta fecha (`cargarHistorial`) y los turnos que
   * tenía completos (`turnosPrevios`, `cargarTurno`).
   */
  refrescarDesde?: string
  turnosPrevios?: string[]
  /** 232: vuelve a armar el estado juntando el núcleo con LO QUE HAY EN PANTALLA AHORA (un tramo o turno que llegó mientras tanto no se pierde). */
  rehacer?: () => EstadoCampo
}

type Respuesta = { id: string; estado: string; mensaje: string | null; observaciones: string[] | null }

let enCurso: Promise<ResultadoSincronizacion> | null = null

/** 115: si la base aún no tiene «anular diferencia de relevo», el mensaje técnico se cambia por uno que se entienda. */
function mensajeComprensible(o: { tipo: string; datos: Record<string, unknown> }, mensaje: string | null): string | null {
  if (o.tipo === 'anulacion' && o.datos.documento_tipo === 'relevo' && /No se puede anular ese tipo/i.test(mensaje ?? '')) {
    return 'El servidor todavía no está actualizado para anular la diferencia de un relevo. Avisa al administrador y vuelve a intentarlo más tarde.'
  }
  return mensaje
}

function esFallaDeRed(mensaje: string | undefined): boolean {
  return (typeof navigator !== 'undefined' && !navigator.onLine) || /fetch|network|Failed|NetworkError|Load failed/i.test(mensaje ?? '')
}

/** El sobre que va a la base (sin los campos que solo usa el teléfono). */
export function sobreDe(op: Operacion, ahora = new Date()) {
  return {
    id: op.id,
    tipo: op.tipo,
    creado_en: op.creado_en,
    enviado_en: ahoraIso(ahora),
    // Con la casilla «aplicar sin inventario» marcada la base no rechaza: registra y deja la observación SALDO_NEGATIVO
    inmediato: op.datos.acepta_negativo === true ? false : ahora.getTime() - Date.parse(op.creado_en) < INMEDIATO_MS,
    dispositivo: op.dispositivo,
    ubicacion: op.ubicacion,
    en_nombre_de: op.en_nombre_de,
    datos: op.datos,
  }
}

async function sincronizarUnaVez(
  almacen: AlmacenLocal,
  supabase: SupabaseClient,
  alEstado?: (e: EstadoCampo, rehacer?: () => EstadoCampo) => void | Promise<void>,
  modulo?: ModuloLiviano,
  estadoEnPantalla?: () => EstadoCampo | null,
  pedidoViejo?: () => { fechas: string[]; sinFecha: boolean } | null
): Promise<ResultadoSincronizacion> {
  const r: ResultadoSincronizacion = { enviados: 0, rechazados: 0, estado: null, sinRed: false, error: null, nuevosRechazos: [], nuevosAvisos: [] }
  // 165: se baja lo liviano solo si todo lo enviado es de lo que el liviano deja al día
  let liviano = Boolean(modulo)

  const { data: sesion } = await supabase.auth.getSession()
  if (!sesion.session) {
    registrarFallaSync('Sesión vencida: no se pudo sincronizar', { fase: 'sesion' }, 'aviso')
    return { ...r, error: 'Tu sesión venció. Vuelve a entrar: lo registrado sigue guardado en el teléfono.' }
  }

  // 1 · Enviar lo pendiente, en el orden en que se registró
  const pendientes = (await almacen.listarCola()).filter((o) => o.estado_local === 'PENDIENTE')
  if (!liviandadPosible(pendientes)) liviano = false
  for (let i = 0; i < pendientes.length; i += LOTE) {
    const lote = pendientes.slice(i, i + LOTE)
    const { data, error } = await supabase.rpc('fn_fert_sincronizar', { p_ops: lote.map((o) => sobreDe(o)) })
    if (error) {
      for (const o of lote) await almacen.guardarOperacion({ ...o, intentos: o.intentos + 1 })
      const detalle = { fase: 'enviar', lote: lote.length, tipos: [...new Set(lote.map((o) => o.tipo))], intentos_max: Math.max(...lote.map((o) => o.intentos + 1)), mas_viejo: lote[0]?.creado_en }
      if (esFallaDeRed(error.message)) {
        registrarFallaSync(`Sin conexión al enviar ${lote.length} registro(s)`, detalle, 'info')
        return { ...r, sinRed: true }
      }
      registrarFallaSync(error, detalle)
      return { ...r, error: error.message }
    }
    const porId = new Map(((data as Respuesta[]) ?? []).map((x) => [x.id, x]))
    for (const o of lote) {
      const x = porId.get(o.id)
      if (!x) continue
      const rechazado = x.estado === 'RECHAZADO' || (x.estado === 'YA_EXISTIA' && (x as { resultado?: string }).resultado === 'RECHAZADO')
      const observaciones = x.observaciones ?? []
      await almacen.guardarOperacion({
        ...o,
        intentos: o.intentos + 1,
        estado_local: rechazado ? 'RECHAZADO' : observaciones.length ? 'OBSERVADO' : 'ACEPTADO',
        mensaje: mensajeComprensible(o, x.mensaje),
        observaciones,
      })
      if (rechazado) {
        r.rechazados++
        if (o.estado_local !== 'RECHAZADO') r.nuevosRechazos.push({ id: o.id, resumen: o.resumen, mensaje: mensajeComprensible(o, x.mensaje) ?? 'La base no aceptó este registro.' })
      } else {
        r.enviados++
        for (const ob of observaciones) {
          const c = leerCuadreAjustado(ob)
          if (c) r.nuevosAvisos.push({ id: `${o.id}:${c.tanque}`, texto: textoCuadreAjustado(c) })
        }
      }
    }
  }

  // 1b · Lo rechazado: preguntar qué sabe la base (136). Si el administrador lo aceptó o lo resolvió, sale de la lista;
  // si ya se pidió ayuda, se recuerda. Una base sin la 136 simplemente no responde y se ignora.
  const rechazadosLocal = (await almacen.listarCola()).filter((o) => o.estado_local === 'RECHAZADO')
  if (rechazadosLocal.length) {
    const { data: estados, error: e1b } = await supabase.rpc('fn_fert_estado_envios', { p_ids: rechazadosLocal.map((o) => o.id) })
    if (!e1b && Array.isArray(estados)) {
      for (const x of estados as { id: string; resultado: string; revision_estado: string | null }[]) {
        const o = rechazadosLocal.find((y) => y.id === x.id)
        if (!o) continue
        if (x.resultado !== 'RECHAZADO' || x.revision_estado === 'RESUELTO') await almacen.borrarOperacion(o.id)
        else if (x.revision_estado === 'AYUDA' && !o.ayuda_pedida) await almacen.guardarOperacion({ ...o, ayuda_pedida: true })
      }
    }
  }

  // 2 · Bajar el estado nuevo (saldos, movimientos, catálogos). Motores/Inyección/Envíos: el liviano (165)
  // 239: si NADA local dejó viejo lo guardado, se manda la huella del último estado y la base responde «sin cambios» (≈ 100 bytes)
  // en vez de bajar de nuevo 0.4–2.5 MB. Ante la duda (se envió algo, hay algo aceptado por sacar de la cola, se pidió refrescar lo viejo)
  // se baja completo, como siempre.
  const estadoPrevio = estadoEnPantalla?.() ?? (await almacen.leerEstado()).estado
  const pedidoPrevio = pedidoViejo?.() ?? null
  const hayPorSacar = (await almacen.listarCola()).some((o) => o.estado_local === 'ACEPTADO' || o.estado_local === 'OBSERVADO')
  const puedeHuella = Boolean(estadoPrevio) && !hayCopiaVieja(estadoPrevio, estadoPrevio?.correcciones, estadoPrevio ? diaLocal(estadoPrevio.desde) : undefined) && r.enviados === 0 && r.rechazados === 0 && !hayPorSacar && !(pedidoPrevio && (pedidoPrevio.fechas.length > 0 || pedidoPrevio.sinFecha))
  let estado: EstadoCampo | null = null
  let guardarHuellaEstado: (() => Promise<void>) | null = null
  let pantallaAlArmar: EstadoCampo | null = null
  if (liviano && modulo) {
    const c = await pedirCondicional<Partial<EstadoCampo>>(supabase, almacen, 'liviano', {
      arg: modulo,
      usarHuella: puedeHuella,
      original: () => supabase.rpc('fn_fert_estado_campo_liviano', { p_modulo: modulo }),
    })
    if (c.tipo === 'error') {
      const eL = c.error
      if (!faltaFuncion(eL)) {
        if (esFallaDeRed(eL.message)) return { ...r, sinRed: true }
        if (!estaOcupado(eL)) registrarFallaSync(eL, { fase: 'bajar_estado', liviano: modulo })
        return { ...r, ocupado: estaOcupado(eL), error: eL.message ?? 'No se pudo actualizar.' }
      }
    } else if (c.tipo === 'sin_cambios') {
      estado = estadoEnPantalla?.() ?? estadoPrevio // lo guardado sigue vigente (con lo que haya en pantalla ahora): solo se renueva «sincronizado a las…»
    } else if (c.datos) {
      estado = fusionarLiviano(estadoPrevio ?? (await almacen.leerEstado()).estado, c.datos as Partial<EstadoCampo>)
      guardarHuellaEstado = c.guardarHuella
    }
  }
  if (!estado) {
    const c = await pedirCondicional<EstadoCampo>(supabase, almacen, 'fert', {
      usarHuella: puedeHuella,
      original: () => supabase.rpc('fn_fert_estado_campo', {}),
    })
    if (c.tipo === 'error') {
      const e2 = c.error
      if (esFallaDeRed(e2.message)) return { ...r, sinRed: true }
      if (!estaOcupado(e2)) registrarFallaSync(e2, { fase: 'bajar_estado' })
      return { ...r, ocupado: estaOcupado(e2), error: e2.message ?? 'No se pudo actualizar.' }
    }
    if (c.tipo === 'sin_cambios') {
      estado = estadoEnPantalla?.() ?? estadoPrevio
    } else {
      // 232: el núcleo (14 días; plan hasta hoy+14) manda en su ventana; lo más viejo ya bajado (tramos, turnos completos) se conserva.
      // Se junta con lo que está en PANTALLA (si lo hay): un tramo o turno que llegó mientras tanto aún no se guardó en el teléfono.
      const nucleo = c.datos
      const enPantalla = estadoEnPantalla?.() ?? null
      const previo = enPantalla ?? (await almacen.leerEstado()).estado
      // B1 (QA 2026-12-18): lo aceptado en esta vuelta (o corregido/anulado desde la pantalla) con fecha anterior a la ventana no viene en el
      // núcleo ni estaba en lo viejo bajado: se olvida lo viejo y la pantalla lo vuelve a pedir hasta esa fecha.
      const pedido = pedidoViejo?.() ?? null
      const fechas = pedido ? [...pedido.fechas] : []
      let sinFecha = pedido?.sinFecha ?? false
      for (const o of await almacen.listarCola()) {
        if (o.estado_local !== 'ACEPTADO' && o.estado_local !== 'OBSERVADO') continue
        const d = diaDeOperacion(o.datos)
        if (d) fechas.push(d)
        else if (o.tipo === 'anulacion') sinFecha = true
      }
      // corregido algo anterior a la ventana: lo bajado ya no sirve y se vuelve a pedir (tramo y turnos)
      const afectados = turnosConCopiaVieja(previo, nucleo.correcciones, diaLocal(nucleo.desde))
      if (afectados) sinFecha = true
      const hasta = nucleo.plan_desde ? hastaDondeRefrescar({ ventana: diaLocal(nucleo.desde), cubierto: previo?.cubierto_desde ?? null, fechas, sinFecha }) : null
      estado = fusionarNucleo(hasta ? null : previo, nucleo)
      if (hasta) r.refrescarDesde = hasta
      if (hasta || afectados) {
        // los afectados van al final: la pantalla vuelve a pedir los últimos 3
        const tenia = Object.keys(previo?.turnos_completos ?? {})
        r.turnosPrevios = [...tenia.filter((t) => !afectados?.includes(t)), ...(afectados ?? [])]
      }
      // B2 (QA 2026-12-18): entre armar el estado y ponerlo en pantalla hay esperas de red; si en ese rato llegó un tramo o un turno,
      // se vuelve a juntar con lo que haya en pantalla en el momento de ponerlo (no se pisa con un estado viejo)
      r.rehacer = () => fusionarNucleo(hasta ? null : estadoEnPantalla?.() ?? previo, nucleo)
      pantallaAlArmar = enPantalla
      guardarHuellaEstado = hasta ? null : c.guardarHuella // si se pidió refrescar lo viejo, la próxima vuelta baja completo
    }
  }
  await almacen.guardarEstado(estado as EstadoCampo, ahoraIso())
  if (guardarHuellaEstado) await guardarHuellaEstado() // 239: la huella se guarda DESPUÉS del estado (nunca se adelanta a lo guardado)
  r.estado = estado as EstadoCampo

  // 3 · Lo aceptado ya está en el estado bajado: sale de la cola
  for (const o of await almacen.listarCola()) {
    if (o.estado_local === 'ACEPTADO' || o.estado_local === 'OBSERVADO') await almacen.borrarOperacion(o.id)
  }

  // 2a · Bodega general (139): clasificación, última recepción, procedencia y diésel de los tanques. Una base sin la 139
  // simplemente no responde: la bodega se arma solo con los saldos del estado (nunca impide sincronizar).
  // 165: Motores y el panel de Envíos no la muestran: no se pide (0,8 s menos)
  if (modulo !== 'motores' && modulo !== 'envios') {
    try {
      // 239: igual que el estado: si la bodega no cambió, la base responde «sin cambios» y no se baja de nuevo
      const hayBodegaGuardada = Boolean(await almacen.leerPreferencia(CLAVE_BODEGA_GENERAL))
      const b = await pedirCondicional<unknown>(supabase, almacen, 'bodega', {
        usarHuella: hayBodegaGuardada,
        original: () => supabase.rpc('fn_fert_bodega_general'),
      })
      if (b.tipo === 'datos' && b.datos) {
        await almacen.guardarPreferencia(CLAVE_BODEGA_GENERAL, b.datos)
        await b.guardarHuella()
      }
    } catch {
      /* sin 139, sin señal a medias o sin espacio: se queda lo último guardado */
    }
  }

  // La pantalla se refresca YA (estado, cola y bodega): las llaves no la hacen esperar
  if (r.rehacer && estadoEnPantalla && estadoEnPantalla() !== pantallaAlArmar) {
    r.estado = r.rehacer()
    await almacen.guardarEstado(r.estado, ahoraIso())
  }
  if (alEstado) await alEstado(r.estado, r.rehacer)

  // 2b · Llaves del código de relevo (si su rol tiene «Relevo»). Se importan como no exportables.
  const { data: llaves, error: e3 } = await supabase.rpc('fn_fert_mis_llaves')
  if (!e3 && Array.isArray(llaves)) {
    const importadas: LlavePersona[] = []
    for (const l of llaves as { perfil_id: string; nombre: string; secreto: string }[]) {
      try {
        importadas.push({ perfil_id: l.perfil_id, nombre: l.nombre, llave: await importarLlave(l.secreto) })
      } catch {
        /* una llave dañada no impide el resto */
      }
    }
    await almacen.guardarLlaves(importadas)
  }

  return r
}

let otraVuelta: Promise<ResultadoSincronizacion> | null = null

/**
 * Una sincronización a la vez. Si ya hay una en curso, lo registrado después de que empezó NO va en ella (ya leyó
 * la cola): se hace UNA vuelta más al terminar, para que no espere al reloj de cada minuto (que además se reinicia
 * cada vez que cambia la cola). Lo encontró la QA (2026-11-12): lo guardado justo al abrir tardaba más de 1 minuto.
 */
export function sincronizar(
  almacen: AlmacenLocal,
  supabase: SupabaseClient,
  alEstado?: (e: EstadoCampo, rehacer?: () => EstadoCampo) => void | Promise<void>,
  modulo?: ModuloLiviano,
  estadoEnPantalla?: () => EstadoCampo | null,
  pedidoViejo?: () => { fechas: string[]; sinFecha: boolean } | null
): Promise<ResultadoSincronizacion> {
  if (!enCurso) {
    enCurso = sincronizarUnaVez(almacen, supabase, alEstado, modulo, estadoEnPantalla, pedidoViejo)
      .catch((e: unknown) => {
        const mensaje = e instanceof Error ? e.message : String(e)
        if (!esFallaDeRed(mensaje)) registrarFallaSync(e, { fase: 'inesperado' })
        return { enviados: 0, rechazados: 0, estado: null, sinRed: esFallaDeRed(mensaje), error: esFallaDeRed(mensaje) ? null : mensaje, nuevosRechazos: [], nuevosAvisos: [] }
      })
      .finally(() => {
        enCurso = null
      })
    return enCurso
  }
  if (!otraVuelta) {
    otraVuelta = enCurso.then(() => {
      otraVuelta = null
      return sincronizar(almacen, supabase, alEstado, modulo, estadoEnPantalla, pedidoViejo)
    })
  }
  return otraVuelta
}
