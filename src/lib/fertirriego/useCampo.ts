'use client'

/**
 * El corazón de la app de campo: lo guardado en el teléfono + la sincronización.
 *
 * - Abre el almacén de ESTA persona y muestra lo último que se bajó (funciona sin señal desde el primer cuadro).
 * - Sincroniza al abrir, al volver la señal, al volver a la pantalla y, con pendientes, cada minuto.
 * - `registrar` guarda primero en el teléfono (nunca se pierde) y después intenta enviar.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { AlmacenLocal } from './almacenLocal'
import { EVENTO_COLA_CAMBIO } from '@/lib/campo/eventos'
import { esperaMs } from '@/lib/errores/cola'
import { almacenito, anotarBien, anotarFalla, esperaRestante, olvidarBajadas, tocaAlAbrir, ultimaBien } from '@/lib/campo/frenoAbrir'
import { esperaOcupado, useReintento } from '@/lib/campo/useReintento'
import { tocaAlVolver } from '@/lib/campo/frenoVuelta'
import { enviarLatido, registrarError } from '@/lib/errores/registrador'
import { quitarDocumentoDelEstado } from './eliminar'
import { ocultarCorregidos, type LlamadaCorregir } from './corregir'
import { nuevoId } from './operaciones'
import { guardarRechazos, juntarRechazos, leerRechazos, podarRechazos } from '@/lib/campo/rechazosGuardados'
import { sincronizar, type ModuloLiviano } from './sincronizador'
import { fusionarTramo, fusionarTurno, siguienteTramo, turnoCompleto, type TramoFert, type TurnoCompleto } from './porPartes'
import { ahoraIso } from '@/lib/fechas/zona'
import type { LlavePersona } from './codigo'
import type { EstadoCampo, Operacion } from './tipos'

export type Conexion = 'en_linea' | 'sin_senal'

/**
 * `modulo` (165): Motores, Inyección y el panel de Envíos bajan un estado liviano (sin plan ni kardex de Fertirriego);
 * lo que no traen se conserva de lo guardado. Sin `modulo` (Fertirriego) se baja todo.
 */
