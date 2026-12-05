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
import { enviarLatido, registrarError } from '@/lib/errores/registrador'
import { quitarDocumentoDelEstado } from './eliminar'
import { ocultarCorregidos, type LlamadaCorregir } from './corregir'
import { nuevoId } from './operaciones'
import { guardarRechazos, juntarRechazos, leerRechazos, podarRechazos } from '@/lib/campo/rechazosGuardados'
import { sincronizar, type ModuloLiviano } from './sincronizador'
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

  /** Quita al instante un documento eliminado (sql/119) del estado en pantalla; la sincronización trae después la verdad. */
  const quitarDocumento = useCallback((documentoId: string) => {
    setEstado((e) => (e ? quitarDocumentoDelEstado(e, documentoId) : e))
  }, [])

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

  const sincronizarAhora = useCallback(async () => {
    if (!almacen.current) return
    setSincronizando(true)
    // Apenas baja el estado se refresca TODO junto (estado + cola + hora): sin parpadeos ni esperas por las llaves
    const alEstado = async (e: EstadoCampo) => {
      const c = almacen.current ? await almacen.current.listarCola() : null
      setEstado(e)
      setSincronizadoEn(new Date().toISOString())
      if (c) setCola(c)
    }
    const r = await sincronizar(almacen.current, supabase, alEstado, modulo)
    setSincronizando(false)
    if (r.estado) {
      setEstado(r.estado)
      setSincronizadoEn(new Date().toISOString())
    }
    setConexion(r.sinRed ? 'sin_senal' : 'en_linea')
    setError(r.error)
    if (r.nuevosAvisos.length) setAvisos((p) => [...p, ...r.nuevosAvisos.filter((n) => !p.some((x) => x.id === n.id))])
    // el mismo envío rechazado otra vez: se reemplaza su aviso (mensaje nuevo), no se duplica
    if (r.nuevosRechazos.length) setRechazos((p) => juntarRechazos(p, r.nuevosRechazos))
    if (r.error || r.sinRed) {
      fallos.current++
      proximo.current = Date.now() + Math.max(esperaMs(fallos.current), 60_000 * Math.min(fallos.current - 1, 4))
    } else {
      fallos.current = 0
      proximo.current = 0
    }
    await recargarCola()
    setLlaves(await almacen.current.leerLlaves())
    // Latido de salud (118): pendientes, edad del más viejo, última sincronización buena. Sin forzar (165): como mucho
    // uno cada 2 minutos, aunque se sincronice seguido
    void enviarLatido()
    return r
  }, [supabase, recargarCola, modulo])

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
        setEstado(guardado.estado)
        setSincronizadoEn(guardado.sincronizadoEn)
        setCola(await a.listarCola())
        setLlaves(await a.leerLlaves())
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
  }, [usuarioId, sincronizarAhora, supabase])

  // Volvió la señal / volvió a la pantalla / cada minuto si hay pendientes
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === 'visible') void sincronizarAhora()
    }
    const enLinea = () => {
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
      await almacen.current.guardarOperacion({ ...o, id: nuevoId(), estado_local: 'PENDIENTE', mensaje: null, observaciones: [], intentos: 0, ayuda_pedida: false })
      await almacen.current.borrarOperacion(id)
      void supabase.rpc('fn_fert_problema_resolver', { p_id: id, p_accion: 'DESCARTADO_POR_USUARIO', p_nota: 'Reenviado de nuevo por la persona' }).then(() => undefined, () => undefined)
      await recargarCola()
      void sincronizarAhora()
    },
    [supabase, recargarCola, sincronizarAhora]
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

  /** «Pedir ayuda al administrador»: marca el envío en la base para que lo vea. Devuelve false si no hay señal. */
  const pedirAyuda = useCallback(
    async (id: string, nota?: string) => {
      const { data, error: e } = await supabase.rpc('fn_fert_problema_ayuda', { p_id: id, p_nota: nota ?? null })
      if (e || !(data as { ok?: boolean } | null)?.ok) return false
      const o = (await almacen.current?.listarCola())?.find((x) => x.id === id)
      if (o) await almacen.current?.guardarOperacion({ ...o, ayuda_pedida: true })
      await recargarCola()
      return true
    },
    [supabase, recargarCola]
  )

  const preferencia = useCallback(async <T,>(clave: string) => (await almacen.current?.leerPreferencia<T>(clave)) ?? null, [])
  const guardarPreferencia = useCallback(async <T,>(clave: string, valor: T) => {
    await almacen.current?.guardarPreferencia(clave, valor)
  }, [])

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
        throw new Error(e.message)
      }
      await sincronizarAhora()
    },
    [supabase, sincronizarAhora]
  )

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
    pedirAyuda,
    sincronizarAhora,
    rechazos,
    avisos,
    cerrarAviso: (id: string) => setAvisos((p) => p.filter((x) => x.id !== id)),
    cerrarRechazo: (id: string) => setRechazos((p) => p.filter((x) => x.id !== id)),
    quitarDocumento,
    preferencia,
    guardarPreferencia,
  }
}