export function useCampo(usuarioId: string, modulo?: ModuloLiviano) {
  const supabase = useMemo(() => createClient(), [])
  const almacen = useRef<AlmacenLocal | null>(null)
  const [estado, setEstado] = useState<EstadoCampo | null>(null)
  /** Lo último en pantalla: la sincronización, los tramos y los turnos se juntan sobre esto (no sobre un render viejo). */
  const estadoRef = useRef<EstadoCampo | null>(null)
  const poner = useCallback((e: EstadoCampo | null) => {
    estadoRef.current = e
    setEstado(e)
  }, [])
  // 232 · carga por partes: tramos anteriores y turnos completos, solo cuando la persona los necesita
  const [cargandoHistorial, setCargandoHistorial] = useState(false)
  const [errorHistorial, setErrorHistorial] = useState<string | null>(null)
  const historialEnCurso = useRef(false)
  /** Se pidió un refresco de lo viejo mientras corría otro tramo: al terminar se hace (la fecha más antigua pedida). */
  const historialPendiente = useRef<string | null>(null)
  /** Cambió algo en una fecha vieja (corregir, eliminar): la próxima sincronización olvida lo viejo y lo vuelve a pedir. */
  const pedidoViejo = useRef<{ fechas: string[]; sinFecha: boolean } | null>(null)
  /** Lo que se hace al terminar una sincronización que dejó viejo un tramo (se asigna más abajo, con las cargas ya definidas). */
  const despuesDeSync = useRef<(r: { refrescarDesde?: string; turnosPrevios?: string[] }) => void>(() => undefined)
  const [turnosCargando, setTurnosCargando] = useState<string[]>([])
  const [erroresTurno, setErroresTurno] = useState<Record<string, string>>({})
  const turnosEnCurso = useRef(new Set<string>())
  const [cola, setCola] = useState<Operacion[]>([])
  const [sincronizadoEn, setSincronizadoEn] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [sincronizando, setSincronizando] = useState(false)
  const [conexion, setConexion] = useState<Conexion>('en_linea')
  const [error, setError] = useState<string | null>(null)
  const [rechazos, setRechazos] = useState<{ id: string; resumen: string; mensaje: string }[]>([])
  const [avisos, setAvisos] = useState<{ id: string; texto: string }[]>([])
  const [llaves, setLlaves] = useState<LlavePersona[]>([])
  // Reintento con espera creciente (118): tras una falla no se insiste cada minuto, se espera 5 s, 10 s, 20 s… (tope 5 min)
  const fallos = useRef(0)
  const proximo = useRef(0)
  /** Instante de la última sincronización buena (para no volver a bajar todo al volver a la pantalla; ver frenoVuelta.ts). */
  const ultimaBuena = useRef(0)

  /** Quita al instante un documento eliminado (sql/119) del estado en pantalla; la sincronización trae después la verdad. */
  const quitarDocumento = useCallback((documentoId: string) => {
    const actual = estadoRef.current
    poner(actual ? quitarDocumentoDelEstado(actual, documentoId) : actual)
  }, [poner])

  const recargarCola = useCallback(async () => {
    if (almacen.current) {
      const c = await almacen.current.listarCola()
      setCola(c)
      // 193: un aviso «No se aceptó» vive mientras su envío siga rechazado en el teléfono (llave = id de la operación).
      // Reintentar (id nuevo), descartar o que el administrador lo resuelva lo quita; nunca queda un aviso viejo.
      setRechazos((p) => podarRechazos(p, c))
      // El indicador del encabezado global (IndicadorConexion) cuenta lo pendiente leyendo la misma cola
      if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENTO_COLA_CAMBIO))
    }
  }, [])

  /** 263: intentos seguidos con la base llena y el temporizador que vuelve a pedir */
  const ocupados = useRef(0)
  const reintento = useReintento()
  const sincronizarRef = useRef<() => unknown>(() => undefined)
  const cualBajada = modulo ? `liviano:${modulo}` : 'fert'
  const sincronizarAhora = useCallback(async () => {
    if (!almacen.current) return
    setSincronizando(true)
    // Apenas baja el estado se refresca TODO junto (estado + cola + hora): sin parpadeos ni esperas por las llaves
    const alEstado = async (e: EstadoCampo, rehacer?: () => EstadoCampo) => {
      const c = almacen.current ? await almacen.current.listarCola() : null
      poner(rehacer ? rehacer() : e) // B2: se junta con lo que haya en pantalla AHORA (un tramo o turno que llegó mientras tanto no se pierde)
      setSincronizadoEn(new Date().toISOString())
      if (c) setCola(c)
    }
    const r = await sincronizar(almacen.current, supabase, alEstado, modulo, () => estadoRef.current, () => {
      const p = pedidoViejo.current
      pedidoViejo.current = null
      return p
    })
    setSincronizando(false)
    if (r.estado) {
      poner(r.rehacer ? r.rehacer() : r.estado)
      setSincronizadoEn(new Date().toISOString())
      if (r.refrescarDesde) despuesDeSync.current(r)
    }
    setConexion(r.sinRed ? 'sin_senal' : 'en_linea')
    setError(r.error)
    if (r.nuevosAvisos.length) setAvisos((p) => [...p, ...r.nuevosAvisos.filter((n) => !p.some((x) => x.id === n.id))])
    // el mismo envío rechazado otra vez: se reemplaza su aviso (mensaje nuevo), no se duplica
    if (r.nuevosRechazos.length) setRechazos((p) => juntarRechazos(p, r.nuevosRechazos))
    // lo enviado deja viejos los resúmenes de los otros módulos; y se anota esta bajada para no repetirla al abrir (frenoAbrir)
    if (r.enviados || r.rechazados) olvidarBajadas(almacenito(), usuarioId)
    if (r.ocupado) reintento.programar(esperaOcupado(++ocupados.current), () => void (document.visibilityState === 'visible' && sincronizarRef.current()))
    else {
      ocupados.current = 0
      if (!r.error) reintento.cancelar()
    }
    if (r.ocupado) {
      /* base llena: no es un fallo, no se anota ni alarga la espera */
    } else if (r.error) anotarFalla(almacenito(), usuarioId, cualBajada, Date.now())
    else if (!r.sinRed) anotarBien(almacenito(), usuarioId, cualBajada, Date.now())
    if (r.ocupado) {
      proximo.current = 0
    } else if (r.error || r.sinRed) {
      fallos.current++
      proximo.current = Date.now() + Math.max(esperaMs(fallos.current), 60_000 * Math.min(fallos.current - 1, 4))
    } else {
      fallos.current = 0
      proximo.current = 0
      ultimaBuena.current = Date.now()
    }
    await recargarCola()
    setLlaves(await almacen.current.leerLlaves())
    // Latido de salud (118): pendientes, edad del más viejo, última sincronización buena. Sin forzar (165): como mucho
    // uno cada 2 minutos, aunque se sincronice seguido
    void enviarLatido()
    return r
  }, [supabase, recargarCola, modulo, poner, usuarioId, cualBajada, reintento])
  useEffect(() => {
    sincronizarRef.current = sincronizarAhora
  }, [sincronizarAhora])

  // Los avisos «No se aceptó» sobreviven a recargar (por persona, con tope y caducidad). Se leen UNA vez; el primer guardado
  // (que corre en el MISMO ciclo que la lectura, con la lista aún vacía) se salta para no borrar lo leído.
  const saltarGuardado = useRef(0)
  useEffect(() => {
    saltarGuardado.current = 1
    const guardados = leerRechazos(window.localStorage, usuarioId)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lectura única al abrir (localStorage no existe en el servidor)
    setRechazos((p) => [...guardados.filter((g) => !p.some((x) => x.id === g.id)), ...p])
  }, [usuarioId])
  useEffect(() => {
    if (saltarGuardado.current > 0) {
      saltarGuardado.current--
      return
    }
    guardarRechazos(window.localStorage, usuarioId, rechazos)
  }, [rechazos, usuarioId])

  // Abrir el almacén y mostrar lo guardado; después, sincronizar
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        // La pantalla guardada para trabajar sin señal es de UNA cuenta: si en este teléfono entró otra persona,
        // no se abre el almacén ajeno (cada quien tiene el suyo).
        const { data: s } = await supabase.auth.getSession()
        if (s.session && s.session.user.id !== usuarioId) {
          setError('Esta pantalla guardada es de otra cuenta. Ábrela con señal para cargar la tuya.')
          return
        }
        const a = await AlmacenLocal.abrir(usuarioId)
        if (!vivo) return
        almacen.current = a
        const guardado = await a.leerEstado()
        if (!vivo) return
        poner(guardado.estado)
        setSincronizadoEn(guardado.sincronizadoEn)
        const enCola = await a.listarCola()
        setCola(enCola)
        setLlaves(await a.leerLlaves())
        // Recién bajado (o recién fallado) y nada por enviar: se muestra la copia del teléfono sin pedirle nada a la base
        if (guardado.estado && enCola.every((o) => o.estado_local === 'RECHAZADO') && !tocaAlAbrir(almacenito(), usuarioId, cualBajada, Date.now())) {
          ultimaBuena.current = ultimaBien(almacenito(), usuarioId, cualBajada)
          const resta = esperaRestante(almacenito(), usuarioId, cualBajada, Date.now())
          if (resta) reintento.programar(resta + Math.random() * 5000, () => void sincronizarRef.current())
          return
        }
      } catch (e) {
        registrarError(e, { origen: 'guardado', modulo: 'fertirriego', severidad: 'critico', detalle: { fase: 'abrir_almacen' } })
        setError(e instanceof Error ? `No se pudo abrir el almacén del teléfono: ${e.message}` : 'No se pudo abrir el almacén del teléfono.')
      } finally {
        if (vivo) setCargando(false)
      }
      if (vivo) await sincronizarAhora()
    })()
    return () => {
      vivo = false
    }
  }, [usuarioId, sincronizarAhora, supabase, poner, cualBajada, reintento])

  // Volvió la señal / volvió a la pantalla / cada minuto si hay pendientes
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState !== 'visible') return
      // Egress: al volver NO se baja de nuevo si se acaba de bajar (salvo que haya envíos pendientes en la cola)
      const hayPendientes = cola.some((o) => o.estado_local === 'PENDIENTE')
      if (!hayPendientes && Date.now() < proximo.current) return // tras un fallo no se insiste al volver
      if (!hayPendientes && !tocaAlVolver(ultimaBuena.current, Date.now(), estadoRef.current?.estaciones?.length ?? 0)) return
      void sincronizarAhora()
    }
    const enLinea = () => {
      // con señal que va y viene, solo se fuerza si hay algo por enviar
      if (!cola.some((o) => o.estado_local === 'PENDIENTE') && (Date.now() < proximo.current || !tocaAlVolver(ultimaBuena.current, Date.now()))) return
      fallos.current = 0
      proximo.current = 0
      void sincronizarAhora()
    }
    const sinLinea = () => setConexion('sin_senal')
    window.addEventListener('online', enLinea)
    window.addEventListener('offline', sinLinea)
    document.addEventListener('visibilitychange', alVolver)
    const reloj = setInterval(() => {
      if (cola.some((o) => o.estado_local === 'PENDIENTE') && Date.now() >= proximo.current) void sincronizarAhora()
    }, 30_000)
    return () => {
      window.removeEventListener('online', enLinea)
      window.removeEventListener('offline', sinLinea)
      document.removeEventListener('visibilitychange', alVolver)
      clearInterval(reloj)
    }
  }, [sincronizarAhora, cola])

  const mensajeDeRed = (e: unknown, texto: string) => {
    const mensaje = e instanceof Error ? e.message : ''
    const sinRed = (typeof navigator !== 'undefined' && !navigator.onLine) || /fetch|network|Failed|Load failed/i.test(mensaje)
    return sinRed ? 'Sin señal: no se pudo traer lo anterior.' : mensaje || texto
  }

  /**
   * 232 · Pide tramos anteriores del libro hasta cubrir `fecha` (o UN tramo de 30 días si no se dice fecha). Uno a la vez; lo
   * pedido se guarda en el teléfono. Nunca se repite solo: si falla, avisa y espera a que la persona reintente.
   */
  const cargarHistorial = useCallback(
    async (fecha?: string) => {
      if (historialEnCurso.current) {
        if (fecha && (!historialPendiente.current || fecha < historialPendiente.current)) historialPendiente.current = fecha
        return
      }
      historialEnCurso.current = true
      setCargandoHistorial(true)
      setErrorHistorial(null)
      try {
        for (let vuelta = 0; vuelta < 6; vuelta++) {
          const actual = estadoRef.current
          if (!actual || actual.hay_mas === false) break
          const cubierto = actual.cubierto_desde
          if (!cubierto || (fecha && cubierto <= fecha)) break
          const tramo = siguienteTramo(cubierto, fecha)
          const { data, error: e } = await supabase.rpc('fn_fert_historial', { p_desde: tramo.desde, p_hasta: tramo.hasta })
          if (e) throw new Error(e.message)
          const nuevo = fusionarTramo(estadoRef.current ?? actual, data as TramoFert)
          poner(nuevo)
          try {
            await almacen.current?.guardarEstado(nuevo, (await almacen.current.leerEstado()).sincronizadoEn ?? ahoraIso())
          } catch {
            // sin espacio: se sigue con lo que hay en pantalla
          }
          if (!fecha) break // al desplazarse: un tramo por vez
        }
      } catch (e) {
        setErrorHistorial(mensajeDeRed(e, 'No se pudo traer lo anterior.'))
      } finally {
        historialEnCurso.current = false
        setCargandoHistorial(false)
        const pendiente = historialPendiente.current
        historialPendiente.current = null
        if (pendiente) setTimeout(() => despuesDeSync.current({ refrescarDesde: pendiente }), 0)
      }
    },
    [supabase, poner]
  )

  /** 232 · Baja TODO el plan y todas las aplicaciones de un turno (al abrirlo). Si ya está (y no caducó) no hace nada; si falla no se repite solo. */
  const cargarTurno = useCallback(
    async (turnoId: string) => {
      if (!turnoId || turnosEnCurso.current.has(turnoId) || turnoCompleto(estadoRef.current, turnoId)) return
      turnosEnCurso.current.add(turnoId)
      setTurnosCargando([...turnosEnCurso.current])
      setErroresTurno((p) => (p[turnoId] ? Object.fromEntries(Object.entries(p).filter(([k]) => k !== turnoId)) : p))
      try {
        const { data, error: e } = await supabase.rpc('fn_fert_turno_completo', { p_turno: turnoId })
        if (e) throw new Error(e.message)
        const actual = estadoRef.current
        if (!actual) return
        const nuevo = fusionarTurno(actual, data as TurnoCompleto)
        poner(nuevo)
        try {
          await almacen.current?.guardarEstado(nuevo, (await almacen.current.leerEstado()).sincronizadoEn ?? ahoraIso())
        } catch {
          // sin espacio: se sigue con lo que hay en pantalla
        }
      } catch (e) {
        setErroresTurno((p) => ({ ...p, [turnoId]: mensajeDeRed(e, 'No se pudo traer el turno completo.').replace('lo anterior', 'el turno completo') }))
      } finally {
        turnosEnCurso.current.delete(turnoId)
        setTurnosCargando([...turnosEnCurso.current])
      }
    },
    [supabase, poner]
  )

  /** Guarda en el teléfono (siempre) y luego intenta enviar. Varios registros van juntos y en orden. */
  const registrar = useCallback(
    async (...ops: Operacion[]) => {
      if (!almacen.current) {
        registrarError('El almacén del teléfono no está listo', { origen: 'guardado', modulo: 'fertirriego', severidad: 'critico', detalle: { fase: 'registrar' } })
        throw new Error('El almacén del teléfono no está listo.')
      }
      try {
        for (const op of ops) await almacen.current.guardarOperacion(op)
      } catch (e) {
        registrarError(e, { origen: 'guardado', modulo: 'fertirriego', severidad: 'critico', detalle: { fase: 'guardar_local', tipos: ops.map((o) => o.tipo) } })
        throw e
      }
      await recargarCola()
      void sincronizarAhora()
    },
    [recargarCola, sincronizarAhora]
  )

  /** Quita un registro de la cola (un rechazado ya revisado, o un pendiente que se registró por error). */
  const descartar = useCallback(
    async (id: string) => {
      await almacen.current?.borrarOperacion(id)
      await recargarCola()
    },
    [recargarCola]
  )

  /**
   * «Reintentar» un envío rechazado (136): se vuelve a mandar con un identificador NUEVO (el viejo ya quedó como rechazado
   * en la base) y el mismo contenido. El viejo sale de la lista y se deja constancia en la base.
   */
  const reintentar = useCallback(
    async (id: string) => {
      const o = (await almacen.current?.listarCola())?.find((x) => x.id === id)
      if (!o || !almacen.current) return
      // sql/253: «reemplaza» dice a la base cuál rechazado cierra este envío (sin avisar dos veces al administrador)
      await almacen.current.guardarOperacion({ ...o, id: nuevoId(), datos: { ...o.datos, reemplaza: id }, estado_local: 'PENDIENTE', mensaje: null, observaciones: [], intentos: 0, ayuda_pedida: false })
      await almacen.current.borrarOperacion(id)
      await recargarCola()
      void sincronizarAhora()
    },
    [recargarCola, sincronizarAhora]
  )

  /** «Descartar» con constancia: sale del teléfono y, si hay señal, la base lo anota como descartado por la persona. */
  const descartarConConstancia = useCallback(
    async (id: string) => {
      await almacen.current?.borrarOperacion(id)
      await recargarCola()
      void supabase.rpc('fn_fert_problema_resolver', { p_id: id, p_accion: 'DESCARTADO_POR_USUARIO', p_nota: 'Descartado por la persona' }).then(() => undefined, () => undefined)
    },
    [supabase, recargarCola]
  )

  const preferencia = useCallback(async <T,>(clave: string) => (await almacen.current?.leerPreferencia<T>(clave)) ?? null, [])
  const guardarPreferencia = useCallback(async <T,>(clave: string, valor: T) => {
    await almacen.current?.guardarPreferencia(clave, valor)
  }, [])

  // B1: tras una sincronización que dejó viejo un tramo (se registró/corrigió algo con fecha anterior a la ventana) se vuelve a pedir
  // lo anterior hasta esa fecha y los últimos turnos completos que se tenían (pocos: el resto se pide al abrirlos)
  useEffect(() => {
    despuesDeSync.current = (r) => {
      if (r.refrescarDesde) void cargarHistorial(r.refrescarDesde)
      for (const id of (r.turnosPrevios ?? []).slice(-3)) void cargarTurno(id)
    }
  }, [cargarHistorial, cargarTurno])

  /**
   * sql/170 · «Corregir»: SIEMPRE en línea (la base anula y guarda en una sola transacción). Sin señal, avisa.
   * Después se sincroniza para traer lo corregido (y, si fue el administrador, quitar el original de la vista).
   */
  const corregir = useCallback(
    async (llamada: LlamadaCorregir) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('Necesitas señal para corregir.')
      const { error: e } = await supabase.rpc('fn_fert_corregir', llamada)
      if (e) {
        if (/fetch|network|Failed/i.test(e.message)) throw new Error('Necesitas señal para corregir.')
        // sql/253: una corrección rechazada también queda guardada y avisa al administrador (antes no dejaba rastro)
        const estacionId = typeof llamada.p_datos.estacion_id === 'string' ? llamada.p_datos.estacion_id : null
        const avisado = await supabase.rpc('fn_fert_corregir_rechazada', { p_llamada: llamada, p_estacion: estacionId, p_mensaje: e.message }).then((r) => !r.error && (r.data as { ok?: boolean } | null)?.ok === true, () => false)
        throw new Error(avisado ? `NO SE CORRIGIÓ. Quedó enviado al administrador para que lo revise. Motivo: ${e.message}` : e.message)
      }
      pedidoViejo.current = { fechas: [], sinFecha: true } // B1: puede ser un registro viejo: se vuelve a pedir lo viejo que ya se tenía
      await sincronizarAhora()
    },
    [supabase, sincronizarAhora]
  )

  /** Cambió algo (se eliminó, se anuló) en una fecha vieja: la próxima sincronización vuelve a pedir lo viejo que ya se tenía (y esa fecha). */
  const marcarCambioViejo = useCallback((fecha?: string) => {
    const p = pedidoViejo.current ?? { fechas: [], sinFecha: false }
    if (fecha) p.fechas.push(fecha.slice(0, 10))
    else p.sinFecha = true
    pedidoViejo.current = p
  }, [])

  // sql/170: lo que el administrador corrigió en silencio no se muestra en ninguna vista (como si siempre fuera el corregido)
  const estadoVisible = useMemo(() => (estado ? ocultarCorregidos(estado) : estado), [estado])

  return {
    supabase,
    estado: estadoVisible,
    corregir,
    cola,
    llaves,
    sincronizadoEn,
    cargando,
    sincronizando,
    conexion,
    error,
    registrar,
    descartar,
    reintentar,
    descartarConConstancia,
    sincronizarAhora,
    rechazos,
    avisos,
    cerrarAviso: (id: string) => setAvisos((p) => p.filter((x) => x.id !== id)),
    cerrarRechazo: (id: string) => setRechazos((p) => p.filter((x) => x.id !== id)),
    quitarDocumento,
    cargarHistorial,
    cargandoHistorial,
    errorHistorial,
    cargarTurno,
    turnosCargando,
    erroresTurno,
    marcarCambioViejo,
    preferencia,
    guardarPreferencia,
  }
}
